/**
 * Allocation-free clockwise perimeter geometry for a rounded rectangle (stadium/pill).
 * Used to move crawling companions smoothly around buttons while aligning their rotation
 * to the local edge tangent.
 */

export interface PerimeterPose {
  x: number;
  y: number;
  angleDeg: number;
  perimeter: number;
}

const HALF_PI = Math.PI * 0.5;
const RAD_TO_DEG = 180 / Math.PI;

export function getRoundedRectPerimeter(width: number, height: number, radius: number): number {
  const safeW = Math.max(0, width);
  const safeH = Math.max(0, height);
  const r = Math.max(0, Math.min(radius, safeW * 0.5, safeH * 0.5));
  const topLen = Math.max(0, safeW - 2 * r);
  const sideLen = Math.max(0, safeH - 2 * r);
  return 2 * topLen + 2 * sideLen + 2 * Math.PI * r;
}

export function sampleRoundedRectPerimeter(
  distance: number,
  width: number,
  height: number,
  radius: number,
  out?: PerimeterPose,
): PerimeterPose {
  const target: PerimeterPose = out ?? { x: 0, y: 0, angleDeg: 0, perimeter: 0 };
  const safeW = Math.max(0, width);
  const safeH = Math.max(0, height);
  const r = Math.max(0, Math.min(radius, safeW * 0.5, safeH * 0.5));
  const topLen = Math.max(0, safeW - 2 * r);
  const sideLen = Math.max(0, safeH - 2 * r);
  const arcLen = HALF_PI * r;
  const perimeter = 2 * topLen + 2 * sideLen + 4 * arcLen;

  target.perimeter = perimeter;
  if (perimeter <= 1e-6) {
    target.x = safeW * 0.5;
    target.y = safeH * 0.5;
    target.angleDeg = 0;
    return target;
  }

  let s = ((distance % perimeter) + perimeter) % perimeter;

  // 1. Top edge (left -> right, angle 0°)
  if (s < topLen) {
    target.x = r + s;
    target.y = 0;
    target.angleDeg = 0;
    return target;
  }
  s -= topLen;

  // 2. Top-right corner arc (0° -> 90°)
  if (s < arcLen && r > 0) {
    const theta = s / r;
    const alpha = -HALF_PI + theta;
    target.x = safeW - r + Math.cos(alpha) * r;
    target.y = r + Math.sin(alpha) * r;
    target.angleDeg = theta * RAD_TO_DEG;
    return target;
  }
  s -= arcLen;

  // 3. Right edge (top -> bottom, angle 90°)
  if (s < sideLen) {
    target.x = safeW;
    target.y = r + s;
    target.angleDeg = 90;
    return target;
  }
  s -= sideLen;

  // 4. Bottom-right corner arc (90° -> 180°)
  if (s < arcLen && r > 0) {
    const theta = s / r;
    target.x = safeW - r + Math.cos(theta) * r;
    target.y = safeH - r + Math.sin(theta) * r;
    target.angleDeg = 90 + theta * RAD_TO_DEG;
    return target;
  }
  s -= arcLen;

  // 5. Bottom edge (right -> left, angle 180°)
  if (s < topLen) {
    target.x = safeW - r - s;
    target.y = safeH;
    target.angleDeg = 180;
    return target;
  }
  s -= topLen;

  // 6. Bottom-left corner arc (180° -> 270°)
  if (s < arcLen && r > 0) {
    const theta = s / r;
    const alpha = HALF_PI + theta;
    target.x = r + Math.cos(alpha) * r;
    target.y = safeH - r + Math.sin(alpha) * r;
    target.angleDeg = 180 + theta * RAD_TO_DEG;
    return target;
  }
  s -= arcLen;

  // 7. Left edge (bottom -> top, angle 270°)
  if (s < sideLen) {
    target.x = 0;
    target.y = safeH - r - s;
    target.angleDeg = 270;
    return target;
  }
  s -= sideLen;

  // 8. Top-left corner arc (270° -> 360°)
  if (r > 0) {
    const theta = Math.min(HALF_PI, s / r);
    const alpha = Math.PI + theta;
    target.x = r + Math.cos(alpha) * r;
    target.y = r + Math.sin(alpha) * r;
    target.angleDeg = 270 + theta * RAD_TO_DEG;
    return target;
  }

  target.x = r;
  target.y = 0;
  target.angleDeg = 0;
  return target;
}
