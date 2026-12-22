/**
 * Zero-dependency hierarchical 2D puppet rig engine for Canvas2D.
 *
 * Provides damped pendulum secondary physics, organic non-periodic blinking
 * (with occasional double-blinks), affine parent->child matrix propagation,
 * z-sorted painting with optional clip rects for asynchronous eye blinking,
 * and optional `?debug=1` pivot crosshairs.
 */

export interface RigEyeBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RigBoneDef {
  id: string;
  label: string;
  parent: string | null;
  zIndex: number;
  pivotX: number;
  pivotY: number;
  minDeg: number;
  maxDeg: number;
  parallax: number;
}

export interface RigManifest {
  id: string;
  width: number;
  height: number;
  eyeBoxes?: {
    white?: RigEyeBox | null;
    black?: RigEyeBox | null;
    primary?: RigEyeBox | null;
  };
  bones: RigBoneDef[];
}

export interface RigBoneTransform {
  rotRad: number;
  tx: number;
  ty: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
  clipRect?: RigEyeBox | null;
  /** Optional alternate bone whose world transform drives this clipped overlay */
  parentOverride?: string | null;
}

export interface RigDebugTuning {
  enabled: boolean;
  selectedBoneId: string | null;
  physicsScale: number;
  testAngleDeg: number;
  pivotOverrides: Record<string, { pivotX: number; pivotY: number }>;
}

/** Lightweight 2D affine matrix [a, b, c, d, e, f] matching CanvasRenderingContext2D.setTransform */
export type Affine2D = [number, number, number, number, number, number];

export function multiplyAffine(m1: Affine2D, m2: Affine2D, out: Affine2D): Affine2D {
  const a = m1[0] * m2[0] + m1[2] * m2[1];
  const b = m1[1] * m2[0] + m1[3] * m2[1];
  const c = m1[0] * m2[2] + m1[2] * m2[3];
  const d = m1[1] * m2[2] + m1[3] * m2[3];
  const e = m1[0] * m2[4] + m1[2] * m2[5] + m1[4];
  const f = m1[1] * m2[4] + m1[3] * m2[5] + m1[5];
  out[0] = a;
  out[1] = b;
  out[2] = c;
  out[3] = d;
  out[4] = e;
  out[5] = f;
  return out;
}

export function setLocalBoneMatrix(
  pivotPxX: number,
  pivotPxY: number,
  tx: number,
  ty: number,
  rotRad: number,
  scaleX: number,
  scaleY: number,
  out: Affine2D,
): Affine2D {
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  const a = cos * scaleX;
  const b = sin * scaleX;
  const c = -sin * scaleY;
  const d = cos * scaleY;
  out[0] = a;
  out[1] = b;
  out[2] = c;
  out[3] = d;
  out[4] = pivotPxX + tx - a * pivotPxX - c * pivotPxY;
  out[5] = pivotPxY + ty - b * pivotPxX - d * pivotPxY;
  return out;
}

export function createIdentityTransform(): RigBoneTransform {
  return {
    rotRad: 0,
    tx: 0,
    ty: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    clipRect: null,
    parentOverride: null,
  };
}

export function resetBoneTransform(t: RigBoneTransform): void {
  t.rotRad = 0;
  t.tx = 0;
  t.ty = 0;
  t.scaleX = 1;
  t.scaleY = 1;
  t.opacity = 1;
  t.clipRect = null;
  t.parentOverride = null;
}

export class DampedSpring {
  value = 0;
  velocity = 0;

  constructor(
    public stiffness: number,
    public damping: number,
    public minVal: number,
    public maxVal: number,
  ) {}

  impulse(deltaVelocity: number): void {
    this.velocity += deltaVelocity;
  }

  step(dt: number, target: number, externalForce = 0): number {
    const accel =
      (target - this.value) * this.stiffness -
      this.velocity * this.damping +
      externalForce;
    this.velocity += accel * dt;
    this.value += this.velocity * dt;

    if (this.value < this.minVal) {
      this.value = this.minVal;
      if (this.velocity < 0) this.velocity *= -0.18;
    } else if (this.value > this.maxVal) {
      this.value = this.maxVal;
      if (this.velocity > 0) this.velocity *= -0.18;
    }
    return this.value;
  }
}

/**
 * Organic non-periodic blink controller:
 *   - 3.2s..5.8s interval between blinks
 *   - ~22% chance of a quick double blink
 *   - 140ms smooth close->open eyelid curve (fast shut, soft reopen)
 */
