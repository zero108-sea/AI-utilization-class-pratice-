"""Tests for the canvas-to-MNIST preprocessing pipeline.

Preprocessing is the part of this project most likely to be silently wrong:
a mistake here does not crash, it just quietly lowers accuracy. These tests
pin the properties the network depends on.

Run from the project root:

    python -m unittest discover tests
"""

from __future__ import annotations

import io
import sys
import unittest
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from data import MNIST_MEAN, MNIST_STD  # noqa: E402
from preprocess import DIGIT_BOX, prepare_image, prepare_png, to_png_bytes  # noqa: E402

CANVAS = 280


def canvas(strokes=(), width: int = 18) -> Image.Image:
    """Build a white canvas with dark strokes, imitating the browser page.

    ``strokes`` is a sequence of point lists, each drawn as a connected line.
    """
    image = Image.new("RGB", (CANVAS, CANVAS), "white")
    pen = ImageDraw.Draw(image)
    for points in strokes:
        pen.line(points, fill=(20, 20, 20), width=width, joint="curve")
    return image


def center_of_mass(field: np.ndarray) -> tuple[float, float]:
    total = field.sum()
    ys = np.arange(field.shape[0])
    xs = np.arange(field.shape[1])
    return (
        float((field.sum(axis=1) * ys).sum() / total),
        float((field.sum(axis=0) * xs).sum() / total),
    )


class BlankInputTests(unittest.TestCase):
    def test_untouched_white_canvas_is_blank(self):
        self.assertIsNone(prepare_image(canvas()))

    def test_fully_transparent_canvas_is_blank(self):
        # What the browser actually sends before the first stroke: the canvas
        # element has no background of its own, so every pixel is transparent.
        transparent = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
        self.assertIsNone(prepare_image(transparent))


class ShapeAndRangeTests(unittest.TestCase):
    def setUp(self):
        self.prepared = prepare_image(canvas([[(120, 60), (120, 220)]]))
        self.assertIsNotNone(self.prepared)

    def test_output_is_a_28x28_field(self):
        self.assertEqual(self.prepared.image_u8.shape, (28, 28))
        self.assertEqual(self.prepared.normalized.shape, (28, 28))

    def test_normalization_matches_the_training_statistics(self):
        expected = ((self.prepared.image_u8.astype(np.float32) / 255.0) - MNIST_MEAN) / MNIST_STD
        np.testing.assert_allclose(self.prepared.normalized, expected, rtol=0, atol=1e-6)

    def test_dtypes_are_what_the_consumers_expect(self):
        self.assertEqual(self.prepared.image_u8.dtype, np.uint8)
        self.assertEqual(self.prepared.normalized.dtype, np.float32)

    def test_ink_is_bright_on_a_dark_field(self):
        # MNIST convention. If this inverts, the network sees a photographic
        # negative of every digit and accuracy collapses.
        self.assertGreater(self.prepared.image_u8.max(), 200)
        self.assertEqual(self.prepared.image_u8.min(), 0)
        border = np.concatenate([
            self.prepared.image_u8[0, :], self.prepared.image_u8[-1, :],
            self.prepared.image_u8[:, 0], self.prepared.image_u8[:, -1],
        ])
        self.assertEqual(border.max(), 0, "the 4px MNIST margin must stay empty")


class SizeNormalizationTests(unittest.TestCase):
    def test_digit_is_scaled_into_a_20px_box(self):
        prepared = prepare_image(canvas([[(60, 40), (60, 240)]]))
        rows = np.flatnonzero(prepared.image_u8.any(axis=1))
        columns = np.flatnonzero(prepared.image_u8.any(axis=0))
        height = rows[-1] - rows[0] + 1
        width = columns[-1] - columns[0] + 1
        self.assertLessEqual(max(height, width), DIGIT_BOX)
        # The longest side should actually reach the box, not fall short.
        self.assertGreaterEqual(max(height, width), DIGIT_BOX - 1)

    def test_same_digit_at_different_scales_produces_similar_output(self):
        small = prepare_image(canvas([[(130, 120), (130, 170)]], width=6))
        large = prepare_image(canvas([[(100, 40), (100, 240)]], width=24))
        # Scale invariance is the point of the 20x20 fit. Allow a little slack
        # for resampling, but the two fields must be recognizably the same.
        difference = np.abs(small.image_u8.astype(int) - large.image_u8.astype(int))
        self.assertLess(difference.mean(), 25)


class CenteringTests(unittest.TestCase):
    def test_off_centre_drawing_is_recentred(self):
        # A stroke crammed into the top-left corner of the canvas.
        prepared = prepare_image(canvas([[(20, 15), (20, 90)]]))
        row, column = center_of_mass(prepared.image_u8)
        self.assertAlmostEqual(row, 13.5, delta=1.0)
        self.assertAlmostEqual(column, 13.5, delta=1.0)

    def test_translation_does_not_change_the_result(self):
        left = prepare_image(canvas([[(40, 40), (40, 180), (110, 180)]]))
        right = prepare_image(canvas([[(180, 90), (180, 230), (250, 230)]]))
        np.testing.assert_array_equal(left.image_u8, right.image_u8)


class DegenerateInputTests(unittest.TestCase):
    def test_a_single_dot_survives(self):
        image = Image.new("RGB", (CANVAS, CANVAS), "white")
        ImageDraw.Draw(image).ellipse((138, 138, 142, 142), fill=(0, 0, 0))
        prepared = prepare_image(image)
        self.assertIsNotNone(prepared)
        self.assertEqual(prepared.image_u8.shape, (28, 28))

    def test_a_flat_horizontal_stroke_does_not_collapse_to_zero_height(self):
        # Aspect ratio 200:8. Naive rounding would scale the height to 0.
        prepared = prepare_image(canvas([[(40, 140), (240, 140)]], width=8))
        self.assertIsNotNone(prepared)
        self.assertGreater(prepared.image_u8.sum(), 0)


class PngRoundTripTests(unittest.TestCase):
    def test_prepare_png_matches_prepare_image(self):
        drawing = canvas([[(90, 60), (190, 60), (120, 220)]])
        buffer = io.BytesIO()
        drawing.save(buffer, format="PNG")

        from_bytes = prepare_png(buffer.getvalue())
        from_image = prepare_image(drawing)
        np.testing.assert_array_equal(from_bytes.image_u8, from_image.image_u8)

    def test_preview_encoding_is_a_valid_scaled_png(self):
        prepared = prepare_image(canvas([[(120, 60), (120, 220)]]))
        png = to_png_bytes(prepared.image_u8, scale=6)
        with Image.open(io.BytesIO(png)) as image:
            self.assertEqual(image.size, (28 * 6, 28 * 6))


if __name__ == "__main__":
    unittest.main()
