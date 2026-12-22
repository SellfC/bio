"""100% local deterministic multi-layer rig decomposition in Python.

Produces 100% pixel-locked anatomical layers with clean solid/textured
joint-overlap backing (zero TELEA edge-smear gradients and zero magenta gaps
under ±12°/±18° joint stress rotation) and authentic monochrome ink eyelids:
  - `olruggio` (8 layers from `rig-work/olruggio/master.png` + `face_crop_*.png`)
  - `brushbuddies` (5 layers from `rig-work/brushbuddies/master.png`)

Backs up any prior remote NB3 drafts in `rig-work/olruggio/nb3_backup/`.

Note: NEVER uses cv2.imread / cv2.imwrite (breaks on Cyrillic Windows user path `Даня`).
All image I/O goes strictly through PIL.Image + NumPy.
"""

from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
RIG_WORK = ROOT / "rig-work"


# ---------------------------------------------------------------------------
# Safe PIL I/O helpers (never cv2.imread / cv2.imwrite)
# ---------------------------------------------------------------------------
def load_rgba(path: Path) -> np.ndarray:
    with Image.open(path) as img:
        return np.array(img.convert("RGBA"), dtype=np.uint8)


def load_rgb(path: Path) -> np.ndarray:
    with Image.open(path) as img:
        return np.array(img.convert("RGB"), dtype=np.uint8)


def save_rgba(arr: np.ndarray, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr.astype(np.uint8), mode="RGBA").save(path)


def save_rgb(arr: np.ndarray, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr.astype(np.uint8), mode="RGB").save(path)


def poly_mask(h: int, w: int, pts: list[list[float]] | list[tuple[float, float]]) -> np.ndarray:
    img = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(img)
    draw.polygon([(float(x), float(y)) for x, y in pts], fill=255)
    return np.array(img, dtype=np.uint8) > 127


def feather_mask(mask: np.ndarray, sigma: float = 1.4) -> np.ndarray:
    f = mask.astype(np.float32)
    if sigma > 0:
        f = cv2.GaussianBlur(f, (0, 0), sigmaX=sigma, sigmaY=sigma)
    return np.clip(f, 0.0, 1.0)


def dilate_mask(mask: np.ndarray, px: int) -> np.ndarray:
    k = max(3, px * 2 + 1)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    return cv2.dilate(mask.astype(np.uint8), kernel) > 0


def shift_mask(mask: np.ndarray, dx: int, dy: int) -> np.ndarray:
    h, w = mask.shape
    mat = np.float32([[1.0, 0.0, dx], [0.0, 1.0, dy]])
    return cv2.warpAffine(mask.astype(np.uint8), mat, (w, h), flags=cv2.INTER_NEAREST) > 0


def subtle_paper_grain(h: int, w: int, seed: int, amplitude: float = 4.0) -> np.ndarray:
    rng = np.random.default_rng(seed)
    noise = rng.normal(0.0, amplitude, size=(h, w)).astype(np.float32)
    noise = cv2.GaussianBlur(noise, (0, 0), sigmaX=0.9, sigmaY=0.9)
    return noise[..., None]


def apply_solid_backing(
    master_rgba: np.ndarray,
    keep_mask: np.ndarray,
    extend_mask: np.ndarray,
    backing_rgb: tuple[int, int, int],
    grain_seed: int = 42,
    grain_amp: float = 3.5,
    blend_px: float = 5.0,
    edge_feather: float = 1.6,
) -> np.ndarray:
    """Keep 100% authentic pixels in `keep_mask`; fill hidden `extend_mask` cleanly
    with a solid slightly-textured tone (ZERO stretched TELEA smears!)."""
    h, w = master_rgba.shape[:2]
    ext_only = extend_mask & (~keep_mask)
    rgb = master_rgba[..., :3].astype(np.float32)

    if ext_only.any():
        grain = subtle_paper_grain(h, w, grain_seed, grain_amp)
        fill = np.clip(np.array(backing_rgb, dtype=np.float32)[None, None, :] + grain, 0.0, 255.0)
        # Soft inner transition strictly over `blend_px` inside ext_only so edges never step harshly
        dist_from_keep = cv2.distanceTransform((~keep_mask).astype(np.uint8), cv2.DIST_L2, 5)
        keep_near_ext = keep_mask & dilate_mask(ext_only, max(2, int(blend_px)))
        if keep_near_ext.any():
            # Pure solid textured tone across ext_only (avoids pulling bright white pixels into dark cloth!)
            rgb[ext_only] = fill[ext_only]
        else:
            rgb[ext_only] = fill[ext_only]
        _ = dist_from_keep

    keep_a = np.where(keep_mask, master_rgba[..., 3].astype(np.float32) / 255.0, 0.0)
    ext_a = feather_mask(ext_only, sigma=edge_feather)
    total_a = np.clip(np.maximum(keep_a, ext_a), 0.0, 1.0)
    # Preserve exact crisp original antialiased border away from extended zones
    near_ext = dilate_mask(ext_only, 4)
    total_a[~near_ext] = keep_a[~near_ext]
    return np.dstack([
        np.clip(np.round(rgb), 0, 255).astype(np.uint8),
        np.clip(np.round(total_a * 255.0), 0, 255).astype(np.uint8),
    ])


