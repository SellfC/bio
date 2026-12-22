"""Reproducible character cutout & anatomical weight-map pipeline for mybio_site.

Removes ONLY the exterior white paper background from the full-body manga
reference artwork (`src/assets/raw/character-full-raw.jpg`) without global
morphological closing (eliminating trapped white triangles between hair strands,
tassels, cloak folds, and shoes), preserves 100% of interior white clothing/skin
regions using a strictly localized bridge over the upper-left shoulder highlight
breaks, applies halo-free ink-coverage alpha + white-paper un-premultiplication,
and generates the aligned anatomical deformation weight map (`character-weights.png`)
used by `AnimatedCharacter.tsx`.

Note: Never uses cv2.imread/cv2.imwrite (breaks on Cyrillic Windows user paths);
all image I/O goes strictly through PIL.Image + NumPy.

Usage:
    python scripts/process_character.py
    python scripts/process_character.py --preview
"""

from __future__ import annotations

import argparse
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parent.parent
INPUT_PATH = ROOT / "src" / "assets" / "raw" / "character-full-raw.jpg"
OUTPUT_PATH = ROOT / "src" / "assets" / "character-full.png"
WEIGHTS_PATH = ROOT / "src" / "assets" / "character-weights.png"
PREVIEW_PATH = ROOT / "scripts" / "_cutout_preview_dark.png"
ZOOM_PREVIEW_PATH = ROOT / "scripts" / "_cutout_preview_zoom4x.png"

# Localized bounding box enclosing ONLY the 4 tiny artist highlight breaks
# on the upper-left puffed white shoulder sleeve (raw image coordinates).
# Kept >100px away from Olruggio's hair (x >= 420) so hair gaps stay open.
SHOULDER_PATCH_Y0, SHOULDER_PATCH_Y1 = 90, 215
SHOULDER_PATCH_X0, SHOULDER_PATCH_X1 = 140, 315


