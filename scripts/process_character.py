"""Reproducible character cutout script for mybio_site.

Removes ONLY the exterior white paper background from the full-body manga
reference artwork using closed-contour border flood-fill, preserves all
interior white clothing/skin regions, and applies sub-pixel anti-aliasing
with white-halo decontamination along the outer silhouette rim.

Usage:
    python scripts/process_character.py
"""

from __future__ import annotations

import argparse
from pathlib import Path
import cv2
import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parent.parent
INPUT_PATH = ROOT / "src" / "assets" / "raw" / "character-full-raw.jpg"
OUTPUT_PATH = ROOT / "src" / "assets" / "character-full.png"
PREVIEW_PATH = ROOT / "scripts" / "_cutout_preview_dark.png"


def extract_character_rgba(rgb: np.ndarray) -> tuple[np.ndarray, dict[str, float]]:
    """Extract character RGBA from B&W manga art on white background."""
    h, w, _ = rgb.shape
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)

    # 1. Clean 1-2px scan border artifact along extreme image edges
    cleaned_gray = gray.copy()
    cleaned_gray[:, 0] = 255
    cleaned_gray[0, :] = 255
    cleaned_gray[:, -1] = 255
    cleaned_gray[-1, :] = 255

    # 2. Build temporary closed ink barrier to block flood-fill from leaking
    #    through small manga highlight gaps (up to ~10px on the upper shoulder)
    #    into interior white sleeves/shirt. Morphological closing preserves
    #    convex/straight outer silhouettes at 0px bloat while bridging gaps.
    ink_barrier = (cleaned_gray < 215).astype(np.uint8)
    close_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))
    closed_barrier = cv2.morphologyEx(ink_barrier, cv2.MORPH_CLOSE, close_kernel)

    # 3. Border flood-fill on padded exterior (non-barrier pixels)
    pad = 2
    padded_open = np.pad(
        (closed_barrier == 0).astype(np.uint8),
        pad_width=pad,
        mode="constant",
        constant_values=1,
    )
    _, labels = cv2.connectedComponents(padded_open, connectivity=4)
    border_label = labels[0, 0]
    coarse_bg = (labels[pad:-pad, pad:-pad] == border_label)

    # 4. Gently tighten exterior boundary up to 1.6px onto pure paper pixels
    #    (safe against re-entering the bridged shoulder highlight gap).
    dist_to_coarse_bg = cv2.distanceTransform(
        (~coarse_bg).astype(np.uint8), cv2.DIST_L2, 5
    )
    expand_candidates = (cleaned_gray >= 238) & (dist_to_coarse_bg <= 1.6)
    bg_union = (coarse_bg | expand_candidates).astype(np.uint8)
    _, union_labels = cv2.connectedComponents(bg_union, connectivity=4)
    refined_bg = (union_labels == union_labels[0, 0])

    # 5. Keep the main character foreground component (drop stray paper dust)
    fg_raw = (~refined_bg).astype(np.uint8)
    n_fg, fg_labels, fg_stats, _ = cv2.connectedComponentsWithStats(
        fg_raw, connectivity=8
    )
    if n_fg <= 1:
        raise RuntimeError("No foreground character component found.")
    # Label 0 is background; find largest foreground component
    areas = fg_stats[1:, cv2.CC_STAT_AREA]
    main_label = int(np.argmax(areas)) + 1
    fg_mask = (fg_labels == main_label)

    # Keep any nearby detached hair/ink strokes (>= 18px) within 8px of main body
    dist_to_main = cv2.distanceTransform(
        (~fg_mask).astype(np.uint8), cv2.DIST_L2, 5
    )
    for lbl in range(1, n_fg):
        if lbl == main_label:
            continue
        if fg_stats[lbl, cv2.CC_STAT_AREA] >= 18:
            comp = fg_labels == lbl
            if float(dist_to_main[comp].min()) <= 8.0:
                fg_mask |= comp

    # 6. Build anti-aliased alpha channel + decontaminate exterior white halo.
    #    Interior pixels (> 2.2px inside silhouette) stay 100% opaque & untouched
    #    so white shirts, puffed sleeves, socks, and face remain solid white.
    dist_inside = cv2.distanceTransform(
        fg_mask.astype(np.uint8), cv2.DIST_L2, 5
    )
    alpha = np.zeros((h, w), dtype=np.float32)
    alpha[fg_mask] = 1.0

    # Outer 2.2px silhouette rim: compute ink-based soft coverage against paper white
    rim_mask = fg_mask & (dist_inside <= 2.2)
    paper_white = 246.0
    ink_solid = 95.0
    ink_cov = np.clip((paper_white - cleaned_gray.astype(np.float32)) / (paper_white - ink_solid), 0.0, 1.0)

    # Blend smoothly from ink_cov at the very outer pixel (dist=1.0) to full 1.0 by dist=2.2
    rim_weight = np.clip((dist_inside - 1.0) / 1.2, 0.0, 1.0)
    rim_alpha = np.maximum(ink_cov, rim_weight)

    # Any bright paper pixel right on the outermost 1px rim (dist <= 1.2 and gray >= 225) fades cleanly out
    alpha[rim_mask] = rim_alpha[rim_mask]

    # Subtle 0.45px anti-alias smoothing strictly on the exterior transition band
    ext_band = (dist_inside <= 2.5) & (
        cv2.distanceTransform((~fg_mask).astype(np.uint8), cv2.DIST_L2, 5) <= 1.5
    )
    smooth_alpha = cv2.GaussianBlur(alpha, (3, 3), sigmaX=0.55)
    alpha[ext_band] = np.where(
        fg_mask[ext_band],
        np.minimum(alpha[ext_band], smooth_alpha[ext_band]),
        smooth_alpha[ext_band] * 0.45,
    )
    # Zero out near-invisible dust
    alpha[alpha < 0.03] = 0.0
    alpha[dist_inside > 2.4] = 1.0

    # 7. White-halo color decontamination on semi-transparent exterior fringe:
    #    Un-premultiply white paper (252) so black ink anti-aliasing stays dark ink
    #    instead of glowing grey-white on an obsidian (#05030A) background.
    out_rgb = rgb.astype(np.float32).copy()
    decontam_mask = (alpha > 0.0) & (alpha < 0.99) & (dist_inside <= 2.5)
    a_safe = np.maximum(alpha[decontam_mask], 0.12)[:, None]
    obs = out_rgb[decontam_mask]
    unpremul = (obs - (1.0 - alpha[decontam_mask][:, None]) * 250.0) / a_safe
    out_rgb[decontam_mask] = np.clip(unpremul, 0.0, 255.0)

    # Subtle tonal harmony: keep crisp manga contrast without harsh pure-white clipping
    alpha_u8 = np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8)
    rgb_u8 = np.clip(np.round(out_rgb), 0, 255).astype(np.uint8)
    rgba = np.dstack([rgb_u8, alpha_u8])

    # 8. Tight crop with clean 14px transparent margin
    ys, xs = np.where(alpha_u8 > 8)
    pad_crop = 14
    y0 = max(0, int(ys.min()) - pad_crop)
    y1 = min(h, int(ys.max()) + 1 + pad_crop)
    x0 = max(0, int(xs.min()) - pad_crop)
    x1 = min(w, int(xs.max()) + 1 + pad_crop)
    cropped = rgba[y0:y1, x0:x1]

    # Diagnostics
    fg_interior = dist_inside > 3.0
    interior_white_px = int(((cleaned_gray >= 235) & fg_interior).sum())
    interior_white_opaque = int(
        ((cleaned_gray >= 235) & fg_interior & (alpha_u8 == 255)).sum()
    )
    stats = {
        "input_w": float(w),
        "input_h": float(h),
        "output_w": float(cropped.shape[1]),
        "output_h": float(cropped.shape[0]),
        "transparent_ratio": float((cropped[:, :, 3] == 0).mean()),
        "opaque_ratio": float((cropped[:, :, 3] == 255).mean()),
        "semitransparent_ratio": float(
            ((cropped[:, :, 3] > 0) & (cropped[:, :, 3] < 255)).mean()
        ),
        "interior_white_pixels": float(interior_white_px),
        "interior_white_preserved_pct": (
            100.0 * interior_white_opaque / max(interior_white_px, 1)
        ),
    }
    return cropped, stats


