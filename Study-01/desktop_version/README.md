# Handwritten Digit Recognizer — desktop version

Draw a digit in a native window; a convolutional network trained on MNIST reads
it back, with the probability it assigns to each of the ten classes and a view
of the 28x28 image it actually received.

Same model and same preprocessing as [`../web_version`](../web_version). The
difference is what sits between the pen and the network: there is no server and
no HTTP hop here, just a function call.

## Setup

Python 3.11 is required — PyTorch has no wheels for 3.14 yet. The virtualenv is
shared with the web version and lives at the project root.

```sh
cd ..
python3.11 -m venv .venv
.venv/bin/pip install -r desktop_version/requirements.txt
```

Homebrew's Python ships without `_tkinter`, so it needs one more install:

```sh
brew install python-tk@3.11
```

That adds the module to the base interpreter; the existing virtualenv picks it
up without being rebuilt.

## Dataset

MNIST is read from its four raw IDX files:

```
train-images.idx3-ubyte   train-labels.idx1-ubyte
t10k-images.idx3-ubyte    t10k-labels.idx1-ubyte
```

Point `--data-dir` at the directory holding them. Files wrapped in a directory
of the same name are found too, so a typical download needs no rearranging.

## Train

```sh
../.venv/bin/python train.py --data-dir ~/Downloads/archive-3
```

Five epochs take about two minutes on Apple silicon. The checkpoint from the
best-scoring epoch is written to `mnist_cnn.pt`.

## Run

```sh
../.venv/bin/python app.py
```

Draw with the mouse. The reading updates while you draw and again when you
release. Press `C` or click **Clear** to start over.

## Tests

```sh
../.venv/bin/python -m unittest discover tests
```

These cover preprocessing and the dataset reader, and run without a display.
The window itself is verified by hand — see the checklist in `CLAUDE.md`.

## How it works

| File | Responsibility |
| --- | --- |
| `data.py` | Parses the IDX files; owns the dataset's normalization constants |
| `model.py` | `SmallCNN` — two convolutions, one pool, two dense layers |
| `preprocess.py` | Turns a canvas drawing into an MNIST-shaped 28x28 field |
| `train.py` | Training loop, per-epoch evaluation, checkpointing |
| `app.py` | The window: drawing pad, probability chart, prediction loop |

The first four are byte-identical to their counterparts in `../web_version`.
Change one, change both — `CLAUDE.md` has the `diff` command that checks.

### Drawing without a bitmap

A `tkinter.Canvas` is a display list, not an image: there is no way to read its
pixels back. So `DrawingPad` keeps a Pillow image beside the canvas and draws
every stroke into both — once for the user, once for the model.

That constraint turns out to be useful. The guide grid is drawn only on the
visible canvas, so it can never be mistaken for ink, which is the same
separation the web version gets by leaving its canvas transparent and putting
the grid in CSS.

### Why preprocessing gets its own module

This is where accuracy is won or lost. A network at 99% on the MNIST test set
will feel closer to 70% on raw canvas images — not because the network is weak,
but because the inputs are off distribution.

MNIST images were built to a specific recipe: each digit was size-normalized to
fit a 20x20 box with its aspect ratio preserved, then centered in a 28x28 field
by translating its center of mass to the middle. `preprocess.py` reproduces
exactly that, so a mouse drawing arrives looking like something the network was
trained on. The panel captioned *what the network sees* shows the result, which
makes a bad drawing legible as a bad drawing rather than a mysterious wrong
answer.