def build_anatomical_weights(
    fg_mask: np.ndarray,
    cleaned_gray: np.ndarray,
) -> np.ndarray:
    """Build smooth RGBA anatomical deformation weight map in raw image coordinates.

    Channels (all smoothly feathered so continuous mesh deformation never tears):
      R: Hair strands, bangs, and outer crown (face/eyes strictly protected at 0)
      G: Puffed left sleeve, front hanging sleeve, and hanging collar tassels
      B: Sweeping left cloak wing and lower flowing robe skirt/hem (grounded foot anchored)
      A: Torso/chest breathing & upper-body cursor/gust gradient (encoded in [180..255]
         so Canvas2D/PNG premultiplication preserves RGB weights to <= 1 LSB)
    """
    h, w = fg_mask.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)

    def soft_ellipse(cx: float, cy: float, rx: float, ry: float, power: float = 1.6) -> np.ndarray:
        d2 = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
        return np.clip(1.0 - d2, 0.0, 1.0) ** power

    def soft_rotated_ellipse(
        cx: float,
        cy: float,
        rx: float,
        ry: float,
        angle_deg: float,
        power: float = 1.4,
    ) -> np.ndarray:
        rad = np.deg2rad(angle_deg)
        cos_a, sin_a = float(np.cos(rad)), float(np.sin(rad))
        dx = xx - cx
        dy = yy - cy
        u = dx * cos_a + dy * sin_a
        v = -dx * sin_a + dy * cos_a
        d2 = (u / rx) ** 2 + (v / ry) ** 2
        return np.clip(1.0 - d2, 0.0, 1.0) ** power

    def smoothstep(edge0: float, edge1: float, val: np.ndarray) -> np.ndarray:
        t = np.clip((val - edge0) / max(edge1 - edge0, 1e-5), 0.0, 1.0)
        return t * t * (3.0 - 2.0 * t)

    # --- R channel: Hair strands, hanging bangs & outer crown ---
    # Raw coordinates of Olruggio's head/face (verified pixel-by-pixel):
    #   Hair crown: x=445..555, y=80..145
    #   Left eye: (474, 166), Right eye: (504, 178), Nose: (484, 184)
    #   Mouth/mustache/beard/chin: x=450..500, y=198..236
    #   Outer right hair edge & hanging bangs tips: x=524..566, y=125..210
    hair_dark = np.clip((150.0 - cleaned_gray.astype(np.float32)) / 105.0, 0.0, 1.0)
    crown_wave = soft_ellipse(498.0, 100.0, 62.0, 38.0, power=1.1)
    right_bangs = soft_ellipse(544.0, 168.0, 30.0, 48.0, power=1.05)
    lower_right_tips = soft_ellipse(528.0, 196.0, 24.0, 26.0, power=1.15)
    back_crown = soft_ellipse(442.0, 118.0, 28.0, 34.0, power=1.2)
    upper_hair_fill = soft_ellipse(504.0, 128.0, 66.0, 52.0, power=0.9) * hair_dark * 0.65

    raw_hair = np.maximum.reduce([
        crown_wave * 0.78,
        right_bangs * 0.96,
        lower_right_tips * 0.92,
        back_crown * 0.64,
        upper_hair_fill,
    ])

    # Strictly protect BOTH eyes, eyebrows, nose bridge, cheeks, mouth, beard, and neck
    # so facial features stay 100% distortion-free (R == 0 across entire face)
    eyes_band = soft_rotated_ellipse(488.0, 174.0, 44.0, 26.0, angle_deg=20.0, power=0.75)
    left_eye_guard = soft_ellipse(474.0, 166.0, 24.0, 20.0, power=0.7)
    right_eye_guard = soft_ellipse(504.0, 178.0, 26.0, 22.0, power=0.7)
    lower_face_guard = soft_ellipse(474.0, 204.0, 42.0, 38.0, power=0.8)
    neck_guard = soft_ellipse(440.0, 204.0, 36.0, 38.0, power=0.9)
    face_guard = np.maximum.reduce([
        eyes_band,
        left_eye_guard,
        right_eye_guard,
        lower_face_guard,
        neck_guard,
    ])

    hair_w = raw_hair * (1.0 - np.clip(face_guard * 1.45, 0.0, 1.0))
    hair_w = cv2.GaussianBlur(hair_w, (0, 0), sigmaX=6.5, sigmaY=6.5)
    # Re-apply hard smooth face guard after blur so eyes, cheeks, and beard stay at 0
    hard_face_mask = np.clip((face_guard - 0.18) / 0.34, 0.0, 1.0)
    hair_w *= 1.0 - hard_face_mask
    hair_w = np.clip(hair_w * 1.18, 0.0, 1.0)

    # --- G channel: Hands/sleeves & hanging collar tassels ---
    # 1) Left puffed sleeve hanging cuff (hand on hip + flared white folds)
    left_sleeve = soft_ellipse(158.0, 316.0, 82.0, 92.0, power=1.25)
    left_sleeve *= smoothstep(185.0, 295.0, yy)
    # 2) Front dangling white pleated sleeve
    front_sleeve = soft_ellipse(376.0, 456.0, 74.0, 118.0, power=1.15)
    front_sleeve *= smoothstep(310.0, 440.0, yy)
    # 3) Three dangling collar/lapel tassels (x~345..455, y~215..340)
    tassel_left = soft_ellipse(347.0, 260.0, 26.0, 44.0, power=1.2)
    tassel_mid = soft_ellipse(404.0, 295.0, 30.0, 48.0, power=1.2)
    tassel_right = soft_ellipse(446.0, 306.0, 28.0, 44.0, power=1.2)
    tassels = np.maximum.reduce([tassel_left * 0.78, tassel_mid * 0.85, tassel_right * 0.78])

    sleeve_w = np.maximum.reduce([left_sleeve * 0.92, front_sleeve * 0.98, tassels])
    # Never spill sleeve motion onto head/face
    sleeve_w *= smoothstep(205.0, 250.0, yy)
    sleeve_w = cv2.GaussianBlur(sleeve_w, (0, 0), sigmaX=12.0, sigmaY=12.0)
    sleeve_w = np.clip(sleeve_w * 1.15, 0.0, 1.0)

    # --- B channel: Lower cloak wing & flowing robe skirt/hem ---
    # 1) Sweeping dark cloak wing along left silhouette (x=12..210, y=310..795)
    cloak_wing = soft_ellipse(92.0, 615.0, 112.0, 215.0, power=1.1)
    cloak_wing *= smoothstep(290.0, 450.0, yy)
    cloak_tip = soft_ellipse(78.0, 725.0, 88.0, 105.0, power=1.0)
    # 2) Flowing lower dark robe skirt & flared bottom edge (y=460..815)
    skirt_ramp = smoothstep(420.0, 690.0, yy) * (1.0 - smoothstep(795.0, 865.0, yy))
    skirt_horiz = smoothstep(10.0, 95.0, xx) * (1.0 - smoothstep(455.0, 535.0, xx))
    skirt_wave = skirt_ramp * skirt_horiz * 0.84

    cloak_w = np.maximum.reduce([cloak_wing * 0.95, cloak_tip * 1.0, skirt_wave])
    # Anchor both the grounded standing left foot/ankle AND the solid raised right leather shoe
    planted_foot = soft_ellipse(272.0, 862.0, 88.0, 86.0, power=1.1)
    raised_shoe = soft_ellipse(448.0, 796.0, 82.0, 68.0, power=0.85)
    cloak_w *= (1.0 - np.clip(planted_foot * 1.18, 0.0, 1.0)) * (
        1.0 - np.clip(raised_shoe * 1.18, 0.0, 1.0)
    )
    cloak_w = cv2.GaussianBlur(cloak_w, (0, 0), sigmaX=14.0, sigmaY=14.0)
    # Keep raised shoe & planted foot cleanly rigid after blur
    shoe_hard_guard = np.clip((np.maximum(planted_foot, raised_shoe) - 0.25) / 0.45, 0.0, 1.0)
    cloak_w *= 1.0 - shoe_hard_guard * 0.92
    cloak_w = np.clip(cloak_w * 1.12, 0.0, 1.0)

    # --- A channel: Smooth torso breathing & upper-body sway gradient ---
    # 0 at grounded feet (y>=865), smoothly rising to 1 across chest/shoulders/head
    breath_vertical = 1.0 - smoothstep(140.0, 865.0, yy)
    chest_boost = soft_ellipse(305.0, 265.0, 145.0, 145.0, power=1.3) * 0.22
    breath_w = np.clip(breath_vertical * 0.85 + chest_boost, 0.0, 1.0)
    breath_w = cv2.GaussianBlur(breath_w, (0, 0), sigmaX=14.0, sigmaY=14.0)
    breath_w = np.clip(breath_w, 0.0, 1.0)

    # Keep weights smooth slightly past silhouette edge (for bilinear sampling at deformed borders)
    r_u8 = np.clip(np.round(hair_w * 255.0), 0, 255).astype(np.uint8)
    g_u8 = np.clip(np.round(sleeve_w * 255.0), 0, 255).astype(np.uint8)
    b_u8 = np.clip(np.round(cloak_w * 255.0), 0, 255).astype(np.uint8)
    # Encode breath_w in [180..255] (alpha >= 0.706) so HTML5 Canvas2D premultiplication
    # preserves RGB weights to <= 1 LSB (no 4-bit cloak stair-stepping at the bottom hem)
    a_u8 = np.clip(np.round(180.0 + breath_w * 75.0), 180, 255).astype(np.uint8)
    return np.dstack([r_u8, g_u8, b_u8, a_u8])


