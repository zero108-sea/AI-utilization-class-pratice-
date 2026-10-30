# Handwritten Digit Recognizer — web version

Draw a digit with the mouse in a browser; a convolutional network trained on
MNIST reads it back, with the probability it assigns to each of the ten
classes and a view of the 28x28 image it actually received.

Everything runs locally. Nothing is uploaded.

The same classifier with a native window instead of a browser lives in
[`../desktop_version`](../desktop_version).

## Setup

Python 3.11 is required — PyTorch has no wheels for 3.14 yet. The virtualenv
is shared with the desktop version and lives at the project root.

```sh
cd ..
python3.11 -m venv .venv
.venv/bin/pip install -r web_version/requirements.txt
```

The MNIST dataset is read from its four raw IDX files:

```
train-images.idx3-ubyte   train-labels.idx1-ubyte
t10k-images.idx3-ubyte    t10k-labels.idx1-ubyte
```

Point `--data-dir` at the directory holding them. Files wrapped in a
directory of the same name are found too, so a typical download needs no
rearranging.

## Train

```sh
../.venv/bin/python train.py --data-dir ~/Downloads/archive-3
```

Five epochs take about two minutes on Apple silicon. The checkpoint from the
best-scoring epoch is written to `mnist_cnn.pt`.

```
device: mps
train: 60000 images   test: 10000 images
epoch 1/5  loss 0.2292  test accuracy 98.45%  (24.7s)  <- saved
epoch 2/5  loss 0.0823  test accuracy 98.57%  (19.2s)  <- saved
epoch 3/5  loss 0.0626  test accuracy 98.90%  (22.2s)  <- saved
epoch 4/5  loss 0.0515  test accuracy 99.00%  (19.8s)  <- saved
epoch 5/5  loss 0.0426  test accuracy 98.97%  (21.2s)

best test accuracy: 99.00%
```

## Run

```sh
../.venv/bin/python server.py
```

Then open <http://127.0.0.1:8000/> and draw. The page re-reads the canvas
while you draw and again when you lift the pen. Press `C` or click **Clear**
to start over.

## Tests

```sh
../.venv/bin/python -m unittest discover tests
```

## How it works

| File | Responsibility |
| --- | --- |
| `data.py` | Parses the IDX files; owns the dataset's normalization constants |
| `model.py` | `SmallCNN` — two convolutions, one pool, two dense layers |
| `preprocess.py` | Turns a canvas drawing into an MNIST-shaped 28x28 field |
| `train.py` | Training loop, per-epoch evaluation, checkpointing |
| `server.py` | Serves the page and the `/predict` endpoint |
| `web/index.html` | The drawing surface and the readout |

### Why preprocessing gets its own module

This is where accuracy is won or lost. A network at 99% on the MNIST test set
will feel closer to 70% on raw canvas screenshots — not because the network is
weak, but because the inputs are off distribution.

MNIST images were built to a specific recipe: each digit was size-normalized
to fit a 20x20 box with its aspect ratio preserved, then centered in a 28x28
field by translating its center of mass to the middle. `preprocess.py`
reproduces exactly that — invert, crop to the strokes, fit to 20x20, center by
mass — so a mouse drawing arrives looking like something the network was
trained on. The panel captioned *what the network sees* on the page shows the
result, which makes a bad drawing immediately legible as a bad drawing rather
than as a mysterious wrong answer.

The module depends only on numpy and Pillow, so the step that most deserves
testing can be tested without torch or a trained checkpoint.

### Measured behaviour

- 99.00% on the 10,000 held-out MNIST test digits.
- 119/120 correct when those same test digits are sent through the full HTTP
  path as canvas-style PNGs.
- 10/10 correct on digits drawn as mouse-like vector strokes.