export class BlinkController {
  private timer: number;
  private elapsedInBlink = -1;
  private pendingDouble = false;
  private readonly blinkDuration: number;
  private readonly minInterval: number;
  private readonly maxInterval: number;
  private readonly doubleChance: number;
  private readonly rng: () => number;

  constructor(options?: {
    minInterval?: number;
    maxInterval?: number;
    blinkDuration?: number;
    doubleChance?: number;
    initialDelay?: number;
    rng?: () => number;
  }) {
    this.minInterval = options?.minInterval ?? 3.2;
    this.maxInterval = options?.maxInterval ?? 5.8;
    this.blinkDuration = options?.blinkDuration ?? 0.14;
    this.doubleChance = options?.doubleChance ?? 0.22;
    this.rng = options?.rng ?? Math.random;
    this.timer =
      options?.initialDelay ??
      this.minInterval * (0.4 + this.rng() * 0.6);
  }

  step(dt: number): number {
    if (this.elapsedInBlink >= 0) {
      this.elapsedInBlink += dt;
      if (this.elapsedInBlink >= this.blinkDuration) {
        this.elapsedInBlink = -1;
        if (this.pendingDouble) {
          this.pendingDouble = false;
          this.timer = 0.085;
        } else {
          this.timer =
            this.minInterval + this.rng() * (this.maxInterval - this.minInterval);
        }
        return 0;
      }
      const p = this.elapsedInBlink / this.blinkDuration;
      // Fast close (0..0.34), brief hold (0.34..0.52), softer reopen (0.52..1)
      if (p < 0.34) {
        const u = p / 0.34;
        return u * u;
      }
      if (p < 0.52) {
        return 1;
      }
      const u = (p - 0.52) / 0.48;
      return Math.max(0, 1 - u * (2 - u));
    }

    this.timer -= dt;
    if (this.timer <= 0) {
      this.elapsedInBlink = 0;
      this.pendingDouble = this.rng() < this.doubleChance;
    }
    return 0;
  }

  triggerBlink(): void {
    if (this.elapsedInBlink < 0) {
      this.elapsedInBlink = 0;
      this.pendingDouble = false;
    }
  }
}

export interface DrawRigOptions {
  ctx: CanvasRenderingContext2D;
  canvasWidth: number;
  canvasHeight: number;
  manifest: RigManifest;
  images: Record<string, HTMLImageElement>;
  transforms: Record<string, RigBoneTransform>;
  debug?: RigDebugTuning;
  /** Reusable scratch buffers to keep rAF strictly allocation-free */
  worldCache: Record<string, Affine2D>;
  localScratch: Affine2D;
  sortedBones: RigBoneDef[];
  byIdCache?: Record<string, RigBoneDef>;
  computedCache?: Record<string, boolean>;
  /** Optional fractional padding on each canvas edge so swinging limbs never clip */
  insetPad?: number;
  /** Horizontal flip multiplier in [-1, 1] around canvas center (default 1) */
  facingScaleX?: number;
  extraOverlays?: Array<{
    imageId: string;
    boneId: string;
    opacity: number;
    clipRect: RigEyeBox;
  }>;
}

export function resolvePivot(
  bone: RigBoneDef,
  debug?: RigDebugTuning,
): { pivotX: number; pivotY: number } {
  const override = debug?.pivotOverrides[bone.id];
  if (override) return override;
  return { pivotX: bone.pivotX, pivotY: bone.pivotY };
}

/**
 * Draws the entire bone hierarchy with zero per-frame object allocations when caches are provided.
 */