def extract_character_rgba(
    rgb: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, dict[str, float]]:
    """Extract halo-free character RGBA and aligned weight map from B&W manga art."""
    h, w, _ = rgb.shape
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)

    # 1. Clean 1px scan border artifact along extreme image edges
    cleaned_gray = gray.copy()
    cleaned_gray[:, 0] = 255
    cleaned_gray[0, :] = 255
    cleaned_gray[:, -1] = 255
    cleaned_gray[-1, :] = 255

    # 2. Build contour barrier WITHOUT global morphological closing!
    #    - Everywhere outside the upper-left shoulder highlight strip and outer hair box:
    #      use exact raw ink threshold (< 196) so white sleeves/socks stay sealed while
    #      narrow gaps between tassels, cloak folds, and shoes flood-fill cleanly.
    #    - Inside the head/hair perimeter [70:225, 420:575]: use a tighter ink barrier (< 148)
    #      so 1-2px pinched paper slits between wispy right-side bangs/strands flood-fill
    #      open cleanly without leaking across the solid dark cheek/face contour.
    #    - Strictly inside the localized shoulder highlight strip [90:215, 140:315]:
    #      bridge the 4 tiny artist highlight breaks (<= 8px) with a localized 11x11 close
    #      so 100% of the interior white puffed sleeve/shirt stays sealed and opaque.
    barrier = (cleaned_gray < 196).astype(np.uint8)
    hair_pocket_box = np.zeros((h, w), dtype=bool)
    hair_pocket_box[70:225, 420:575] = True
    barrier[hair_pocket_box] = (cleaned_gray[hair_pocket_box] < 148).astype(np.uint8)

    shoulder_ink = (
        cleaned_gray[
            SHOULDER_PATCH_Y0:SHOULDER_PATCH_Y1,
            SHOULDER_PATCH_X0:SHOULDER_PATCH_X1,
        ]
        < 220
    ).astype(np.uint8)
    shoulder_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))
    shoulder_closed = cv2.morphologyEx(shoulder_ink, cv2.MORPH_CLOSE, shoulder_kernel)
    barrier[
        SHOULDER_PATCH_Y0:SHOULDER_PATCH_Y1,
        SHOULDER_PATCH_X0:SHOULDER_PATCH_X1,
    ] = shoulder_closed

    # 3. 4-connected exterior border flood-fill
    pad = 2
    padded_open = np.pad(
        (barrier == 0).astype(np.uint8),
        pad_width=pad,
        mode="constant",
        constant_values=1,
    )
    _, labels = cv2.connectedComponents(padded_open, connectivity=4)
    border_label = labels[0, 0]
    refined_bg = labels[pad:-pad, pad:-pad] == border_label

    # 4. Keep the main character foreground component + nearby genuine detached hair strokes
    fg_raw = (~refined_bg).astype(np.uint8)
    n_fg, fg_labels, fg_stats, _ = cv2.connectedComponentsWithStats(
        fg_raw, connectivity=8
    )
    if n_fg <= 1:
        raise RuntimeError("No foreground character component found.")
    areas = fg_stats[1:, cv2.CC_STAT_AREA]
    main_label = int(np.argmax(areas)) + 1
    fg_mask = fg_labels == main_label

    dist_to_main = cv2.distanceTransform(
        (~fg_mask).astype(np.uint8), cv2.DIST_L2, 5
    )
    for lbl in range(1, n_fg):
        if lbl == main_label:
            continue
        if fg_stats[lbl, cv2.CC_STAT_AREA] >= 12:
            comp = fg_labels == lbl
            if float(dist_to_main[comp].min()) <= 6.5:
                fg_mask |= comp

    # 4b. Carve out tiny enclosed paper pockets trapped inside closed outer flyaway hair loops
    #     (e.g. 10:30 crown flyaway triangle, top crown slit, and right-edge flyaway loop).
    #     Uses 8-connectivity at gray >= 145 and strict outer-border depth bounds
    #     (dist_in min <= 4.5, max <= 8.5, area <= 80) so face/skin (area > 3500) and
    #     interior crown specular highlights (dist_in >= 14) stay 100% untouched.
    pre_dist_in = cv2.distanceTransform(fg_mask.astype(np.uint8), cv2.DIST_L2, 5)
    enclosed_hair_paper = fg_mask & hair_pocket_box & (cleaned_gray >= 145)
    n_pockets, pocket_labels, pocket_stats, _ = cv2.connectedComponentsWithStats(
        enclosed_hair_paper.astype(np.uint8), connectivity=8
    )
    trapped_hair_pockets_removed = 0
    for pid in range(1, n_pockets):
        area = int(pocket_stats[pid, cv2.CC_STAT_AREA])
        if 2 <= area <= 80:
            pcomp = pocket_labels == pid
            if (
                float(pre_dist_in[pcomp].min()) <= 4.5
                and float(pre_dist_in[pcomp].max()) <= 8.5
            ):
                fg_mask &= ~pcomp
                trapped_hair_pockets_removed += 1

    # 5. Build halo-free, ink-accurate anti-aliased alpha channel.
    #    - Interior pixels (> 2.8px inside silhouette) stay 100% solid opaque white/ink.
    #    - Outer rim along dark ink (hair, bangs, dark robe, shoes, sleeve outlines):
    #      alpha follows true linear black-ink coverage against paper white (paper=246,
    #      true solid black ink=14 instead of 68) so 1-2px wispy hair strands never clamp
    #      paper-blended mid-grey pixels to alpha=255 and never leave a pale grey halo.
    #    - Outer rim strictly at the localized white-fabric shoulder highlight breaks:
    #      smooth 1.4px soft white-fabric edge feather.
    dist_inside = cv2.distanceTransform(fg_mask.astype(np.uint8), cv2.DIST_L2, 5)
    dist_outside = cv2.distanceTransform((~fg_mask).astype(np.uint8), cv2.DIST_L2, 5)

    gray_f = cleaned_gray.astype(np.float32)
    paper_white = 246.0
    ink_solid = 14.0
    ink_cov = np.clip((paper_white - gray_f) / (paper_white - ink_solid), 0.0, 1.0)

    # Identify pixels belonging specifically to the 4 white-fabric highlight breaks on upper shoulder
    shoulder_box = np.zeros((h, w), dtype=bool)
    shoulder_box[
        SHOULDER_PATCH_Y0:SHOULDER_PATCH_Y1,
        SHOULDER_PATCH_X0:SHOULDER_PATCH_X1,
    ] = True
    # Highlight break rim = inside shoulder box, on outer rim, where pixels are pure white sleeve fabric
    # bridged by shoulder_closed (not dark ink)
    shoulder_white_rim = shoulder_box & fg_mask & (dist_inside <= 3.0) & (gray_f >= 185.0)

    alpha = np.zeros((h, w), dtype=np.float32)
    alpha[fg_mask] = 1.0

    # Everywhere EXCEPT the white-fabric shoulder highlight breaks:
    # Inner solid core ramps in only past dist_inside > 1.85px so thin hair wisps (1-3px)
    # get pure ink_cov anti-aliasing, while opaque interior white clothes (dist > 2.8px) stay 100% solid.
    dark_rim = fg_mask & (~shoulder_white_rim) & (dist_inside <= 2.85)
    inner_core = np.clip((dist_inside - 1.85) / 1.0, 0.0, 1.0)
    alpha[dark_rim] = np.maximum(ink_cov[dark_rim], inner_core[dark_rim])

    # Recover delicate 1px anti-aliased outer tips of real dark ink strands just outside fg_mask
    near_solid_ink = (
        cv2.dilate((cleaned_gray < 130).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    )
    outer_aa = (~fg_mask) & (dist_outside <= 1.25) & near_solid_ink & (gray_f < 228.0)
    alpha[outer_aa] = np.clip(ink_cov[outer_aa] * 0.90, 0.0, 0.85)

    # Localized shoulder highlight white-fabric rim: gentle 1.4px anti-aliased edge
    sh_alpha = np.clip((dist_inside - 0.15) / 1.45, 0.0, 1.0)
    alpha[shoulder_white_rim] = np.maximum(ink_cov[shoulder_white_rim], sh_alpha[shoulder_white_rim])

    # Clean micro-noise and guarantee 100% solid interior
    alpha[alpha < 0.035] = 0.0
    alpha[dist_inside > 2.9] = 1.0

    # 6. White-halo color decontamination on semi-transparent exterior fringe:
    #    Un-premultiply white paper (248.0) AND clamp residual JPEG ringing on dark-ink edges
    #    toward the local inward dark ink luminance so black hair/robe/shoes have ZERO pale halo
    #    on obsidian (#05030A) or vibrant contrast backdrops.
    out_rgb = rgb.astype(np.float32).copy()
    decontam_mask = (alpha > 0.0) & (alpha < 0.995) & (dist_inside <= 3.0) & (~shoulder_white_rim)
    a_vals = alpha[decontam_mask]
    a_safe = np.maximum(a_vals, 0.10)[:, None]
    obs = out_rgb[decontam_mask]
    unpremul = (obs - (1.0 - a_vals[:, None]) * 248.0) / a_safe
    unpremul = np.clip(unpremul, 0.0, 255.0)

    # Local minimum (darkest ink) in a 5x5 neighborhood around each pixel
    local_min_ink = cv2.erode(cleaned_gray, np.ones((5, 5), np.uint8)).astype(np.float32)
    decontam_local_ink = local_min_ink[decontam_mask]
    # Where the nearby stroke is dark ink (< 100), pull outer semi-transparent pixels
    # down toward that true dark ink color so JPEG halo never survives as grey mist around black hair.
    is_dark_stroke = np.clip((100.0 - decontam_local_ink) / 65.0, 0.0, 1.0)
    fringe_strength = np.clip((0.99 - a_vals) / 0.65, 0.0, 1.0)
    pull = (is_dark_stroke * fringe_strength * 0.94)[:, None]
    target_ink_rgb = np.clip(decontam_local_ink + 2.0, 4.0, 22.0)[:, None]
    out_rgb[decontam_mask] = np.clip(
        unpremul * (1.0 - pull) + target_ink_rgb * pull,
        0.0,
        255.0,
    )

    # Also decontaminate outermost 1.6px dark-edge pixels that still hold JPEG mid-grey glare
    outer_glare = (
        fg_mask
        & (dist_inside <= 1.6)
        & (~shoulder_white_rim)
        & (local_min_ink < 55.0)
        & (gray_f > 32.0)
        & (alpha >= 0.5)
    )
    if outer_glare.any():
        glare_pull = np.clip((gray_f[outer_glare] - 24.0) / 76.0, 0.0, 0.88)[:, None]
        glare_target = np.clip(local_min_ink[outer_glare] + 3.0, 4.0, 22.0)[:, None]
        out_rgb[outer_glare] = out_rgb[outer_glare] * (1.0 - glare_pull) + glare_target * glare_pull

    alpha_u8 = np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8)
    rgb_u8 = np.clip(np.round(out_rgb), 0, 255).astype(np.uint8)
    rgba = np.dstack([rgb_u8, alpha_u8])

    # 7. Build aligned anatomical weight map in raw coords before cropping identically
    weights_raw = build_anatomical_weights(fg_mask, cleaned_gray)

    # 8. Tight crop with clean 14px transparent margin (identical box for RGBA & weight map)
    ys, xs = np.where(alpha_u8 > 8)
    pad_crop = 14
    y0 = max(0, int(ys.min()) - pad_crop)
    y1 = min(h, int(ys.max()) + 1 + pad_crop)
    x0 = max(0, int(xs.min()) - pad_crop)
    x1 = min(w, int(xs.max()) + 1 + pad_crop)
    cropped = rgba[y0:y1, x0:x1]
    cropped_weights = weights_raw[y0:y1, x0:x1]

    # Diagnostics
    fg_interior = dist_inside > 3.2
    interior_white_px = int(((cleaned_gray >= 235) & fg_interior).sum())
    interior_white_opaque = int(
        ((cleaned_gray >= 235) & fg_interior & (alpha_u8 == 255)).sum()
    )
    # Count any remaining bright white pixels (>225) on the outer hair fringe (x>420, y<245)
    hair_outer_zone = (
        (np.arange(h)[:, None] < 245)
        & (np.arange(w)[None, :] > 420)
        & (dist_inside <= 2.5)
        & (alpha_u8 > 25)
    )
    hair_fringe_mean_luma = (
        float(rgb_u8[hair_outer_zone].mean()) if hair_outer_zone.any() else 0.0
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
        "hair_outer_fringe_mean_luma": hair_fringe_mean_luma,
        "trapped_hair_pockets_removed": float(trapped_hair_pockets_removed),
    }
    return cropped, cropped_weights, stats


