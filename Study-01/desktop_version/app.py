"""A desktop window for reading handwritten digits.

Same network and same preprocessing as the web version; the difference is that
there is no server and no network hop. The model is loaded into this process
at startup and called directly on the UI thread, which a 28x28 convolution is
small enough to afford: a prediction costs a couple of milliseconds, far less
than the interval between two mouse-move events.

Run it with:

    python app.py

The one structural wrinkle of drawing in Tk is that a ``tkinter.Canvas`` is a
display list, not a bitmap -- there is no way to read its pixels back. So the
canvas keeps a Pillow image alongside it and draws every stroke twice, once
for the user and once for the model. That turns out to be a feature rather
than a workaround: the guide grid is drawn only on the visible canvas, so it
can never be mistaken for ink.
"""

from __future__ import annotations

import argparse
import sys
import tkinter as tk
from pathlib import Path
from tkinter import font as tkfont

import torch
from PIL import Image, ImageDraw, ImageTk

from model import NUM_CLASSES, SmallCNN, select_device
from preprocess import prepare_image

HERE = Path(__file__).parent
DEFAULT_CHECKPOINT = HERE / "mnist_cnn.pt"

# --- palette, shared with the web version so the two feel like one project ---
PAPER = "#f2ece0"
PAPER_DEEP = "#e7dfcd"
INK = "#17191c"
INK_SOFT = "#5d6068"
RULE = "#cdc4ae"
ACCENT = "#b23b17"
ACCENT_DIM = "#d9b8a8"

# Side of the drawing area, in pixels.
CANVAS_SIZE = 340

# Stroke weight as a fraction of the canvas. MNIST strokes occupy roughly an
# eighth of a digit's height, so the pen has to scale with the surface for a
# drawing to land in the same range as the training data.
STROKE_RATIO = 0.085

# Magnification of the 28x28 field shown under the readout.
PREVIEW_SCALE = 4

# Smallest gap between predictions while a stroke is still in progress, in
# milliseconds. Inference is cheap, but repainting the chart on every single
# motion event makes the bars flicker.
LIVE_INTERVAL_MS = 120


def pick_font(candidates: list[str], size: int, **options) -> tkfont.Font:
    """Return the first available family from ``candidates``.

    Tk silently substitutes a default when asked for a missing family, which
    hides typography problems. Checking the installed list instead means the
    fallback is explicit and the last entry is always something that exists.
    """
    available = set(tkfont.families())
    for family in candidates:
        if family in available:
            return tkfont.Font(family=family, size=size, **options)
    return tkfont.Font(size=size, **options)


class DrawingPad(tk.Canvas):
    """A drawing surface that mirrors every stroke into a Pillow image.

    The visible canvas carries decoration (the guide grid); the mirror carries
    only ink. ``snapshot()`` returns the mirror, which is what the model sees.
    """

    def __init__(self, parent: tk.Widget, size: int, on_stroke, on_stroke_end) -> None:
        super().__init__(
            parent,
            width=size,
            height=size,
            bg=PAPER_DEEP,
            highlightthickness=1,
            highlightbackground=RULE,
            cursor="crosshair",
        )
        self.size = size
        self.stroke_width = max(1, round(size * STROKE_RATIO))
        self._on_stroke = on_stroke
        self._on_stroke_end = on_stroke_end
        self._last: tuple[int, int] | None = None

        # White paper, because preprocessing expects dark ink on a light field
        # and inverts it. "L" is a single grayscale channel.
        self._image = Image.new("L", (size, size), 255)
        self._pen = ImageDraw.Draw(self._image)

        self._draw_grid()
        self.bind("<Button-1>", self._press)
        self.bind("<B1-Motion>", self._drag)
        self.bind("<ButtonRelease-1>", self._release)

    def _draw_grid(self) -> None:
        """Eight-by-eight guide ruling, on the visible canvas only."""
        step = self.size / 8
        for index in range(1, 8):
            offset = index * step
            self.create_line(offset, 0, offset, self.size, fill=RULE, tags="grid")
            self.create_line(0, offset, self.size, offset, fill=RULE, tags="grid")

    def _stamp(self, x0: int, y0: int, x1: int, y1: int) -> None:
        """Draw one segment into the mirror image with round caps.

        Pillow's ``line`` has no cap style, so each endpoint gets a disc of the
        same diameter. Without this, joints between segments show as notches
        and a single click leaves nothing at all.
        """
        radius = self.stroke_width / 2
        self._pen.line((x0, y0, x1, y1), fill=0, width=self.stroke_width)
        for x, y in ((x0, y0), (x1, y1)):
            self._pen.ellipse((x - radius, y - radius, x + radius, y + radius), fill=0)

    def _press(self, event: tk.Event) -> None:
        self._last = (event.x, event.y)
        # A click with no drag should still leave a dot.
        self._stamp(event.x, event.y, event.x, event.y)
        radius = self.stroke_width / 2
        self.create_oval(
            event.x - radius, event.y - radius, event.x + radius, event.y + radius,
            fill=INK, outline=INK, tags="ink",
        )
        self._on_stroke()

    def _drag(self, event: tk.Event) -> None:
        if self._last is None:
            return
        x0, y0 = self._last
        self.create_line(
            x0, y0, event.x, event.y,
            fill=INK, width=self.stroke_width,
            capstyle=tk.ROUND, joinstyle=tk.ROUND, tags="ink",
        )
        self._stamp(x0, y0, event.x, event.y)
        self._last = (event.x, event.y)
        self._on_stroke()

    def _release(self, event: tk.Event) -> None:
        self._last = None
        self._on_stroke_end()

    def clear(self) -> None:
        self.delete("ink")
        self._pen.rectangle((0, 0, self.size, self.size), fill=255)
        self._last = None

    def snapshot(self) -> Image.Image:
        """A copy of the ink-only mirror, safe to hand to preprocessing."""
        return self._image.copy()


