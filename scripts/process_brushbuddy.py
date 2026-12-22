"""Reproducible Brushbuddies (Fudemushi) cutout script for mybio_site.

Extracts the white and black Brushbuddy pair from the warm watercolor paper
reference (`src/assets/raw/brushbuddies-raw.jpg`) into a clean transparent RGBA
sprite (`src/assets/brushbuddies.png`) using strictly PIL.Image + NumPy + SciPy
(never cv2.imread/cv2.imwrite, safe on Cyrillic Windows paths).

Usage:
    python scripts/process_brushbuddy.py
    python scripts/process_brushbuddy.py --preview
"""

from __future__ import annotations

import argparse
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage


ROOT = Path(__file__).resolve().parent.parent
INPUT_PATH = ROOT / "src" / "assets" / "raw" / "brushbuddies-raw.jpg"
OUTPUT_PATH = ROOT / "src" / "assets" / "brushbuddies.png"
PREVIEW_PATH = ROOT / "scripts" / "_brushbuddies_preview.png"


def make_disk(radius: int) -> np.ndarray:
    """Return a boolean circular structuring element of given radius."""
    yy, xx = np.ogrid[-radius : radius + 1, -radius : radius + 1]
    return (xx * xx + yy * yy) <= (radius * radius)


def border_flood_fill_bg(barrier: np.ndarray) -> np.ndarray:
    """4-connected exterior flood-fill from a 2px open border around barrier."""
    pad = 2
    padded_open = np.pad((~barrier), pad_width=pad, mode="constant", constant_values=True)
    struct4 = np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]], dtype=bool)
    labels, _ = ndimage.label(padded_open, structure=struct4)
    border_label = labels[0, 0]
    return labels[pad:-pad, pad:-pad] == border_label