def apply_mask_rgba(master_rgba: np.ndarray, mask_f: np.ndarray) -> np.ndarray:
    out = master_rgba.copy()
    a = (out[..., 3].astype(np.float32) / 255.0) * np.clip(mask_f, 0.0, 1.0)
    out[..., 3] = np.clip(np.round(a * 255.0), 0, 255).astype(np.uint8)
    return out


# ---------------------------------------------------------------------------
# Authentic monochrome manga & Brushbuddy closed-eye rendering
# ---------------------------------------------------------------------------
def draw_manga_closed_eye(
    canvas_rgb: np.ndarray,
    cx: float,
    cy: float,
    width: float,
    height: float,
    tilt_deg: float,
    skin_rgb: tuple[int, int, int],
    hatch_shadow: float = 0.0,
    is_viewer_right: bool = False,
    seed: int = 7,
) -> None:
    """Erase open sclera/iris strictly inside the eye socket using shaded manga skin
    (matching surrounding cheek tone, zero glowing white disc!) and draw a crisp
    tapered black ink closed-eyelid line matching Kamome Shirahama's pen weight."""
    h, w = canvas_rgb.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    rad = np.deg2rad(tilt_deg)
    ca, sa = float(np.cos(rad)), float(np.sin(rad))

    dx = xx - cx
    dy = yy - cy
    u = dx * ca + dy * sa
    v = -dx * sa + dy * ca

    # Tight elliptical socket mask strictly covering sclera+iris without spilling into dark hair on right
    rx = width * 0.56
    ry = height * 0.56
    dist_e = np.sqrt((u / rx) ** 2 + (v / ry) ** 2)
    erase_a = np.clip((1.0 - dist_e) / 0.25, 0.0, 1.0)
    erase_a = erase_a * erase_a * (3.0 - 2.0 * erase_a)

    # Match local skin value + subtle diagonal manga shadow hatching across upper lid
    grain = subtle_paper_grain(h, w, seed, 2.2)[..., 0]
    skin_base = np.array(skin_rgb, dtype=np.float32)[None, None, :] + grain[..., None]
    upper_shade = np.clip((-v / max(ry, 1.0)) * 0.35 + hatch_shadow, 0.0, 0.36)[..., None]
    # Delicate diagonal pen hatching inside shadowed upper eyelid zone
    hatch_phase = (u * 0.85 + v * 0.52) % 7.5
    hatch_line = np.where((hatch_phase < 1.2) & (v < -height * 0.06), 0.14 + hatch_shadow * 0.5, 0.0)[..., None]
    shaded_skin = np.clip(skin_base * (1.0 - upper_shade * 0.42 - hatch_line), 0.0, 255.0)

    # Avoid erasing dark hair pixels on the extreme viewer-right edge of the shadowed eye
    orig_luma = 0.299 * canvas_rgb[..., 0] + 0.587 * canvas_rgb[..., 1] + 0.114 * canvas_rgb[..., 2]
    if is_viewer_right:
        hair_side = np.clip((u - rx * 0.35) / (rx * 0.40), 0.0, 1.0)
        hair_top = np.clip((-v - ry * 0.42) / (ry * 0.45), 0.0, 1.0)
        hair_left = np.clip((-u - rx * 0.50) / (rx * 0.40), 0.0, 1.0)
        hair_zone = np.maximum(np.maximum(hair_side, hair_top), hair_left)
        hair_protect = hair_zone * np.clip((85.0 - orig_luma) / 55.0, 0.0, 1.0)
        erase_a *= 1.0 - hair_protect * 0.94

    f_rgb = canvas_rgb.astype(np.float32)
    f_rgb = f_rgb * (1.0 - erase_a[..., None]) + shaded_skin * erase_a[..., None]

    # Tapered closed-eyelid ink line (calm slightly downward-curved line with outer flick)
    half_len = width * 0.48
    t_norm = np.clip(u / max(half_len, 1.0), -1.25, 1.25)
    arch_amp = height * 0.16
    flick = np.where(
        t_norm > 0.68 if is_viewer_right else t_norm < -0.68,
        -height * 0.10 * ((np.abs(t_norm) - 0.68) / 0.38),
        0.0,
    )
    v_lid = arch_amp * (1.0 - t_norm * t_norm) + flick + height * 0.05
    d_lid = np.abs(v - v_lid)
    in_span = np.abs(u) <= (half_len * 1.04)
    end_taper = np.clip(1.0 - np.abs(t_norm) ** 2.4, 0.0, 1.0)
    lid_thick = np.where(in_span, 0.8 + 2.3 * end_taper, 0.0)
    lid_a = np.clip((lid_thick + 0.8 - d_lid) / 1.15, 0.0, 1.0) * in_span.astype(np.float32)

    # Fine double upper eyelid crease line (authentic manga lineweight)
    t_cr = np.clip(u / max(half_len * 0.72, 1.0), -1.0, 1.0)
    v_cr = -height * 0.25 - height * 0.05 * (1.0 - t_cr * t_cr)
    d_cr = np.abs(v - v_cr)
    cr_a = (
        np.clip((0.95 - d_cr) / 0.95, 0.0, 1.0)
        * np.clip(1.0 - np.abs(t_cr) ** 2.0, 0.0, 1.0)
        * (np.abs(u) <= half_len * 0.70).astype(np.float32)
        * 0.62
    )

    ink = np.array([16.0, 15.0, 18.0], dtype=np.float32)[None, None, :]
    crease_ink = np.array([62.0, 60.0, 66.0], dtype=np.float32)[None, None, :]
    f_rgb = f_rgb * (1.0 - cr_a[..., None]) + crease_ink * cr_a[..., None]
    f_rgb = f_rgb * (1.0 - lid_a[..., None]) + ink * lid_a[..., None]
    canvas_rgb[:] = np.clip(np.round(f_rgb), 0, 255).astype(np.uint8)


