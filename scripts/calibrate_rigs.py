"""Reproducible multi-layer rig preparation, calibration, alignment & QA pipeline.

Handles both articulated characters in `mybio_site`:
  - `olruggio`: `src/assets/character-full.png` (563x889) -> 8 RGBA WebP layers + `rig.json`
  - `brushbuddies`: `src/assets/brushbuddies.png` (315x330) -> 5 RGBA WebP layers + `rig.json`

Note: NEVER uses cv2.imread / cv2.imwrite (breaks on Cyrillic Windows user path `Даня`).
All image I/O uses PIL.Image + NumPy exclusively.

Usage:
    python scripts/calibrate_rigs.py prepare
    python scripts/calibrate_rigs.py calibrate --target all
    python scripts/calibrate_rigs.py calibrate --target olruggio
    python scripts/calibrate_rigs.py calibrate --target brushbuddies
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
RIG_WORK = ROOT / "rig-work"
RIG_OUT = ROOT / "src" / "assets" / "rigs"

OLRUGGIO_SRC = ROOT / "src" / "assets" / "character-full.png"
BRUSHBUDDIES_SRC = ROOT / "src" / "assets" / "brushbuddies.png"
CURLED_SRC = ROOT / "src" / "assets" / "art" / "brushbuddy-curled.png"
FOLLOWER_SRC = ROOT / "src" / "assets" / "art" / "brushbuddy-anime.png"
CRAWLER_SRC = ROOT / "src" / "assets" / "art" / "brushbuddy-crawler.png"

SLATE_BG = (126, 134, 148)  # #7E8694 neutral mid-slate separating black ink & white cloth
OBSIDIAN_BG = (5, 3, 10)    # #05030A site background
MAGENTA_BG = (255, 0, 170)  # #FF00AA high-contrast joint-gap stress test backdrop


# ---------------------------------------------------------------------------
# Safe PIL I/O helpers (never cv2.imread / cv2.imwrite)
# ---------------------------------------------------------------------------
def load_rgba(path: Path) -> np.ndarray:
    with Image.open(path) as img:
        return np.array(img.convert("RGBA"), dtype=np.uint8)


def save_rgba(arr: np.ndarray, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr.astype(np.uint8), mode="RGBA").save(path)


def save_rgb(arr: np.ndarray, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr.astype(np.uint8), mode="RGB").save(path)


def save_webp(arr: np.ndarray, path: Path, quality: int = 92) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr.astype(np.uint8), mode="RGBA").save(
        path,
        format="WEBP",
        quality=quality,
        method=6,
        alpha_quality=100,
    )
    return path.stat().st_size


def resize_rgba(arr: np.ndarray, target_w: int, target_h: int) -> np.ndarray:
    """Premultiplied Lanczos resize to prevent dark/white fringe bleeding."""
    h, w = arr.shape[:2]
    if w == target_w and h == target_h:
        return arr.copy()
    f = arr.astype(np.float32) / 255.0
    a = f[..., 3:4]
    premul_rgb = f[..., :3] * a
    pil_rgb = Image.fromarray(np.clip(np.round(premul_rgb * 255.0), 0, 255).astype(np.uint8), mode="RGB")
    pil_a = Image.fromarray(np.clip(np.round(a[..., 0] * 255.0), 0, 255).astype(np.uint8), mode="L")
    rs_rgb = np.array(pil_rgb.resize((target_w, target_h), Image.Resampling.LANCZOS), dtype=np.float32) / 255.0
    rs_a = np.array(pil_a.resize((target_w, target_h), Image.Resampling.LANCZOS), dtype=np.float32) / 255.0
    out_rgb = np.zeros_like(rs_rgb)
    valid = rs_a > 1e-4
    out_rgb[valid] = np.clip(rs_rgb[valid] / rs_a[valid, None], 0.0, 1.0)
    out = np.dstack([out_rgb, np.clip(rs_a, 0.0, 1.0)])
    return np.clip(np.round(out * 255.0), 0, 255).astype(np.uint8)


def resize_fit_canvas(arr: np.ndarray, target_w: int, target_h: int) -> np.ndarray:
    """Resize preserving aspect ratio into target_w x target_h centered canvas."""
    h, w = arr.shape[:2]
    if w == target_w and h == target_h:
        return arr.copy()
    if abs((w / h) - (target_w / target_h)) < 0.03:
        return resize_rgba(arr, target_w, target_h)
    scale = min(target_w / w, target_h / h)
    nw = max(1, round(w * scale))
    nh = max(1, round(h * scale))
    resized = resize_rgba(arr, nw, nh)
    canvas = np.zeros((target_h, target_w, 4), dtype=np.uint8)
    ox = (target_w - nw) // 2
    oy = (target_h - nh) // 2
    canvas[oy : oy + nh, ox : ox + nw] = resized
    return canvas


def composite_on_color(rgba: np.ndarray, bg_rgb: tuple[int, int, int]) -> np.ndarray:
    a = rgba[..., 3:4].astype(np.float32) / 255.0
    fg = rgba[..., :3].astype(np.float32)
    bg = np.array(bg_rgb, dtype=np.float32)[None, None, :]
    return np.clip(np.round(fg * a + bg * (1.0 - a)), 0, 255).astype(np.uint8)


def alpha_over(dst: np.ndarray, src: np.ndarray) -> np.ndarray:
    """Porter-Duff src-over-dst for uint8 RGBA arrays."""
    sa = src[..., 3:4].astype(np.float32) / 255.0
    da = dst[..., 3:4].astype(np.float32) / 255.0
    srgb = src[..., :3].astype(np.float32)
    drgb = dst[..., :3].astype(np.float32)
    oa = sa + da * (1.0 - sa)
    orgb = np.zeros_like(drgb)
    valid = oa[..., 0] > 1e-5
    orgb[valid] = (srgb[valid] * sa[valid] + drgb[valid] * da[valid] * (1.0 - sa[valid])) / oa[valid]
    return np.clip(np.round(np.dstack([orgb, oa * 255.0])), 0, 255).astype(np.uint8)


def rotate_layer_around_pivot(
    rgba: np.ndarray,
    pivot_x_norm: float,
    pivot_y_norm: float,
    angle_deg: float,
    dx: float = 0.0,
    dy: float = 0.0,
) -> np.ndarray:
    """Rotate RGBA layer around normalized pivot (CCW positive in math, CW positive visually)."""
    h, w = rgba.shape[:2]
    cx = pivot_x_norm * w
    cy = pivot_y_norm * h
    mat = cv2.getRotationMatrix2D((cx, cy), -angle_deg, 1.0)
    mat[0, 2] += dx
    mat[1, 2] += dy
    # Premultiply before warpAffine so border edges don't bleed black/white RGB
    f = rgba.astype(np.float32) / 255.0
    premul = np.dstack([f[..., :3] * f[..., 3:4], f[..., 3:4]])
    warped = cv2.warpAffine(
        premul,
        mat,
        (w, h),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(0.0, 0.0, 0.0, 0.0),
    )
    wa = np.clip(warped[..., 3:4], 0.0, 1.0)
    wrgb = np.zeros_like(warped[..., :3])
    valid = wa[..., 0] > 1e-4
    wrgb[valid] = np.clip(warped[valid, :3] / wa[valid], 0.0, 1.0)
    return np.clip(np.round(np.dstack([wrgb, wa]) * 255.0), 0, 255).astype(np.uint8)


def shift_layer(rgba: np.ndarray, dx: float, dy: float) -> np.ndarray:
    h, w = rgba.shape[:2]
    mat = np.float32([[1.0, 0.0, dx], [0.0, 1.0, dy]])
    return cv2.warpAffine(
        rgba,
        mat,
        (w, h),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(0, 0, 0, 0),
    )


def shift_rgb(rgb: np.ndarray, dx: float, dy: float, fill: tuple[int, int, int] = SLATE_BG) -> np.ndarray:
    h, w = rgb.shape[:2]
    mat = np.float32([[1.0, 0.0, dx], [0.0, 1.0, dy]])
    return cv2.warpAffine(
        rgb,
        mat,
        (w, h),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=fill,
    )


# ---------------------------------------------------------------------------
# Phase 1: Prepare Single Master Anchors + Olruggio Head Crop
# ---------------------------------------------------------------------------
def prepare_olruggio() -> None:
    out_dir = RIG_WORK / "olruggio"
    (out_dir / "raw").mkdir(parents=True, exist_ok=True)

    orig = load_rgba(OLRUGGIO_SRC)
    oh, ow = orig.shape[:2]
    pad_w, pad_h = 600, 900
    pad_left = (pad_w - ow) // 2
    pad_top = (pad_h - oh) // 2

    padded = np.zeros((pad_h, pad_w, 4), dtype=np.uint8)
    padded[pad_top : pad_top + oh, pad_left : pad_left + ow] = orig

    master_w, master_h = 1200, 1800
    master = resize_rgba(padded, master_w, master_h)
    master_opaque = composite_on_color(master, SLATE_BG)

    save_rgba(master, out_dir / "master.png")
    save_rgb(master_opaque, out_dir / "master_opaque.png")

    # Compute crisp 1:1 head crop covering hair crown, right bangs, face, beard, and upper neck
    # Olruggio's head sits in the upper-right of the leaning pose; verify via alpha mask
    alpha_mask = master[..., 3] > 20
    ys, xs = np.where(alpha_mask & (np.arange(master_h)[:, None] < 540) & (np.arange(master_w)[None, :] > 740))
    head_x0 = int(xs.min())
    head_x1 = int(xs.max())
    head_y0 = int(ys.min())
    head_y1 = int(ys.max())
    head_cx = (head_x0 + head_x1) // 2
    head_cy = (head_y0 + head_y1) // 2
    crop_size = 560  # Covers crown, right bangs, beard, neck, and top of collar cleanly

    # Anchor crop inside master frame with generous top margin above hair crown
    cx0 = max(0, min(master_w - crop_size, head_cx - crop_size // 2))
    cy0 = max(0, min(master_h - crop_size, min(head_y0 - 30, head_cy - int(crop_size * 0.44))))

    crop_rgba = master[cy0 : cy0 + crop_size, cx0 : cx0 + crop_size]
    face_rgba_1k = resize_rgba(crop_rgba, 1024, 1024)
    face_opaque_1k = composite_on_color(face_rgba_1k, SLATE_BG)

    save_rgba(face_rgba_1k, out_dir / "face_crop_rgba.png")
    save_rgb(face_opaque_1k, out_dir / "face_crop_opaque.png")

    meta = {
        "orig_w": ow,
        "orig_h": oh,
        "pad_w": pad_w,
        "pad_h": pad_h,
        "pad_left": pad_left,
        "pad_top": pad_top,
        "master_w": master_w,
        "master_h": master_h,
        "crop_x0": int(cx0),
        "crop_y0": int(cy0),
        "crop_size": int(crop_size),
        "face_canvas": 1024,
        "head_bbox_master": [head_x0, head_y0, head_x1, head_y1],
        "slate_bg": list(SLATE_BG),
    }
    (out_dir / "crop_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    # Side-by-side preview of full master with red crop box + zoomed 1024 head crop
    prev_full = Image.fromarray(master_opaque, mode="RGB").resize((600, 900), Image.Resampling.LANCZOS)
    draw = ImageDraw.Draw(prev_full)
    rx0, ry0 = cx0 // 2, cy0 // 2
    rx1, ry1 = (cx0 + crop_size) // 2, (cy0 + crop_size) // 2
    draw.rectangle([rx0, ry0, rx1, ry1], outline=(255, 64, 96), width=4)
    prev_crop = Image.fromarray(face_opaque_1k, mode="RGB").resize((600, 600), Image.Resampling.LANCZOS)
    sheet = Image.new("RGB", (1240, 920), (14, 10, 22))
    sheet.paste(prev_full, (10, 10))
    sheet.paste(prev_crop, (630, 160))
    sheet.save(out_dir / "face_crop_preview.png")
    print(f"[prepare:olruggio] master=1200x1800, head_bbox=({head_x0},{head_y0})-({head_x1},{head_y1}), crop=({cx0},{cy0})+{crop_size}")


def prepare_brushbuddies() -> None:
    out_dir = RIG_WORK / "brushbuddies"
    (out_dir / "raw").mkdir(parents=True, exist_ok=True)

    orig = load_rgba(BRUSHBUDDIES_SRC)
    oh, ow = orig.shape[:2]
    pad_w, pad_h = 340, 340
    pad_left = (pad_w - ow) // 2
    pad_top = (pad_h - oh) // 2

    padded = np.zeros((pad_h, pad_w, 4), dtype=np.uint8)
    padded[pad_top : pad_top + oh, pad_left : pad_left + ow] = orig

    master_size = 1024
    master = resize_rgba(padded, master_size, master_size)
    master_opaque = composite_on_color(master, SLATE_BG)

    save_rgba(master, out_dir / "master.png")
    save_rgb(master_opaque, out_dir / "master_opaque.png")

    meta = {
        "orig_w": ow,
        "orig_h": oh,
        "pad_w": pad_w,
        "pad_h": pad_h,
        "pad_left": pad_left,
        "pad_top": pad_top,
        "master_w": master_size,
        "master_h": master_size,
        "slate_bg": list(SLATE_BG),
    }
    (out_dir / "crop_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"[prepare:brushbuddies] orig={ow}x{oh}, padded={pad_w}x{pad_h}, master={master_size}x{master_size}")


# ---------------------------------------------------------------------------
# Phase 3: Cleaning, fallback keying, alignment & edit-cut extraction
# ---------------------------------------------------------------------------
def detect_is_opaque_background(rgba: np.ndarray) -> bool:
    h, w = rgba.shape[:2]
    patch = max(8, min(h, w) // 40)
    corners = np.concatenate([
        rgba[:patch, :patch, 3].ravel(),
        rgba[:patch, -patch:, 3].ravel(),
        rgba[-patch:, :patch, 3].ravel(),
        rgba[-patch:, -patch:, 3].ravel(),
    ])
    return float((corners > 20).mean()) > 0.65


def fallback_border_key(rgba: np.ndarray, ref_alpha: np.ndarray | None = None) -> tuple[np.ndarray, bool]:
    """If NB3 returned an opaque background, remove it via border flood-fill."""
    if not detect_is_opaque_background(rgba):
        return rgba, False

    h, w = rgba.shape[:2]
    rgb = rgba[..., :3].astype(np.float32)

    # Sample background colors from all four outer edges (handles solid slate/white/black/checkerboard)
    border_pixels = np.concatenate([
        rgb[0:6, :, :].reshape(-1, 3),
        rgb[-6:, :, :].reshape(-1, 3),
        rgb[:, 0:6, :].reshape(-1, 3),
        rgb[:, -6:, :].reshape(-1, 3),
    ], axis=0)

    # Median color + optional checkerboard pair via k=2 clustering if variance is high
    spread = float(border_pixels.std())
    bg_colors = [np.median(border_pixels, axis=0)]
    if spread > 12.0:
        # Handle 2-tone grey/white transparency checkerboard returned as RGB
        luma = border_pixels.mean(axis=1)
        med = float(np.median(luma))
        lo = border_pixels[luma <= med]
        hi = border_pixels[luma > med]
        if len(lo) > 20 and len(hi) > 20:
            bg_colors = [np.median(lo, axis=0), np.median(hi, axis=0)]

    # Compute min distance from each pixel to detected bg color(s)
    dists = np.stack([np.linalg.norm(rgb - c[None, None, :], axis=2) for c in bg_colors], axis=0)
    min_dist = dists.min(axis=0)
    # Keep saturation check against slate #7E8694 so neutral white clothing or pure black ink stays distinct
    is_bg_candidate = (min_dist < 28.0).astype(np.uint8)

    # Allow 4-connected flood fill strictly from padded outer border
    padded = np.pad(is_bg_candidate, 1, mode="constant", constant_values=1)
    _, labels = cv2.connectedComponents(padded, connectivity=4)
    bg_mask = labels[1:-1, 1:-1] == labels[0, 0]

    # Build soft alpha fringe along detected background border
    dist_inside = cv2.distanceTransform((~bg_mask).astype(np.uint8), cv2.DIST_L2, 5)
    alpha = np.where(bg_mask, 0.0, 1.0).astype(np.float32)
    rim = (~bg_mask) & (dist_inside <= 2.2)
    edge_ramp = np.clip((min_dist[rim] - 10.0) / 26.0, 0.0, 1.0)
    alpha[rim] = np.maximum(edge_ramp, np.clip((dist_inside[rim] - 1.1) / 1.1, 0.0, 1.0))

    # Decontaminate outer semi-transparent rim against nearest bg color
    out_rgb = rgb.copy()
    decontam = (alpha > 0.04) & (alpha < 0.98)
    if decontam.any():
        primary_bg = bg_colors[0]
        a_safe = np.maximum(alpha[decontam], 0.14)[:, None]
        out_rgb[decontam] = np.clip(
            (rgb[decontam] - (1.0 - alpha[decontam, None]) * primary_bg[None, :]) / a_safe,
            0.0,
            255.0,
        )

    out = np.dstack([
        np.clip(np.round(out_rgb), 0, 255).astype(np.uint8),
        np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8),
    ])
    return out, True


def clean_stray_alpha_and_halo(rgba: np.ndarray, remove_specks: bool = True) -> np.ndarray:
    """Zero faint stray alpha (<8), drop tiny isolated dust specks, decontaminate paper/slate rim."""
    out = rgba.copy()
    alpha = out[..., 3]
    alpha[alpha < 8] = 0

    if remove_specks:
        fg = (alpha > 10).astype(np.uint8)
        num, labels, stats, _ = cv2.connectedComponentsWithStats(fg, connectivity=8)
        if num > 2:
            areas = stats[1:, cv2.CC_STAT_AREA]
            main_area = int(areas.max())
            main_mask = labels == (int(np.argmax(areas)) + 1)
            dist_to_main = cv2.distanceTransform((~main_mask).astype(np.uint8), cv2.DIST_L2, 5)
            for lbl in range(1, num):
                area = int(stats[lbl, cv2.CC_STAT_AREA])
                # Keep genuine secondary strokes (like tassels or flyaways) near main mass
                if area < 22 and area < main_area * 0.004:
                    comp = labels == lbl
                    if float(dist_to_main[comp].min()) > 12.0:
                        alpha[comp] = 0

    # Mild decontamination on dark-ink semi-transparent border pixels to eliminate pale slate/white halo
    rgb = out[..., :3].astype(np.float32)
    a_f = alpha.astype(np.float32) / 255.0
    gray = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    local_min = cv2.erode(gray.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(np.float32)
    fringe = (a_f > 0.0) & (a_f < 0.96) & (local_min < 60.0)
    if fringe.any():
        is_slate = np.linalg.norm(rgb[fringe] - np.array(SLATE_BG, dtype=np.float32), axis=1) < 55.0
        strength = np.clip((0.96 - a_f[fringe]) / 0.65, 0.0, 1.0)
        target_ink = np.clip(local_min[fringe] + 4.0, 4.0, 28.0)[:, None]
        # Pull dark-stroke outer fringe gently toward local ink (stronger if tinted toward slate bg)
        pull = (strength * np.where(is_slate, 0.85, 0.45))[:, None]
        rgb[fringe] = rgb[fringe] * (1.0 - pull) + target_ink * pull

    out[..., :3] = np.clip(np.round(rgb), 0, 255).astype(np.uint8)
    out[..., 3] = alpha
    return out


def compute_edge_map(rgba: np.ndarray) -> np.ndarray:
    gray = cv2.cvtColor(rgba[..., :3], cv2.COLOR_RGB2GRAY).astype(np.float32)
    a = rgba[..., 3].astype(np.float32) / 255.0
    gray = gray * a + 128.0 * (1.0 - a)
    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    mag = np.sqrt(gx * gx + gy * gy) * (a > 0.25).astype(np.float32)
    return mag


def align_layer_to_ref(
    layer_rgba: np.ndarray,
    ref_rgba: np.ndarray,
    max_shift: int = 24,
) -> tuple[np.ndarray, int, int, float, float]:
    """Bounded integer translation alignment using edge correlation over visible layer bbox."""
    ys, xs = np.where(layer_rgba[..., 3] > 60)
    if len(xs) < 40:
        return layer_rgba, 0, 0, 0.0, 0.0

    h, w = ref_rgba.shape[:2]
    x0 = max(0, int(xs.min()))
    x1 = min(w, int(xs.max()) + 1)
    y0 = max(0, int(ys.min()))
    y1 = min(h, int(ys.max()) + 1)

    layer_edge = compute_edge_map(layer_rgba)
    ref_edge = compute_edge_map(ref_rgba)
    # Shrink ROI if near edges so search window stays inside ref
    pad = max_shift
    rx0 = max(pad, x0)
    ry0 = max(pad, y0)
    rx1 = min(w - pad, x1)
    ry1 = min(h - pad, y1)
    if rx1 - rx0 < 24 or ry1 - ry0 < 24:
        return layer_rgba, 0, 0, 0.0, 0.0

    tpl = layer_edge[ry0:ry1, rx0:rx1]
    if float(tpl.std()) < 1e-3:
        return layer_rgba, 0, 0, 0.0, 0.0
    search = ref_edge[ry0 - pad : ry1 + pad, rx0 - pad : rx1 + pad]
    res = cv2.matchTemplate(search, tpl, cv2.TM_CCOEFF_NORMED)
    base_corr = float(res[pad, pad])
    _, max_corr, _, max_loc = cv2.minMaxLoc(res)
    dx = int(max_loc[0] - pad)
    dy = int(max_loc[1] - pad)

    # Apply shift ONLY if correlation meaningfully improves and shift stays realistic
    if (max_corr - base_corr) > 0.025 and (dx != 0 or dy != 0) and (abs(dx) <= max_shift and abs(dy) <= max_shift):
        return shift_layer(layer_rgba, dx, dy), dx, dy, base_corr, float(max_corr)
    return layer_rgba, 0, 0, base_corr, base_corr


def align_rgb_to_ref(
    edit_rgb: np.ndarray,
    ref_rgb: np.ndarray,
    max_shift: int = 16,
) -> tuple[np.ndarray, int, int, float]:
    """Align opaque edit-cut frame to reference frame via bounded Sobel template match."""
    h, w = ref_rgb.shape[:2]
    e_gray = cv2.cvtColor(edit_rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    r_gray = cv2.cvtColor(ref_rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    pad = max_shift
    tpl = e_gray[pad : h - pad, pad : w - pad]
    res = cv2.matchTemplate(r_gray, tpl, cv2.TM_CCOEFF_NORMED)
    base_corr = float(res[pad, pad])
    _, max_corr, _, max_loc = cv2.minMaxLoc(res)
    dx = int(max_loc[0] - pad)
    dy = int(max_loc[1] - pad)
    if (max_corr - base_corr) > 0.008 and (dx != 0 or dy != 0):
        return shift_rgb(edit_rgb, dx, dy, fill=SLATE_BG), dx, dy, float(max_corr)
    return edit_rgb, 0, 0, base_corr


def extract_olruggio_eyes_closed(
    edit_rgb: np.ndarray,
    ref_opaque: np.ndarray,
    head_base_rgba: np.ndarray,
) -> tuple[np.ndarray, dict[str, Any]]:
    """Diff-cut closed eyes cleanly inside Olruggio's face interior (zero jawline drift)."""
    h, w = ref_opaque.shape[:2]
    edit_aligned, dx, dy, corr = align_rgb_to_ref(edit_rgb, ref_opaque, max_shift=18)

    diff = np.abs(edit_aligned.astype(np.float32) - ref_opaque.astype(np.float32)).max(axis=2)
    # Build interior face mask from head_base alpha eroded inward so outer hair/jawline edges are excluded
    head_mask = (head_base_rgba[..., 3] > 180).astype(np.uint8)
    erode_px = max(8, w // 42)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (erode_px * 2 + 1, erode_px * 2 + 1))
    interior = cv2.erode(head_mask, kernel) > 0

    # Restrict strictly to the eye region inside the 1024x1024 head crop.
    # Auto-detect center around the strongest difference inside the upper-mid face band.
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    search_band = interior & (yy > h * 0.24) & (yy < h * 0.70) & (xx > w * 0.16) & (xx < w * 0.88)
    masked_diff = np.where(search_band, diff, 0.0)
    strong = masked_diff > 28.0
    if not strong.any():
        # Fall back to lower threshold if ink eyelids are very delicate
        strong = masked_diff > 18.0
    if not strong.any():
        return np.zeros((h, w, 4), dtype=np.uint8), {"dx": dx, "dy": dy, "corr": corr, "eye_pixels": 0}

    # Keep only eye-scale connected components inside the band (exclude accidental hair/neck edits)
    # Measure cluster around peak diff density in blurred diff
    blur_d = cv2.GaussianBlur(masked_diff, (0, 0), sigmaX=24.0, sigmaY=16.0)
    peak_y, peak_x = np.unravel_index(int(np.argmax(blur_d)), blur_d.shape)

    # Elliptical region enclosing both eyes (generous for Olruggio's tilted 3/4 face)
    eye_ellipse = (((xx - peak_x) / (w * 0.23)) ** 2 + ((yy - peak_y) / (h * 0.145)) ** 2) <= 1.0
    eye_zone = interior & eye_ellipse

    # Include changed pixels + small halo around them so old open eye whites are fully covered
    changed = eye_zone & (diff > 20.0)
    changed_closed = cv2.morphologyEx(
        changed.astype(np.uint8),
        cv2.MORPH_CLOSE,
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (21, 17)),
    )
    changed_dilated = cv2.dilate(
        changed_closed,
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 13)),
    )
    # Keep patch inside eye_zone so no beard/nose/hairline spills in
    patch_mask = (changed_dilated > 0) & eye_zone
    soft_alpha = cv2.GaussianBlur(patch_mask.astype(np.float32), (0, 0), sigmaX=3.2, sigmaY=3.2)
    soft_alpha = np.where(eye_zone, np.clip(soft_alpha * 1.25, 0.0, 1.0), 0.0)
    soft_alpha[soft_alpha < 0.03] = 0.0

    # RGB comes directly from the aligned closed-eyes edit image (preserving skin tone + eyelid lines)
    out = np.dstack([
        edit_aligned,
        np.clip(np.round(soft_alpha * 255.0), 0, 255).astype(np.uint8),
    ])
    eye_px = int((out[..., 3] > 20).sum())
    ys, xs = np.where(out[..., 3] > 20)
    bbox = [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())] if eye_px else [0, 0, 0, 0]
    return out, {"dx": dx, "dy": dy, "corr": round(corr, 4), "eye_pixels": eye_px, "bbox_crop": bbox}


