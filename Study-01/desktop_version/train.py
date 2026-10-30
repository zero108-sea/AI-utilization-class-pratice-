"""Train the digit classifier on MNIST and save a checkpoint.

Usage:

    python train.py --data-dir ~/Downloads/archive-3

The script reports test accuracy after every epoch and keeps the checkpoint
from the best-scoring epoch, so an unlucky final epoch cannot degrade the
model that gets served.
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

import torch
from torch import nn
from torch.utils.data import DataLoader

from data import MnistDataset, load_split
from model import SmallCNN, select_device

DEFAULT_DATA_DIR = Path("~/Downloads/archive-3")
DEFAULT_CHECKPOINT = Path(__file__).parent / "mnist_cnn.pt"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=DEFAULT_DATA_DIR,
        help="directory holding the four MNIST IDX files",
    )
    parser.add_argument("--epochs", type=int, default=5)
    parser.add_argument("--batch-size", type=int, default=128)
    parser.add_argument("--lr", type=float, default=1e-3)
    parser.add_argument(
        "--device",
        default="auto",
        help="'auto', 'cpu', 'mps' or 'cuda'",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=0,
        help="seed for weight initialization and batch shuffling",
    )
    parser.add_argument("--out", type=Path, default=DEFAULT_CHECKPOINT)
    return parser.parse_args()


def evaluate(model: nn.Module, loader: DataLoader, device: torch.device) -> float:
    """Return top-1 accuracy over the whole loader, as a fraction in [0, 1]."""
    model.eval()
    correct = 0
    total = 0
    with torch.no_grad():
        for images, labels in loader:
            images = images.to(device)
            labels = labels.to(device)
            predictions = model(images).argmax(dim=1)
            correct += int((predictions == labels).sum())
            total += labels.numel()
    return correct / total


def train_one_epoch(
    model: nn.Module,
    loader: DataLoader,
    optimizer: torch.optim.Optimizer,
    device: torch.device,
) -> float:
    """Run one pass over the training data and return the mean loss."""
    model.train()
    running_loss = 0.0
    seen = 0
    for images, labels in loader:
        images = images.to(device)
        labels = labels.to(device)

        optimizer.zero_grad(set_to_none=True)
        loss = nn.functional.cross_entropy(model(images), labels)
        loss.backward()
        optimizer.step()

        # Weight by batch size so a short trailing batch does not skew the mean.
        # detach() first: the loss still carries a graph at this point, and
        # reading it as a scalar without detaching warns about exactly that.
        running_loss += float(loss.detach()) * labels.numel()
        seen += labels.numel()
    return running_loss / seen


def main() -> None:
    args = parse_args()
    torch.manual_seed(args.seed)

    device = select_device(args.device)
    print(f"device: {device}")

    train_images, train_labels = load_split(args.data_dir, "train")
    test_images, test_labels = load_split(args.data_dir, "test")
    print(f"train: {len(train_labels)} images   test: {len(test_labels)} images")

    train_loader = DataLoader(
        MnistDataset(train_images, train_labels),
        batch_size=args.batch_size,
        shuffle=True,
    )
    test_loader = DataLoader(
        MnistDataset(test_images, test_labels),
        batch_size=512,
        shuffle=False,
    )

    model = SmallCNN().to(device)
    optimizer = torch.optim.Adam(model.parameters(), lr=args.lr)

    best_accuracy = 0.0
    for epoch in range(1, args.epochs + 1):
        started = time.monotonic()
        loss = train_one_epoch(model, train_loader, optimizer, device)
        accuracy = evaluate(model, test_loader, device)
        elapsed = time.monotonic() - started

        marker = ""
        if accuracy > best_accuracy:
            best_accuracy = accuracy
            # Move to CPU before saving so the checkpoint loads on any machine.
            torch.save(
                {"state_dict": {k: v.cpu() for k, v in model.state_dict().items()},
                 "test_accuracy": accuracy},
                args.out,
            )
            marker = "  <- saved"

        print(
            f"epoch {epoch}/{args.epochs}  "
            f"loss {loss:.4f}  test accuracy {accuracy * 100:.2f}%  "
            f"({elapsed:.1f}s){marker}"
        )

    print(f"\nbest test accuracy: {best_accuracy * 100:.2f}%")
    print(f"checkpoint written to: {args.out}")


if __name__ == "__main__":
    main()