def render_dark_preview(rgba: np.ndarray, out_path: Path) -> None:
    """Render side-by-side preview on obsidian (#05030A) and violet glow for QA."""
    h, w, _ = rgba.shape
    a = rgba[:, :, 3:4].astype(np.float32) / 255.0
    fg = rgba[:, :, :3].astype(np.float32)

    # Panel 1: pure obsidian #05030A
    bg1 = np.full((h, w, 3), [5, 3, 10], dtype=np.float32)
    comp1 = np.clip(fg * a + bg1 * (1.0 - a), 0, 255).astype(np.uint8)

    # Panel 2: obsidian + radial violet halo behind silhouette
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dx = (xx - w * 0.5) / (w * 0.45)
    dy = (yy - h * 0.48) / (h * 0.45)
    glow = np.exp(-(dx * dx + dy * dy) * 1.4)[:, :, None]
    bg2 = np.clip(
        bg1 + glow * np.array([[[139.0, 92.0, 246.0]]]) * 0.42, 0, 255
    )
    comp2 = np.clip(fg * a + bg2 * (1.0 - a), 0, 255).astype(np.uint8)

    # Panel 3: alpha channel visualization
    alpha_vis = np.repeat(rgba[:, :, 3:4], 3, axis=2)

    combined = np.hstack([comp1, comp2, alpha_vis])
    Image.fromarray(combined, mode="RGB").save(out_path)


def main() -> None:
    parser = argparse.ArgumentParser(description="Extract transparent character PNG.")
    parser.add_argument(
        "--preview",
        action="store_true",
        help="Also save dark-backdrop QA preview image in scripts/.",
    )
    args = parser.parse_args()

    if not INPUT_PATH.exists():
        raise FileNotFoundError(f"Missing raw image: {INPUT_PATH}")

    # Pillow handles Unicode paths on Windows safely (unlike cv2.imread)
    rgb = np.array(Image.open(INPUT_PATH).convert("RGB"))
    rgba, stats = extract_character_rgba(rgb)

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgba, mode="RGBA").save(OUTPUT_PATH, optimize=True)
    if args.preview:
        render_dark_preview(rgba, PREVIEW_PATH)

    print(f"Saved RGBA cutout -> {OUTPUT_PATH}")
    for key, val in stats.items():
        print(f"  {key}: {val:.2f}")


if __name__ == "__main__":
    main()