def extract_brushbuddies_eyes_blink(
    edit_rgb: np.ndarray,
    ref_opaque: np.ndarray,
    white_body: np.ndarray,
    black_body: np.ndarray,
) -> tuple[np.ndarray, dict[str, Any]]:
    """Diff-cut closed eyes for both left (white) & right (black) Brushbuddies separately."""
    h, w = ref_opaque.shape[:2]
    edit_aligned, dx, dy, corr = align_rgb_to_ref(edit_rgb, ref_opaque, max_shift=14)
    diff = np.abs(edit_aligned.astype(np.float32) - ref_opaque.astype(np.float32)).max(axis=2)

    alpha_out = np.zeros((h, w), dtype=np.float32)
    eye_boxes: dict[str, dict[str, float]] = {}
    info_clusters: dict[str, Any] = {}

    for label, body_rgba in (("white", white_body), ("black", black_body)):
        # Restrict inside each creature's own eroded body interior (never bleed to tail/edge/other creature)
        b_mask = (body_rgba[..., 3] > 180).astype(np.uint8)
        erode_px = max(6, w // 90)
        b_int = cv2.erode(
            b_mask,
            cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (erode_px * 2 + 1, erode_px * 2 + 1)),
        ) > 0
        # Find creature eye region (exclude extreme bottom paws)
        b_ys, b_xs = np.where(b_int)
        if len(b_xs) < 20:
            info_clusters[label] = {"eye_pixels": 0}
            continue
        upper_band = b_int & (np.arange(h)[:, None] < (b_ys.min() + (b_ys.max() - b_ys.min()) * 0.72))
        local_diff = np.where(upper_band, diff, 0.0)
        strong = local_diff > 28.0
        if int(strong.sum()) < 25:
            strong = local_diff > 18.0
        if int(strong.sum()) < 15:
            info_clusters[label] = {"eye_pixels": 0}
            continue

        # Locate densest cluster inside this creature's head/face
        blur = cv2.GaussianBlur(np.where(strong, local_diff, 0.0), (0, 0), sigmaX=28.0, sigmaY=20.0)
        py, px = np.unravel_index(int(np.argmax(blur)), blur.shape)
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        zone = upper_band & ((((xx - px) / (w * 0.145)) ** 2 + ((yy - py) / (h * 0.105)) ** 2) <= 1.0)
        changed = zone & (diff > 20.0)
        closed = cv2.morphologyEx(
            changed.astype(np.uint8),
            cv2.MORPH_CLOSE,
            cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (23, 19)),
        )
        dil = cv2.dilate(closed, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 15)))
        pmask = (dil > 0) & zone
        soft = cv2.GaussianBlur(pmask.astype(np.float32), (0, 0), sigmaX=2.8, sigmaY=2.8)
        soft = np.where(zone, np.clip(soft * 1.25, 0.0, 1.0), 0.0)
        soft[soft < 0.03] = 0.0
        alpha_out = np.maximum(alpha_out, soft)

        ey, ex = np.where(soft > 0.08)
        if len(ex) > 0:
            x0, x1 = max(0, int(ex.min()) - 6), min(w, int(ex.max()) + 6)
            y0, y1 = max(0, int(ey.min()) - 6), min(h, int(ey.max()) + 6)
            eye_boxes[label] = {"x0": x0, "y0": y0, "x1": x1, "y1": y1}
            info_clusters[label] = {"eye_pixels": int((soft > 0.08).sum()), "bbox_master": [x0, y0, x1, y1]}
        else:
            info_clusters[label] = {"eye_pixels": 0}

    out = np.dstack([
        edit_aligned,
        np.clip(np.round(alpha_out * 255.0), 0, 255).astype(np.uint8),
    ])
    return out, {"dx": dx, "dy": dy, "corr": round(corr, 4), "clusters": info_clusters, "eye_boxes_master": eye_boxes}


