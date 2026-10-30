"""The digit-classification network.

Kept in its own module because training and serving must agree on the
architecture exactly: a checkpoint is only a bag of tensors, so both sides
construct ``SmallCNN`` from this one definition before loading weights.
"""

from __future__ import annotations

import torch
from torch import nn

# Number of output classes: the digits 0 through 9.
NUM_CLASSES = 10


class SmallCNN(nn.Module):
    """A compact convolutional network for 28x28 grayscale digits.

    Two convolutions build up local stroke features, a single max-pool halves
    the resolution, and two fully connected layers do the classification.
    Dropout appears twice because the network has far more parameters than
    MNIST needs and would otherwise memorize the training split.

    Spatial sizes, starting from 28x28 with no padding:

        conv1 (3x3) -> 26x26 x 32
        conv2 (3x3) -> 24x24 x 64
        maxpool (2) -> 12x12 x 64  = 9216 features
    """

    def __init__(self) -> None:
        super().__init__()
        self.conv1 = nn.Conv2d(in_channels=1, out_channels=32, kernel_size=3)
        self.conv2 = nn.Conv2d(in_channels=32, out_channels=64, kernel_size=3)
        self.pool = nn.MaxPool2d(kernel_size=2)
        self.dropout_features = nn.Dropout(0.25)
        self.fc1 = nn.Linear(64 * 12 * 12, 128)
        self.dropout_hidden = nn.Dropout(0.5)
        self.fc2 = nn.Linear(128, NUM_CLASSES)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        """Map a batch of ``(N, 1, 28, 28)`` images to ``(N, 10)`` logits.

        Logits, not probabilities: ``cross_entropy`` applies the log-softmax
        itself, and callers that want probabilities can apply softmax.
        """
        x = torch.relu(self.conv1(x))
        x = torch.relu(self.conv2(x))
        x = self.pool(x)
        x = self.dropout_features(x)
        x = torch.flatten(x, start_dim=1)
        x = torch.relu(self.fc1(x))
        x = self.dropout_hidden(x)
        return self.fc2(x)


def select_device(preference: str = "auto") -> torch.device:
    """Pick a compute device.

    ``auto`` prefers Apple's Metal backend when it is available and usable,
    then CUDA, then the CPU.
    """
    if preference != "auto":
        return torch.device(preference)
    if torch.backends.mps.is_available() and torch.backends.mps.is_built():
        return torch.device("mps")
    if torch.cuda.is_available():
        return torch.device("cuda")
    return torch.device("cpu")
