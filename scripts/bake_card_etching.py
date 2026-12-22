"""Pre-bake the BioCard Olruggio ink etching into a lightweight RGBA WebP.

Replaces live CSS grayscale + invert + contrast-125 + maskImage + mix-blend-screen
inside preserve-3d with a single cheap transparent image layer.
Strictly uses PIL.Image + NumPy (never cv2.imread/cv2.imwrite on Cyrillic paths).
"""

from pathlib import Path
import numpy as np
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
SRC_PATH = REPO_ROOT / "src" / "assets" / "art" / "olruggio-sitting-manga.png"
DST_PATH = REPO_ROOT / "src" / "assets" / "art" / "olruggio-etching.webp"

MAX_WIDTH = 560
TINT_RGB = np.array([224.0, 206.0, 255.0], dtype=np.float32)


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def bake() -> None:
    if not SRC_PATH.exists():
        raise FileNotFoundError(f"Missing source art: {SRC_PATH}")

    img = Image.open(SRC_PATH).convert("RGBA")
    orig_w, orig_h = img.size

    if orig_w > MAX_WIDTH:
        new_h = max(1, round(orig_h * (MAX_WIDTH / orig_w)))
        img = img.resize((MAX_WIDTH, new_h), Image.Resampling.LANCZOS)

    arr = np.asarray(img, dtype=np.float32) / 255.0
    rgb = arr[:, :, :3]
    src_alpha = arr[:, :, 3]

    # Perceived luminance -> inverted high-contrast ink mask on transparent ground.
    lum = 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]
    ink = np.clip((1.0 - lum) * 1.28 - 0.08, 0.0, 1.0) * src_alpha

    # Elliptical vignette matching BioCard's existing mask framing.
    h, w = ink.shape
    ys = (np.arange(h, dtype=np.float32) + 0.5) / h
    xs = (np.arange(w, dtype=np.float32) + 0.5) / w
    grid_y, grid_x = np.meshgrid(ys, xs, indexing="ij")
    dx = (grid_x - 0.60) / 0.66
    dy = (grid_y - 0.42) / 0.62
    r = np.sqrt(dx * dx + dy * dy)
    vignette = 1.0 - smoothstep(0.42, 0.88, r)

    out_alpha = np.clip(ink * vignette, 0.0, 1.0)

    out = np.zeros((h, w, 4), dtype=np.uint8)
    out[:, :, 0] = np.clip(np.round(TINT_RGB[0]), 0, 255).astype(np.uint8)
    out[:, :, 1] = np.clip(np.round(TINT_RGB[1]), 0, 255).astype(np.uint8)
    out[:, :, 2] = np.clip(np.round(TINT_RGB[2]), 0, 255).astype(np.uint8)
    out[:, :, 3] = np.clip(np.round(out_alpha * 255.0), 0, 255).astype(np.uint8)

    result = Image.fromarray(out, mode="RGBA")
    DST_PATH.parent.mkdir(parents=True, exist_ok=True)
    result.save(DST_PATH, format="WEBP", quality=90, method=6)

    size_kb = DST_PATH.stat().st_size / 1024.0
    print(f"Baked {DST_PATH} ({w}x{h}, {size_kb:.1f} KB, max_alpha={out[:, :, 3].max()}, min_alpha={out[:, :, 3].min()})")


if __name__ == "__main__":
    bake()
