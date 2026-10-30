# web_version — browser canvas over a local HTTP server

Rules specific to this directory. The root `CLAUDE.md` still applies; this adds
to it.

## Shape

```
data.py  model.py  preprocess.py  train.py   ← mirrored core, keep in sync
server.py                                    ← stdlib HTTP server
web/index.html                               ← the entire front end, one file
tests/                                       ← unittest, no display or network
```

## Run

```sh
../.venv/bin/python train.py --data-dir ~/Downloads/archive-3   # writes mnist_cnn.pt
../.venv/bin/python server.py                                   # serves 127.0.0.1:8000
```

## No web framework

`server.py` uses `http.server` from the standard library. There are two routes.
Do not introduce Flask, FastAPI, uvicorn, or an ASGI layer — the cost is a
dependency and a second way to run the project, and the benefit at this size is
nothing.

Keep `ThreadingHTTPServer`: drawing fires requests faster than one connection
can serialize them.

## The page is self-contained

`web/index.html` makes **no external requests**. No CDN scripts, no Google
Fonts, no remote images. Fonts are named from what macOS already has, with
fallbacks down the stack; assets are inline data URIs.

The reason is not purity. The page is the demo — it has to work on a laptop
with no network, and a font that silently fails to load takes the design with
it.

## Canvas invariants

These two are easy to break and fail silently:

1. **The canvas element is transparent and never filled.** Clear with
   `clearRect`, never `fillRect`. The paper colour and the guide grid are CSS
   backgrounds *behind* the canvas, so `toDataURL` captures ink only. Paint a
   background into the canvas and the grid becomes ink; the model then reads a
   digit drawn on top of a lattice and answers accordingly.
2. **Transparent pixels mean blank paper.** `preprocess._to_ink` composites
   onto white before inverting, which is what makes invariant 1 safe. Do not
   remove that composite step.

Stroke weight is `STROKE_RATIO` (0.085) of the canvas width, not a constant.
MNIST strokes take up roughly an eighth of a digit's height, so the pen has to
scale with the surface. Lower it and thin strokes vanish in the downsample;
raise it and adjacent strokes merge.

## API contract

```
GET  /            the page
GET  /health      {"status", "device", "test_accuracy"}
POST /predict     {"image": "data:image/png;base64,..."}
                  -> {"empty": true}
                  -> {"empty": false, "prediction": int,
                      "probabilities": [10 floats], "preview": "data:image/png;..."}
```

A blank canvas is **200 with `{"empty": true}`, not 400.** The page predicts
after every stroke including the one that erases; a blank canvas is a normal
state, not a client error. Changing this makes the UI flash errors during
ordinary use.

Only genuinely malformed input — unparseable JSON, missing `image`, bad base64,
an oversized body, an undecodable PNG — is a 400.

## Front-end conventions

- One request in flight at a time (`pending` flag). Drawing outruns the round
  trip, and queued requests only render stale answers.
- The ten probability rows are built once and reused, so the CSS width
  transition has something continuous to animate. Do not rebuild them per
  prediction.
- Resizing the canvas resets its backing store, which clears the drawing and
  the pen settings. `resizeCanvas()` reapplies both. Scaling existing ink across
  a resize would distort the thing being measured, so dropping it is correct.
- Respect `prefers-reduced-motion`; the rule is already in the stylesheet.

## Verifying a change

Unit tests cover preprocessing and the dataset reader. They do not cover the
page. After touching `web/index.html` or `server.py`, drive it for real:

```sh
../.venv/bin/python -m unittest discover tests
../.venv/bin/python server.py &
curl -s localhost:8000/health
```

then open `http://127.0.0.1:8000/`, draw a digit, and confirm the prediction,
the bars, and the *what the network sees* panel all update. Check the browser
console is clean — a 404 or a JS error there is a real defect even when the
page looks right.
