"""Tests for the IDX dataset reader.

These build IDX files in a temporary directory rather than reading the real
dataset, so they run anywhere and exercise the failure paths too.
"""

from __future__ import annotations

import struct
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from data import (  # noqa: E402
    MNIST_MEAN,
    MNIST_STD,
    DatasetError,
    MnistDataset,
    load_split,
    normalize,
    read_idx,
)


def write_idx(path: Path, array: np.ndarray) -> None:
    """Serialize a uint8 array in IDX format."""
    header = struct.pack(">HBB", 0, 0x08, array.ndim)
    header += struct.pack(f">{array.ndim}I", *array.shape)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(header + array.tobytes())


def write_split(directory: Path, split: str, count: int) -> tuple[np.ndarray, np.ndarray]:
    images = np.arange(count * 28 * 28, dtype=np.uint8).reshape(count, 28, 28)
    labels = np.arange(count, dtype=np.uint8) % 10
    prefix = "train" if split == "train" else "t10k"
    write_idx(directory / f"{prefix}-images.idx3-ubyte", images)
    write_idx(directory / f"{prefix}-labels.idx1-ubyte", labels)
    return images, labels


class ReadIdxTests(unittest.TestCase):
    def test_round_trips_a_3d_array(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "images.idx3-ubyte"
            original = np.random.default_rng(0).integers(0, 256, (7, 28, 28), dtype=np.uint8)
            write_idx(path, original)
            np.testing.assert_array_equal(read_idx(path), original)

    def test_rejects_a_foreign_magic_number(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "bad.idx"
            # 0x0D is the IDX code for float64, which we deliberately reject.
            path.write_bytes(struct.pack(">HBB", 0, 0x0D, 1) + b"\x00" * 8)
            with self.assertRaises(DatasetError):
                read_idx(path)

    def test_rejects_a_truncated_payload(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "short.idx"
            path.write_bytes(struct.pack(">HBBI", 0, 0x08, 1, 100) + b"\x01\x02")
            with self.assertRaises(DatasetError):
                read_idx(path)


class LoadSplitTests(unittest.TestCase):
    def test_loads_both_splits(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            expected_images, expected_labels = write_split(directory, "train", 5)
            write_split(directory, "test", 3)

            images, labels = load_split(directory, "train")
            np.testing.assert_array_equal(images, expected_images)
            np.testing.assert_array_equal(labels, expected_labels)
            self.assertEqual(len(load_split(directory, "test")[1]), 3)

    def test_finds_files_nested_in_self_named_directories(self):
        # Some redistributions wrap each file in a directory of the same name.
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            images = np.zeros((2, 28, 28), dtype=np.uint8)
            labels = np.zeros(2, dtype=np.uint8)
            write_idx(directory / "train-images-idx3-ubyte" / "train-images.idx3-ubyte", images)
            write_idx(directory / "train-labels-idx1-ubyte" / "train-labels.idx1-ubyte", labels)

            loaded_images, loaded_labels = load_split(directory, "train")
            self.assertEqual(loaded_images.shape, (2, 28, 28))
            self.assertEqual(loaded_labels.shape, (2,))

    def test_reports_a_missing_directory(self):
        with self.assertRaises(DatasetError):
            load_split("/nonexistent/path/to/mnist", "train")

    def test_reports_an_unknown_split(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(DatasetError):
                load_split(tmp, "validation")

    def test_reports_a_length_mismatch(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            write_idx(directory / "train-images.idx3-ubyte", np.zeros((4, 28, 28), np.uint8))
            write_idx(directory / "train-labels.idx1-ubyte", np.zeros(3, np.uint8))
            with self.assertRaises(DatasetError):
                load_split(directory, "train")


class NormalizationTests(unittest.TestCase):
    def test_maps_the_pixel_extremes_as_expected(self):
        extremes = np.array([[0, 255]], dtype=np.uint8)
        result = normalize(extremes)
        self.assertAlmostEqual(float(result[0, 0]), -MNIST_MEAN / MNIST_STD, places=5)
        self.assertAlmostEqual(float(result[0, 1]), (1 - MNIST_MEAN) / MNIST_STD, places=5)


class DatasetTests(unittest.TestCase):
    def test_yields_channel_first_tensors_and_integer_labels(self):
        images = np.random.default_rng(1).integers(0, 256, (6, 28, 28), dtype=np.uint8)
        labels = np.array([3, 1, 4, 1, 5, 9], dtype=np.uint8)
        dataset = MnistDataset(images, labels)

        self.assertEqual(len(dataset), 6)
        image, label = dataset[2]
        # The leading 1 is the grayscale channel the convolutions expect.
        self.assertEqual(tuple(image.shape), (1, 28, 28))
        self.assertEqual(image.dtype.__str__(), "torch.float32")
        self.assertEqual(int(label), 4)


if __name__ == "__main__":
    unittest.main()