def bbox_info(rgba: np.ndarray) -> dict[str, Any]:
    ys, xs = np.where(rgba[..., 3] > 24)
    if len(xs) == 0:
        return {"x0": 0, "y0": 0, "x1": 0, "y1": 0, "cx": 0.5, "cy": 0.5, "area": 0}
    h, w = rgba.shape[:2]
    return {
        "x0": int(xs.min()),
        "y0": int(ys.min()),
        "x1": int(xs.max()),
        "y1": int(ys.max()),
        "cx": float(xs.mean() / w),
        "cy": float(ys.mean() / h),
        "area": int(len(xs)),
    }


def unpad_to_orig(arr_master: np.ndarray, meta: dict[str, Any]) -> np.ndarray:
    """Downscale padded master back to exact original sprite dimensions."""
    pad_w, pad_h = int(meta["pad_w"]), int(meta["pad_h"])
    pad_left, pad_top = int(meta["pad_left"]), int(meta["pad_top"])
    orig_w, orig_h = int(meta["orig_w"]), int(meta["orig_h"])
    down = resize_rgba(arr_master, pad_w, pad_h)
    return down[pad_top : pad_top + orig_h, pad_left : pad_left + orig_w]


def render_qa_sheets(
    target_name: str,
    orig_rgba: np.ndarray,
    layers: dict[str, np.ndarray],
    draw_order: list[str],
    blink_layer_name: str,
    rig_manifest: dict[str, Any],
    stress_rotations: dict[str, float],
    out_dir: Path,
) -> float:
    """Write qa_composite.png (4 panels + magenta stress test) and qa_breakdown.png."""
    h, w = orig_rgba.shape[:2]

    # 1. Rest-pose composite (excluding blink overlay)
    comp = np.zeros((h, w, 4), dtype=np.uint8)
    for name in draw_order:
        if name == blink_layer_name:
            continue
        comp = alpha_over(comp, layers[name])

    # 2. Difference heatmap vs original master (amplified 4x)
    orig_dark = composite_on_color(orig_rgba, OBSIDIAN_BG).astype(np.float32)
    comp_dark = composite_on_color(comp, OBSIDIAN_BG).astype(np.float32)
    fg_union = (orig_rgba[..., 3] > 16) | (comp[..., 3] > 16)
    mae = float(np.abs(orig_dark[fg_union] - comp_dark[fg_union]).mean()) if fg_union.any() else 0.0
    diff_gray = np.clip(np.abs(orig_dark - comp_dark).max(axis=2) * 4.0, 0, 255).astype(np.uint8)
    heatmap = np.dstack([
        diff_gray,
        np.clip((diff_gray.astype(np.float32) * 0.45), 0, 255).astype(np.uint8),
        np.clip((255 - diff_gray) * 0.14, 0, 255).astype(np.uint8),
    ])

    # 3. Stress-test rotated composite on BOTH #05030A and #FF00AA magenta
    bones_by_id = {b["id"]: b for b in rig_manifest["bones"]}
    stress_comp = np.zeros((h, w, 4), dtype=np.uint8)
    for name in draw_order:
        if name == blink_layer_name:
            continue
        angle = stress_rotations.get(name, 0.0)
        bone = bones_by_id.get(name)
        if bone and abs(angle) > 1e-3:
            img = rotate_layer_around_pivot(layers[name], bone["pivotX"], bone["pivotY"], angle)
        else:
            img = layers[name]
        stress_comp = alpha_over(stress_comp, img)

    # Also test full blink composite
    blink_comp = alpha_over(comp, layers[blink_layer_name]) if blink_layer_name in layers else comp

    # Build 5-panel QA sheet
    pw = 360
    ph = max(240, round(pw * (h / w)))
    panels = [
        ("ORIGINAL (#05030A)", composite_on_color(orig_rgba, OBSIDIAN_BG)),
        ("COMPOSITE (#05030A)", composite_on_color(comp, OBSIDIAN_BG)),
        (f"DIFF 4x (MAE={mae:.1f})", heatmap),
        ("BLINK CHECK", composite_on_color(blink_comp, OBSIDIAN_BG)),
        ("STRESS ±12/15° (MAGENTA)", composite_on_color(stress_comp, MAGENTA_BG)),
    ]
    sheet = Image.new("RGB", (len(panels) * (pw + 12) + 12, ph + 44), (16, 12, 24))
    draw = ImageDraw.Draw(sheet)
    for i, (title, arr) in enumerate(panels):
        x = 12 + i * (pw + 12)
        pil_p = Image.fromarray(arr, mode="RGB").resize((pw, ph), Image.Resampling.LANCZOS)
        sheet.paste(pil_p, (x, 32))
        draw.text((x + 6, 10), title, fill=(235, 224, 255))
    sheet.save(out_dir / "qa_composite.png")

    # Zoomed Open vs Blink eye inspection sheet
    if blink_layer_name in layers and (layers[blink_layer_name][..., 3] > 20).any():
        bys, bxs = np.where(layers[blink_layer_name][..., 3] > 20)
        pad_e = max(28, int(min(w, h) * 0.06))
        ex0 = max(0, int(bxs.min()) - pad_e)
        ex1 = min(w, int(bxs.max()) + pad_e)
        ey0 = max(0, int(bys.min()) - pad_e)
        ey1 = min(h, int(bys.max()) + pad_e)
        open_crop = composite_on_color(comp[ey0:ey1, ex0:ex1], OBSIDIAN_BG)
        blink_crop = composite_on_color(blink_comp[ey0:ey1, ex0:ex1], OBSIDIAN_BG)
        zw = 480
        zh = max(160, round(zw * (open_crop.shape[0] / max(open_crop.shape[1], 1))))
        zsheet = Image.new("RGB", (zw * 2 + 36, zh + 44), (16, 12, 24))
        zdraw = ImageDraw.Draw(zsheet)
        zsheet.paste(Image.fromarray(open_crop).resize((zw, zh), Image.Resampling.LANCZOS), (12, 32))
        zsheet.paste(Image.fromarray(blink_crop).resize((zw, zh), Image.Resampling.LANCZOS), (zw + 24, 32))
        zdraw.text((16, 10), f"{target_name}: OPEN EYES (zoom)", fill=(235, 224, 255))
        zdraw.text((zw + 28, 10), f"{target_name}: BLINK COMPOSITE (zoom)", fill=(235, 224, 255))
        zsheet.save(out_dir / "qa_eyes_zoom.png")

    # Layer breakdown grid with cyan pivot crosshairs
    cols = 4
    rows = (len(draw_order) + cols - 1) // cols
    bw = 260
    bh = max(200, round(bw * (h / w)))
    grid = Image.new("RGB", (cols * (bw + 12) + 12, rows * (bh + 34) + 12), (16, 12, 24))
    gdraw = ImageDraw.Draw(grid)
    for idx, name in enumerate(draw_order):
        r, c = divmod(idx, cols)
        x = 12 + c * (bw + 12)
        y = 12 + r * (bh + 34)
        vis = composite_on_color(layers[name], OBSIDIAN_BG)
        pil_b = Image.fromarray(vis, mode="RGB").resize((bw, bh), Image.Resampling.LANCZOS)
        grid.paste(pil_b, (x, y + 22))
        bone = bones_by_id.get(name)
        if bone:
            px = x + round(bone["pivotX"] * bw)
            py = y + 22 + round(bone["pivotY"] * bh)
            gdraw.line([(px - 10, py), (px + 10, py)], fill=(0, 240, 255), width=2)
            gdraw.line([(px, py - 10), (px, py + 10)], fill=(0, 240, 255), width=2)
            gdraw.ellipse([px - 4, py - 4, px + 4, py + 4], outline=(255, 220, 80), width=2)
        gdraw.text((x + 4, y + 4), f"{name} (z={bone['zIndex'] if bone else 0})", fill=(230, 222, 248))
    grid.save(out_dir / "qa_breakdown.png")
    print(f"[qa:{target_name}] recomposite_mae={mae:.2f} -> {out_dir / 'qa_composite.png'}")
    return mae


