# Handwritten Digit Recognizer

Draw a digit; a convolutional network trained on MNIST reads it back, together
with the probability it assigns to each of the ten classes and a view of the
28×28 image it actually received.

One classifier, two front ends:

| | |
| --- | --- |
| [`web_version/`](web_version) | A browser canvas over a local HTTP server built on `http.server`. One self-contained HTML file, no framework, no external requests. |
| [`desktop_version/`](desktop_version) | A tkinter window calling the model in-process. No server, no network hop, nothing outside the standard library. |

Both run entirely on your machine. Nothing is uploaded.

## Results

- **99.00%** on the 10,000 held-out MNIST test digits (5 epochs, ~2 minutes on
  Apple silicon).
- **119/120** correct when those test digits are replayed through the web
  version's full HTTP path as canvas-style PNGs.
- **10/10** correct on digits drawn as mouse strokes, in both versions.

## Quick start

Python 3.11 is required — PyTorch has no wheels for 3.14 yet.

```sh
python3.11 -m venv .venv
.venv/bin/pip install -r web_version/requirements.txt
```

MNIST is read from its four raw IDX files (`train-images.idx3-ubyte` and
friends); point `--data-dir` at wherever they live.

```sh
cd web_version
../.venv/bin/python train.py --data-dir ~/Downloads/archive-3   # writes mnist_cnn.pt
../.venv/bin/python server.py                                   # open 127.0.0.1:8000
```

For the desktop version, see [`desktop_version/README.md`](desktop_version/README.md).
It needs `brew install python-tk@3.11` as well, because Homebrew's Python ships
without `_tkinter`.

## The part that actually matters

`preprocess.py` is where accuracy is won or lost. A network at 99% on the MNIST
test set feels closer to 70% on raw canvas images — not because the network is
weak, but because the inputs are off distribution.

MNIST digits were size-normalized into a 20×20 box with their aspect ratio
preserved, then centered in a 28×28 field by translating their center of mass
to the middle. The preprocessing here reproduces exactly that: invert, crop to
the strokes, fit to 20×20, center by mass. Both front ends display the result
under the heading *what the network sees*, which turns a wrong answer into a
visible cause rather than a mystery.

## Layout

```
├── CLAUDE.md          common rules for both versions
├── desktop_version/   app.py + the shared core + its own CLAUDE.md
└── web_version/       server.py, web/index.html + the shared core + its own CLAUDE.md
```

`data.py`, `model.py`, `preprocess.py`, and `train.py` are byte-identical in
both directories so each version runs standalone. They are kept in sync by
hand; `CLAUDE.md` carries the rule and the `diff` command that checks it.

## Tests

```sh
cd web_version     && ../.venv/bin/python -m unittest discover tests   # 24 tests
cd desktop_version && ../.venv/bin/python -m unittest discover tests   # 24 tests
```

They cover the IDX parser and the preprocessing pipeline, and run without a
display, a network, or a trained checkpoint.