export function drawRigHierarchy({
  ctx,
  canvasWidth,
  canvasHeight,
  manifest,
  images,
  transforms,
  debug,
  worldCache,
  localScratch,
  sortedBones,
  byIdCache,
  computedCache,
  insetPad,
  facingScaleX,
  extraOverlays,
}: DrawRigOptions): void {
  const w = canvasWidth;
  const h = canvasHeight;
  const pad = insetPad ?? 0;
  const padX = w * pad;
  const padY = h * pad;
  const innerW = Math.max(1, w - 2 * padX);
  const innerH = Math.max(1, h - 2 * padY);
  const sxFace = facingScaleX ?? 1;
  const halfW = w * 0.5;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);

  let byId: Record<string, RigBoneDef>;
  if (byIdCache) {
    byId = byIdCache;
  } else {
    byId = {};
    for (let i = 0; i < manifest.bones.length; i++) {
      const b = manifest.bones[i];
      byId[b.id] = b;
    }
  }

  let computed: Record<string, boolean>;
  if (computedCache) {
    computed = computedCache;
    for (let i = 0; i < manifest.bones.length; i++) {
      computed[manifest.bones[i].id] = false;
    }
  } else {
    computed = {};
  }
  const computeWorld = (boneId: string): Affine2D => {
    const existing = worldCache[boneId];
    if (computed[boneId] && existing) return existing;
    const bone = byId[boneId];
    const target = existing ?? (worldCache[boneId] = [1, 0, 0, 1, 0, 0]);
    if (!bone) {
      target[0] = 1;
      target[1] = 0;
      target[2] = 0;
      target[3] = 1;
      target[4] = 0;
      target[5] = 0;
      computed[boneId] = true;
      return target;
    }

    const tr = transforms[boneId];
    const piv = resolvePivot(bone, debug);
    const px = piv.pivotX * innerW;
    const py = piv.pivotY * innerH;
    const rot = tr ? tr.rotRad : 0;
    const tx = tr ? tr.tx * innerW : 0;
    const ty = tr ? tr.ty * innerH : 0;
    const sx = tr ? tr.scaleX : 1;
    const sy = tr ? tr.scaleY : 1;

    setLocalBoneMatrix(px, py, tx, ty, rot, sx, sy, localScratch);

    const parentId = tr?.parentOverride !== undefined && tr.parentOverride !== null
      ? tr.parentOverride
      : bone.parent;

    if (parentId && byId[parentId]) {
      const parentMat = computeWorld(parentId);
      multiplyAffine(parentMat, localScratch, target);
    } else {
      target[0] = localScratch[0];
      target[1] = localScratch[1];
      target[2] = localScratch[2];
      target[3] = localScratch[3];
      target[4] = localScratch[4];
      target[5] = localScratch[5];
    }

    computed[boneId] = true;
    return target;
  };

  for (let i = 0; i < sortedBones.length; i++) {
    const bone = sortedBones[i];
    const tr = transforms[bone.id];
    const opacity = tr ? tr.opacity : 1;
    if (opacity <= 0.005) continue;

    const img = images[bone.id];
    if (!img || !img.complete || img.naturalWidth === 0) continue;

    const mat = computeWorld(bone.id);
    ctx.setTransform(
      sxFace * mat[0],
      mat[1],
      sxFace * mat[2],
      mat[3],
      halfW + sxFace * (mat[4] + padX - halfW),
      mat[5] + padY,
    );
    ctx.globalAlpha = opacity;

    if (tr?.clipRect) {
      const cr = tr.clipRect;
      ctx.save();
      ctx.beginPath();
      ctx.rect(cr.x * innerW, cr.y * innerH, cr.w * innerW, cr.h * innerH);
      ctx.clip();
      ctx.drawImage(img, 0, 0, innerW, innerH);
      ctx.restore();
    } else {
      ctx.drawImage(img, 0, 0, innerW, innerH);
    }
  }

  // Optional clipped extra overlays (e.g. Brushbuddies async white & black blinking)
  if (extraOverlays) {
    for (let i = 0; i < extraOverlays.length; i++) {
      const ov = extraOverlays[i];
      if (ov.opacity <= 0.005) continue;
      const img = images[ov.imageId];
      if (!img || !img.complete || img.naturalWidth === 0) continue;
      const mat = computeWorld(ov.boneId);
      ctx.setTransform(
        sxFace * mat[0],
        mat[1],
        sxFace * mat[2],
        mat[3],
        halfW + sxFace * (mat[4] + padX - halfW),
        mat[5] + padY,
      );
      ctx.globalAlpha = ov.opacity;
      ctx.save();
      ctx.beginPath();
      ctx.rect(
        ov.clipRect.x * innerW,
        ov.clipRect.y * innerH,
        ov.clipRect.w * innerW,
        ov.clipRect.h * innerH,
      );
      ctx.clip();
      ctx.drawImage(img, 0, 0, innerW, innerH);
      ctx.restore();
    }
  }

  ctx.globalAlpha = 1;

  // Debug pivot dots & parent-child links when ?debug=1 is active
  if (debug?.enabled) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < sortedBones.length; i++) {
      const bone = sortedBones[i];
      const mat = computeWorld(bone.id);
      const piv = resolvePivot(bone, debug);
      const lx = piv.pivotX * innerW;
      const ly = piv.pivotY * innerH;
      const wxRaw = mat[0] * lx + mat[2] * ly + mat[4] + padX;
      const wx = halfW + sxFace * (wxRaw - halfW);
      const wy = mat[1] * lx + mat[3] * ly + mat[5] + padY;
      const isSelected = debug.selectedBoneId === bone.id;

      ctx.strokeStyle = isSelected ? "rgba(255, 224, 96, 0.95)" : "rgba(0, 240, 255, 0.85)";
      ctx.lineWidth = isSelected ? 2 : 1.25;
      ctx.beginPath();
      ctx.arc(wx, wy, isSelected ? 6 : 4, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(wx - 9, wy);
      ctx.lineTo(wx + 9, wy);
      ctx.moveTo(wx, wy - 9);
      ctx.lineTo(wx, wy + 9);
      ctx.stroke();
    }
  }
}

