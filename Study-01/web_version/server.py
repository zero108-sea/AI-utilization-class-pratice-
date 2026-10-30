"""A local HTTP server that serves the drawing page and classifies digits.

Built on the standard library's ``http.server`` rather than a web framework:
there are two routes, and adding a framework would buy nothing while making
the project harder to reproduce.

Routes:

    GET  /           the drawing page
    GET  /health     liveness probe, reports the checkpoint's accuracy
    POST /predict    body {"image": "data:image/png;base64,..."}
                     -> {"empty": true}
                     or {"empty": false, "prediction": int,
                         "probabilities": [10 floats], "preview": data-url}
"""

from __future__ import annotations

import argparse
import base64
import json
import re
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import torch

from model import NUM_CLASSES, SmallCNN, select_device
from preprocess import prepare_png, to_png_bytes

HERE = Path(__file__).parent
WEB_DIR = HERE / "web"
DEFAULT_CHECKPOINT = HERE / "mnist_cnn.pt"

# Reject oversized bodies before reading them. A 280x280 PNG of pen strokes is
# a few kilobytes; a megabyte is already far beyond anything legitimate.
MAX_BODY_BYTES = 4 * 1024 * 1024

# Matches the "data:image/png;base64," prefix the canvas API produces.
_DATA_URL_PREFIX = re.compile(r"^data:image/\w+;base64,")

# Magnification for the preview image shown next to the canvas, so the 28x28
# field the model sees is legible on screen.
_PREVIEW_SCALE = 6


class Classifier:
    """Holds the trained network and turns PNG bytes into probabilities."""

    def __init__(self, checkpoint_path: Path, device: torch.device) -> None:
        if not checkpoint_path.is_file():
            raise FileNotFoundError(
                f"no checkpoint at {checkpoint_path}. Run 'python train.py' first."
            )

        checkpoint = torch.load(checkpoint_path, map_location="cpu")
        self.test_accuracy = float(checkpoint.get("test_accuracy", 0.0))
        self.device = device

        self.model = SmallCNN().to(device)
        self.model.load_state_dict(checkpoint["state_dict"])
        # eval() matters here: the two dropout layers must stop dropping
        # activations, or identical drawings would get different answers.
        self.model.eval()

    def predict(self, png_bytes: bytes) -> dict | None:
        """Classify one drawing. Returns None when the canvas is blank."""
        prepared = prepare_png(png_bytes)
        if prepared is None:
            return None

        # (1, 1, 28, 28): a batch of one single-channel image.
        batch = torch.from_numpy(prepared.normalized).view(1, 1, 28, 28).to(self.device)
        with torch.no_grad():
            probabilities = torch.softmax(self.model(batch), dim=1)[0].cpu()

        preview = to_png_bytes(prepared.image_u8, scale=_PREVIEW_SCALE)
        return {
            "empty": False,
            "prediction": int(probabilities.argmax()),
            "probabilities": [round(float(p), 6) for p in probabilities],
            "preview": "data:image/png;base64," + base64.b64encode(preview).decode(),
        }


@lru_cache(maxsize=1)
def _read_page() -> bytes:
    return (WEB_DIR / "index.html").read_bytes()


def make_handler(classifier: Classifier) -> type[BaseHTTPRequestHandler]:
    """Build a request handler bound to one classifier instance."""

    class Handler(BaseHTTPRequestHandler):
        # Advertise HTTP/1.1 so the browser may keep the connection alive
        # between the rapid-fire predictions a drawing session produces.
        protocol_version = "HTTP/1.1"
        server_version = "DigitRecognizer/1.0"

        def _send(self, status: int, body: bytes, content_type: str) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _send_json(self, status: int, payload: dict) -> None:
            self._send(status, json.dumps(payload).encode(), "application/json")

        def do_GET(self) -> None:  # noqa: N802 - name fixed by BaseHTTPRequestHandler
            if self.path in ("/", "/index.html"):
                self._send(200, _read_page(), "text/html; charset=utf-8")
            elif self.path == "/health":
                self._send_json(
                    200,
                    {
                        "status": "ok",
                        "device": str(classifier.device),
                        "test_accuracy": classifier.test_accuracy,
                    },
                )
            else:
                self._send_json(404, {"error": f"no such path: {self.path}"})

        def do_POST(self) -> None:  # noqa: N802 - name fixed by BaseHTTPRequestHandler
            if self.path != "/predict":
                self._send_json(404, {"error": f"no such path: {self.path}"})
                return

            try:
                png_bytes = self._read_image()
            except ValueError as error:
                self._send_json(400, {"error": str(error)})
                return

            try:
                result = classifier.predict(png_bytes)
            except Exception as error:  # a malformed image should not kill the server
                self._send_json(400, {"error": f"could not read the image: {error}"})
                return

            # A blank canvas is a normal state, not a client error: the page
            # polls after every stroke, including the one that erases.
            self._send_json(200, result or {"empty": True})

        def _read_image(self) -> bytes:
            """Extract raw PNG bytes from the request body."""
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0:
                raise ValueError("empty request body")
            if length > MAX_BODY_BYTES:
                raise ValueError(f"request body exceeds {MAX_BODY_BYTES} bytes")

            try:
                payload = json.loads(self.rfile.read(length))
            except json.JSONDecodeError as error:
                raise ValueError(f"body is not valid JSON: {error}") from error

            data_url = payload.get("image")
            if not isinstance(data_url, str):
                raise ValueError("body must contain an 'image' string")

            try:
                return base64.b64decode(_DATA_URL_PREFIX.sub("", data_url), validate=True)
            except Exception as error:
                raise ValueError(f"'image' is not valid base64: {error}") from error

        def log_message(self, fmt: str, *args) -> None:
            """Quieten the default per-request logging.

            The page fires a request after every stroke, which would otherwise
            bury the startup banner in noise. Errors still surface through the
            JSON responses.
            """

    return Handler


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", type=Path, default=DEFAULT_CHECKPOINT)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--device", default="cpu", help="'auto', 'cpu', 'mps' or 'cuda'")
    return parser.parse_args()


def main() -> None:
    args = parse_args()

    # The CPU is the right default for serving: one 28x28 image per request is
    # far too little work to repay the cost of moving it to an accelerator.
    classifier = Classifier(args.checkpoint, select_device(args.device))

    server = ThreadingHTTPServer((args.host, args.port), make_handler(classifier))
    print(f"model: {args.checkpoint}  ({classifier.test_accuracy * 100:.2f}% on MNIST test)")
    print(f"classes: {NUM_CLASSES}   device: {classifier.device}")
    print(f"\nDraw a digit at  http://{args.host}:{args.port}/   (Ctrl-C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nstopping")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