def calibrate_olruggio() -> None:
    work_dir = RIG_WORK / "olruggio"
    raw_dir = work_dir / "raw"
    bak_dir = work_dir / "calibrated_png"
    out_dir = RIG_OUT / "olruggio"
    meta = json.loads((work_dir / "crop_meta.json").read_text(encoding="utf-8"))

    master_rgba = load_rgba(work_dir / "master.png")
    face_rgba_ref = load_rgba(work_dir / "face_crop_rgba.png")
    face_opaque_ref = np.array(Image.open(work_dir / "face_crop_opaque.png").convert("RGB"), dtype=np.uint8)
    mw, mh = int(meta["master_w"]), int(meta["master_h"])
    cx0, cy0, csize = int(meta["crop_x0"]), int(meta["crop_y0"]), int(meta["crop_size"])
    orig_rgba = load_rgba(OLRUGGIO_SRC)
    ow, oh = int(meta["orig_w"]), int(meta["orig_h"])

    full_body_layers = [
        "01_back_cloak",
        "02_legs_lower_robe",
        "03_torso_collar",
        "04_arm_sleeve_left",
        "05_arm_sleeve_right",
    ]
    calibrated_master: dict[str, np.ndarray] = {}

    for name in full_body_layers:
        raw_path = raw_dir / f"{name}.png"
        if not raw_path.exists():
            raise FileNotFoundError(f"Missing raw layer: {raw_path}")
        raw = load_rgba(raw_path)
        fitted = resize_fit_canvas(raw, mw, mh)
        keyed, used_fallback = fallback_border_key(fitted, master_rgba[..., 3])
        cleaned = clean_stray_alpha_and_halo(keyed)
        aligned, dx, dy, c0, c1 = align_layer_to_ref(cleaned, master_rgba, max_shift=26)
        calibrated_master[name] = aligned
        print(f"[olruggio:{name}] raw={raw.shape[1]}x{raw.shape[0]} fallback_key={used_fallback} shift=({dx},{dy}) corr={c0:.3f}->{c1:.3f}")

    # Arm swap guard
    l_info = bbox_info(calibrated_master["04_arm_sleeve_left"])
    r_info = bbox_info(calibrated_master["05_arm_sleeve_right"])
    if l_info["cx"] > r_info["cx"]:
        print(f"WARNING [olruggio]: arm centroids look swapped (left_cx={l_info['cx']:.3f} > right_cx={r_info['cx']:.3f})!")

    # Zoomed face layers (1024x1024 -> paste into 1200x1800)
    face_calibrated_1k: dict[str, np.ndarray] = {}
    for name in ("06_head_base", "07_front_hair"):
        raw_path = raw_dir / f"{name}.png"
        if not raw_path.exists():
            raise FileNotFoundError(f"Missing raw layer: {raw_path}")
        raw = load_rgba(raw_path)
        fitted = resize_fit_canvas(raw, 1024, 1024)
        keyed, used_fallback = fallback_border_key(fitted, face_rgba_ref[..., 3])
        cleaned = clean_stray_alpha_and_halo(keyed)
        aligned, dx, dy, c0, c1 = align_layer_to_ref(cleaned, face_rgba_ref, max_shift=18)
        face_calibrated_1k[name] = aligned
        full_canvas = np.zeros((mh, mw, 4), dtype=np.uint8)
        full_canvas[cy0 : cy0 + csize, cx0 : cx0 + csize] = resize_rgba(aligned, csize, csize)
        calibrated_master[name] = full_canvas
        print(f"[olruggio:{name}] raw={raw.shape[1]}x{raw.shape[0]} fallback_key={used_fallback} shift=({dx},{dy}) corr={c0:.3f}->{c1:.3f}")

    # Edit-cut closed eyes
    eyes_raw_path = raw_dir / "08_eyes_closed_opaque.png"
    if not eyes_raw_path.exists():
        raise FileNotFoundError(f"Missing raw layer: {eyes_raw_path}")
    with Image.open(eyes_raw_path) as e_img:
        e_rgb = np.array(e_img.convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS), dtype=np.uint8)
    eyes_1k, eye_stats = extract_olruggio_eyes_closed(e_rgb, face_opaque_ref, face_calibrated_1k["06_head_base"])
    eyes_full = np.zeros((mh, mw, 4), dtype=np.uint8)
    eyes_full[cy0 : cy0 + csize, cx0 : cx0 + csize] = resize_rgba(eyes_1k, csize, csize)
    calibrated_master["08_eyes_closed"] = eyes_full
    print(f"[olruggio:08_eyes_closed] {eye_stats}")

    # Unpad to exact 563x889, save PNG backups & WebP runtime layers
    draw_order = [
        "01_back_cloak",
        "02_legs_lower_robe",
        "03_torso_collar",
        "04_arm_sleeve_left",
        "05_arm_sleeve_right",
        "06_head_base",
        "08_eyes_closed",
        "07_front_hair",
    ]
    final_layers: dict[str, np.ndarray] = {}
    total_bytes = 0
    for name in draw_order:
        unpadded = unpad_to_orig(calibrated_master[name], meta)
        final_layers[name] = unpadded
        save_rgba(unpadded, bak_dir / f"{name}.png")
        b = save_webp(unpadded, out_dir / f"{name}.webp", quality=92)
        total_bytes += b
        print(f"  -> {name}.webp: {b/1024:.1f} KB")

    # Compute normalized anatomical pivots in final 563x889 space
    def norm_xy(px: float, py: float) -> tuple[float, float]:
        return (round(max(0.0, min(1.0, px / ow)), 4), round(max(0.0, min(1.0, py / oh)), 4))

    torso_b = bbox_info(final_layers["03_torso_collar"])
    legs_b = bbox_info(final_layers["02_legs_lower_robe"])
    arm_l_b = bbox_info(final_layers["04_arm_sleeve_left"])
    arm_r_b = bbox_info(final_layers["05_arm_sleeve_right"])
    head_b = bbox_info(final_layers["06_head_base"])
    hair_b = bbox_info(final_layers["07_front_hair"])
    cloak_b = bbox_info(final_layers["01_back_cloak"])
    eyes_b = bbox_info(final_layers["08_eyes_closed"])

    # Prefer verified local anatomical pivots when present
    local_pivots_path = work_dir / "local_pivots.json"
    lp = json.loads(local_pivots_path.read_text(encoding="utf-8")) if local_pivots_path.exists() else {}
    def pick_pivot(name: str, fallback: tuple[float, float]) -> tuple[float, float]:
        if name in lp:
            return (float(lp[name][0]), float(lp[name][1]))
        return fallback

    torso_px, torso_py = pick_pivot("03_torso_collar", norm_xy(
        (torso_b["x0"] + torso_b["x1"]) * 0.52,
        torso_b["y1"] - max(18.0, (torso_b["y1"] - torso_b["y0"]) * 0.14),
    ))
    cloak_px, cloak_py = pick_pivot("01_back_cloak", norm_xy(
        cloak_b["x0"] + (cloak_b["x1"] - cloak_b["x0"]) * 0.68,
        cloak_b["y0"] + (cloak_b["y1"] - cloak_b["y0"]) * 0.18,
    ))
    legs_px, legs_py = pick_pivot("02_legs_lower_robe", norm_xy(
        legs_b["x0"] + (legs_b["x1"] - legs_b["x0"]) * 0.50,
        legs_b["y1"] - 14.0,
    ))
    arm_l_px, arm_l_py = pick_pivot("04_arm_sleeve_left", norm_xy(
        arm_l_b["x0"] + (arm_l_b["x1"] - arm_l_b["x0"]) * 0.68,
        arm_l_b["y0"] + (arm_l_b["y1"] - arm_l_b["y0"]) * 0.18,
    ))
    arm_r_px, arm_r_py = pick_pivot("05_arm_sleeve_right", norm_xy(
        arm_r_b["x0"] + (arm_r_b["x1"] - arm_r_b["x0"]) * 0.55,
        arm_r_b["y0"] + (arm_r_b["y1"] - arm_r_b["y0"]) * 0.14,
    ))
    head_px, head_py = pick_pivot("06_head_base", norm_xy(
        head_b["x0"] + (head_b["x1"] - head_b["x0"]) * 0.28,
        head_b["y1"] - max(10.0, (head_b["y1"] - head_b["y0"]) * 0.14),
    ))
    hair_px, hair_py = pick_pivot("07_front_hair", norm_xy(
        hair_b["x0"] + (hair_b["x1"] - hair_b["x0"]) * 0.45,
        hair_b["y0"] + (hair_b["y1"] - hair_b["y0"]) * 0.14,
    ))
    eyes_px, eyes_py = pick_pivot("08_eyes_closed", norm_xy(
        (eyes_b["x0"] + eyes_b["x1"]) * 0.5 if eyes_b["area"] else head_px * ow,
        (eyes_b["y0"] + eyes_b["y1"]) * 0.5 if eyes_b["area"] else head_py * oh,
    ))

    rig_manifest = {
        "id": "olruggio",
        "width": ow,
        "height": oh,
        "bones": [
            {
                "id": "02_legs_lower_robe",
                "label": "Подол и ноги",
                "parent": None,
                "zIndex": 20,
                "pivotX": legs_px,
                "pivotY": legs_py,
                "minDeg": -5,
                "maxDeg": 5,
                "parallax": 0.15,
            },
            {
                "id": "01_back_cloak",
                "label": "Задний плащ",
                "parent": "03_torso_collar",
                "zIndex": 10,
                "pivotX": cloak_px,
                "pivotY": cloak_py,
                "minDeg": -12,
                "maxDeg": 12,
                "parallax": -0.55,
            },
            {
                "id": "03_torso_collar",
                "label": "Торс и воротник",
                "parent": None,
                "zIndex": 30,
                "pivotX": torso_px,
                "pivotY": torso_py,
                "minDeg": -8,
                "maxDeg": 8,
                "parallax": 0.25,
            },
            {
                "id": "04_arm_sleeve_left",
                "label": "Левая рука и рукав",
                "parent": "03_torso_collar",
                "zIndex": 40,
                "pivotX": arm_l_px,
                "pivotY": arm_l_py,
                "minDeg": -14,
                "maxDeg": 14,
                "parallax": 0.45,
            },
            {
                "id": "05_arm_sleeve_right",
                "label": "Правый рукав и кисточки",
                "parent": "03_torso_collar",
                "zIndex": 50,
                "pivotX": arm_r_px,
                "pivotY": arm_r_py,
                "minDeg": -16,
                "maxDeg": 16,
                "parallax": 0.65,
            },
            {
                "id": "06_head_base",
                "label": "Голова и лицо",
                "parent": "03_torso_collar",
                "zIndex": 60,
                "pivotX": head_px,
                "pivotY": head_py,
                "minDeg": -10,
                "maxDeg": 10,
                "parallax": 0.85,
            },
            {
                "id": "08_eyes_closed",
                "label": "Закрытые глаза",
                "parent": "06_head_base",
                "zIndex": 65,
                "pivotX": eyes_px,
                "pivotY": eyes_py,
                "minDeg": 0,
                "maxDeg": 0,
                "parallax": 0.85,
            },
            {
                "id": "07_front_hair",
                "label": "Чёлка и передние пряди",
                "parent": "06_head_base",
                "zIndex": 70,
                "pivotX": hair_px,
                "pivotY": hair_py,
                "minDeg": -12,
                "maxDeg": 12,
                "parallax": 1.15,
            },
        ],
    }
    (out_dir / "rig.json").write_text(json.dumps(rig_manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[olruggio] total WebP size: {total_bytes/1024:.1f} KB")

    render_qa_sheets(
        "olruggio",
        orig_rgba,
        final_layers,
        draw_order,
        "08_eyes_closed",
        rig_manifest,
        stress_rotations={
            "01_back_cloak": 12.0,
            "04_arm_sleeve_left": -12.0,
            "05_arm_sleeve_right": 12.0,
            "06_head_base": -9.0,
            "07_front_hair": -12.0,
        },
        out_dir=work_dir,
    )


def calibrate_brushbuddies() -> None:
    work_dir = RIG_WORK / "brushbuddies"
    raw_dir = work_dir / "raw"
    bak_dir = work_dir / "calibrated_png"
    out_dir = RIG_OUT / "brushbuddies"
    meta = json.loads((work_dir / "crop_meta.json").read_text(encoding="utf-8"))

    master_rgba = load_rgba(work_dir / "master.png")
    master_opaque = np.array(Image.open(work_dir / "master_opaque.png").convert("RGB"), dtype=np.uint8)
    mw, mh = int(meta["master_w"]), int(meta["master_h"])
    pad_w, pad_h = int(meta["pad_w"]), int(meta["pad_h"])
    pad_left, pad_top = int(meta["pad_left"]), int(meta["pad_top"])
    orig_rgba = load_rgba(BRUSHBUDDIES_SRC)
    ow, oh = int(meta["orig_w"]), int(meta["orig_h"])

    part_names = ["01_white_tail", "02_black_tail", "03_white_body", "04_black_body"]
    calibrated_master: dict[str, np.ndarray] = {}

    for name in part_names:
        raw_path = raw_dir / f"{name}.png"
        if not raw_path.exists():
            raise FileNotFoundError(f"Missing raw layer: {raw_path}")
        raw = load_rgba(raw_path)
        fitted = resize_fit_canvas(raw, mw, mh)
        keyed, used_fallback = fallback_border_key(fitted, master_rgba[..., 3])
        cleaned = clean_stray_alpha_and_halo(keyed)
        aligned, dx, dy, c0, c1 = align_layer_to_ref(cleaned, master_rgba, max_shift=22)
        calibrated_master[name] = aligned
        print(f"[brushbuddies:{name}] raw={raw.shape[1]}x{raw.shape[0]} fallback_key={used_fallback} shift=({dx},{dy}) corr={c0:.3f}->{c1:.3f}")

    # Edit-cut blink layer with independent left (white) & right (black) eye boxes
    eyes_raw_path = raw_dir / "05_eyes_blink_opaque.png"
    if not eyes_raw_path.exists():
        raise FileNotFoundError(f"Missing raw layer: {eyes_raw_path}")
    with Image.open(eyes_raw_path) as e_img:
        e_rgb = np.array(e_img.convert("RGB").resize((mw, mh), Image.Resampling.LANCZOS), dtype=np.uint8)
    eyes_master, eye_stats = extract_brushbuddies_eyes_blink(
        e_rgb,
        master_opaque,
        calibrated_master["03_white_body"],
        calibrated_master["04_black_body"],
    )
    calibrated_master["05_eyes_blink"] = eyes_master
    print(f"[brushbuddies:05_eyes_blink] {eye_stats}")

    # Convert eye boxes from master 1024x1024 to normalized original 315x330 coordinates
    def master_box_to_orig_norm(box: dict[str, int] | None) -> dict[str, float] | None:
        if not box:
            return None
        sx = pad_w / mw
        sy = pad_h / mh
        x0 = (box["x0"] * sx - pad_left) / ow
        y0 = (box["y0"] * sy - pad_top) / oh
        x1 = (box["x1"] * sx - pad_left) / ow
        y1 = (box["y1"] * sy - pad_top) / oh
        return {
            "x": round(max(0.0, min(1.0, x0)), 4),
            "y": round(max(0.0, min(1.0, y0)), 4),
            "w": round(max(0.01, min(1.0, x1 - x0)), 4),
            "h": round(max(0.01, min(1.0, y1 - y0)), 4),
        }

    # Export independent split eye patches (`05a_white_eyes_blink.webp` & `05b_black_eyes_blink.webp`)
    # so Brushbuddies bodies sway & blink 100% independently while keeping 05_eyes_blink.webp for QA
    eye_boxes_raw = eye_stats.get("eye_boxes_master", {})
    white_eye_box = master_box_to_orig_norm(eye_boxes_raw.get("white"))
    black_eye_box = master_box_to_orig_norm(eye_boxes_raw.get("black"))

    draw_order = [
        "01_white_tail",
        "02_black_tail",
        "03_white_body",
        "04_black_body",
        "05_eyes_blink",
    ]
    final_layers: dict[str, np.ndarray] = {}
    total_bytes = 0
    for name in draw_order:
        unpadded = unpad_to_orig(calibrated_master[name], meta)
        final_layers[name] = unpadded
        save_rgba(unpadded, bak_dir / f"{name}.png")
        b = save_webp(unpadded, out_dir / f"{name}.webp", quality=92)
        total_bytes += b
        print(f"  -> {name}.webp: {b/1024:.1f} KB")

    # Also save cropped eye-blink layers masked strictly to white/black body zones
    for key, fname, box in (
        ("white", "05a_white_eyes_blink", white_eye_box),
        ("black", "05b_black_eyes_blink", black_eye_box),
    ):
        split_arr = np.zeros_like(final_layers["05_eyes_blink"])
        if box:
            x0 = max(0, int(round(box["x"] * ow)))
            y0 = max(0, int(round(box["y"] * oh)))
            x1 = min(ow, int(round((box["x"] + box["w"]) * ow)))
            y1 = min(oh, int(round((box["y"] + box["h"]) * oh)))
            split_arr[y0:y1, x0:x1] = final_layers["05_eyes_blink"][y0:y1, x0:x1]
        save_rgba(split_arr, bak_dir / f"{fname}.png")
        b = save_webp(split_arr, out_dir / f"{fname}.webp", quality=92)
        print(f"  -> {fname}.webp: {b/1024:.1f} KB")

    wb = bbox_info(final_layers["03_white_body"])
    bb = bbox_info(final_layers["04_black_body"])
    wt = bbox_info(final_layers["01_white_tail"])
    bt = bbox_info(final_layers["02_black_tail"])

    def norm_xy(px: float, py: float) -> tuple[float, float]:
        return (round(max(0.0, min(1.0, px / ow)), 4), round(max(0.0, min(1.0, py / oh)), 4))

    # Tail pivots attach at the edge closest to their respective body centroid
    wt_anchor_x = wt["x1"] - max(4.0, (wt["x1"] - wt["x0"]) * 0.14) if wt["cx"] < wb["cx"] else wt["x0"] + max(4.0, (wt["x1"] - wt["x0"]) * 0.14)
    wt_anchor_y = wt["y1"] - max(6.0, (wt["y1"] - wt["y0"]) * 0.25)
    bt_anchor_x = bt["x0"] + max(4.0, (bt["x1"] - bt["x0"]) * 0.14) if bt["cx"] > bb["cx"] else bt["x1"] - max(4.0, (bt["x1"] - bt["x0"]) * 0.14)
    bt_anchor_y = bt["y1"] - max(6.0, (bt["y1"] - bt["y0"]) * 0.25)

    local_pivots_path = work_dir / "local_pivots.json"
    lp = json.loads(local_pivots_path.read_text(encoding="utf-8")) if local_pivots_path.exists() else {}
    def pick_bpivot(name: str, fallback: tuple[float, float]) -> tuple[float, float]:
        if name in lp:
            return (float(lp[name][0]), float(lp[name][1]))
        return fallback

    w_px, w_py = pick_bpivot("03_white_body", norm_xy((wb["x0"] + wb["x1"]) * 0.5, wb["y1"] - 8.0))
    b_px, b_py = pick_bpivot("04_black_body", norm_xy((bb["x0"] + bb["x1"]) * 0.5, bb["y1"] - 8.0))
    wt_px, wt_py = pick_bpivot("01_white_tail", norm_xy(wt_anchor_x, wt_anchor_y))
    bt_px, bt_py = pick_bpivot("02_black_tail", norm_xy(bt_anchor_x, bt_anchor_y))

    rig_manifest: dict[str, Any] = {
        "id": "brushbuddies",
        "width": ow,
        "height": oh,
        "eyeBoxes": {
            "white": white_eye_box,
            "black": black_eye_box,
        },
        "bones": [
            {
                "id": "01_white_tail",
                "label": "Белый хвост",
                "parent": "03_white_body",
                "zIndex": 10,
                "pivotX": wt_px,
                "pivotY": wt_py,
                "minDeg": -22,
                "maxDeg": 22,
                "parallax": -0.35,
            },
            {
                "id": "02_black_tail",
                "label": "Чёрный хвост",
                "parent": "04_black_body",
                "zIndex": 12,
                "pivotX": bt_px,
                "pivotY": bt_py,
                "minDeg": -22,
                "maxDeg": 22,
                "parallax": -0.35,
            },
            {
                "id": "03_white_body",
                "label": "Белый кисточник",
                "parent": None,
                "zIndex": 20,
                "pivotX": w_px,
                "pivotY": w_py,
                "minDeg": -10,
                "maxDeg": 10,
                "parallax": 0.65,
            },
            {
                "id": "04_black_body",
                "label": "Чёрный кисточник",
                "parent": None,
                "zIndex": 25,
                "pivotX": b_px,
                "pivotY": b_py,
                "minDeg": -10,
                "maxDeg": 10,
                "parallax": 0.85,
            },
            {
                "id": "05_eyes_blink",
                "label": "Закрытые глазки",
                "parent": None,
                "zIndex": 30,
                "pivotX": 0.5,
                "pivotY": 0.45,
                "minDeg": 0,
                "maxDeg": 0,
                "parallax": 0.75,
            },
        ],
    }
    (out_dir / "rig.json").write_text(json.dumps(rig_manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[brushbuddies] total WebP size: {total_bytes/1024:.1f} KB")

    render_qa_sheets(
        "brushbuddies",
        orig_rgba,
        final_layers,
        draw_order,
        "05_eyes_blink",
        rig_manifest,
        stress_rotations={
            "01_white_tail": -18.0,
            "02_black_tail": 18.0,
            "03_white_body": -6.0,
            "04_black_body": 6.0,
        },
        out_dir=work_dir,
    )


def prepare_single_native(src_path: Path, work_dir: Path, opaque_bg: tuple[int, int, int]) -> None:
    """Save native-resolution RGBA master + opaque RGB copy for diff-cut eye patches."""
    work_dir.mkdir(parents=True, exist_ok=True)
    orig = load_rgba(src_path)
    save_rgba(orig, work_dir / "master.png")
    save_rgb(composite_on_color(orig, opaque_bg), work_dir / "master_opaque.png")
    h, w = orig.shape[:2]
    meta = {
        "orig_w": w,
        "orig_h": h,
        "master_w": w,
        "master_h": h,
        "pad_left": 0,
        "pad_top": 0,
        "pad_w": w,
        "pad_h": h,
    }
    (work_dir / "crop_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"[prepare:{work_dir.name}] native {w}x{h} master saved")


def extract_single_eye_patch(
    edit_rgb: np.ndarray,
    ref_opaque: np.ndarray,
    parent_rgba: np.ndarray,
    search_bounds: tuple[int, int, int, int],
    diff_thresh: float = 18.0,
) -> tuple[np.ndarray, dict[str, int] | None]:
    """Extract a clean feathered RGBA eye overlay strictly inside `search_bounds` & `parent_rgba`."""
    h, w = ref_opaque.shape[:2]
    x0, y0, x1, y1 = search_bounds
    diff = np.abs(edit_rgb.astype(np.float32) - ref_opaque.astype(np.float32)).max(axis=2)
    zone = np.zeros((h, w), dtype=bool)
    zone[y0:y1, x0:x1] = True
    zone &= (parent_rgba[..., 3] > 180)
    changed = zone & (diff > diff_thresh)
    if int(changed.sum()) < 20:
        changed = zone & (diff > 10.0)
    closed = cv2.morphologyEx(
        changed.astype(np.uint8),
        cv2.MORPH_CLOSE,
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)),
    )
    dil = cv2.dilate(closed, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    pmask = (dil > 0) & zone
    soft = cv2.GaussianBlur(pmask.astype(np.float32), (0, 0), sigmaX=1.6, sigmaY=1.6)
    soft = np.where(zone, np.clip(soft * 1.25, 0.0, 1.0), 0.0)
    soft[soft < 0.03] = 0.0
    out = np.dstack([
        edit_rgb,
        np.clip(np.round(soft * 255.0), 0, 255).astype(np.uint8),
    ])
    ys, xs = np.where(soft > 0.08)
    box = None
    if len(xs) > 0:
        box = {
            "x0": max(0, int(xs.min()) - 4),
            "y0": max(0, int(ys.min()) - 4),
            "x1": min(w, int(xs.max()) + 4),
            "y1": min(h, int(ys.max()) + 4),
        }
    return out, box


def calibrate_curled() -> None:
    work_dir = RIG_WORK / "brushbuddy-curled"
    raw_dir = work_dir / "raw"
    out_dir = RIG_OUT / "brushbuddy-curled"
    out_dir.mkdir(parents=True, exist_ok=True)
    orig_rgba = load_rgba(CURLED_SRC)
    master_opaque = np.array(Image.open(work_dir / "master_opaque.png").convert("RGB"), dtype=np.uint8)
    oh, ow = orig_rgba.shape[:2]

    final_layers: dict[str, np.ndarray] = {}
    total_bytes = 0
    for name in ("01_tail", "02_body", "03_head"):
        raw = load_rgba(raw_dir / f"{name}.png")
        cleaned = clean_stray_alpha_and_halo(raw)
        final_layers[name] = cleaned
        b = save_webp(cleaned, out_dir / f"{name}.webp", quality=92)
        total_bytes += b
        print(f"  -> curled/{name}.webp: {b/1024:.1f} KB")

    with Image.open(raw_dir / "04_eyes_awake_opaque.png") as e_img:
        e_rgb = np.array(e_img.convert("RGB"), dtype=np.uint8)
    eyes_rgba, eye_box_px = extract_single_eye_patch(
        e_rgb,
        master_opaque,
        final_layers["03_head"],
        (64, 192, 168, 280),
        diff_thresh=20.0,
    )
    final_layers["04_eyes_awake"] = eyes_rgba
    b_eye = save_webp(eyes_rgba, out_dir / "04_eyes_awake.webp", quality=92)
    total_bytes += b_eye
    print(f"  -> curled/04_eyes_awake.webp: {b_eye/1024:.1f} KB (box={eye_box_px})")

    lp = json.loads((work_dir / "local_pivots.json").read_text(encoding="utf-8"))
    primary_box = None
    if eye_box_px:
        primary_box = {
            "x": round(eye_box_px["x0"] / ow, 4),
            "y": round(eye_box_px["y0"] / oh, 4),
            "w": round((eye_box_px["x1"] - eye_box_px["x0"]) / ow, 4),
            "h": round((eye_box_px["y1"] - eye_box_px["y0"]) / oh, 4),
        }

    rig_manifest: dict[str, Any] = {
        "id": "brushbuddy-curled",
        "width": ow,
        "height": oh,
        "eyeBoxes": {"primary": primary_box},
        "bones": [
            {
                "id": "01_tail",
                "label": "Хвост-кисточка",
                "parent": "02_body",
                "zIndex": 10,
                "pivotX": float(lp["01_tail"][0]),
                "pivotY": float(lp["01_tail"][1]),
                "minDeg": -16,
                "maxDeg": 16,
                "parallax": -0.3,
            },
            {
                "id": "02_body",
                "label": "Тело",
                "parent": None,
                "zIndex": 20,
                "pivotX": float(lp["02_body"][0]),
                "pivotY": float(lp["02_body"][1]),
                "minDeg": -8,
                "maxDeg": 8,
                "parallax": 0.4,
            },
            {
                "id": "03_head",
                "label": "Голова",
                "parent": "02_body",
                "zIndex": 30,
                "pivotX": float(lp["03_head"][0]),
                "pivotY": float(lp["03_head"][1]),
                "minDeg": -10,
                "maxDeg": 10,
                "parallax": 0.8,
            },
        ],
    }
    (out_dir / "rig.json").write_text(json.dumps(rig_manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    (out_dir / "index.ts").write_text(
        'import tailLayer from "./01_tail.webp";\n'
        'import bodyLayer from "./02_body.webp";\n'
        'import headLayer from "./03_head.webp";\n'
        'import eyesAwakeLayer from "./04_eyes_awake.webp";\n'
        'import manifestJson from "./rig.json";\n'
        'import type { RigManifest } from "../../../lib/rigEngine";\n\n'
        'export const curledBrushbuddyRigManifest = manifestJson as RigManifest;\n\n'
        'export const curledBrushbuddyRigLayers: Record<string, string> = {\n'
        '  "01_tail": tailLayer,\n'
        '  "02_body": bodyLayer,\n'
        '  "03_head": headLayer,\n'
        '  "04_eyes_awake": eyesAwakeLayer,\n'
        '};\n',
        encoding="utf-8",
    )
    print(f"[brushbuddy-curled] total WebP size: {total_bytes/1024:.1f} KB")

    render_qa_sheets(
        "brushbuddy-curled",
        orig_rgba,
        final_layers,
        ["01_tail", "02_body", "03_head", "04_eyes_awake"],
        "04_eyes_awake",
        rig_manifest,
        stress_rotations={"01_tail": 14.0, "03_head": -8.0, "02_body": 4.0},
        out_dir=work_dir,
    )


def calibrate_follower() -> None:
    work_dir = RIG_WORK / "brushbuddy-follower"
    raw_dir = work_dir / "raw"
    out_dir = RIG_OUT / "brushbuddy-follower"
    out_dir.mkdir(parents=True, exist_ok=True)
    orig_rgba = load_rgba(FOLLOWER_SRC)
    master_opaque = np.array(Image.open(work_dir / "master_opaque.png").convert("RGB"), dtype=np.uint8)
    oh, ow = orig_rgba.shape[:2]

    final_layers: dict[str, np.ndarray] = {}
    total_bytes = 0
    for name in ("01_body", "02_tail"):
        raw = load_rgba(raw_dir / f"{name}.png")
        cleaned = clean_stray_alpha_and_halo(raw)
        final_layers[name] = cleaned
        b = save_webp(cleaned, out_dir / f"{name}.webp", quality=92)
        total_bytes += b
        print(f"  -> follower/{name}.webp: {b/1024:.1f} KB")

    with Image.open(raw_dir / "03_eyes_blink_opaque.png") as e_img:
        e_rgb = np.array(e_img.convert("RGB"), dtype=np.uint8)
    eyes_rgba, eye_box_px = extract_single_eye_patch(
        e_rgb,
        master_opaque,
        final_layers["01_body"],
        (332, 84, 514, 166),
        diff_thresh=10.0,
    )
    final_layers["03_eyes_blink"] = eyes_rgba
    b_eye = save_webp(eyes_rgba, out_dir / "03_eyes_blink.webp", quality=92)
    total_bytes += b_eye
    print(f"  -> follower/03_eyes_blink.webp: {b_eye/1024:.1f} KB (box={eye_box_px})")

    lp = json.loads((work_dir / "local_pivots.json").read_text(encoding="utf-8"))
    primary_box = None
    if eye_box_px:
        primary_box = {
            "x": round(eye_box_px["x0"] / ow, 4),
            "y": round(eye_box_px["y0"] / oh, 4),
            "w": round((eye_box_px["x1"] - eye_box_px["x0"]) / ow, 4),
            "h": round((eye_box_px["y1"] - eye_box_px["y0"]) / oh, 4),
        }

    rig_manifest: dict[str, Any] = {
        "id": "brushbuddy-follower",
        "width": ow,
        "height": oh,
        "eyeBoxes": {"primary": primary_box},
        "bones": [
            {
                "id": "01_body",
                "label": "Голова и тело",
                "parent": None,
                "zIndex": 10,
                "pivotX": float(lp["01_body"][0]),
                "pivotY": float(lp["01_body"][1]),
                "minDeg": -10,
                "maxDeg": 10,
                "parallax": 0.6,
            },
            {
                "id": "02_tail",
                "label": "Хвост-кисточка",
                "parent": "01_body",
                "zIndex": 20,
                "pivotX": float(lp["02_tail"][0]),
                "pivotY": float(lp["02_tail"][1]),
                "minDeg": -18,
                "maxDeg": 18,
                "parallax": -0.35,
            },
        ],
    }
    (out_dir / "rig.json").write_text(json.dumps(rig_manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    (out_dir / "index.ts").write_text(
        'import bodyLayer from "./01_body.webp";\n'
        'import tailLayer from "./02_tail.webp";\n'
        'import eyesBlinkLayer from "./03_eyes_blink.webp";\n'
        'import manifestJson from "./rig.json";\n'
        'import type { RigManifest } from "../../../lib/rigEngine";\n\n'
        'export const followerBrushbuddyRigManifest = manifestJson as RigManifest;\n\n'
        'export const followerBrushbuddyRigLayers: Record<string, string> = {\n'
        '  "01_body": bodyLayer,\n'
        '  "02_tail": tailLayer,\n'
        '  "03_eyes_blink": eyesBlinkLayer,\n'
        '};\n',
        encoding="utf-8",
    )
    print(f"[brushbuddy-follower] total WebP size: {total_bytes/1024:.1f} KB")

    render_qa_sheets(
        "brushbuddy-follower",
        orig_rgba,
        final_layers,
        ["01_body", "02_tail", "03_eyes_blink"],
        "03_eyes_blink",
        rig_manifest,
        stress_rotations={"02_tail": -14.0, "01_body": 6.0},
        out_dir=work_dir,
    )


def calibrate_crawler() -> None:
    work_dir = RIG_WORK / "brushbuddy-crawler"
    raw_dir = work_dir / "raw"
    out_dir = RIG_OUT / "brushbuddy-crawler"
    out_dir.mkdir(parents=True, exist_ok=True)
    orig_rgba = load_rgba(CRAWLER_SRC)
    master_opaque = np.array(Image.open(work_dir / "master_opaque.png").convert("RGB"), dtype=np.uint8)
    oh, ow = orig_rgba.shape[:2]

    final_layers: dict[str, np.ndarray] = {}
    total_bytes = 0
    for name in ("01_tail", "04_paws_a", "05_paws_b", "02_body_back", "03_body_front_head"):
        raw = load_rgba(raw_dir / f"{name}.png")
        cleaned = clean_stray_alpha_and_halo(raw)
        final_layers[name] = cleaned
        b = save_webp(cleaned, out_dir / f"{name}.webp", quality=92)
        total_bytes += b
        print(f"  -> crawler/{name}.webp: {b/1024:.1f} KB")

    with Image.open(raw_dir / "06_eyes_blink_opaque.png") as e_img:
        e_rgb = np.array(e_img.convert("RGB"), dtype=np.uint8)
    eyes_rgba, eye_box_px = extract_single_eye_patch(
        e_rgb,
        master_opaque,
        final_layers["03_body_front_head"],
        (598, 224, 686, 268),
        diff_thresh=14.0,
    )
    final_layers["06_eyes_blink"] = eyes_rgba
    b_eye = save_webp(eyes_rgba, out_dir / "06_eyes_blink.webp", quality=92)
    total_bytes += b_eye
    print(f"  -> crawler/06_eyes_blink.webp: {b_eye/1024:.1f} KB (box={eye_box_px})")

    lp = json.loads((work_dir / "local_pivots.json").read_text(encoding="utf-8"))
    primary_box = None
    if eye_box_px:
        primary_box = {
            "x": round(eye_box_px["x0"] / ow, 4),
            "y": round(eye_box_px["y0"] / oh, 4),
            "w": round((eye_box_px["x1"] - eye_box_px["x0"]) / ow, 4),
            "h": round((eye_box_px["y1"] - eye_box_px["y0"]) / oh, 4),
        }

    rig_manifest: dict[str, Any] = {
        "id": "brushbuddy-crawler",
        "width": ow,
        "height": oh,
        "eyeBoxes": {"primary": primary_box},
        "bones": [
            {
                "id": "01_tail",
                "label": "Хвост-кисточка",
                "parent": "02_body_back",
                "zIndex": 10,
                "pivotX": float(lp["01_tail"][0]),
                "pivotY": float(lp["01_tail"][1]),
                "minDeg": -18,
                "maxDeg": 18,
                "parallax": -0.3,
            },
            {
                "id": "04_paws_a",
                "label": "Задние лапки",
                "parent": "02_body_back",
                "zIndex": 14,
                "pivotX": float(lp["04_paws_a"][0]),
                "pivotY": float(lp["04_paws_a"][1]),
                "minDeg": -20,
                "maxDeg": 20,
                "parallax": 0.2,
            },
            {
                "id": "02_body_back",
                "label": "Задняя часть тела",
                "parent": None,
                "zIndex": 20,
                "pivotX": float(lp["02_body_back"][0]),
                "pivotY": float(lp["02_body_back"][1]),
                "minDeg": -8,
                "maxDeg": 8,
                "parallax": 0.4,
            },
            {
                "id": "03_body_front_head",
                "label": "Передняя часть и голова",
                "parent": "02_body_back",
                "zIndex": 30,
                "pivotX": float(lp["03_body_front_head"][0]),
                "pivotY": float(lp["03_body_front_head"][1]),
                "minDeg": -10,
                "maxDeg": 10,
                "parallax": 0.75,
            },
            {
                "id": "05_paws_b",
                "label": "Передние лапки",
                "parent": "03_body_front_head",
                "zIndex": 16,
                "pivotX": float(lp["05_paws_b"][0]),
                "pivotY": float(lp["05_paws_b"][1]),
                "minDeg": -20,
                "maxDeg": 20,
                "parallax": 0.2,
            },
        ],
    }
    (out_dir / "rig.json").write_text(json.dumps(rig_manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    (out_dir / "index.ts").write_text(
        'import tailLayer from "./01_tail.webp";\n'
        'import pawsALayer from "./04_paws_a.webp";\n'
        'import bodyBackLayer from "./02_body_back.webp";\n'
        'import bodyFrontLayer from "./03_body_front_head.webp";\n'
        'import pawsBLayer from "./05_paws_b.webp";\n'
        'import eyesBlinkLayer from "./06_eyes_blink.webp";\n'
        'import manifestJson from "./rig.json";\n'
        'import type { RigManifest } from "../../../lib/rigEngine";\n\n'
        'export const crawlerBrushbuddyRigManifest = manifestJson as RigManifest;\n\n'
        'export const crawlerBrushbuddyRigLayers: Record<string, string> = {\n'
        '  "01_tail": tailLayer,\n'
        '  "04_paws_a": pawsALayer,\n'
        '  "02_body_back": bodyBackLayer,\n'
        '  "03_body_front_head": bodyFrontLayer,\n'
        '  "05_paws_b": pawsBLayer,\n'
        '  "06_eyes_blink": eyesBlinkLayer,\n'
        '};\n',
        encoding="utf-8",
    )
    print(f"[brushbuddy-crawler] total WebP size: {total_bytes/1024:.1f} KB")

    render_qa_sheets(
        "brushbuddy-crawler",
        orig_rgba,
        final_layers,
        ["01_tail", "04_paws_a", "05_paws_b", "02_body_back", "03_body_front_head", "06_eyes_blink"],
        "06_eyes_blink",
        rig_manifest,
        stress_rotations={"01_tail": 14.0, "03_body_front_head": -8.0, "04_paws_a": 14.0, "05_paws_b": -14.0},
        out_dir=work_dir,
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    prep = sub.add_parser("prepare")
    prep.add_argument(
        "--target",
        choices=["olruggio", "brushbuddies", "curled", "follower", "crawler", "all"],
        default="all",
    )
    cal = sub.add_parser("calibrate")
    cal.add_argument(
        "--target",
        choices=["olruggio", "brushbuddies", "curled", "follower", "crawler", "all"],
        default="all",
    )
    args = parser.parse_args()

    if args.cmd == "prepare":
        if args.target in ("olruggio", "all"):
            prepare_olruggio()
        if args.target in ("brushbuddies", "all"):
            prepare_brushbuddies()
        if args.target in ("curled", "all"):
            prepare_single_native(CURLED_SRC, RIG_WORK / "brushbuddy-curled", (255, 255, 255))
        if args.target in ("follower", "all"):
            prepare_single_native(FOLLOWER_SRC, RIG_WORK / "brushbuddy-follower", (250, 243, 230))
        if args.target in ("crawler", "all"):
            prepare_single_native(CRAWLER_SRC, RIG_WORK / "brushbuddy-crawler", (255, 255, 255))
    elif args.cmd == "calibrate":
        if args.target in ("olruggio", "all"):
            calibrate_olruggio()
        if args.target in ("brushbuddies", "all"):
            calibrate_brushbuddies()
        if args.target in ("curled", "all"):
            calibrate_curled()
        if args.target in ("follower", "all"):
            calibrate_follower()
        if args.target in ("crawler", "all"):
            calibrate_crawler()


if __name__ == "__main__":
    main()