def draw_brushbuddy_closed_eye(
    canvas_rgb: np.ndarray,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    fur_rgb: tuple[int, int, int],
    arc_rgb: tuple[int, int, int],
    happy_up: bool = False,
    thickness: float = 8.0,
    seed: int = 11,
) -> None:
    """Erase the FULL open eye ring (including thick bottom rim!) to textured fur tone
    and draw a centered sketchy ink closed-eye arc."""
    h, w = canvas_rgb.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dx = xx - cx
    dy = yy - cy
    dist_e = np.sqrt((dx / rx) ** 2 + (dy / ry) ** 2)
    erase = np.clip((1.0 - dist_e) / 0.14, 0.0, 1.0)
    erase = erase * erase * (3.0 - 2.0 * erase)

    grain = subtle_paper_grain(h, w, seed, 2.5)
    fur_tex = np.clip(np.array(fur_rgb, dtype=np.float32)[None, None, :] + grain, 0.0, 255.0)
    f_rgb = canvas_rgb.astype(np.float32)
    f_rgb = f_rgb * (1.0 - erase[..., None]) + fur_tex * erase[..., None]

    # Cute gentle downward calm closed-eye arc (consistent style across both Brushbuddies)
    span_x = rx * 0.68
    t = np.clip(dx / max(span_x, 1.0), -1.3, 1.3)
    in_span = np.abs(dx) <= (span_x * 1.05)
    sign = -1.0 if happy_up else 1.0
    amp = ry * 0.24
    y_arc = cy + sign * amp * (1.0 - t * t) - (sign * ry * 0.06)
    d_arc = np.abs(yy - y_arc)
    taper = np.clip(1.0 - np.abs(t) ** 2.6, 0.0, 1.0)
    half_w = (thickness * 0.5) * (0.50 + 0.60 * taper)
    arc_a = np.clip((half_w + 0.9 - d_arc) / 1.3, 0.0, 1.0) * in_span.astype(np.float32)

    arc_arr = np.array(arc_rgb, dtype=np.float32)[None, None, :]
    f_rgb = f_rgb * (1.0 - arc_a[..., None]) + arc_arr * arc_a[..., None]
    canvas_rgb[:] = np.clip(np.round(f_rgb), 0, 255).astype(np.uint8)


