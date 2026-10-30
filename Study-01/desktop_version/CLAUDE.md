# desktop_version — tkinter window, in-process inference

Rules specific to this directory. The root `CLAUDE.md` still applies; this adds
to it.

## Shape

```
data.py  model.py  preprocess.py  train.py   ← mirrored core, keep in sync
app.py                                       ← the entire front end, one file
tests/                                       ← unittest, no display or network
```

## Run

```sh
brew install python-tk@3.11                                     # once
../.venv/bin/python train.py --data-dir ~/Downloads/archive-3   # writes mnist_cnn.pt
../.venv/bin/python app.py
```

Homebrew's `python@3.11` ships without `_tkinter`. The formula above adds it to
the base install, and the shared root virtualenv inherits it — no need to
rebuild the venv.

## tkinter only

No PySide, no PyQt, no Kivy, no customtkinter. The point of this version is the
contrast with `web_version`: one front end reaches for a browser and an HTTP
server, the other reaches for nothing outside the standard library. Adding a
GUI toolkit erases the comparison.

Pillow's `ImageTk` is allowed — Pillow is already a core dependency.

## The mirror invariant

**A `tkinter.Canvas` is a display list, not a bitmap. Its pixels cannot be read
back.** So `DrawingPad` keeps a Pillow image beside the canvas and draws every
stroke into both. `snapshot()` returns the Pillow image; that is what the model
sees.

Three rules follow, and all three fail silently when broken:

1. **Every visible ink operation has a mirror operation.** Add a drawing tool
   and you add it in both places, or the user draws something the model never
   receives.
2. **Decoration goes on the canvas only, never into the mirror.** The guide grid
   is drawn with `create_line` and tagged `"grid"`; it must never reach
   `ImageDraw`. Put it in the mirror and the model reads a digit scrawled over a
   lattice.
3. **`clear()` clears both.** `delete("ink")` for the canvas — note the tag, so
   the grid survives — and a white `rectangle` over the mirror.

Pillow's `line` has no cap style, so `_stamp` draws a disc at each endpoint.
Remove that and joints between segments show as notches, and a click without a
drag leaves nothing at all.

## Tk gotchas that bite

- **`PhotoImage` references are load bearing.** Tk does not keep one. The
  `self._preview_photo` attribute is the only thing preventing the preview from
  being garbage collected into a blank square. Never make it a local.
- **`root.after` returns a job id; cancel it before scheduling another.** The
  throttle in `_on_stroke` / `_on_stroke_end` depends on exactly one pending job
  at a time.
- **Ask for fonts that exist.** Tk substitutes a default silently when a family
  is missing, which hides typography problems. `pick_font` checks
  `tkfont.families()` and falls back explicitly. Use it for every font.

## Inference runs on the UI thread, and that is correct

One 28×28 image through this network costs a couple of milliseconds — less than
the gap between two mouse-move events. Do not move it to a thread or a queue.
Tk is not thread safe, and the concurrency would buy nothing but a class of bug
that only appears while someone is drawing.

Predictions are throttled to `LIVE_INTERVAL_MS` during a stroke and run once
more unconditionally on release, so the final answer is never one interval
stale. Keep both halves.

Device defaults to CPU and should stay there. Moving a single small image to
MPS costs more than the convolution saves; `--device` exists for experiments,
not for the default path.

## Keep parity with the web version

Same palette constants, same section headings, same caption wording, same
`STROKE_RATIO`. When you change a label, a colour, or the pen weight here,
change it in `web_version/web/index.html` too — and the other way around.

## Verifying a change

Unit tests cover preprocessing and the dataset reader; they must keep running
without a display, so nothing in `tests/` may import `app`.

The window itself needs a human:

```sh
../.venv/bin/python -m unittest discover tests
../.venv/bin/python app.py
```

Draw each of 0–9 and confirm the glyph, the confidence, the bars, and the
*what the network sees* panel all update, that `Clear` and the `C` key reset
everything, and that a single click leaves a dot rather than nothing.
