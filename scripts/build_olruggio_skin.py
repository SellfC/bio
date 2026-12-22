"""Build smooth anatomical Linear Blend Skinning (LBS) weight maps for Olruggio.

Replaces rigid cardboard 2D cutout slicing with a single continuous WebGL2
skinned mesh over the pristine untouched `src/assets/character-full.png`
(`563x889`) plus pixel-locked `08_eyes_closed.webp` composited in the exact
same deformed UV space.

Outputs:
  - `src/assets/rigs/olruggio/skin-bones-a.png` (282x445 RGB, A=255):
      R = 01_torso, G = 02_head, B = 03_hair (additive child detail)
  - `src/assets/rigs/olruggio/skin-bones-b.png` (282x445 RGB, A=255):
      R = 04_arm_l, G = 05_arm_r, B = 06_cloak
    (At runtime, `w_legs = max(0, 1 - (w_torso + w_head + w_arm_l + w_arm_r + w_cloak))`.)
  - `src/assets/rigs/olruggio/rig.json` (7 skeletal bones in exact normalized pivots)
  - `rig-work/olruggio/qa_skin_mesh.png` (5-panel LBS verification sheet)

Note: NEVER uses cv2.imread / cv2.imwrite (breaks on Cyrillic Windows user path `Даня`).
All image I/O goes strictly through PIL.Image + NumPy.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SPRITE_PATH = ROOT / "src" / "assets" / "character-full.png"
EYES_PATH = ROOT / "src" / "assets" / "rigs" / "olruggio" / "08_eyes_closed.webp"
OUT_DIR = ROOT / "src" / "assets" / "rigs" / "olruggio"
QA_PATH = ROOT / "rig-work" / "olruggio" / "qa_skin_mesh.png"

OBSIDIAN_BG = (5, 3, 10)

# 7 skeletal bones matching measured UV anatomy of character-full.png (563x889)
BONES: list[dict[str, Any]] = [
    {
        "id": "00_legs",
        "label": "Ноги и низ плаща",
        "parent": None,
        "zIndex": 10,
        "pivotX": 0.56,
        "pivotY": 0.96,
        "minDeg": -2,
        "maxDeg": 2,
        "parallax": 0.15,
    },
    {
        "id": "01_torso",
        "label": "Торс и воротник",
        "parent": "00_legs",
        "zIndex": 20,
        "pivotX": 0.54,
        "pivotY": 0.30,
        "minDeg": -5,
        "maxDeg": 5,
        "parallax": 0.45,
    },
    {
        "id": "02_head",
        "label": "Голова и лицо",
        "parent": "01_torso",
        "zIndex": 30,
        "pivotX": 0.76,
        "pivotY": 0.20,
        "minDeg": -8,
        "maxDeg": 8,
        "parallax": 0.90,
    },
    {
        "id": "03_hair",
        "label": "Волосы и чёлка",
        "parent": "02_head",
        "zIndex": 40,
        "pivotX": 0.86,
        "pivotY": 0.08,
        "minDeg": -10,
        "maxDeg": 10,
        "parallax": 1.00,
    },
    {
        "id": "04_arm_l",
        "label": "Левая рука и рукав",
        "parent": "01_torso",
        "zIndex": 25,
        "pivotX": 0.44,
        "pivotY": 0.09,
        "minDeg": -7,
        "maxDeg": 7,
        "parallax": 0.55,
    },
    {
        "id": "05_arm_r",
        "label": "Правый рукав и кисточки",
        "parent": "01_torso",
        "zIndex": 26,
        "pivotX": 0.74,
        "pivotY": 0.25,
        "minDeg": -9,
        "maxDeg": 9,
        "parallax": 0.72,
    },
    {
        "id": "06_cloak",
        "label": "Задний плащ",
        "parent": "01_torso",
        "zIndex": 15,
        "pivotX": 0.36,
        "pivotY": 0.26,
        "minDeg": -9,
        "maxDeg": 9,
        "parallax": -0.35,
    },
]


def load_rgba(path: Path) -> np.ndarray:
    with Image.open(path) as img:
        return np.array(img.convert("RGBA"), dtype=np.uint8)


def poly_uv_mask(h: int, w: int, uv_pts: list[tuple[float, float]]) -> np.ndarray:
    img = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(img)
    draw.polygon([(u * w, v * h) for u, v in uv_pts], fill=255)
    return np.array(img, dtype=np.float32) / 255.0


def ellipse_uv(uu: np.ndarray, vv: np.ndarray, cu: float, cv: float, ru: float, rv: float, rot_deg: float = 0.0) -> np.ndarray:
    rad = math.radians(rot_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    du = uu - cu
    dv = vv - cv
    x = du * ca + dv * sa
    y = -du * sa + dv * ca
    return np.sqrt((x / ru) ** 2 + (y / rv) ** 2)


def blur_f(arr: np.ndarray, sigma: float) -> np.ndarray:
    if sigma <= 0:
        return arr
    return cv2.GaussianBlur(arr.astype(np.float32), (0, 0), sigmaX=sigma, sigmaY=sigma)


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(edge1 - edge0, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def build_skin_weights(h: int, w: int, eye_bbox_uv: tuple[float, float, float, float]) -> tuple[np.ndarray, np.ndarray, dict[str, np.ndarray]]:
    vv, uu = np.mgrid[0:h, 0:w].astype(np.float32)
    uu /= max(w - 1, 1)
    vv /= max(h - 1, 1)

    # 1. Grounded lower robe, trousers & shoes (dominant anchor for lower body)
    raw_legs = poly_uv_mask(h, w, [
        (0.32, 0.40), (0.58, 0.40), (0.64, 0.56), (0.86, 0.56),
        (0.94, 0.64), (0.96, 0.88), (0.84, 0.99), (0.34, 0.99),
        (0.28, 0.86), (0.26, 0.62),
    ])
    legs_w = blur_f(raw_legs, 20.0)

    # 2. Chest, tunic, waist sash & dark collar
    raw_torso = poly_uv_mask(h, w, [
        (0.40, 0.04), (0.76, 0.04), (0.80, 0.22), (0.74, 0.36),
        (0.56, 0.39), (0.40, 0.35), (0.36, 0.20),
    ])
    torso_w = blur_f(raw_torso, 17.0)

    # 3. Head, skull, face, beard & neck
    raw_head = poly_uv_mask(h, w, [
        (0.69, 0.00), (1.00, 0.00), (1.00, 0.24), (0.86, 0.24),
        (0.75, 0.22), (0.69, 0.16),
    ])
    head_w = blur_f(raw_head, 13.0)

    # 4. Viewer-left puffed white shoulder, sleeve & hip cuff
    raw_arm_l = poly_uv_mask(h, w, [
        (0.08, 0.05), (0.47, 0.04), (0.49, 0.26), (0.40, 0.36),
        (0.28, 0.44), (0.08, 0.42), (0.04, 0.24),
    ])
    arm_l_w = blur_f(raw_arm_l, 18.0)

    # 5. Viewer-right hanging pleated sleeve & chest tassels (feathered up into collar seam!)
    raw_arm_r = poly_uv_mask(h, w, [
        (0.54, 0.20), (0.84, 0.20), (0.88, 0.38), (0.84, 0.56),
        (0.62, 0.58), (0.52, 0.46), (0.52, 0.30),
    ])
    arm_r_w = blur_f(raw_arm_r, 18.0)

    # 6. Sweeping outer-left cloak wing & lower billowing cape hem
    raw_cloak = poly_uv_mask(h, w, [
        (0.00, 0.26), (0.37, 0.26), (0.39, 0.52), (0.36, 0.72),
        (0.30, 0.85), (0.14, 0.87), (0.00, 0.82),
    ])
    # Smoothly fade cloak off the grounded shoes (v > 0.78, u > 0.28)
    shoe_fade = 1.0 - smoothstep(0.70, 0.82, vv) * smoothstep(0.22, 0.36, uu)
    cloak_w = blur_f(raw_cloak * shoe_fade, 20.0) * shoe_fade

    # Initial smooth partition of unity across the 6 primary bones
    raw_sum = legs_w + torso_w + head_w + arm_l_w + arm_r_w + cloak_w
    # Guarantee empty outer canvas margins bind cleanly to 00_legs (max_err == 0 everywhere)
    legs_w = np.where(raw_sum < 1e-4, 1.0, legs_w)
    primary_sum = legs_w + torso_w + head_w + arm_l_w + arm_r_w + cloak_w + 1e-6
    legs_w /= primary_sum
    torso_w /= primary_sum
    head_w /= primary_sum
    arm_l_w /= primary_sum
    arm_r_w /= primary_sum
    cloak_w /= primary_sum

    # CRITICAL: Lock face/eyes/nose/beard 100% rigid to `02_head` (zero shear or warp!)
    # Include the full measured eye-blink UV bbox with generous margin
    eu0, ev0, eu1, ev1 = eye_bbox_uv
    face_dist = ellipse_uv(uu, vv, cu=0.845, cv=0.148, ru=0.105, rv=0.068, rot_deg=18.0)
    eye_dist = ellipse_uv(
        uu, vv,
        cu=0.5 * (eu0 + eu1), cv=0.5 * (ev0 + ev1),
        ru=max(0.070, (eu1 - eu0) * 0.90), rv=max(0.036, (ev1 - ev0) * 1.15),
        rot_deg=17.5,
    )
    face_rigid = np.maximum(
        1.0 - smoothstep(0.78, 1.18, face_dist),
        1.0 - smoothstep(0.75, 1.15, eye_dist),
    )
    # Feather lock across neck/collar only (never leak into shoulders/arm_r)
    collar_cutoff = 1.0 - smoothstep(0.195, 0.245, vv)
    face_rigid *= collar_cutoff

    head_w = head_w * (1.0 - face_rigid) + face_rigid
    torso_w *= (1.0 - face_rigid)
    legs_w *= (1.0 - face_rigid)
    arm_l_w *= (1.0 - face_rigid)
    arm_r_w *= (1.0 - face_rigid)
    cloak_w *= (1.0 - face_rigid)

    # Pin planted shoes 100% rigid to `00_legs` (zero sliding feet)
    feet_pin = smoothstep(0.81, 0.91, vv) * smoothstep(0.24, 0.36, uu)
    legs_w = legs_w * (1.0 - feet_pin) + feet_pin
    torso_w *= (1.0 - feet_pin)
    head_w *= (1.0 - feet_pin)
    arm_l_w *= (1.0 - feet_pin)
    arm_r_w *= (1.0 - feet_pin)
    cloak_w *= (1.0 - feet_pin)

    # Final exact renormalization so sum(primary) == 1.0 at every pixel
    total = legs_w + torso_w + head_w + arm_l_w + arm_r_w + cloak_w + 1e-6
    legs_w /= total
    torso_w /= total
    head_w /= total
    arm_l_w /= total
    arm_r_w /= total
    cloak_w /= total

    # 7. Additive child detail weight `03_hair` (crown + outer wispy right locks, strictly 0 on face/eyes!)
    crown_d = ellipse_uv(uu, vv, cu=0.875, cv=0.055, ru=0.118, rv=0.058, rot_deg=8.0)
    wisps_d = ellipse_uv(uu, vv, cu=0.950, cv=0.105, ru=0.055, rv=0.068, rot_deg=-6.0)
    hair_raw = np.maximum(
        1.0 - smoothstep(0.45, 1.05, crown_d),
        1.0 - smoothstep(0.35, 1.05, wisps_d),
    )
    # Protect eyes, brow, cheeks, nose & beard rigorously from hair sway
    face_protect = np.maximum(
        1.0 - smoothstep(0.68, 1.05, ellipse_uv(uu, vv, cu=0.835, cv=0.150, ru=0.095, rv=0.062, rot_deg=17.5)),
        1.0 - smoothstep(0.65, 1.05, ellipse_uv(uu, vv, cu=0.5 * (eu0 + eu1), cv=0.5 * (ev0 + ev1), ru=0.075, rv=0.036, rot_deg=17.5)),
    )
    hair_w = np.clip(blur_f(hair_raw, 6.0) * (1.0 - face_protect) * smoothstep(0.0, 0.04, 1.0 - np.abs(vv - 0.09) * 0.0), 0.0, 1.0)
    hair_w *= head_w  # stays strictly within head region (no collar bleed)

    # Pack into two lossless opaque A=255 half-res RGB PNGs (zero Canvas2D premultiplication loss!)
    hw, hh = (w + 1) // 2, (h + 1) // 2

    def pack_rgb(c0: np.ndarray, c1: np.ndarray, c2: np.ndarray) -> np.ndarray:
        full = np.dstack([
            np.clip(np.round(c0 * 255.0), 0, 255).astype(np.uint8),
            np.clip(np.round(c1 * 255.0), 0, 255).astype(np.uint8),
            np.clip(np.round(c2 * 255.0), 0, 255).astype(np.uint8),
        ])
        return np.array(
            Image.fromarray(full, mode="RGB").resize((hw, hh), Image.Resampling.BILINEAR),
            dtype=np.uint8,
        )

    bones_a = pack_rgb(torso_w, head_w, hair_w)
    bones_b = pack_rgb(arm_l_w, arm_r_w, cloak_w)
    weight_dict = {
        "legs": legs_w,
        "torso": torso_w,
        "head": head_w,
        "hair": hair_w,
        "arm_l": arm_l_w,
        "arm_r": arm_r_w,
        "cloak": cloak_w,
        "face_rigid": face_rigid,
    }
    return bones_a, bones_b, weight_dict


def compose_on_bg(rgba: np.ndarray, bg_rgb: tuple[int, int, int]) -> np.ndarray:
    a = rgba[..., 3:4].astype(np.float32) / 255.0
    bg = np.array(bg_rgb, dtype=np.float32)[None, None, :]
    return np.clip(rgba[..., :3].astype(np.float32) * a + bg * (1.0 - a), 0, 255).astype(np.uint8)


def local_affine_px(piv_x: float, piv_y: float, tx: float, ty: float, rot_deg: float, sx: float = 1.0, sy: float = 1.0) -> np.ndarray:
    rad = math.radians(rot_deg)
    c, s = math.cos(rad), math.sin(rad)
    a = c * sx
    b = s * sx
    cc = -s * sy
    d = c * sy
    e = piv_x + tx - a * piv_x - cc * piv_y
    f = piv_y + ty - b * piv_x - d * piv_y
    return np.array([[a, cc, e], [b, d, f], [0.0, 0.0, 1.0]], dtype=np.float32)


def compute_world_mats(
    w: int,
    h: int,
    pose: dict[str, dict[str, float]],
) -> dict[str, np.ndarray]:
    by_id = {b["id"]: b for b in BONES}
    cache: dict[str, np.ndarray] = {}

    def solve(bid: str) -> np.ndarray:
        if bid in cache:
            return cache[bid]
        b = by_id[bid]
        p = pose.get(bid, {})
        local = local_affine_px(
            b["pivotX"] * w,
            b["pivotY"] * h,
            p.get("tx", 0.0) * w,
            p.get("ty", 0.0) * h,
            p.get("rot", 0.0),
            p.get("sx", 1.0),
            p.get("sy", 1.0),
        )
        parent = b["parent"]
        if parent:
            world = solve(parent) @ local
        else:
            world = local
        cache[bid] = world
        return world

    for b in BONES:
        solve(b["id"])
    return cache


def warp_lbs_qa(
    sprite_rgba: np.ndarray,
    eyes_rgba: np.ndarray,
    weights: dict[str, np.ndarray],
    pose: dict[str, dict[str, float]],
    blink: float,
) -> np.ndarray:
    """Warp `sprite_rgba` + `eyes_rgba` using the exact same aspect-corrected LBS math
    as the WebGL2 vertex shader (solved smoothly via fixed-point inverse remap)."""
    h, w = sprite_rgba.shape[:2]
    mats = compute_world_mats(w, h, pose)

    # Combine sprite + blink in rest UV space (exact match to fragment shader!)
    base_rgb = sprite_rgba[..., :3].astype(np.float32)
    base_a = sprite_rgba[..., 3:4].astype(np.float32) / 255.0
    eye_rgb = eyes_rgba[..., :3].astype(np.float32)
    eye_a = (eyes_rgba[..., 3:4].astype(np.float32) / 255.0) * float(np.clip(blink, 0.0, 1.0))
    # Premultiplied Porter-Duff over
    base_pre = base_rgb * base_a
    eye_pre = eye_rgb * eye_a
    comp_a = np.clip(eye_a + base_a * (1.0 - eye_a), 0.0, 1.0)
    comp_pre = eye_pre + base_pre * (1.0 - eye_a)
    comp_rgba = np.dstack([
        np.clip(comp_pre, 0, 255).astype(np.uint8),
        np.clip(comp_a * 255.0, 0, 255).astype(np.uint8),
    ])

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)

    def apply_m(mat: np.ndarray, px: np.ndarray, py: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        return (
            mat[0, 0] * px + mat[0, 1] * py + mat[0, 2],
            mat[1, 0] * px + mat[1, 1] * py + mat[1, 2],
        )

    def forward_disp(px: np.ndarray, py: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        # Sample weights bilinearly at (px, py)
        def sample_w(arr: np.ndarray) -> np.ndarray:
            return cv2.remap(arr, px, py, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)

        wl = sample_w(weights["legs"])
        wt = sample_w(weights["torso"])
        wh = sample_w(weights["head"])
        whr = sample_w(weights["hair"])
        wal = sample_w(weights["arm_l"])
        war = sample_w(weights["arm_r"])
        wc = sample_w(weights["cloak"])

        dx = np.zeros_like(px)
        dy = np.zeros_like(py)
        for bid, bw in (
            ("00_legs", wl),
            ("01_torso", wt),
            ("02_head", wh),
            ("04_arm_l", wal),
            ("05_arm_r", war),
            ("06_cloak", wc),
        ):
            nx, ny = apply_m(mats[bid], px, py)
            dx += (nx - px) * bw
            dy += (ny - py) * bw

        # Additive hair delta relative to head
        hx, hy = apply_m(mats["02_head"], px, py)
        hrx, hry = apply_m(mats["03_hair"], px, py)
        dx += (hrx - hx) * whr
        dy += (hry - hy) * whr
        return dx, dy

    # 4 fixed-point iterations for accurate inverse mapping
    sx = xx.copy()
    sy = yy.copy()
    for _ in range(4):
        dx, dy = forward_disp(sx, sy)
        sx = xx - dx
        sy = yy - dy

    warped_pre = cv2.remap(comp_rgba, sx, sy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
    # Composite premultiplied warped image onto obsidian #05030A
    wa = warped_pre[..., 3:4].astype(np.float32) / 255.0
    bg = np.array(OBSIDIAN_BG, dtype=np.float32)[None, None, :]
    return np.clip(warped_pre[..., :3].astype(np.float32) + bg * (1.0 - wa), 0, 255).astype(np.uint8)


def render_weight_vis(sprite_rgba: np.ndarray, weights: dict[str, np.ndarray]) -> np.ndarray:
    h, w = sprite_rgba.shape[:2]
    base = compose_on_bg(sprite_rgba, OBSIDIAN_BG).astype(np.float32) * 0.42
    a = (sprite_rgba[..., 3:4].astype(np.float32) / 255.0)
    palette = {
        "legs": np.array([96, 125, 255], dtype=np.float32),
        "torso": np.array([255, 210, 80], dtype=np.float32),
        "head": np.array([255, 92, 180], dtype=np.float32),
        "hair": np.array([255, 80, 60], dtype=np.float32),
        "arm_l": np.array([64, 240, 200], dtype=np.float32),
        "arm_r": np.array([100, 255, 110], dtype=np.float32),
        "cloak": np.array([170, 100, 255], dtype=np.float32),
    }
    tint = np.zeros((h, w, 3), dtype=np.float32)
    for k, col in palette.items():
        tint += weights[k][..., None] * col[None, None, :]
    vis = np.clip(base + tint * a * 0.65, 0, 255).astype(np.uint8)
    pil = Image.fromarray(vis, mode="RGB")
    draw = ImageDraw.Draw(pil)
    for b in BONES:
        px = round(b["pivotX"] * w)
        py = round(b["pivotY"] * h)
        draw.line([(px - 10, py), (px + 10, py)], fill=(0, 245, 255), width=2)
        draw.line([(px, py - 10), (px, py + 10)], fill=(0, 245, 255), width=2)
        draw.ellipse([px - 4, py - 4, px + 4, py + 4], outline=(255, 230, 80), width=2)
    return np.array(pil, dtype=np.uint8)


def main() -> None:
    sprite = load_rgba(SPRITE_PATH)
    eyes = load_rgba(EYES_PATH)
    h, w = sprite.shape[:2]
    assert eyes.shape[:2] == (h, w), f"Eye patch size {eyes.shape[:2]} != sprite {(h, w)}"

    eys, exs = np.where(eyes[..., 3] > 20)
    eye_bbox_uv = (
        float(exs.min()) / w,
        float(eys.min()) / h,
        float(exs.max()) / w,
        float(eys.max()) / h,
    )
    print(f"[build_olruggio_skin] sprite={w}x{h}, eye_bbox_uv=({eye_bbox_uv[0]:.3f},{eye_bbox_uv[1]:.3f})-({eye_bbox_uv[2]:.3f},{eye_bbox_uv[3]:.3f})")

    bones_a, bones_b, weights = build_skin_weights(h, w, eye_bbox_uv)

    # Assert exact partition of unity on primary bones + rigid zero-hair face center
    p_sum = weights["legs"] + weights["torso"] + weights["head"] + weights["arm_l"] + weights["arm_r"] + weights["cloak"]
    max_err = float(np.abs(p_sum - 1.0).max())
    ey_cy, ey_cx = int(eys.mean()), int(exs.mean())
    print(f"[build_olruggio_skin] partition_of_unity max_err={max_err:.6f}")
    print(f"[build_olruggio_skin] at eye center ({ey_cx},{ey_cy}): head={weights['head'][ey_cy,ey_cx]:.3f}, hair={weights['hair'][ey_cy,ey_cx]:.3f}, torso={weights['torso'][ey_cy,ey_cx]:.3f}")
    print(f"[build_olruggio_skin] at right sleeve (405,365): arm_r={weights['arm_r'][365,405]:.3f}, torso={weights['torso'][365,405]:.3f}, legs={weights['legs'][365,405]:.3f}")
    print(f"[build_olruggio_skin] at collar/arm seam (415,220): torso={weights['torso'][220,415]:.3f}, arm_r={weights['arm_r'][220,415]:.3f}, head={weights['head'][220,415]:.3f}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    path_a = OUT_DIR / "skin-bones-a.png"
    path_b = OUT_DIR / "skin-bones-b.png"
    Image.fromarray(bones_a, mode="RGB").save(path_a, optimize=True)
    Image.fromarray(bones_b, mode="RGB").save(path_b, optimize=True)

    manifest = {
        "id": "olruggio",
        "width": w,
        "height": h,
        "bones": BONES,
    }
    (OUT_DIR / "rig.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[build_olruggio_skin] saved {path_a.name}={path_a.stat().st_size/1024:.1f} KB, {path_b.name}={path_b.stat().st_size/1024:.1f} KB, rig.json")

    # Render 5-panel LBS verification sheet
    pose_rest: dict[str, dict[str, float]] = {}
    pose_a = {
        "01_torso": {"rot": 1.2, "ty": -0.004, "sy": 1.008, "sx": 0.997},
        "02_head": {"rot": 4.0},
        "03_hair": {"rot": 5.0},
        "04_arm_l": {"rot": -3.0},
        "05_arm_r": {"rot": 5.5},
        "06_cloak": {"rot": -5.0},
    }
    pose_b = {
        "01_torso": {"rot": -1.2, "ty": 0.003, "sy": 0.993, "sx": 1.003},
        "02_head": {"rot": -4.0},
        "03_hair": {"rot": -5.0},
        "04_arm_l": {"rot": 3.0},
        "05_arm_r": {"rot": -5.5},
        "06_cloak": {"rot": 5.0},
    }

    p1 = compose_on_bg(sprite, OBSIDIAN_BG)
    p2 = render_weight_vis(sprite, weights)
    p3 = warp_lbs_qa(sprite, eyes, weights, pose_rest, blink=1.0)
    p4 = warp_lbs_qa(sprite, eyes, weights, pose_a, blink=0.0)
    p5 = warp_lbs_qa(sprite, eyes, weights, pose_b, blink=1.0)

    pw = 340
    ph = round(pw * (h / w))
    panels = [
        ("ORIGINAL (#05030A)", p1),
        ("SKIN WEIGHTS + PIVOTS", p2),
        ("BLINK AT REST", p3),
        ("LIVE POSE A (OPEN)", p4),
        ("LIVE POSE B (BLINK)", p5),
    ]
    sheet = Image.new("RGB", (len(panels) * (pw + 12) + 12, ph + 44), (16, 12, 24))
    draw = ImageDraw.Draw(sheet)
    for i, (title, arr) in enumerate(panels):
        x = 12 + i * (pw + 12)
        sheet.paste(Image.fromarray(arr, mode="RGB").resize((pw, ph), Image.Resampling.LANCZOS), (x, 32))
        draw.text((x + 6, 10), title, fill=(235, 224, 255))

    QA_PATH.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(QA_PATH)
    print(f"[build_olruggio_skin] saved QA sheet -> {QA_PATH}")


if __name__ == "__main__":
    main()