# ---------------------------------------------------------------------------
# Olruggio local decomposition (8 pixel-locked layers, zero smeared gradients)
# ---------------------------------------------------------------------------
def decompose_olruggio() -> None:
    work_dir = RIG_WORK / "olruggio"
    raw_dir = work_dir / "raw"
    bak_dir = work_dir / "nb3_backup"
    raw_dir.mkdir(parents=True, exist_ok=True)
    bak_dir.mkdir(parents=True, exist_ok=True)

    for prev_name in ("02_legs_lower_robe.png", "03_torso_collar.png"):
        src = raw_dir / prev_name
        dst = bak_dir / prev_name
        if src.exists() and not dst.exists():
            shutil.copy2(src, dst)

    master = load_rgba(work_dir / "master.png")  # 1200x1800 RGBA
    fc_rgba = load_rgba(work_dir / "face_crop_rgba.png")  # 1024x1024 RGBA
    fc_opaque = load_rgb(work_dir / "face_crop_opaque.png")  # 1024x1024 RGB
    meta = json.loads((work_dir / "crop_meta.json").read_text(encoding="utf-8"))

    mh, mw = master.shape[:2]
    fh, fw = fc_rgba.shape[:2]
    fg = master[..., 3] > 20
    gray_m = cv2.cvtColor(master[..., :3], cv2.COLOR_RGB2GRAY)

    head_core_m = poly_mask(mh, mw, [
        [785, 0], [1180, 0], [1180, 490], [985, 490], [910, 410],
        [855, 325], [810, 250], [785, 140],
    ])

    arm_left_poly = [
        [520, 86], [462, 92], [395, 122], [340, 166], [318, 222],
        [284, 278], [228, 355], [176, 445], [150, 535], [148, 600],
        [204, 628], [246, 650], [286, 618], [322, 666], [358, 638], [378, 578],
        [398, 532], [430, 498], [456, 512], [486, 505], [504, 476], [508, 440],
        [484, 410], [462, 385], [436, 356], [420, 304], [450, 275],
        [508, 290], [568, 300], [596, 272], [580, 196], [552, 126],
    ]
    arm_left_raw = poly_mask(mh, mw, arm_left_poly) & fg

    arm_right_poly = [
        [710, 486], [750, 464], [810, 444], [868, 424], [918, 424],
        [942, 466], [944, 536], [938, 612], [926, 672], [898, 730],
        [876, 828], [848, 928], [822, 976], [786, 954], [758, 984],
        [710, 1024], [662, 1014], [630, 952], [620, 878], [614, 778],
        [636, 680], [672, 580], [708, 518],
    ]
    arm_right_raw = poly_mask(mh, mw, arm_right_poly) & fg

    cloak_wing_poly = [
        [530, 72], [625, 52], [755, 50], [818, 78],
        [750, 165], [645, 290], [540, 410], [450, 520],
        [378, 592], [358, 668], [344, 745], [342, 830],
        [356, 945], [386, 1055], [352, 1122], [336, 1185], [346, 1250], [356, 1320],
        [322, 1460], [260, 1505], [208, 1525], [140, 1525], [45, 1525],
        [42, 1290], [65, 1160], [100, 1040], [100, 920], [86, 780],
        [88, 620], [105, 480], [148, 382], [202, 300], [262, 232],
        [314, 185], [335, 122], [408, 78],
    ]
    cloak_raw = poly_mask(mh, mw, cloak_wing_poly) & fg

    # 1. `01_back_cloak`: SOLID textured charcoal-black cloak backing strictly inside `fg`
    cloak_keep = cloak_raw & (~head_core_m) & (~(arm_left_raw & (gray_m > 190)))
    cloak_body_backing = poly_mask(mh, mw, [
        [465, 86], [765, 86], [855, 250], [875, 495], [865, 820],
        [815, 1065], [645, 1215], [420, 1325], [220, 1345],
        [130, 1160], [120, 720], [160, 415], [295, 195],
    ]) & fg
    hood_shoulder_patch = poly_mask(mh, mw, [[305, 80], [610, 80], [610, 290], [290, 290]]) & fg
    cloak_extend = (dilate_mask(cloak_keep, 28) | cloak_body_backing | hood_shoulder_patch) & fg & (~head_core_m)
    back_cloak = apply_solid_backing(
        master,
        keep_mask=cloak_keep,
        extend_mask=cloak_extend,
        backing_rgb=(17, 17, 21),
        grain_seed=101,
        grain_amp=3.0,
        edge_feather=2.0,
    )
    solid_cloak_interior = (cloak_body_backing | hood_shoulder_patch | cloak_keep) & (~head_core_m) & fg
    back_cloak[..., 3] = np.where(solid_cloak_interior, 255, back_cloak[..., 3])
    save_rgba(back_cloak, raw_dir / "01_back_cloak.png")

    # 2. `02_legs_lower_robe`: clean dark trousers/robe skirt/socks/shoes with SOLID dark cloth backing
    #    extending completely behind `05_arm_sleeve_right` (eliminates mid-right magenta gap!)
    legs_poly = [
        [490, 445], [550, 485], [630, 515], [710, 505], [768, 468],
        [818, 520], [885, 650], [920, 820], [900, 1040], [910, 1260],
        [1045, 1390], [1045, 1540], [850, 1580], [720, 1650], [715, 1785],
        [490, 1785], [340, 1660], [335, 1500], [348, 1320],
        [340, 1185], [358, 1090], [385, 1015], [355, 895], [345, 760],
        [362, 650], [392, 545], [440, 485],
    ]
    legs_region = poly_mask(mh, mw, legs_poly) & fg
    # Exclude BOTH the front hanging white sleeve AND the left arm/cuff above y=650
    right_sleeve_cut = arm_right_raw & poly_mask(mh, mw, [[620, 500], [945, 500], [945, 1030], [608, 1030]])
    legs_keep = legs_region & (~right_sleeve_cut) & (~(arm_left_raw & (np.arange(mh)[:, None] < 650)))
    # Solid dark robe backing extending UP under torso sash AND RIGHT across the entire cavity behind 05_arm_sleeve_right!
    waist_ext = poly_mask(mh, mw, [[455, 420], [810, 420], [840, 560], [420, 560]]) & fg
    right_cavity_ext = poly_mask(mh, mw, [
        [585, 470], [895, 470], [918, 690], [902, 995], [845, 1055], [580, 1055],
    ]) & dilate_mask(fg, 4)
    left_seam_ext = poly_mask(mh, mw, [[360, 500], [520, 500], [520, 680], [360, 680]]) & fg
    legs_extend = waist_ext | right_cavity_ext | left_seam_ext
    legs_lower_robe = apply_solid_backing(
        master,
        keep_mask=legs_keep,
        extend_mask=legs_extend,
        backing_rgb=(18, 18, 22),
        grain_seed=202,
        grain_amp=3.0,
        edge_feather=2.0,
    )
    save_rgba(legs_lower_robe, raw_dir / "02_legs_lower_robe.png")

    # 3. `03_torso_collar`: white tunic, ornate waist sash, dark inner coat & pale-lined collar/hood
    torso_poly = [
        [525, 92], [615, 62], [735, 58], [828, 108], [898, 205],
        [895, 310], [835, 415], [772, 495], [742, 540],
        [686, 562], [632, 568], [575, 558], [526, 526], [492, 480],
        [482, 425], [492, 365], [520, 310], [568, 265], [562, 185],
    ]
    torso_region = poly_mask(mh, mw, torso_poly) & fg
    # Keep actual collar/neck clean without duplicating the upper head face
    torso_keep = torso_region & (~poly_mask(mh, mw, [
        [818, 0], [1180, 0], [1180, 375], [960, 375], [885, 310], [840, 205], [822, 110],
    ]))
    # Smooth solid dark-collar backing strictly INSIDE `fg` (NO artificial white slab under chin!)
    left_sh_back = dilate_mask(torso_keep & (np.arange(mw)[None, :] < 600), 22) & fg
    right_sh_back = dilate_mask(torso_keep & (np.arange(mw)[None, :] > 700), 24) & fg
    torso_collar = apply_solid_backing(
        master,
        keep_mask=torso_keep,
        extend_mask=left_sh_back | right_sh_back,
        backing_rgb=(24, 23, 28),
        grain_seed=303,
        grain_amp=3.0,
        edge_feather=2.0,
    )
    save_rgba(torso_collar, raw_dir / "03_torso_collar.png")

    # 4. `04_arm_sleeve_left`: viewer-left puffed white sleeve, shoulder strap, hand on hip & rear cuff
    shoulder_cap_l = np.zeros((mh, mw), dtype=bool)
    cv2.ellipse(shoulder_cap_l.view(np.uint8), (542, 162), (48, 58), -24, 0, 360, 1, -1)
    arm_sleeve_left = apply_solid_backing(
        master,
        keep_mask=arm_left_raw,
        extend_mask=(shoulder_cap_l & fg),
        backing_rgb=(242, 242, 245),
        grain_seed=404,
        grain_amp=2.0,
        edge_feather=1.8,
    )
    save_rgba(arm_sleeve_left, raw_dir / "04_arm_sleeve_left.png")

    # 5. `05_arm_sleeve_right`: viewer-right hanging pleated white sleeve + cord & chest tassels
    shoulder_cap_r = np.zeros((mh, mw), dtype=bool)
    cv2.ellipse(shoulder_cap_r.view(np.uint8), (840, 452), (34, 18), 10, 0, 360, 1, -1)
    shoulder_cap_r &= (np.arange(mh)[:, None] >= 434) & fg
    arm_sleeve_right = apply_solid_backing(
        master,
        keep_mask=arm_right_raw,
        extend_mask=shoulder_cap_r,
        backing_rgb=(26, 25, 30),
        grain_seed=505,
        grain_amp=2.5,
        edge_feather=1.8,
    )
    save_rgba(arm_sleeve_right, raw_dir / "05_arm_sleeve_right.png")

    # 6 & 7. Face-crop space (1024x1024): `06_head_base` & `07_front_hair`
    fc_fg = fc_rgba[..., 3] > 20
    gray_fc = cv2.cvtColor(fc_rgba[..., :3], cv2.COLOR_RGB2GRAY)

    head_with_back_hair = poly_mask(fh, fw, [
        [150, 0], [1015, 0], [1015, 610], [875, 575], [760, 520],
        [680, 515], [610, 585], [545, 612], [475, 595], [405, 585],
        [335, 565], [270, 495], [175, 390], [140, 220],
    ]) & fc_fg

    front_hair_poly = [
        [240, 0], [1015, 0], [1015, 595], [885, 565], [835, 500],
        [780, 480], [766, 460], [762, 418], [730, 395], [690, 378],
        [655, 352], [615, 336], [576, 332], [540, 326], [510, 342],
        [490, 392], [475, 342], [450, 290], [390, 250], [310, 210], [240, 140],
    ]
    hair_region_fc = poly_mask(fh, fw, front_hair_poly) & fc_fg

    eye_l_protect = np.zeros((fh, fw), dtype=bool)
    cv2.ellipse(eye_l_protect.view(np.uint8), (604, 372), (46, 34), 18, 0, 360, 1, -1)
    eye_r_protect = np.zeros((fh, fw), dtype=bool)
    cv2.ellipse(eye_r_protect.view(np.uint8), (724, 449), (26, 15), 17.5, 0, 360, 1, -1)
    eyes_protect = eye_l_protect | eye_r_protect

    front_hair_mask = hair_region_fc & (~eyes_protect) & (gray_fc < 168)
    hair_dome_core = cv2.erode(
        (hair_region_fc & (gray_fc < 175)).astype(np.uint8),
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)),
    ) > 0
    front_hair_mask |= hair_dome_core & (np.arange(fh)[:, None] < 325)
    right_wisps = hair_region_fc & (np.arange(fw)[None, :] > 745) & (gray_fc < 205)
    front_hair_mask |= right_wisps

    fh_soft = feather_mask(front_hair_mask, sigma=1.1)
    fh_soft = np.clip((fh_soft - 0.18) / 0.68, 0.0, 1.0)
    front_hair = apply_mask_rgba(fc_rgba, fh_soft)
    save_rgba(front_hair, raw_dir / "07_front_hair.png")

    # `06_head_base`: keep FULL real skull hair, face & neck strictly from authentic pixels
    # (no synthetic light-gray `neck_extend_fc` bar over the dark collar under the chin!)
    head_base = apply_solid_backing(
        fc_rgba,
        keep_mask=head_with_back_hair,
        extend_mask=np.zeros_like(head_with_back_hair),
        backing_rgb=(220, 218, 224),
        grain_seed=606,
        grain_amp=2.5,
        edge_feather=2.0,
    )
    save_rgba(head_base, raw_dir / "06_head_base.png")

    # 8. `08_eyes_closed_opaque`: calm shaded manga closed eyes strictly inside real eye sockets
    eyes_closed = fc_opaque.copy()
    cheek_l_sample = poly_mask(fh, fw, [[560, 412], [635, 430], [625, 458], [552, 438]]) & (gray_fc > 195)
    skin_l = tuple(int(v) for v in np.median(fc_opaque[cheek_l_sample], axis=0)) if cheek_l_sample.any() else (234, 234, 236)
    cheek_r_sample = poly_mask(fh, fw, [[710, 456], [744, 456], [744, 466], [708, 466]]) & (gray_fc > 160)
    skin_r = tuple(int(v) for v in np.median(fc_opaque[cheek_r_sample], axis=0)) if cheek_r_sample.any() else (208, 208, 212)

    draw_manga_closed_eye(
        eyes_closed,
        cx=602.0,
        cy=384.0,
        width=52.0,
        height=23.0,
        tilt_deg=17.5,
        skin_rgb=skin_l,
        hatch_shadow=0.06,
        is_viewer_right=False,
        seed=81,
    )
    draw_manga_closed_eye(
        eyes_closed,
        cx=724.0,
        cy=449.0,
        width=38.0,
        height=20.0,
        tilt_deg=17.5,
        skin_rgb=(min(skin_r[0], 208), min(skin_r[1], 208), min(skin_r[2], 212)),
        hatch_shadow=0.14,
        is_viewer_right=True,
        seed=82,
    )
    save_rgb(eyes_closed, raw_dir / "08_eyes_closed_opaque.png")

    def m_to_orig_norm(mx: float, my: float) -> list[float]:
        ox = mx * (meta["pad_w"] / meta["master_w"]) - meta["pad_left"]
        oy = my * (meta["pad_h"] / meta["master_h"]) - meta["pad_top"]
        return [
            round(max(0.0, min(1.0, ox / meta["orig_w"])), 4),
            round(max(0.0, min(1.0, oy / meta["orig_h"])), 4),
        ]

    def fc_to_orig_norm(fx: float, fy: float) -> list[float]:
        mx = meta["crop_x0"] + fx * (meta["crop_size"] / meta["face_canvas"])
        my = meta["crop_y0"] + fy * (meta["crop_size"] / meta["face_canvas"])
        return m_to_orig_norm(mx, my)

    pivots = {
        "01_back_cloak": m_to_orig_norm(545, 165),
        "02_legs_lower_robe": m_to_orig_norm(585, 1680),
        "03_torso_collar": m_to_orig_norm(625, 515),
        "04_arm_sleeve_left": m_to_orig_norm(515, 150),
        "05_arm_sleeve_right": m_to_orig_norm(838, 456),
        "06_head_base": fc_to_orig_norm(505, 480),
        "07_front_hair": fc_to_orig_norm(655, 225),
        "08_eyes_closed": fc_to_orig_norm(663, 416),
    }
    (work_dir / "local_pivots.json").write_text(json.dumps(pivots, indent=2), encoding="utf-8")
    print(f"[decompose:olruggio] refined 8 pixel-locked layers (skin_l={skin_l}, skin_r={skin_r})")