class ProbabilityChart(tk.Canvas):
    """Ten labelled bars, one per digit, drawn on a single canvas.

    A canvas rather than ten stacked widgets: the rows need to line up to the
    pixel, and repainting means moving rectangles rather than re-laying out
    the window on every prediction.
    """

    ROW_HEIGHT = 20
    LABEL_WIDTH = 16
    VALUE_WIDTH = 52
    BAR_HEIGHT = 8

    def __init__(self, parent: tk.Widget, width: int, mono: tkfont.Font) -> None:
        super().__init__(
            parent,
            width=width,
            height=self.ROW_HEIGHT * NUM_CLASSES,
            bg=PAPER,
            highlightthickness=0,
        )
        self.width = width
        self._rows = []

        track_left = self.LABEL_WIDTH + 10
        track_right = width - self.VALUE_WIDTH
        self._track_left = track_left
        self._track_span = track_right - track_left

        for digit in range(NUM_CLASSES):
            middle = digit * self.ROW_HEIGHT + self.ROW_HEIGHT / 2
            top = middle - self.BAR_HEIGHT / 2

            label = self.create_text(
                0, middle, text=str(digit), anchor="w", font=mono, fill=INK_SOFT
            )
            self.create_rectangle(
                track_left, top, track_right, top + self.BAR_HEIGHT,
                fill="#e6ddc9", outline="",
            )
            fill = self.create_rectangle(
                track_left, top, track_left, top + self.BAR_HEIGHT,
                fill=ACCENT_DIM, outline="",
            )
            value = self.create_text(
                width, middle, text=".000", anchor="e", font=mono, fill=INK_SOFT
            )
            self._rows.append({"label": label, "fill": fill, "value": value, "top": top})

    def update_values(self, probabilities, top_index: int) -> None:
        for digit, row in enumerate(self._rows):
            probability = probabilities[digit]
            end = self._track_left + self._track_span * probability
            self.coords(
                row["fill"],
                self._track_left, row["top"],
                end, row["top"] + self.BAR_HEIGHT,
            )
            self.itemconfigure(row["value"], text=f"{probability:.3f}".lstrip("0"))

            leading = digit == top_index
            self.itemconfigure(row["fill"], fill=ACCENT if leading else ACCENT_DIM)
            for key in ("label", "value"):
                self.itemconfigure(row[key], fill=INK if leading else INK_SOFT)

    def reset(self) -> None:
        self.update_values([0.0] * NUM_CLASSES, -1)