export function isDebugRigEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).get("debug") === "1";
  } catch {
    return false;
  }
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Allocation-free recursive world affine matrix solver in square pixel space `(width, height)`.
 * Matches Canvas2D rotation semantics with zero aspect-ratio shear.
 */
export function computeWorldAffine(
  boneId: string,
  byId: Record<string, RigBoneDef>,
  transforms: Record<string, RigBoneTransform>,
  debug: RigDebugTuning | undefined,
  width: number,
  height: number,
  worldCache: Record<string, Affine2D>,
  computedCache: Record<string, boolean>,
  localScratch: Affine2D,
): Affine2D {
  const existing = worldCache[boneId];
  if (computedCache[boneId] && existing) return existing;

  const bone = byId[boneId];
  const target = existing ?? (worldCache[boneId] = [1, 0, 0, 1, 0, 0]);
  if (!bone) {
    target[0] = 1;
    target[1] = 0;
    target[2] = 0;
    target[3] = 1;
    target[4] = 0;
    target[5] = 0;
    computedCache[boneId] = true;
    return target;
  }

  const tr = transforms[boneId];
  const piv = resolvePivot(bone, debug);
  const px = piv.pivotX * width;
  const py = piv.pivotY * height;
  const rot = tr ? tr.rotRad : 0;
  const tx = tr ? tr.tx * width : 0;
  const ty = tr ? tr.ty * height : 0;
  const sx = tr ? tr.scaleX : 1;
  const sy = tr ? tr.scaleY : 1;

  const parentId =
    tr?.parentOverride !== undefined && tr.parentOverride !== null
      ? tr.parentOverride
      : bone.parent;

  if (parentId && byId[parentId]) {
    const parentMat = computeWorldAffine(
      parentId,
      byId,
      transforms,
      debug,
      width,
      height,
      worldCache,
      computedCache,
      localScratch,
    );
    // Compute local AFTER recursing so shared `localScratch` is never clobbered by parent calls
    setLocalBoneMatrix(px, py, tx, ty, rot, sx, sy, localScratch);
    multiplyAffine(parentMat, localScratch, target);
  } else {
    setLocalBoneMatrix(px, py, tx, ty, rot, sx, sy, target);
  }

  computedCache[boneId] = true;
  return target;
}

/**
 * Packs a square pixel-space affine matrix into aspect-corrected normalized UV uniform rows
 * for WebGL Linear Blend Skinning (`u_boneRow0[i]`, `u_boneRow1[i]`).
 */
export function packPixelAffineToUvRows(
  mat: Affine2D,
  width: number,
  height: number,
  row0Out: Float32Array,
  row1Out: Float32Array,
  boneIndex: number,
): void {
  const safeW = width > 0 ? width : 1;
  const safeH = height > 0 ? height : 1;
  const offset = boneIndex * 4;
  row0Out[offset + 0] = mat[0];
  row0Out[offset + 1] = mat[2] * (safeH / safeW);
  row0Out[offset + 2] = mat[4] / safeW;
  row0Out[offset + 3] = 0;

  row1Out[offset + 0] = mat[1] * (safeW / safeH);
  row1Out[offset + 1] = mat[3];
  row1Out[offset + 2] = mat[5] / safeH;
  row1Out[offset + 3] = 0;
}

export function loadRigImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load rig layer: ${src}`));
    img.src = src;
  });
}

/**
 * Checks whether an element starts near the viewport on mount before IntersectionObserver fires.
 * Returns true for zero-sized rects (JSDOM) so unit tests keep deterministic behavior.
 */
export function isNearViewportOnMount(el: Element, marginPx = 40): boolean {
  if (typeof window === "undefined" || typeof el.getBoundingClientRect !== "function") {
    return true;
  }
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    return true;
  }
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  return (
    rect.bottom >= -marginPx &&
    rect.top <= vh + marginPx &&
    rect.right >= -marginPx &&
    rect.left <= vw + marginPx
  );
}