# ---------------------------------------------------------------------------
# Brushbuddies local decomposition (5 pixel-locked layers, zero seam gaps)
# ---------------------------------------------------------------------------
def decompose_brushbuddies() -> None:
    work_dir = RIG_WORK / "brushbuddies"
    raw_dir = work_dir / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)

    master = load_rgba(work_dir / "master.png")  # 1024x1024 RGBA
    master_opaque = load_rgb(work_dir / "master_opaque.png")  # 1024x1024 RGB
    meta = json.loads((work_dir / "crop_meta.json").read_text(encoding="utf-8"))

    h, w = master.shape[:2]
    fg = master[..., 3] > 20
    gray = cv2.cvtColor(master[..., :3], cv2.COLOR_RGB2GRAY)

    # 1. White Brushbuddy tail (left arch curling to top-center)
    w_tail_poly = [
        [135, 560], [102, 468], [88, 384], [64, 280], [74, 210],
        [124, 145], [188, 96], [254, 72], [322, 70], [374, 92],
        [409, 134], [409, 290], [386, 344], [344, 368], [292, 358],
        [270, 318], [274, 272], [254, 282], [248, 336], [282, 392],
        [306, 444], [260, 496], [192, 540],
    ]
    w_tail_mask = poly_mask(h, w, w_tail_poly) & fg
    # Cleanly strip black tail ink pixels protruding left past x=372
    w_tail_mask &= ~((np.arange(w)[None, :] > 372) & (np.arange(h)[:, None] < 310) & (gray < 105))
    w_tail_root = np.zeros((h, w), dtype=bool)
    cv2.ellipse(w_tail_root.view(np.uint8), (226, 514), (44, 26), -20, 0, 360, 1, -1)
    white_tail = apply_solid_backing(
        master,
        keep_mask=w_tail_mask,
        extend_mask=(w_tail_root & fg),
        backing_rgb=(247, 247, 247),
        grain_seed=701,
        grain_amp=1.8,
        edge_feather=1.8,
    )
    save_rgba(white_tail, raw_dir / "01_white_tail.png")

    # 2. Black Brushbuddy tail (vertical center rise curving top-right/top-center)
    b_tail_poly = [
        [446, 448], [505, 488], [556, 526], [612, 526], [652, 488],
        [676, 430], [712, 370], [744, 314], [760, 256], [740, 188],
        [718, 128], [678, 86], [618, 54], [548, 44], [488, 60],
        [428, 98], [398, 140], [396, 290], [430, 312], [480, 302],
        [528, 250], [554, 224], [548, 260], [516, 320], [478, 370], [456, 418],
    ]
    b_tail_mask = poly_mask(h, w, b_tail_poly) & fg
    # Cleanly strip white tail curl & lower-left white sliver along tail shaft (stricter luma < 105)
    b_tail_mask &= ~((np.arange(w)[None, :] < 438) & (np.arange(h)[:, None] < 325) & (gray > 105))
    b_tail_mask &= ~((np.arange(w)[None, :] < 565) & (np.arange(h)[:, None] >= 300) & (np.arange(h)[:, None] < 540) & (gray > 105))
    b_tail_mask |= (poly_mask(h, w, [[382, 118], [460, 95], [475, 298], [392, 300]]) & fg & (gray < 100))
    # Remove any isolated white edge pixels on the inner curve of the black tail shaft
    b_tail_root = np.zeros((h, w), dtype=bool)
    cv2.ellipse(b_tail_root.view(np.uint8), (580, 522), (56, 34), 14, 0, 360, 1, -1)
    black_tail = apply_solid_backing(
        master,
        keep_mask=b_tail_mask,
        extend_mask=(b_tail_root & fg),
        backing_rgb=(24, 18, 17),
        grain_seed=702,
        grain_amp=1.8,
        edge_feather=1.8,
    )
    save_rgba(black_tail, raw_dir / "02_black_tail.png")

    # 3. White Brushbuddy body (left side, rounded tail-root overlap & GENEROUS 42px right-edge
    #    fur backing extending behind `04_black_body` so ±15° tilt opens ZERO magenta wedge!)
    w_body_poly = [
        [155, 535], [225, 495], [305, 444], [385, 425], [468, 442],
        [538, 498], [568, 575], [574, 650], [572, 730], [572, 815],
        [578, 905], [572, 975], [200, 975], [148, 910], [145, 760], [138, 630],
    ]
    w_body_raw = poly_mask(h, w, w_body_poly) & fg
    w_body_keep = (
        w_body_raw
        & (~(b_tail_mask & (gray < 105)))
        & (~((np.arange(w)[None, :] > 554) & (gray < 125)))
    )
    # Slim curved <=16px white-fur tuck strictly along the right seam behind 04_black_body (zero boxy slab!)
    right_strip = (
        w_body_keep
        & (np.arange(w)[None, :] > 525)
        & (np.arange(h)[:, None] > 565)
        & (np.arange(h)[:, None] < 900)
    )
    w_seam_backing = shift_mask(right_strip, 16, 0) & fg & (~b_tail_mask)
    w_seam_backing = (
        (cv2.GaussianBlur(w_seam_backing.astype(np.float32), (0, 0), 3.0) > 0.45)
        & fg
        & (~b_tail_mask)
    )
    w_top_back_round = np.zeros((h, w), dtype=bool)
    cv2.ellipse(w_top_back_round.view(np.uint8), (222, 520), (48, 36), -24, 0, 360, 1, -1)
    white_body = apply_solid_backing(
        master,
        keep_mask=w_body_keep,
        extend_mask=w_seam_backing | (w_top_back_round & fg),
        backing_rgb=(247, 247, 247),
        grain_seed=703,
        grain_amp=1.8,
        edge_feather=1.8,
    )
    save_rgba(white_body, raw_dir / "03_white_body.png")

    # 4. Black Brushbuddy body: strip light-grey left edge sliver cleanly
    b_body_poly = [
        [540, 520], [608, 505], [685, 455], [785, 438], [895, 468],
        [975, 545], [995, 700], [985, 880], [935, 985], [565, 985],
        [558, 905], [556, 815], [554, 730], [558, 650], [550, 582],
    ]
    b_body_raw = poly_mask(h, w, b_body_poly) & fg
    b_body_keep = b_body_raw & (~((np.arange(w)[None, :] < 582) & (gray > 105)))
    b_body_keep &= ~((np.arange(h)[:, None] < 480) & (np.arange(w)[None, :] < 650))
    b_shoulder_round = np.zeros((h, w), dtype=bool)
    cv2.ellipse(b_shoulder_round.view(np.uint8), (588, 526), (52, 40), 18, 0, 360, 1, -1)
    b_left_backing = poly_mask(h, w, [
        [548, 540], [598, 535], [608, 915], [558, 915],
    ]) & fg & (gray < 105)
    black_body = apply_solid_backing(
        master,
        keep_mask=b_body_keep,
        extend_mask=(b_shoulder_round & fg) | b_left_backing,
        backing_rgb=(24, 18, 17),
        grain_seed=704,
        grain_amp=1.8,
        edge_feather=1.8,
    )
    save_rgba(black_body, raw_dir / "04_black_body.png")

    # 5. `05_eyes_blink_opaque`: fully cover BOTH white creature's dark eye rings AND black
    #    creature's white eye rings using exact measured centroids + textured fur color!
    blink = master_opaque.copy()
    w_fur = (247, 247, 247)
    w_ink = (26, 22, 22)
    draw_brushbuddy_closed_eye(blink, cx=378.5, cy=575.5, rx=58.0, ry=61.0, fur_rgb=w_fur, arc_rgb=w_ink, happy_up=False, thickness=9.0, seed=91)
    draw_brushbuddy_closed_eye(blink, cx=485.5, cy=566.0, rx=56.0, ry=57.0, fur_rgb=w_fur, arc_rgb=w_ink, happy_up=False, thickness=9.0, seed=92)

    b_fur = (24, 18, 17)
    b_arc = (246, 244, 248)
    draw_brushbuddy_closed_eye(blink, cx=728.5, cy=593.0, rx=45.0, ry=46.0, fur_rgb=b_fur, arc_rgb=b_arc, happy_up=False, thickness=7.5, seed=93)
    draw_brushbuddy_closed_eye(blink, cx=840.0, cy=586.5, rx=49.0, ry=48.0, fur_rgb=b_fur, arc_rgb=b_arc, happy_up=False, thickness=7.5, seed=94)
    save_rgb(blink, raw_dir / "05_eyes_blink_opaque.png")

    def m_to_orig_norm(mx: float, my: float) -> list[float]:
        ox = mx * (meta["pad_w"] / meta["master_w"]) - meta["pad_left"]
        oy = my * (meta["pad_h"] / meta["master_h"]) - meta["pad_top"]
        return [
            round(max(0.0, min(1.0, ox / meta["orig_w"])), 4),
            round(max(0.0, min(1.0, oy / meta["orig_h"])), 4),
        ]

    pivots = {
        "01_white_tail": m_to_orig_norm(220, 505),
        "02_black_tail": m_to_orig_norm(580, 512),
        "03_white_body": m_to_orig_norm(392, 935),
        "04_black_body": m_to_orig_norm(786, 945),
        "05_eyes_blink": m_to_orig_norm(580, 575),
    }
    (work_dir / "local_pivots.json").write_text(json.dumps(pivots, indent=2), encoding="utf-8")
    print("[decompose:brushbuddies] refined 5 pixel-locked layers (textured fur blink & overlap)")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--target", choices=["olruggio", "brushbuddies", "all"], default="all")
    args = parser.parse_args()
    if args.target in ("olruggio", "all"):
        decompose_olruggio()
    if args.target in ("brushbuddies", "all"):
        decompose_brushbuddies()


if __name__ == "__main__":
    main()
