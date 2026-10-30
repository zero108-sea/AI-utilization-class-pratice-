# Study-01 — Handwritten Digit Recognizer

Common rules for the whole project. Each version directory has its own
`CLAUDE.md` with rules that apply only inside it; those add to these, and where
they genuinely conflict the more specific file wins.

## What this project is

One MNIST digit classifier, presented through two front ends:

```
Study-01/
├── CLAUDE.md          ← you are here (common rules)
├── .venv/             ← one shared virtualenv for both versions
├── desktop_version/   ← tkinter window, in-process inference
└── web_version/       ← browser canvas, local HTTP server
```

The two versions exist to be compared. Keep them recognizably the same
program: same model, same preprocessing, same palette, same wording in the UI.
Differences should come from the medium, not from drift.

## Language

**All code, comments, docstrings, commit messages, identifiers, and UI text are
written in English.** Conversation with the user is in Korean; nothing that
lands in a file is.

## Environment

- Python **3.11** is required. PyTorch has no wheels for 3.14, which is what
  `python3` resolves to on this machine. Always invoke `../.venv/bin/python`
  (or `.venv/bin/python` from the root), never bare `python` or `python3`.
- The virtualenv lives at the project root and is shared. Install into it:
  `.venv/bin/pip install -r web_version/requirements.txt`
- `desktop_version` additionally needs `brew install python-tk@3.11`, because
  Homebrew's Python ships without `_tkinter`.

## Dataset

MNIST is read from its four raw IDX files, never downloaded:

```
train-images.idx3-ubyte   train-labels.idx1-ubyte
t10k-images.idx3-ubyte    t10k-labels.idx1-ubyte
```

Default location is `~/Downloads/archive-3`, overridable with `--data-dir`.
`data.py` also finds files nested one level deep in a directory of the same
name, so a typical download needs no rearranging. Do not add a download step
and do not add `torchvision` — the IDX parser is deliberately the only path in.

## The mirrored core

`data.py`, `model.py`, `preprocess.py`, and `train.py` are **byte-for-byte
identical** in both version directories, by design: each version is meant to be
runnable on its own.

> When you change one of these four files, change it in both directories in the
> same edit. Verify with:
>
> ```sh
> for f in data.py model.py preprocess.py train.py; do
>   diff -q "web_version/$f" "desktop_version/$f"
> done
> ```
>
> Silence means they are in sync. Anything else is a bug you introduced.

This is why those four files must stay free of front-end specifics. Nothing in
them may mention a browser, a server, Tk, or a window. If a change needs that
knowledge, it belongs in `server.py` or `app.py` instead.

## Preprocessing is load bearing

`preprocess.py` is where accuracy is actually won or lost. A network at 99% on
the MNIST test set feels closer to 70% on raw canvas images, because the inputs
are off distribution rather than because the network is weak.

MNIST digits were size-normalized into a 20×20 box with aspect ratio preserved,
then centered in a 28×28 field by translating their center of mass to the
middle. `preprocess.py` reproduces exactly that: invert, crop to the strokes,
fit to 20×20, center by mass.

Do not "simplify" this into a plain resize to 28×28. It will still run, still
return plausible digits, and quietly lose about a quarter of the accuracy.

Both front ends must show the resulting 28×28 field to the user under the
heading *what the network sees*. It turns a wrong answer into a visible cause.

## Code style

- Comments explain **why**, not what. If a line needs a comment to say what it
  does, rename something instead.
- Comment the non-obvious: why dropout must be off at inference, why the 20×20
  box exists, why a reference is retained. Skip the obvious.
- Type hints on function signatures. `from __future__ import annotations` at
  the top of every module.
- Keep modules single-purpose. When a file starts doing two things, split it.
- No new runtime dependencies without asking. The dependency budget is torch,
  numpy, and pillow; everything else comes from the standard library.

## Testing

Every version directory carries its own `tests/`, run with the standard
library, no pytest:

```sh
cd web_version && ../.venv/bin/python -m unittest discover tests
cd desktop_version && ../.venv/bin/python -m unittest discover tests
```

Tests must not require a trained checkpoint, a network, or a display. Anything
that does belongs in a manual verification step documented in that version's
`README.md`.

Before claiming something works, run it. "Should work" is not a result.

## Never commit

`.venv/`, `__pycache__/`, `*.pt` checkpoints, `*.log`. The root `.gitignore`
covers these; keep it that way. Checkpoints are reproducible in about two
minutes — `python train.py` — so there is no reason to version them.