def extract_brushbuddies_rgba(rgb: np.ndarray) -> tuple[np.ndarray, dict[str, float]]:
    """Extract clean RGBA Brushbuddies pair removing only the warm paper background."""
    h, w, _ = rgb.shape
    rgb_f = rgb.astype(np.float32)

    # 1. Estimate warm textured paper base RGB from the empty left paper margin
    paper_sample = rgb_f[:, : min(450, w // 2), :]
    paper_rgb = np.median(paper_sample.reshape(-1, 3), axis=0).astype(np.float32)
    gray = 0.299 * rgb_f[:, :, 0] + 0.587 * rgb_f[:, :, 1] + 0.114 * rgb_f[:, :, 2]
    paper_gray = float(0.299 * paper_rgb[0] + 0.587 * paper_rgb[1] + 0.114 * paper_rgb[2])

    # 2. Extract dark ink strokes and discard left-margin speckles + cut-off bottom text marks
    ink_raw = gray < 178.0
    lbl_all, n_all = ndimage.label(ink_raw, structure=np.ones((3, 3), dtype=bool))
    slices = ndimage.find_objects(lbl_all)
    clean_ink = np.zeros_like(ink_raw)
    for comp_id, sl in enumerate(slices, start=1):
        if sl is None:
            continue
        ys, xs = sl
        comp = lbl_all[sl] == comp_id
        area = int(comp.sum())
        # Ignore empty left paper region and cut-off letters along bottom scan edge
        if xs.stop < int(w * 0.50):
            continue
        if ys.start >= h - 10 and area < 120:
            continue
        if area < 4:
            continue
        clean_ink[sl] |= comp

    # 3. Separate main solid dark Brushbuddy from dashed strokes of the white Brushbuddy
    lbl_ink, n_ink = ndimage.label(clean_ink, structure=np.ones((3, 3), dtype=bool))
    if n_ink == 0:
        raise RuntimeError("No ink strokes found in brushbuddies raw image.")
    comp_sizes = ndimage.sum(clean_ink, lbl_ink, range(1, n_ink + 1))
    dark_id = int(np.argmax(comp_sizes)) + 1
    dark_ink_body = lbl_ink == dark_id

    # Fill enclosed white eyeballs inside the dark Brushbuddy (only small internal holes)
    dark_filled = ndimage.binary_fill_holes(dark_ink_body)
    dark_holes = dark_filled & (~dark_ink_body)
    hole_lbl, n_holes = ndimage.label(dark_holes, structure=np.ones((3, 3), dtype=bool))
    dark_eyes = np.zeros_like(dark_ink_body)
    for hid in range(1, n_holes + 1):
        hmask = hole_lbl == hid
        if int(hmask.sum()) <= 900:
            dark_eyes |= hmask
    dark_mask = dark_ink_body | dark_eyes

    # 4. Reconstruct the white Brushbuddy silhouette cleanly without blobby dilation on dark fur:
    #    The white Brushbuddy is drawn with dashed fur strokes (gaps up to ~16px on the tail).
    #    Close ONLY the white-side dashed strokes + shared seam with dark body, then flood-fill.
    white_region_mask = np.zeros((h, w), dtype=bool)
    # Limit dashed-outline closing to the white Brushbuddy's full body (reaches x~738 at the seam)
    # while staying clear of the upper crest of the dark tail (y < 44, x >= 678).
    white_x_max = min(w, 738)
    white_region_mask[:, 545:white_x_max] = True
    white_region_mask[:44, 678:] = False

    dashed_for_close = clean_ink & white_region_mask
    closed_white_barrier = ndimage.binary_closing(dashed_for_close, structure=make_disk(9))
    # Combine closed dashed perimeter with exact dark body to form a watertight boundary
    combined_barrier = closed_white_barrier | dark_mask
    bg_closed = border_flood_fill_bg(combined_barrier)
    fg_closed = ~bg_closed

    # Carve out the negative-space paper window tucked between the white tail's curl,
    # the top of the white head, and the left edge of the dark tail (seed at y=144, x=674).
    pocket_barrier = ndimage.binary_closing(clean_ink, structure=make_disk(5)) | dark_mask
    pocket_open = ~pocket_barrier
    pocket_lbl, _ = ndimage.label(
        pocket_open, structure=np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]], dtype=bool)
    )
    seed_y, seed_x = 144, 674
    if 0 <= seed_y < h and 0 <= seed_x < w and pocket_lbl[seed_y, seed_x] > 0:
        pocket_comp = pocket_lbl == pocket_lbl[seed_y, seed_x]
        # Guard against ever carving out more than the enclosed window (~1,000-2,200 px)
        if 150 <= int(pocket_comp.sum()) <= 3200:
            # Dilate 1px back onto the non-ink paper edge so no 1px beige ring remains inside the window
            pocket_carve = ndimage.binary_dilation(pocket_comp, structure=make_disk(1)) & (~clean_ink) & (~dark_mask)
            fg_closed &= ~pocket_carve

    # Preserve exact un-closed dark fur spikes: outside the white Brushbuddy zone, keep ONLY
    # true dark_mask + nearby ink (never closing bloat on the black Brushbuddy's outer fur!)
    white_body_candidate = fg_closed & (~dark_mask) & white_region_mask

    # Trim the tiny 1-2px outer bulge caused by morphological closing along dashed gaps:
    # keep pixels either inside clean_ink OR eroded 2px inside the closed white silhouette.
    white_interior_core = ndimage.binary_erosion(
        white_body_candidate | dark_mask, structure=make_disk(2)
    ) & white_body_candidate

    # Preserve cool white gouache highlights and crisp dashed fur strokes
    rb_diff = rgb_f[:, :, 0] - rgb_f[:, :, 2]
    paper_rb = float(paper_rgb[0] - paper_rgb[2])
    white_fg = white_interior_core | (clean_ink & white_region_mask)

    # Full foreground mask = crisp un-bloat dark Brushbuddy + smooth white Brushbuddy
    fg_mask = dark_mask | white_fg

    # Keep only the single main connected foreground cluster (drop any floating dust)
    fg_lbl, n_fg = ndimage.label(fg_mask, structure=np.ones((3, 3), dtype=bool))
    fg_areas = ndimage.sum(fg_mask, fg_lbl, range(1, n_fg + 1))
    main_fg_id = int(np.argmax(fg_areas)) + 1
    fg_mask = fg_lbl == main_fg_id

    # 5. Compute soft anti-aliased alpha channel
    dist_in = ndimage.distance_transform_edt(fg_mask).astype(np.float32)
    dist_out = ndimage.distance_transform_edt(~fg_mask).astype(np.float32)

    # True ink coverage relative to warm paper for dark outer fur spikes
    ink_cov = np.clip((paper_gray - 10.0 - gray) / max(paper_gray - 55.0, 1.0), 0.0, 1.0)

    alpha = np.zeros((h, w), dtype=np.float32)
    alpha[fg_mask] = 1.0

    # Distinguish dark outer edges vs white-fur outer edges
    near_dark_edge = (dist_in <= 2.4) & ndimage.binary_dilation(dark_ink_body, structure=make_disk(2))
    # On dark outer fur edges: use true ink coverage so thin fur hairs anti-alias cleanly with zero beige fringe
    dark_rim = fg_mask & near_dark_edge & (dist_in <= 2.2)
    dark_inner_guard = np.clip((dist_in - 1.35) / 0.85, 0.0, 1.0)
    alpha[dark_rim] = np.maximum(ink_cov[dark_rim], dark_inner_guard[dark_rim])

    # Include subtle anti-aliased outer fur halo 1px outside dark_ink_body where real ink transitions into paper
    outer_ink_aa = (~fg_mask) & (dist_out <= 1.25) & ndimage.binary_dilation(clean_ink, structure=make_disk(1)) & (ink_cov > 0.14)
    alpha[outer_ink_aa] = np.clip(ink_cov[outer_ink_aa] * 0.85, 0.0, 0.85)

    # On white Brushbuddy outer edges (non-ink white fur boundary): soft 1.4px anti-aliased feather
    white_rim = fg_mask & (~near_dark_edge) & (dist_in <= 1.8)
    white_edge_alpha = np.clip((dist_in - 0.15) / 1.45, 0.0, 1.0)
    alpha[white_rim] = np.maximum(ink_cov[white_rim], white_edge_alpha[white_rim])

    # Gentle sub-pixel Gaussian smoothing strictly on outer transition band
    edge_band = (dist_in <= 2.2) & (dist_out <= 1.5)
    smooth_a = ndimage.gaussian_filter(alpha, sigma=0.55)
    alpha[edge_band] = np.where(
        fg_mask[edge_band],
        np.minimum(alpha[edge_band], smooth_a[edge_band]),
        smooth_a[edge_band] * 0.6,
    )
    alpha[alpha < 0.04] = 0.0
    alpha[dist_in > 2.4] = 1.0

    # 6. Color processing:
    #    (a) Decontaminate warm beige paper halo from semi-transparent dark ink edges
    #    (b) White-balance the interior white Brushbuddy + dark Brushbuddy's white eyes from warm beige paper
    #        toward crisp neutral-warm alabaster white so the white Brushbuddy reads unmistakably WHITE on #05030A
    #    (c) Keep the black Brushbuddy richly dark & high-contrast ink-black
    out_rgb = rgb_f.copy()

    # (a) Un-premultiply warm beige paper from semi-transparent outer ink pixels
    dark_body_halo = ndimage.binary_dilation(dark_ink_body, structure=make_disk(3))
    dark_decontam = (alpha > 0.0) & (alpha < 0.96) & (
        ndimage.binary_dilation(clean_ink, structure=make_disk(2))
    )
    a_safe = np.maximum(alpha[dark_decontam], 0.15)[:, None]
    unpremul = (
        out_rgb[dark_decontam] - (1.0 - alpha[dark_decontam][:, None]) * paper_rgb[None, :]
    ) / a_safe
    out_rgb[dark_decontam] = np.clip(unpremul, 0.0, 255.0)

    # Pull outer fur fringe strictly around the black Brushbuddy toward dark espresso/obsidian ink
    # so zero pale beige/white speckles remain on the dark fur spikes against #05030A or #120C22
    dark_outer_fringe = (
        (alpha > 0.0)
        & ((alpha < 0.98) | (dist_in <= 1.5))
        & dark_body_halo
        & (~white_interior_core)
        & (~white_fg)
        & (~dark_eyes)
    )
    if dark_outer_fringe.any():
        fringe_luma = (
            0.299 * out_rgb[dark_outer_fringe, 0]
            + 0.587 * out_rgb[dark_outer_fringe, 1]
            + 0.114 * out_rgb[dark_outer_fringe, 2]
        )
        bright_excess = np.clip((fringe_luma - 55.0) / 85.0, 0.0, 1.0)
        alpha_pull = np.clip((0.98 - alpha[dark_outer_fringe]) / 0.65, 0.0, 1.0)
        fringe_pull = np.maximum(alpha_pull * 0.88, bright_excess * 0.92)[:, None]
        dark_target = np.array([[22.0, 20.0, 26.0]], dtype=np.float32)
        out_rgb[dark_outer_fringe] = np.clip(
            out_rgb[dark_outer_fringe] * (1.0 - fringe_pull) + dark_target * fringe_pull,
            0.0,
            255.0,
        )

    # (b) White-balance interior white fur & white eyes cleanly (proportional to lightness so dark ink stays untouched)
    #     IMPORTANT: Exclude outer AA fringe of the black Brushbuddy so dark fur tips never get boosted to white!
    lightness_w = np.clip((gray - 135.0) / max(paper_gray - 135.0, 1.0), 0.0, 1.0)
    white_fur_zone = (white_fg | dark_eyes) & (~dark_ink_body) & (~dark_outer_fringe)
    target_white = np.array([247.0, 244.0, 249.0], dtype=np.float32)
    wb_gain = target_white / np.maximum(paper_rgb, 1.0)
    balanced = np.clip(out_rgb * wb_gain[None, None, :], 0.0, 255.0)
    # Slightly boost cool gouache purity where paper grain was overly yellow
    warm_excess = np.clip((rb_diff - (paper_rb - 14.0)) / 24.0, 0.0, 1.0)
    wb_mix = (lightness_w * (0.82 + 0.18 * warm_excess))[:, :, None]
    out_rgb = np.where(
        white_fur_zone[:, :, None],
        out_rgb * (1.0 - wb_mix) + balanced * wb_mix,
        out_rgb,
    )

    # (c) Deepen faded warm espresso scan darks slightly into rich obsidian-ink contrast while preserving line texture
    ink_darkness = np.clip((145.0 - gray) / 95.0, 0.0, 1.0)
    ink_deep_factor = (1.0 - 0.52 * ink_darkness)[:, :, None]
    # Neutralize warm sepia cast in deepest dark ink slightly so black Brushbuddy pops crisply on #05030A
    ink_neutral = np.array([0.86, 0.94, 1.06], dtype=np.float32)[None, None, :]
    deepened = np.clip(out_rgb * ink_deep_factor * ink_neutral, 8.0, 255.0)
    out_rgb = np.where(
        (ink_darkness > 0.05)[:, :, None],
        out_rgb * (1.0 - ink_darkness[:, :, None]) + deepened * ink_darkness[:, :, None],
        out_rgb,
    )

    alpha_u8 = np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8)
    rgb_u8 = np.clip(np.round(out_rgb), 0, 255).astype(np.uint8)
    rgba = np.dstack([rgb_u8, alpha_u8])

    # 7. Tight crop with clean 12px transparent margin
    ys, xs = np.where(alpha_u8 > 8)
    pad_crop = 12
    y0 = max(0, int(ys.min()) - pad_crop)
    y1 = min(h, int(ys.max()) + 1 + pad_crop)
    x0 = max(0, int(xs.min()) - pad_crop)
    x1 = min(w, int(xs.max()) + 1 + pad_crop)
    cropped = rgba[y0:y1, x0:x1]

    # Diagnostics
    white_interior = white_interior_core & (gray > 180)
    dark_interior = dark_ink_body & (dist_in > 2.5)
    stats = {
        "input_w": float(w),
        "input_h": float(h),
        "output_w": float(cropped.shape[1]),
        "output_h": float(cropped.shape[0]),
        "transparent_ratio": float((cropped[:, :, 3] == 0).mean()),
        "white_body_mean_luma": float(rgb_u8[white_interior].mean()) if white_interior.any() else 0.0,
        "dark_body_mean_luma": float(rgb_u8[dark_interior].mean()) if dark_interior.any() else 0.0,
        "white_body_opaque_pct": float(100.0 * (alpha_u8[white_interior] == 255).mean()) if white_interior.any() else 0.0,
    }
    return cropped, stats


