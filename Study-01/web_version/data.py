"""Loading of the MNIST handwritten-digit dataset from raw IDX files.

The dataset ships as four files in LeCun's original IDX format: an image file
and a label file for each of the train and test splits. We parse them here
instead of relying on ``torchvision.datasets.MNIST`` so that training runs
entirely offline against a local copy of the data.

IDX layout (all integers big-endian):

    offset 0  int32  magic number: 0x0000_08NN where NN is the number of
                     dimensions and 0x08 marks the element type as uint8
    offset 4  int32  size of dimension 1
    ...              one int32 per remaining dimension
    offset 4+4*NN    the raw uint8 payload, C-ordered
"""

from __future__ import annotations

import struct
from pathlib import Path

import numpy as np
import torch
from torch.utils.data import Dataset

# Pixel statistics of the MNIST training split, in [0, 1] units. Training and
# inference must normalize identically, so both sides import these constants
# from here rather than restating the numbers.
MNIST_MEAN = 0.1307
MNIST_STD = 0.3081

# Every image in the dataset is a 28x28 grayscale bitmap.
IMAGE_SIZE = 28

# Filenames as distributed, keyed by split.
_SPLIT_FILES = {
    "train": ("train-images.idx3-ubyte", "train-labels.idx1-ubyte"),
    "test": ("t10k-images.idx3-ubyte", "t10k-labels.idx1-ubyte"),
}

# The uint8 element-type code that occupies the third byte of an IDX magic
# number. We only support this one type because it is all MNIST uses.
_IDX_TYPE_UINT8 = 0x08


class DatasetError(Exception):
    """Raised when the dataset directory is missing or malformed."""


def _resolve(data_dir: Path, filename: str) -> Path:
    """Locate ``filename`` inside ``data_dir``.

    Some redistributions of MNIST wrap each file in a directory named after
    the file itself (``train-images-idx3-ubyte/train-images-idx3-ubyte``), and
    they are inconsistent about whether the extension separator is a dot or a
    hyphen. Rather than force the user to flatten their download, we look in
    the obvious places.
    """
    stem = filename.replace(".", "-")
    candidates = [
        data_dir / filename,
        data_dir / stem,
        data_dir / stem / filename,
        data_dir / stem / stem,
    ]
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    raise DatasetError(
        f"could not find {filename!r} under {data_dir}. "
        f"Looked in: {', '.join(str(c) for c in candidates)}"
    )


def read_idx(path: Path) -> np.ndarray:
    """Parse one IDX file into a numpy array, preserving its shape."""
    raw = path.read_bytes()
    if len(raw) < 4:
        raise DatasetError(f"{path} is too short to contain an IDX header")

    zero, element_type, num_dimensions = struct.unpack_from(">HBB", raw, 0)
    if zero != 0 or element_type != _IDX_TYPE_UINT8:
        raise DatasetError(
            f"{path} has magic number {raw[:4].hex()}, which is not a uint8 IDX file"
        )

    header_size = 4 + 4 * num_dimensions
    shape = struct.unpack_from(f">{num_dimensions}I", raw, 4)
    payload = raw[header_size:]

    expected = int(np.prod(shape))
    if len(payload) != expected:
        raise DatasetError(
            f"{path} declares shape {shape} ({expected} bytes) "
            f"but carries {len(payload)} bytes of data"
        )

    return np.frombuffer(payload, dtype=np.uint8).reshape(shape)


def load_split(data_dir: Path | str, split: str) -> tuple[np.ndarray, np.ndarray]:
    """Load one split as ``(images, labels)``.

    Images come back as uint8 with shape ``(N, 28, 28)`` and labels as uint8
    with shape ``(N,)``.
    """
    if split not in _SPLIT_FILES:
        raise DatasetError(f"unknown split {split!r}; expected one of {list(_SPLIT_FILES)}")

    data_dir = Path(data_dir).expanduser()
    if not data_dir.is_dir():
        raise DatasetError(f"dataset directory does not exist: {data_dir}")

    image_file, label_file = _SPLIT_FILES[split]
    images = read_idx(_resolve(data_dir, image_file))
    labels = read_idx(_resolve(data_dir, label_file))

    if images.ndim != 3 or images.shape[1:] != (IMAGE_SIZE, IMAGE_SIZE):
        raise DatasetError(f"expected (N, 28, 28) images, got shape {images.shape}")
    if labels.ndim != 1:
        raise DatasetError(f"expected 1-D labels, got shape {labels.shape}")
    if len(images) != len(labels):
        raise DatasetError(
            f"{len(images)} images but {len(labels)} labels in the {split} split"
        )

    return images, labels


def normalize(images: np.ndarray) -> np.ndarray:
    """Scale uint8 pixels to [0, 1] and standardize them for the network."""
    return ((images.astype(np.float32) / 255.0) - MNIST_MEAN) / MNIST_STD


class MnistDataset(Dataset):
    """A ``torch`` dataset backed by in-memory MNIST arrays.

    The whole of MNIST is only ~55 MB as float32, so we normalize once up
    front and keep it resident. That makes each batch a pure slice and removes
    per-item Python work from the training loop.
    """

    def __init__(self, images: np.ndarray, labels: np.ndarray) -> None:
        # Shape (N, 1, 28, 28): the leading 1 is the single grayscale channel
        # that the convolutional layers expect.
        self.images = torch.from_numpy(normalize(images)).unsqueeze(1)
        self.labels = torch.from_numpy(labels.astype(np.int64))

    def __len__(self) -> int:
        return len(self.labels)

    def __getitem__(self, index: int) -> tuple[torch.Tensor, torch.Tensor]:
        return self.images[index], self.labels[index]