def composite_on_color(rgba: np.ndarray, bg_rgb: tuple[int, int, int]) -> np.ndarray:
    """Alpha-composite RGBA uint8 image onto a solid RGB background."""
    a = rgba[:, :, 3:4].astype(np.float32) / 255.0
    fg = rgba[:, :, :3].astype(np.float32)
    bg = np.array(bg_rgb, dtype=np.float32)[None, None, :]
    return np.clip(fg * a + bg * (1.0 - a), 0, 255).astype(np.uint8)


def render_dark_preview(
    rgba: np.ndarray,
    weights: np.ndarray,
    out_path: Path,
) -> None:
    """Render full-body preview: obsidian #05030A, violet glow, alpha, and weight overlay."""
    h, w, _ = rgba.shape
    a = rgba[:, :, 3:4].astype(np.float32) / 255.0
    fg = rgba[:, :, :3].astype(np.float32)

    # Panel 1: pure obsidian #05030A
    comp1 = composite_on_color(rgba, (5, 3, 10))

    # Panel 2: obsidian + radial violet halo behind silhouette
    bg1 = np.full((h, w, 3), [5, 3, 10], dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dx = (xx - w * 0.5) / (w * 0.45)
    dy = (yy - h * 0.48) / (h * 0.45)
    glow = np.exp(-(dx * dx + dy * dy) * 1.4)[:, :, None]
    bg2 = np.clip(bg1 + glow * np.array([[[139.0, 92.0, 246.0]]]) * 0.42, 0, 255)
    comp2 = np.clip(fg * a + bg2 * (1.0 - a), 0, 255).astype(np.uint8)

    # Panel 3: alpha channel
    alpha_vis = np.repeat(rgba[:, :, 3:4], 3, axis=2)

    # Panel 4: anatomical weights RGB overlay on silhouette (R=hair, G=sleeves/tassels, B=cloak)
    w_vis = np.clip(
        comp1.astype(np.float32) * 0.42 + weights[:, :, :3].astype(np.float32) * a * 0.78,
        0,
        255,
    ).astype(np.uint8)

    combined = np.hstack([comp1, comp2, alpha_vis, w_vis])
    Image.fromarray(combined, mode="RGB").save(out_path)


def render_zoom_preview(rgba: np.ndarray, out_path: Path) -> None:
    """Render 4x zoom crops of hair/head, shoulder, hands/tassels, and hem/shoes
    side-by-side on obsidian #05030A and contrasting magenta #C026D3."""
    h, w, _ = rgba.shape

    def clamp_box(x0: int, y0: int, x1: int, y1: int) -> tuple[int, int, int, int]:
        return (max(0, x0), max(0, y0), min(w, x1), min(h, y1))

    zones = [
        ("HAIR / HEAD BANGS (4x)", clamp_box(405, 10, 563, 205)),
        ("SHOULDER HIGHLIGHT (4x)", clamp_box(135, 35, 315, 195)),
        ("HANDS / SLEEVES / TASSELS (4x)", clamp_box(95, 145, 465, 365)),
        ("CLOAK HEM / SHOES (4x)", clamp_box(15, 675, 495, 889)),
    ]

    zoom = 4
    rendered: list[tuple[str, Image.Image]] = []
    for title, (x0, y0, x1, y1) in zones:
        sub = rgba[y0:y1, x0:x1]
        c_dark = composite_on_color(sub, (5, 3, 10))
        c_mag = composite_on_color(sub, (192, 38, 211))
        # Add 2px divider between dark and contrast panels
        div = np.full((sub.shape[0], 2, 3), [70, 50, 100], dtype=np.uint8)
        pair = np.hstack([c_dark, div, c_mag])
        im = Image.fromarray(pair, mode="RGB").resize(
            (pair.shape[1] * zoom, pair.shape[0] * zoom),
            Image.Resampling.NEAREST,
        )
        rendered.append((title, im))

    max_w = max(im.width for _, im in rendered)
    total_h = sum(im.height + 32 for _, im in rendered)
    sheet = Image.new("RGB", (max_w, total_h), (16, 10, 26))
    draw = ImageDraw.Draw(sheet)
    cy = 0
    for title, im in rendered:
        draw.text((12, cy + 8), f"{title}   |   Left: #05030A obsidian   Right: #C026D3 contrast", fill=(244, 240, 250))
        sheet.paste(im, (0, cy + 28))
        cy += im.height + 32
    sheet.save(out_path)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Extract halo-free character PNG and anatomical weight map."
    )
    parser.add_argument(
        "--preview",
        action="store_true",
        help="Also save full-body dark preview and 4x zoom-crop QA sheet in scripts/.",
    )
    args = parser.parse_args()

    if not INPUT_PATH.exists():
        raise FileNotFoundError(f"Missing raw image: {INPUT_PATH}")

    # Pillow handles Unicode paths on Windows safely (unlike cv2.imread)
    rgb = np.array(Image.open(INPUT_PATH).convert("RGB"))
    rgba, weights, stats = extract_character_rgba(rgb)

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgba, mode="RGBA").save(OUTPUT_PATH, optimize=True)
    Image.fromarray(weights, mode="RGBA").save(WEIGHTS_PATH, optimize=True)

    if args.preview:
        render_dark_preview(rgba, weights, PREVIEW_PATH)
        render_zoom_preview(rgba, ZOOM_PREVIEW_PATH)

    print(f"Saved RGBA cutout -> {OUTPUT_PATH}")
    print(f"Saved anatomical weight map -> {WEIGHTS_PATH}")
    if args.preview:
        print(f"Saved previews -> {PREVIEW_PATH.name}, {ZOOM_PREVIEW_PATH.name}")
    for key, val in stats.items():
        print(f"  {key}: {val:.2f}")


if __name__ == "__main__":
    main()