def render_preview(rgba: np.ndarray, out_path: Path) -> None:
    """Render 2x zoom QA preview on obsidian #05030A, card #0C0716, magenta, and alpha."""
    h, w, _ = rgba.shape
    a = rgba[:, :, 3:4].astype(np.float32) / 255.0
    fg = rgba[:, :, :3].astype(np.float32)

    def comp(bg_rgb: tuple[int, int, int]) -> np.ndarray:
        bg = np.array(bg_rgb, dtype=np.float32)[None, None, :]
        return np.clip(fg * a + bg * (1.0 - a), 0, 255).astype(np.uint8)

    p_dark = comp((5, 3, 10))
    p_card = comp((18, 12, 34))
    p_mag = comp((195, 38, 155))
    p_alpha = np.repeat(rgba[:, :, 3:4], 3, axis=2)

    grid = np.vstack([np.hstack([p_dark, p_card]), np.hstack([p_mag, p_alpha])])
    im = Image.fromarray(grid, mode="RGB").resize((grid.shape[1] * 2, grid.shape[0] * 2), Image.Resampling.NEAREST)
    draw = ImageDraw.Draw(im)
    draw.text((10, 8), "Obsidian #05030A (2x)", fill=(240, 232, 255))
    draw.text((w * 2 + 10, 8), "Card Violet #120C22 (2x)", fill=(240, 232, 255))
    draw.text((10, h * 2 + 8), "Magenta Contrast (2x)", fill=(255, 255, 255))
    draw.text((w * 2 + 10, h * 2 + 8), "Alpha Channel (2x)", fill=(180, 140, 255))
    im.save(out_path)


def main() -> None:
    parser = argparse.ArgumentParser(description="Extract transparent Brushbuddies PNG.")
    parser.add_argument("--preview", action="store_true", help="Save QA preview in scripts/.")
    args = parser.parse_args()

    if not INPUT_PATH.exists():
        raise FileNotFoundError(f"Missing raw Brushbuddies image: {INPUT_PATH}")

    rgb = np.array(Image.open(INPUT_PATH).convert("RGB"))
    rgba, stats = extract_brushbuddies_rgba(rgb)

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgba, mode="RGBA").save(OUTPUT_PATH, optimize=True)
    if args.preview:
        render_preview(rgba, PREVIEW_PATH)

    print(f"Saved Brushbuddies RGBA -> {OUTPUT_PATH}")
    for key, val in stats.items():
        print(f"  {key}: {val:.2f}")


if __name__ == "__main__":
    main()