class RecognizerApp:
    """Window assembly and the draw -> preprocess -> predict -> paint loop."""

    def __init__(self, root: tk.Tk, checkpoint_path: Path, device: torch.device) -> None:
        self.root = root
        self.device = device
        self.model, self.test_accuracy = self._load_model(checkpoint_path, device)

        self._pending_job: str | None = None
        self._has_ink = False
        self._preview_photo: ImageTk.PhotoImage | None = None

        self._build_fonts()
        self._build_layout()
        self.clear()

    # --- setup ---------------------------------------------------------------

    @staticmethod
    def _load_model(checkpoint_path: Path, device: torch.device):
        if not checkpoint_path.is_file():
            raise FileNotFoundError(
                f"no checkpoint at {checkpoint_path}. Run 'python train.py' first."
            )
        checkpoint = torch.load(checkpoint_path, map_location="cpu")
        model = SmallCNN().to(device)
        model.load_state_dict(checkpoint["state_dict"])
        # eval() matters: the two dropout layers must stop dropping activations,
        # or the same drawing would get different answers each time.
        model.eval()
        return model, float(checkpoint.get("test_accuracy", 0.0))

    def _build_fonts(self) -> None:
        self.f_title = pick_font(
            ["Hoefler Text", "Iowan Old Style", "Baskerville", "Georgia"], 26, slant="italic"
        )
        self.f_body = pick_font(
            ["Hoefler Text", "Iowan Old Style", "Baskerville", "Georgia"], 12, slant="italic"
        )
        self.f_glyph = pick_font(
            ["Hoefler Text", "Iowan Old Style", "Baskerville", "Georgia"], 84
        )
        self.f_mono = pick_font(["Menlo", "SF Mono", "Monaco", "Courier New"], 11)
        self.f_label = pick_font(["Menlo", "SF Mono", "Monaco", "Courier New"], 9)
        self.f_reading = pick_font(["Menlo", "SF Mono", "Monaco", "Courier New"], 16)

    def _rule(self, parent: tk.Widget, color: str = RULE) -> tk.Frame:
        return tk.Frame(parent, height=1, bg=color)

    def _caps(self, parent: tk.Widget, text: str, color: str = INK_SOFT) -> tk.Label:
        """A small uppercase monospace label, the project's section marker."""
        return tk.Label(
            parent, text=text.upper(), font=self.f_label, fg=color, bg=PAPER, anchor="w"
        )

    def _build_layout(self) -> None:
        root = self.root
        root.title("Handwriting, measured")
        root.configure(bg=PAPER)
        root.resizable(False, False)

        outer = tk.Frame(root, bg=PAPER, padx=28, pady=22)
        outer.pack(fill="both", expand=True)

        # --- masthead ---
        head = tk.Frame(outer, bg=PAPER)
        head.pack(fill="x")
        tk.Label(
            head, text="Handwriting, measured", font=self.f_title, fg=INK, bg=PAPER
        ).pack(side="left")
        tk.Label(
            head, text="MNIST · 10 CLASSES", font=self.f_label, fg=INK_SOFT, bg=PAPER
        ).pack(side="right", pady=(12, 0))
        self._rule(outer, INK).pack(fill="x", pady=(6, 20))

        columns = tk.Frame(outer, bg=PAPER)
        columns.pack(fill="both", expand=True)

        # --- left: the drawing plate ---
        left = tk.Frame(columns, bg=PAPER)
        left.pack(side="left", anchor="n")

        self._caps(left, "Specimen — draw here").pack(fill="x", pady=(0, 7))
        self.pad = DrawingPad(left, CANVAS_SIZE, self._on_stroke, self._on_stroke_end)
        self.pad.pack()

        tools = tk.Frame(left, bg=PAPER)
        tools.pack(fill="x", pady=(10, 0))
        tk.Button(
            tools, text="Clear  ·  C", font=self.f_label, command=self.clear,
            highlightbackground=PAPER,
        ).pack(side="left")
        self.status = tk.Label(
            tools, text="", font=self.f_label, fg=INK_SOFT, bg=PAPER
        )
        self.status.pack(side="right", pady=(4, 0))

        # --- right: the readout ---
        right = tk.Frame(columns, bg=PAPER, padx=30)
        right.pack(side="left", anchor="n", fill="both", expand=True)

        self._caps(right, "Reading").pack(fill="x", pady=(0, 7))

        verdict = tk.Frame(right, bg=PAPER)
        verdict.pack(fill="x")
        self.glyph = tk.Label(
            verdict, text="—", font=self.f_glyph, fg=RULE, bg=PAPER, width=2
        )
        self.glyph.pack(side="left")

        confidence_box = tk.Frame(verdict, bg=PAPER)
        confidence_box.pack(side="left", anchor="s", padx=(14, 0), pady=(0, 18))
        tk.Label(
            confidence_box, text="confidence", font=self.f_mono, fg=INK_SOFT, bg=PAPER
        ).pack(anchor="w")
        self.confidence = tk.Label(
            confidence_box, text="—", font=self.f_reading, fg=INK, bg=PAPER
        )
        self.confidence.pack(anchor="w")

        self._rule(right).pack(fill="x", pady=(6, 12))
        self.chart = ProbabilityChart(right, width=290, mono=self.f_mono)
        self.chart.pack(fill="x")
        self._rule(right).pack(fill="x", pady=(16, 12))

        # --- what the network sees ---
        machine = tk.Frame(right, bg=PAPER)
        machine.pack(fill="x")
        self.preview = tk.Label(
            machine, bg=INK, width=28 * PREVIEW_SCALE, height=28 * PREVIEW_SCALE
        )
        self.preview.pack(side="left")
        caption = tk.Frame(machine, bg=PAPER, padx=12)
        caption.pack(side="left", fill="both", expand=True)
        self._caps(caption, "What the network sees", INK).pack(fill="x", pady=(2, 5))
        tk.Label(
            caption,
            text=(
                "Cropped to the strokes, scaled into a\n"
                "20×20 field, then shifted until the\n"
                "centre of mass sits in the middle —\n"
                "the preparation every MNIST image had."
            ),
            font=self.f_body, fg=INK_SOFT, bg=PAPER, justify="left", anchor="w",
        ).pack(fill="x")

        # --- footer ---
        self._rule(outer, INK).pack(fill="x", pady=(22, 5))
        foot = tk.Frame(outer, bg=PAPER)
        foot.pack(fill="x")
        tk.Label(
            foot,
            text=(
                f"SMALL CNN · {self.test_accuracy * 100:.2f}% ON 10,000 HELD-OUT "
                f"DIGITS · {str(self.device).upper()}"
            ),
            font=self.f_label, fg=INK_SOFT, bg=PAPER,
        ).pack(side="left")
        tk.Label(
            foot, text="IN-PROCESS INFERENCE · NO SERVER",
            font=self.f_label, fg=INK_SOFT, bg=PAPER,
        ).pack(side="right")

        root.bind("<KeyPress-c>", lambda event: self.clear())
        root.bind("<KeyPress-C>", lambda event: self.clear())

    # --- the loop ------------------------------------------------------------

    def _on_stroke(self) -> None:
        """Called on every motion event; coalesces them into one prediction."""
        self._has_ink = True
        if self._pending_job is None:
            self._pending_job = self.root.after(LIVE_INTERVAL_MS, self._run_prediction)

    def _on_stroke_end(self) -> None:
        """Always read once more when the pen lifts, so the final answer is
        never one throttled interval out of date."""
        if self._pending_job is not None:
            self.root.after_cancel(self._pending_job)
            self._pending_job = None
        self._run_prediction()

    def _run_prediction(self) -> None:
        self._pending_job = None
        if not self._has_ink:
            return

        prepared = prepare_image(self.pad.snapshot())
        if prepared is None:
            self.status.configure(text="AWAITING INK")
            return

        # (1, 1, 28, 28): a batch of one single-channel image.
        batch = torch.from_numpy(prepared.normalized).view(1, 1, 28, 28).to(self.device)
        with torch.no_grad():
            probabilities = torch.softmax(self.model(batch), dim=1)[0].tolist()

        prediction = max(range(NUM_CLASSES), key=probabilities.__getitem__)
        self.glyph.configure(text=str(prediction), fg=ACCENT)
        self.confidence.configure(text=f"{probabilities[prediction] * 100:.1f}%")
        self.chart.update_values(probabilities, prediction)
        self._show_preview(prepared.image_u8)
        self.status.configure(text="READ")

    def _show_preview(self, image_u8) -> None:
        image = Image.fromarray(image_u8, mode="L").resize(
            (28 * PREVIEW_SCALE, 28 * PREVIEW_SCALE),
            # Nearest-neighbour on the way up keeps the 28x28 grid crisp
            # instead of smoothing it into something the network never saw.
            resample=Image.Resampling.NEAREST,
        )
        # Tk does not own a reference to the image, so the attribute is load
        # bearing: drop it and the preview is garbage collected into a blank.
        self._preview_photo = ImageTk.PhotoImage(image)
        self.preview.configure(image=self._preview_photo, width=image.width, height=image.height)

    def clear(self) -> None:
        if self._pending_job is not None:
            self.root.after_cancel(self._pending_job)
            self._pending_job = None
        self._has_ink = False
        self.pad.clear()
        self.glyph.configure(text="—", fg=RULE)
        self.confidence.configure(text="—")
        self.chart.reset()
        self.preview.configure(image="", width=28 * PREVIEW_SCALE, height=28 * PREVIEW_SCALE)
        self._preview_photo = None
        self.status.configure(text="AWAITING INK")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", type=Path, default=DEFAULT_CHECKPOINT)
    parser.add_argument(
        "--device",
        default="cpu",
        help="'auto', 'cpu', 'mps' or 'cuda'. The CPU is right for one small "
             "image at a time: moving it to an accelerator costs more than the "
             "convolution saves.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    root = tk.Tk()
    try:
        RecognizerApp(root, args.checkpoint, select_device(args.device))
    except FileNotFoundError as error:
        print(error, file=sys.stderr)
        raise SystemExit(1)
    root.mainloop()


if __name__ == "__main__":
    main()
