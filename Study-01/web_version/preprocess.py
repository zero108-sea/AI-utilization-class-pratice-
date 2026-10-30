"""Turning a drawn canvas into an MNIST-shaped input.

This module exists because the gap between "a digit someone drew" and "a digit
MNIST contains" is where accuracy is actually won or lost. A network that
scores 99% on the MNIST test set will feel closer to 70% on raw canvas
images, not because the network is weak but because the inputs are off
distribution.

Nothing here knows or cares which front end produced the drawing, which is why
the web and desktop versions of this project can share it unchanged.

MNIST images were built with a specific recipe, quoted from the dataset's own
documentation: the digits were "size-normalized to fit in a 20x20 pixel box
preserving their aspect ratio" and then "centered in a 28x28 image by
computing the center of mass of the pixels and translating the image so as to
position this point at the center of the 28x28 field."

So that is exactly what we reproduce here, in four steps:

    1. invert    - canvas ink is dark on light; MNIST is light on dark
    2. crop      - reduce to the bounding box of the strokes
    3. fit       - scale the longest side to 20px, aspect ratio preserved
    4. center    - place the patch so its center of mass lands in the middle

Only numpy and Pillow are needed, which keeps the step that most deserves
testing free of any dependency on torch or on a trained checkpoint.
"""

from __future__ import annotations

import io
from dataclasses import dataclass

import numpy as np
from PIL import Image

from data import IMAGE_SIZE, MNIST_MEAN, MNIST_STD

# Side length of the box the digit is scaled to fit, leaving a 4px margin on
# each side of the 28x28 field.
DIGIT_BOX = 20

# Ink below this 0-255 intensity is treated as background. Canvas strokes are
# antialiased, so their edges fade to near-zero values that would otherwise
# inflate the bounding box by a pixel or two in every direction.
INK_THRESHOLD = 20


@dataclass(frozen=True)
class PreparedDigit:
    """The result of preprocessing one drawing.

    ``normalized`` is what the network consumes. ``image_u8`` is the same
    28x28 field before standardization, which the UI displays so a user can
    see what the model was actually shown.
    """

    normalized: np.ndarray  # float32, shape (28, 28), standardized
    image_u8: np.ndarray  # uint8, shape (28, 28), white ink on black


def _to_ink(image: Image.Image) -> np.ndarray:
    """Flatten any input image to a uint8 array where high values mean ink.

    A PNG from a canvas may carry an alpha channel, and anything the canvas
    did not paint is transparent. Compositing onto white first makes the
    untouched area behave like blank paper instead of like black ink.
    """
    if image.mode in ("RGBA", "LA", "P"):
        image = image.convert("RGBA")
        paper = Image.new("RGBA", image.size, (255, 255, 255, 255))
        image = Image.alpha_composite(paper, image)

    grayscale = np.asarray(image.convert("L"), dtype=np.uint8)

    # The user draws dark strokes on light paper; MNIST stores bright strokes
    # on a dark field. Invert so that "more ink" means "larger value".
    return 255 - grayscale


def _crop_to_ink(ink: np.ndarray) -> np.ndarray | None:
    """Crop to the bounding box of the strokes, or return None if blank."""
    rows = np.any(ink > INK_THRESHOLD, axis=1)
    columns = np.any(ink > INK_THRESHOLD, axis=0)
    if not rows.any() or not columns.any():
        return None

    top, bottom = np.flatnonzero(rows)[[0, -1]]
    left, right = np.flatnonzero(columns)[[0, -1]]
    return ink[top : bottom + 1, left : right + 1]


def _fit_to_box(patch: np.ndarray) -> np.ndarray:
    """Scale ``patch`` so its longest side is ``DIGIT_BOX``, keeping aspect.

    Both sides are clamped to at least one pixel: a digit drawn as a single
    horizontal stroke is only a few pixels tall, and rounding its height down
    to zero would produce an empty image.
    """
    height, width = patch.shape
    scale = DIGIT_BOX / max(height, width)
    new_height = max(1, int(round(height * scale)))
    new_width = max(1, int(round(width * scale)))

    resized = Image.fromarray(patch).resize(
        (new_width, new_height),
        # A box filter averages the source pixels that fall into each target
        # pixel, which preserves stroke weight when shrinking by a large
        # factor. Nearest-neighbour would drop thin strokes entirely.
        resample=Image.Resampling.BOX,
    )
    return np.asarray(resized, dtype=np.uint8)


def _center_by_mass(patch: np.ndarray) -> np.ndarray:
    """Paste ``patch`` into a 28x28 field, centering its center of mass.

    The center of a 28x28 field sits at index 13.5. We compute the intensity-
    weighted centroid of the patch and choose the integer paste offset that
    brings that centroid closest to the middle, clamped so the patch stays
    fully inside the field.
    """
    field = np.zeros((IMAGE_SIZE, IMAGE_SIZE), dtype=np.uint8)
    height, width = patch.shape

    total = float(patch.sum())
    if total == 0:
        # Defensive: _crop_to_ink already rejects blank input, so this can
        # only happen if every surviving pixel sits exactly at zero.
        centroid_y, centroid_x = (height - 1) / 2, (width - 1) / 2
    else:
        ys = np.arange(height, dtype=np.float64)
        xs = np.arange(width, dtype=np.float64)
        centroid_y = float((patch.sum(axis=1) * ys).sum() / total)
        centroid_x = float((patch.sum(axis=0) * xs).sum() / total)

    target = (IMAGE_SIZE - 1) / 2.0
    offset_y = int(round(target - centroid_y))
    offset_x = int(round(target - centroid_x))
    offset_y = max(0, min(IMAGE_SIZE - height, offset_y))
    offset_x = max(0, min(IMAGE_SIZE - width, offset_x))

    field[offset_y : offset_y + height, offset_x : offset_x + width] = patch
    return field


def prepare_image(image: Image.Image) -> PreparedDigit | None:
    """Run the full pipeline. Returns None when the drawing is blank."""
    ink = _to_ink(image)
    cropped = _crop_to_ink(ink)
    if cropped is None:
        return None

    field = _center_by_mass(_fit_to_box(cropped))
    normalized = ((field.astype(np.float32) / 255.0) - MNIST_MEAN) / MNIST_STD
    return PreparedDigit(normalized=normalized, image_u8=field)


def prepare_png(png_bytes: bytes) -> PreparedDigit | None:
    """Decode PNG bytes and run them through the pipeline."""
    with Image.open(io.BytesIO(png_bytes)) as image:
        image.load()
        return prepare_image(image)


def to_png_bytes(image_u8: np.ndarray, scale: int = 1) -> bytes:
    """Encode a uint8 array as PNG, optionally enlarged for display."""
    image = Image.fromarray(image_u8, mode="L")
    if scale != 1:
        image = image.resize(
            (image.width * scale, image.height * scale),
            # Nearest-neighbour on the way up so the 28x28 grid stays crisp
            # and the user can see individual pixels.
            resample=Image.Resampling.NEAREST,
        )
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()
