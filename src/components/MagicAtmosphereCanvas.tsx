import { useEffect, useRef } from "react";
import type { MotionValue } from "framer-motion";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { notifyFrameActivity, subscribeFrameClock } from "../lib/frameClock";
import { subscribeMagicBurst, type MagicBurstPalette } from "../lib/magicFxBus";

export interface MagicAtmosphereCanvasProps {
  pointerX: MotionValue<number>;
  pointerY: MotionValue<number>;
  enablePointerFx: boolean;
  isMusicPlaying: boolean;
  entered: boolean;
  hasProjects?: boolean;
}

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  depth: number; // 0 = far, 1 = mid, 2 = near
  baseAlpha: number;
  phase: number;
  twinkleSpeed: number;
  colorIdx: number; // 0 = amethyst, 1 = violet ink, 2 = lantern amber
}

interface SparkParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  radius: number;
  alpha: number;
  colorIdx: number;
}

interface GlyphRing {
  active: boolean;
  x: number;
  y: number;
  life: number;
  maxLife: number;
  startR: number;
  endR: number;
  alpha: number;
  colorIdx: number;
}

interface AstrolabeBitmaps {
  outer: HTMLCanvasElement;
  inner: HTMLCanvasElement;
  peripheral: HTMLCanvasElement;
}

const MAX_AMBIENT = 34;
const MOBILE_AMBIENT = 26;
const STAMP_SIZE = 48;
const AURORA_STAMP_SIZE = 64;
const RING_BITMAP_SIZE = 640;
const PERIPHERAL_BITMAP_SIZE = 420;
const TRAIL_POOL_SIZE = 36;
const BURST_POOL_SIZE = 48;
const RING_POOL_SIZE = 10;
const CONSTELLATION_RADIUS = 152;
const CONSTELLATION_RADIUS_SQ = CONSTELLATION_RADIUS * CONSTELLATION_RADIUS;
const CONSTELLATION_CHORD_SQ = 118 * 118;
const CONSTELLATION_LINGER_MS = 1600;
const TAP_MAX_DRAG_PX = 14;
const TAP_THROTTLE_MS = 280;
const RUNE_DASH = [4, 7];
const EMPTY_DASH: number[] = [];
const CW_RAD_PER_SEC = (Math.PI * 2) / 110;
const CCW_RAD_PER_SEC = -(Math.PI * 2) / 150;

const COLOR_PREFIXES = [
  "rgba(192,132,252,", // silver-amethyst
  "rgba(139,92,246,",  // violet ink
  "rgba(251,191,36,",  // warm lantern amber
] as const;

const CORE_RGB = [
  "rgba(243,232,255,", // crisp amethyst starlight core
  "rgba(221,214,254,", // crisp violet starlight core
  "rgba(254,243,199,", // crisp lantern core
] as const;

function pickColorIndex(palette: MagicBurstPalette | undefined, seed: number): number {
  if (palette === "amethyst") return seed % 3 === 0 ? 1 : 0;
  if (palette === "lantern") return seed % 3 === 0 ? 0 : 2;
  const r = seed % 5;
  if (r === 0) return 2;
  if (r <= 2) return 1;
  return 0;
}

function makeOffscreenContext(
  size: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext("2d");
  } catch {
    ctx = null;
  }
  if (!ctx || typeof ctx.createRadialGradient !== "function") return null;
  return { canvas, ctx };
}

/** Crisp 48x48 starlight stamps: bright pinpoint core + saturated mid ring + clean soft halo. */
function createGlowStamps(): HTMLCanvasElement[] | null {
  const stamps: HTMLCanvasElement[] = [];
  for (let i = 0; i < COLOR_PREFIXES.length; i++) {
    const off = makeOffscreenContext(STAMP_SIZE);
    if (!off) return null;
    const half = STAMP_SIZE / 2;
    const prefix = COLOR_PREFIXES[i];
    const core = CORE_RGB[i];
    const grad = off.ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, `${core}1)`);
    grad.addColorStop(0.11, `${core}0.96)`);
    grad.addColorStop(0.22, `${prefix}0.78)`);
    grad.addColorStop(0.38, `${prefix}0.24)`);
    grad.addColorStop(0.66, `${prefix}0.06)`);
    grad.addColorStop(1, `${prefix}0)`);
    off.ctx.fillStyle = grad;
    off.ctx.fillRect(0, 0, STAMP_SIZE, STAMP_SIZE);
    stamps.push(off.canvas);
  }
  return stamps;
}

/** Two tiny 64x64 nebula stamps that replace 2 expensive fullscreen 60Hz CSS aurora layers. */
function createAuroraStamps(): HTMLCanvasElement[] | null {
  const specs = [
    ["rgba(139,92,246,0.16)", "rgba(76,29,149,0.06)", "rgba(139,92,246,0)"],
    ["rgba(192,132,252,0.12)", "rgba(251,191,36,0.045)", "rgba(192,132,252,0)"],
  ] as const;
  const stamps: HTMLCanvasElement[] = [];
  for (let i = 0; i < specs.length; i++) {
    const off = makeOffscreenContext(AURORA_STAMP_SIZE);
    if (!off) return null;
    const half = AURORA_STAMP_SIZE / 2;
    const grad = off.ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, specs[i][0]);
    grad.addColorStop(0.45, specs[i][1]);
    grad.addColorStop(1, specs[i][2]);
    off.ctx.fillStyle = grad;
    off.ctx.fillRect(0, 0, AURORA_STAMP_SIZE, AURORA_STAMP_SIZE);
    stamps.push(off.canvas);
  }
  return stamps;
}

/** Pre-bake Witch Hat Atelier astrolabe rings once into offscreen canvases (zero per-frame SVG rasterization). */
function createAstrolabeBitmaps(): AstrolabeBitmaps | null {
  if (typeof document === "undefined") return null;

  const outerOff = makeOffscreenContext(RING_BITMAP_SIZE);
  const innerOff = makeOffscreenContext(RING_BITMAP_SIZE);
  const periOff = makeOffscreenContext(PERIPHERAL_BITMAP_SIZE);
  if (!outerOff || !innerOff || !periOff) return null;

  const canStrokeShapes =
    typeof outerOff.ctx.arc === "function" &&
    typeof outerOff.ctx.beginPath === "function" &&
    typeof outerOff.ctx.stroke === "function" &&
    typeof outerOff.ctx.moveTo === "function" &&
    typeof outerOff.ctx.lineTo === "function" &&
    typeof outerOff.ctx.save === "function" &&
    typeof outerOff.ctx.restore === "function" &&
    typeof outerOff.ctx.translate === "function" &&
    typeof outerOff.ctx.rotate === "function";
  if (!canStrokeShapes) return null;

  const hasDash = typeof outerOff.ctx.setLineDash === "function";
  const c = RING_BITMAP_SIZE / 2;

  // Outer ring: concentric hairlines, dashed rune ring, amber circle, 36 ticks
  const oc = outerOff.ctx;
  oc.strokeStyle = "rgba(192,132,252,0.16)";
  oc.lineWidth = 1.05;
  oc.beginPath();
  oc.arc(c, c, 298, 0, Math.PI * 2);
  oc.stroke();

  if (hasDash) oc.setLineDash([6, 10]);
  oc.strokeStyle = "rgba(192,132,252,0.12)";
  oc.lineWidth = 0.85;
  oc.beginPath();
  oc.arc(c, c, 282, 0, Math.PI * 2);
  oc.stroke();
  if (hasDash) oc.setLineDash(EMPTY_DASH);

  oc.strokeStyle = "rgba(251,191,36,0.12)";
  oc.lineWidth = 0.85;
  oc.beginPath();
  oc.arc(c, c, 256, 0, Math.PI * 2);
  oc.stroke();

  for (let i = 0; i < 36; i++) {
    const deg = i * 10;
    const isMajor = deg % 30 === 0;
    oc.save();
    oc.translate(c, c);
    oc.rotate((deg * Math.PI) / 180);
    oc.strokeStyle = isMajor ? "rgba(251,191,36,0.18)" : "rgba(192,132,252,0.125)";
    oc.lineWidth = isMajor ? 1.1 : 0.8;
    oc.beginPath();
    oc.moveTo(0, isMajor ? -298 : -292);
    oc.lineTo(0, isMajor ? -276 : -282);
    oc.stroke();
    oc.restore();
  }

  // Inner ring: violet circle, dotted circle, dual triangles, 4 compass axes, 12 dots, center circle
  const ic = innerOff.ctx;
  ic.strokeStyle = "rgba(139,92,246,0.175)";
  ic.lineWidth = 1.0;
  ic.beginPath();
  ic.arc(c, c, 218, 0, Math.PI * 2);
  ic.stroke();

  if (hasDash) ic.setLineDash([2, 7]);
  ic.strokeStyle = "rgba(192,132,252,0.12)";
  ic.lineWidth = 0.85;
  ic.beginPath();
  ic.arc(c, c, 164, 0, Math.PI * 2);
  ic.stroke();
  if (hasDash) ic.setLineDash(EMPTY_DASH);

  ic.strokeStyle = "rgba(192,132,252,0.095)";
  ic.lineWidth = 0.85;
  ic.beginPath();
  ic.moveTo(320, 104);
  ic.lineTo(507, 428);
  ic.lineTo(133, 428);
  ic.closePath();
  ic.stroke();

  ic.strokeStyle = "rgba(251,191,36,0.085)";
  ic.lineWidth = 0.8;
  ic.beginPath();
  ic.moveTo(320, 536);
  ic.lineTo(133, 212);
  ic.lineTo(507, 212);
  ic.closePath();
  ic.stroke();

  for (let i = 0; i < 4; i++) {
    ic.save();
    ic.translate(c, c);
    ic.rotate((i * 45 * Math.PI) / 180);
    ic.strokeStyle = "rgba(192,132,252,0.08)";
    ic.lineWidth = 0.8;
    ic.beginPath();
    ic.moveTo(0, -252);
    ic.lineTo(0, 252);
    ic.stroke();
    ic.restore();
  }

  for (let i = 0; i < 12; i++) {
    const deg = i * 30;
    ic.save();
    ic.translate(c, c);
    ic.rotate((deg * Math.PI) / 180);
    ic.fillStyle = deg % 90 === 0 ? "rgba(251,191,36,0.28)" : "rgba(192,132,252,0.24)";
    ic.beginPath();
    ic.arc(0, -218, deg % 90 === 0 ? 3.0 : 1.8, 0, Math.PI * 2);
    ic.fill();
    ic.restore();
  }

  ic.strokeStyle = "rgba(192,132,252,0.12)";
  ic.lineWidth = 0.85;
  ic.beginPath();
  ic.arc(c, c, 88, 0, Math.PI * 2);
  ic.stroke();

  // Peripheral arc for wide desktop corner & mobile #projects scroll-in
  const pc = periOff.ctx;
  const pCenter = PERIPHERAL_BITMAP_SIZE / 2;
  pc.strokeStyle = "rgba(192,132,252,0.13)";
  pc.lineWidth = 0.95;
  pc.beginPath();
  pc.arc(pCenter, pCenter, 196, 0, Math.PI * 2);
  pc.stroke();

  if (hasDash) pc.setLineDash([4, 12]);
  pc.strokeStyle = "rgba(251,191,36,0.11)";
  pc.lineWidth = 0.85;
  pc.beginPath();
  pc.arc(pCenter, pCenter, 168, 0, Math.PI * 2);
  pc.stroke();
  if (hasDash) pc.setLineDash(EMPTY_DASH);

  pc.strokeStyle = "rgba(139,92,246,0.11)";
  pc.lineWidth = 0.85;
  pc.beginPath();
  pc.arc(pCenter, pCenter, 126, 0, Math.PI * 2);
  pc.stroke();

  pc.strokeStyle = "rgba(192,132,252,0.075)";
  pc.lineWidth = 0.75;
  pc.beginPath();
  pc.moveTo(14, pCenter);
  pc.lineTo(PERIPHERAL_BITMAP_SIZE - 14, pCenter);
  pc.moveTo(pCenter, 14);
  pc.lineTo(pCenter, PERIPHERAL_BITMAP_SIZE - 14);
  pc.stroke();

  return {
    outer: outerOff.canvas,
    inner: innerOff.canvas,
    peripheral: periOff.canvas,
  };
}

function createAmbientPool(width: number, height: number): AmbientMote[] {
  const pool: AmbientMote[] = [];
  for (let i = 0; i < MAX_AMBIENT; i++) {
    const depth = i % 3;
    const isLantern = i % 7 === 0;
    const isInk = !isLantern && i % 2 === 0;
    const depthScale = depth === 0 ? 0.6 : depth === 1 ? 0.92 : 1.28;
    pool.push({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 9 * depthScale,
      vy: -(6 + Math.random() * 11) * depthScale,
      radius: (isLantern ? 1.9 : 1.25 + Math.random() * 1.45) * depthScale,
      depth,
      baseAlpha: isLantern ? 0.34 + Math.random() * 0.18 : 0.20 + Math.random() * 0.18,
      phase: Math.random() * Math.PI * 2,
      twinkleSpeed: 0.95 + Math.random() * 1.4,
      colorIdx: isLantern ? 2 : isInk ? 1 : 0,
    });
  }
  return pool;
}

function createSparkPool(size: number): SparkParticle[] {
  const pool: SparkParticle[] = [];
  for (let i = 0; i < size; i++) {
    pool.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1,
      radius: 1.5,
      alpha: 0,
      colorIdx: 0,
    });
  }
  return pool;
}

function createRingPool(size: number): GlyphRing[] {
  const pool: GlyphRing[] = [];
  for (let i = 0; i < size; i++) {
    pool.push({
      active: false,
      x: 0,
      y: 0,
      life: 0,
      maxLife: 0.62,
      startR: 8,
      endR: 60,
      alpha: 0.42,
      colorIdx: 0,
    });
  }
  return pool;
}

function getHeroAstrolabeSize(width: number): number {
  if (width >= 1280) return 780;
  if (width >= 1024) return 700;
  if (width >= 768) return 580;
  if (width >= 640) return 420;
  if (width >= 400) return 380;
  return 340;
}

function getHeroAstrolabeAnchor(width: number, height: number): [number, number] {
  if (width >= 1280) return [width * 0.33, height * 0.46];
  if (width >= 1024) return [width * 0.34, height * 0.46];
  if (width >= 768) return [width * 0.36, height * 0.46];
  if (width >= 640) return [width * 0.5, height * 0.28];
  return [width * 0.5, height * 0.24];
}

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

/**
 * Unified Witch Hat Atelier atmosphere canvas subscribed to the shared phase-locked frame clock:
 * - Pre-baked rotating astrolabe rings & desktop/mobile peripheral arcs (replaces 60Hz spinning SVGs)
 * - Soft drifting nebula blooms (replaces 2 fullscreen 60Hz CSS aurora layers)
 * - Crisp 48x48 starlight ink motes & amber lantern sparks (0 per-frame allocations)
 * - Constellation threads illuminate on active pointer/touch movement and fade out smoothly at rest
 * - Stays at calm phase-locked 20fps even while music plays or pointer rests stationary
 */
export function MagicAtmosphereCanvas({
  pointerX,
  pointerY,
  enablePointerFx,
  isMusicPlaying,
  entered,
  hasProjects = true,
}: MagicAtmosphereCanvasProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const pointerXRef = useRef(pointerX);
  const pointerYRef = useRef(pointerY);
  const enablePointerRef = useRef(enablePointerFx);
  const musicPlayingRef = useRef(isMusicPlaying);
  const enteredRef = useRef(entered);
  const hasProjectsRef = useRef(hasProjects);
  const syncLoopRef = useRef<(() => void) | null>(null);

  pointerXRef.current = pointerX;
  pointerYRef.current = pointerY;
  enablePointerRef.current = enablePointerFx;
  musicPlayingRef.current = isMusicPlaying;
  enteredRef.current = entered;
  hasProjectsRef.current = hasProjects;

  useEffect(() => {
    syncLoopRef.current?.();
  }, [entered]);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (prefersReducedMotion) {
      if (wrapper) wrapper.dataset.atmosphereState = "disabled";
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas || !wrapper) return;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      ctx = null;
    }
    if (!ctx) {
      wrapper.dataset.atmosphereState = "fallback";
      return;
    }

    const drawCtx = ctx;
    const glowStamps = createGlowStamps();
    const auroraStamps = createAuroraStamps();
    const astrolabe = createAstrolabeBitmaps();
    const canTransform =
      typeof drawCtx.save === "function" &&
      typeof drawCtx.restore === "function" &&
      typeof drawCtx.translate === "function" &&
      typeof drawCtx.rotate === "function";

    let width = window.innerWidth || 1280;
    let height = window.innerHeight || 720;
    const dpr = 1;
    wrapper.dataset.canvasDpr = String(dpr);

    const resize = () => {
      width = window.innerWidth || 1280;
      height = window.innerHeight || 720;
      const targetW = Math.max(1, Math.round(width * dpr));
      const targetH = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      drawCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const ambientPool = createAmbientPool(width, height);
    const trailPool = createSparkPool(TRAIL_POOL_SIZE);
    const burstPool = createSparkPool(BURST_POOL_SIZE);
    const ringPool = createRingPool(RING_POOL_SIZE);
    let trailHead = 0;
    let burstHead = 0;
    let ringHead = 0;
    let burstSeed = 1;

    const spawnTrail = (x: number, y: number, vx: number, vy: number, isTouch = false) => {
      const p = trailPool[trailHead];
      trailHead = (trailHead + 1) % TRAIL_POOL_SIZE;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = vx * 0.14 + (Math.random() - 0.5) * 14;
      p.vy = vy * 0.14 - 8 - Math.random() * 14;
      p.life = 0;
      p.maxLife = (isTouch ? 0.56 : 0.48) + Math.random() * 0.34;
      p.radius = (isTouch ? 1.3 : 1.05) + Math.random() * 1.3;
      p.alpha = (isTouch ? 0.5 : 0.38) + Math.random() * 0.1;
      p.colorIdx = Math.random() < (isTouch ? 0.32 : 0.22) ? 2 : Math.random() < 0.5 ? 0 : 1;
    };

    const spawnBurst = (x: number, y: number, palette: MagicBurstPalette | undefined, count: number) => {
      const clamped = Math.min(28, Math.max(4, count));
      for (let i = 0; i < clamped; i++) {
        const p = burstPool[burstHead];
        burstHead = (burstHead + 1) % BURST_POOL_SIZE;
        const angle = (Math.PI * 2 * i) / clamped + (Math.random() - 0.5) * 0.45;
        const speed = 34 + Math.random() * 76;
        p.active = true;
        p.x = x;
        p.y = y;
        p.vx = Math.cos(angle) * speed;
        p.vy = Math.sin(angle) * speed - 12;
        p.life = 0;
        p.maxLife = 0.58 + Math.random() * 0.48;
        p.radius = 1.35 + Math.random() * 2.15;
        p.alpha = 0.58 + Math.random() * 0.24;
        p.colorIdx = pickColorIndex(palette, burstSeed++);
      }
    };

    const spawnRing = (x: number, y: number, palette: MagicBurstPalette | undefined) => {
      const r = ringPool[ringHead];
      ringHead = (ringHead + 1) % RING_POOL_SIZE;
      r.active = true;
      r.x = x;
      r.y = y;
      r.life = 0;
      r.maxLife = 0.62;
      r.startR = 8;
      r.endR = 56 + (burstSeed % 15);
      r.alpha = palette === "lantern" ? 0.38 : 0.42;
      r.colorIdx = palette === "lantern" ? 2 : palette === "amethyst" ? 0 : burstSeed % 3 === 0 ? 2 : 0;
    };

    let lastExternalBurstMs = -1000;
    let lastActivityMs = 0;
    let lastPointerMoveMs = -10000;
    const markActivity = (durationMs = 950) => {
      lastActivityMs = performance.now();
      notifyFrameActivity(durationMs);
    };

    const unsubscribeBurst = subscribeMagicBurst((event) => {
      const now = performance.now();
      lastExternalBurstMs = now;
      lastActivityMs = now;
      notifyFrameActivity(1100);
      const count = event.count ?? 12;
      spawnBurst(event.x, event.y, event.palette, count);
      if (event.ring ?? count >= 6) {
        spawnRing(event.x, event.y, event.palette);
      }
    });

    let lastPtrX = -999;
    let lastPtrY = -999;
    let trailAccum = 0;
    let pointerTouchActive = false;
    let nativeTouchActive = false;
    let activeTouchId: number | null = null;
    let isTouchActive = false;
    let touchDownX = 0;
    let touchDownY = 0;
    let touchLastX = 0;
    let touchLastY = 0;
    let touchMovedPx = 0;
    let lastTapBurstMs = -1000;
    let lastConstellationX = -999;
    let lastConstellationY = -999;
    let constellationFade = 0;
    wrapper.dataset.touchActive = "false";

    const syncTouchState = () => {
      isTouchActive = pointerTouchActive || nativeTouchActive;
      wrapper.dataset.touchActive = isTouchActive ? "true" : "false";
    };

    const isInteractiveTarget = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest("button, a, input, [role='button']"));

    const maybeEmitTapBurst = (x: number, y: number, target: EventTarget | null) => {
      if (!enteredRef.current || touchMovedPx >= TAP_MAX_DRAG_PX) return;
      if (isInteractiveTarget(target)) return;
      const now = performance.now();
      if (now - lastTapBurstMs < TAP_THROTTLE_MS) return;
      if (now - lastExternalBurstMs < 90) return;
      lastTapBurstMs = now;
      markActivity(1000);
      spawnBurst(x, y, "mixed", 7);
      spawnRing(x, y, "mixed");
    };

    const beginTouchAt = (x: number, y: number) => {
      touchDownX = x;
      touchDownY = y;
      touchLastX = x;
      touchLastY = y;
      touchMovedPx = 0;
      trailAccum = 0;
      lastConstellationX = x;
      lastConstellationY = y;
      lastPointerMoveMs = performance.now();
      constellationFade = 1;
    };

    const moveTouchTo = (x: number, y: number) => {
      const dx = x - touchLastX;
      const dy = y - touchLastY;
      touchLastX = x;
      touchLastY = y;
      const step = Math.hypot(dx, dy);
      touchMovedPx += step;
      lastConstellationX = x;
      lastConstellationY = y;
      lastPointerMoveMs = performance.now();
      constellationFade = 1;
      trailAccum += step;
      if (trailAccum >= 18) {
        trailAccum = 0;
        spawnTrail(x, y, dx * 3.2, dy * 3.2, true);
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.pointerType !== "touch" || !enteredRef.current) return;
      markActivity();
      pointerTouchActive = true;
      syncTouchState();
      beginTouchAt(event.clientX, event.clientY);
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (!enteredRef.current) return;
      markActivity();
      const now = performance.now();
      if (event.pointerType === "touch") {
        if (!pointerTouchActive) {
          pointerTouchActive = true;
          syncTouchState();
          beginTouchAt(event.clientX, event.clientY);
          return;
        }
        moveTouchTo(event.clientX, event.clientY);
        return;
      }

      if (!enablePointerRef.current) return;
      lastPointerMoveMs = now;
      if (lastPtrX < -500) {
        lastPtrX = event.clientX;
        lastPtrY = event.clientY;
        lastConstellationX = event.clientX;
        lastConstellationY = event.clientY;
        constellationFade = 1;
        return;
      }
      const dx = event.clientX - lastPtrX;
      const dy = event.clientY - lastPtrY;
      lastPtrX = event.clientX;
      lastPtrY = event.clientY;
      lastConstellationX = event.clientX;
      lastConstellationY = event.clientY;
      constellationFade = 1;
      trailAccum += Math.hypot(dx, dy);
      if (trailAccum >= 24) {
        trailAccum = 0;
        spawnTrail(event.clientX, event.clientY, dx * 4, dy * 4, false);
      }
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return;
      if (pointerTouchActive) {
        const upX = Number.isFinite(event.clientX) ? event.clientX : touchLastX;
        const upY = Number.isFinite(event.clientY) ? event.clientY : touchLastY;
        touchMovedPx = Math.max(touchMovedPx, Math.hypot(upX - touchDownX, upY - touchDownY));
        maybeEmitTapBurst(upX, upY, event.target);
      }
      pointerTouchActive = false;
      nativeTouchActive = false;
      activeTouchId = null;
      lastPtrX = -999;
      trailAccum = 0;
      syncTouchState();
    };

    const handlePointerCancel = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return;
      pointerTouchActive = false;
      lastPtrX = -999;
      trailAccum = 0;
      syncTouchState();
    };

    const findActiveTouch = (list: TouchList): Touch | null => {
      if (list.length === 0) return null;
      if (activeTouchId !== null) {
        for (let i = 0; i < list.length; i++) {
          if (list[i].identifier === activeTouchId) return list[i];
        }
      }
      return list[0];
    };

    const handleTouchStart = (event: TouchEvent) => {
      if (!enteredRef.current || event.touches.length === 0) return;
      markActivity();
      const touch = event.touches[0];
      nativeTouchActive = true;
      activeTouchId = touch.identifier;
      if (!pointerTouchActive) {
        beginTouchAt(touch.clientX, touch.clientY);
      }
      syncTouchState();
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (!enteredRef.current || !nativeTouchActive || pointerTouchActive) return;
      markActivity();
      const touch = findActiveTouch(event.touches);
      if (!touch) return;
      moveTouchTo(touch.clientX, touch.clientY);
    };

    const handleTouchEnd = (event: TouchEvent) => {
      if (event.touches.length > 0) return;
      if (nativeTouchActive && !pointerTouchActive) {
        const ended = event.changedTouches[0];
        const endX = ended ? ended.clientX : touchLastX;
        const endY = ended ? ended.clientY : touchLastY;
        touchMovedPx = Math.max(touchMovedPx, Math.hypot(endX - touchDownX, endY - touchDownY));
        maybeEmitTapBurst(endX, endY, event.target);
      }
      nativeTouchActive = false;
      activeTouchId = null;
      lastPtrX = -999;
      trailAccum = 0;
      syncTouchState();
    };

    const handleTouchCancel = (event: TouchEvent) => {
      if (event.touches.length > 0) return;
      nativeTouchActive = false;
      pointerTouchActive = false;
      activeTouchId = null;
      lastPtrX = -999;
      trailAccum = 0;
      syncTouchState();
    };

    const handlePointerLeave = () => {
      lastPtrX = -999;
      lastPtrY = -999;
      trailAccum = 0;
    };

    let disposed = false;
    let unsubscribeClock: (() => void) | null = null;
    let lastScrollY = typeof window.scrollY === "number" ? window.scrollY : 0;
    let simTime = 0;
    let smoothPtrX = 0;
    let smoothPtrY = 0;
    let smoothScrollY = lastScrollY;
    let musicBoost = 0;
    let activeTrailCount = 0;
    let activeBurstCount = 0;
    let activeRingCount = 0;

    const drawGlowParticle = (
      x: number,
      y: number,
      radius: number,
      alpha: number,
      colorIdx: number,
      scaleMul: number,
    ) => {
      if (glowStamps) {
        const size = radius * scaleMul;
        const half = size * 0.5;
        drawCtx.globalAlpha = alpha;
        drawCtx.drawImage(glowStamps[colorIdx], x - half, y - half, size, size);
        return;
      }
      const prefix = COLOR_PREFIXES[colorIdx];
      drawCtx.fillStyle = `${prefix}${(alpha * 0.28).toFixed(3)})`;
      drawCtx.beginPath();
      drawCtx.arc(x, y, radius * 3.1, 0, Math.PI * 2);
      drawCtx.fill();

      drawCtx.fillStyle = `${prefix}${alpha.toFixed(3)})`;
      drawCtx.beginPath();
      drawCtx.arc(x, y, radius, 0, Math.PI * 2);
      drawCtx.fill();
    };

    const renderPool = (pool: SparkParticle[], dt: number, drag: number): number => {
      let alive = 0;
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        if (!p.active) continue;
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          continue;
        }
        alive++;
        const damp = Math.exp(-drag * dt);
        p.vx *= damp;
        p.vy = p.vy * damp - 12 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const progress = p.life / p.maxLife;
        const fade = (1 - progress) * (1 - progress);
        const alpha = p.alpha * fade;
        const r = p.radius * (1 - progress * 0.42);
        drawGlowParticle(p.x, p.y, r, alpha, p.colorIdx, 6.8);
      }
      return alive;
    };

    const renderRings = (dt: number): number => {
      let alive = 0;
      const hasDash = typeof drawCtx.setLineDash === "function";
      for (let i = 0; i < ringPool.length; i++) {
        const ring = ringPool[i];
        if (!ring.active) continue;
        ring.life += dt;
        if (ring.life >= ring.maxLife) {
          ring.active = false;
          continue;
        }
        alive++;
        const progress = ring.life / ring.maxLife;
        const inv = 1 - progress;
        const eased = 1 - inv * inv * inv;
        const radius = ring.startR + (ring.endR - ring.startR) * eased;
        const alpha = ring.alpha * inv * inv;
        const prefix = COLOR_PREFIXES[ring.colorIdx];

        drawCtx.lineWidth = 1.15;
        drawCtx.strokeStyle = `${prefix}${alpha.toFixed(3)})`;
        drawCtx.beginPath();
        drawCtx.arc(ring.x, ring.y, radius, 0, Math.PI * 2);
        drawCtx.stroke();

        if (hasDash) {
          drawCtx.setLineDash(RUNE_DASH);
          drawCtx.lineWidth = 0.85;
          drawCtx.strokeStyle = `${prefix}${(alpha * 0.65).toFixed(3)})`;
          drawCtx.beginPath();
          drawCtx.arc(ring.x, ring.y, radius * 0.72, progress * 0.9, progress * 0.9 + Math.PI * 1.45);
          drawCtx.stroke();
          drawCtx.setLineDash(EMPTY_DASH);
        }
      }
      return alive;
    };

    const hasPendingFx = (): boolean => {
      for (let i = 0; i < trailPool.length; i++) if (trailPool[i].active) return true;
      for (let i = 0; i < burstPool.length; i++) if (burstPool[i].active) return true;
      for (let i = 0; i < ringPool.length; i++) if (ringPool[i].active) return true;
      return false;
    };

    const drawBackdropAtmosphere = (scrollNorm: number) => {
      // Soft slowly drifting aurora blooms (replaces 2 expensive fullscreen 60Hz CSS animations)
      if (auroraStamps) {
        const ax = width * (0.24 + Math.sin(simTime * 0.16) * 0.04);
        const ay = height * (0.28 + Math.cos(simTime * 0.13) * 0.035);
        const aSize = Math.max(width, height) * 0.78;
        drawCtx.globalAlpha = 0.56 + 0.16 * Math.sin(simTime * 0.22) + musicBoost * 0.14;
        drawCtx.drawImage(auroraStamps[0], ax - aSize * 0.5, ay - aSize * 0.5, aSize, aSize);

        const bx = width * (0.80 + Math.cos(simTime * 0.14 + 1.1) * 0.04);
        const by = height * (0.24 + Math.sin(simTime * 0.11 + 0.6) * 0.04);
        const bSize = Math.max(width, height) * 0.64;
        drawCtx.globalAlpha = 0.44 + 0.14 * Math.cos(simTime * 0.19) + musicBoost * 0.1;
        drawCtx.drawImage(auroraStamps[1], bx - bSize * 0.5, by - bSize * 0.5, bSize, bSize);
      }

      if (!astrolabe || !canTransform) return;

      const heroOpacity = hasProjectsRef.current
        ? clamp01(1 - (scrollNorm - 0.18) / 0.67)
        : 1;
      const heroShiftY = hasProjectsRef.current ? -72 * scrollNorm : 0;

      if (heroOpacity > 0.01) {
        const size = getHeroAstrolabeSize(width);
        const [baseX, baseY] = getHeroAstrolabeAnchor(width, height);
        const pxOffset = enablePointerRef.current ? smoothPtrX * 10 : 0;
        const pyOffset = enablePointerRef.current ? smoothPtrY * 8 : 0;
        const cx = baseX + pxOffset;
        const cy = baseY + pyOffset + heroShiftY;
        const half = size * 0.5;
        const baseAlpha = width >= 768 ? 0.86 : 1.0;

        drawCtx.globalAlpha = baseAlpha * heroOpacity;
        drawCtx.save();
        drawCtx.translate(cx, cy);
        drawCtx.rotate(simTime * CW_RAD_PER_SEC);
        drawCtx.drawImage(astrolabe.outer, -half, -half, size, size);
        drawCtx.restore();

        drawCtx.save();
        drawCtx.translate(cx, cy);
        drawCtx.rotate(simTime * CCW_RAD_PER_SEC);
        drawCtx.drawImage(astrolabe.inner, -half, -half, size, size);
        drawCtx.restore();

        // Secondary desktop peripheral arc (>= 1280px)
        if (width >= 1280) {
          const pSize = 520;
          const pHalf = pSize * 0.5;
          drawCtx.globalAlpha = 0.82 * heroOpacity;
          drawCtx.save();
          drawCtx.translate(width - 112 + pHalf, height * 1.12 - pHalf + heroShiftY);
          drawCtx.rotate(simTime * CW_RAD_PER_SEC);
          drawCtx.drawImage(astrolabe.peripheral, -pHalf, -pHalf, pSize, pSize);
          drawCtx.restore();
        }
      }

      // Secondary mobile/tablet arc emerging softly while scrolling into #projects
      if (hasProjectsRef.current && width < 1280) {
        const projOpacity = clamp01((scrollNorm - 0.32) / 0.58) * 0.92;
        if (projOpacity > 0.01) {
          const pSize = width >= 640 ? 420 : 320;
          const pHalf = pSize * 0.5;
          const ox = width >= 640 ? width - 112 + pHalf : width - 96 + pHalf;
          const oy = width >= 640 ? height + 128 - pHalf : height + 112 - pHalf;
          drawCtx.globalAlpha = projOpacity;
          drawCtx.save();
          drawCtx.translate(ox, oy);
          drawCtx.rotate(simTime * CCW_RAD_PER_SEC);
          drawCtx.drawImage(astrolabe.peripheral, -pHalf, -pHalf, pSize, pSize);
          drawCtx.restore();
        }
      }
    };

    const isHighRateNeeded = () => {
      const now = performance.now();
      return (
        simTime < 1.2 ||
        activeTrailCount > 0 ||
        activeBurstCount > 0 ||
        activeRingCount > 0 ||
        isTouchActive ||
        hasPendingFx() ||
        now - lastActivityMs < 950
      );
    };

    const tick = (now: number, dt: number) => {
      if (disposed || document.hidden || !enteredRef.current) {
        stopLoop();
        return;
      }

      const rawScrollNow = typeof window.scrollY === "number" ? window.scrollY : 0;
      if (Math.abs(rawScrollNow - lastScrollY) > 0.25) {
        lastScrollY = rawScrollNow;
        lastActivityMs = now;
        notifyFrameActivity(750);
      }

      simTime += dt;

      const targetPtrX = pointerXRef.current.get();
      const targetPtrY = pointerYRef.current.get();
      const ease = 1 - Math.exp(-4.5 * dt);
      smoothPtrX += (targetPtrX - smoothPtrX) * ease;
      smoothPtrY += (targetPtrY - smoothPtrY) * ease;

      const prevScroll = smoothScrollY;
      smoothScrollY += (rawScrollNow - smoothScrollY) * (1 - Math.exp(-6.0 * dt));
      const scrollDelta = smoothScrollY - prevScroll;
      const scrollNorm = clamp01(smoothScrollY / Math.max(1, height));

      // Music gently enriches shimmer & drift speed without forcing eternal 60fps
      const targetBoost = musicPlayingRef.current ? 1 : 0;
      musicBoost += (targetBoost - musicBoost) * (1 - Math.exp(-3.0 * dt));
      const speedMul = 1 + musicBoost * 0.35;
      const glowMul = 1 + musicBoost * 0.28;

      drawCtx.globalAlpha = 1;
      drawCtx.clearRect(0, 0, width, height);

      drawBackdropAtmosphere(scrollNorm);

      const isCompact = width < 768;
      // Constellations only stay illuminated while moving cursor/touch; linger briefly then fade out cleanly
      const pointerRecentlyMoved =
        enablePointerRef.current &&
        lastPtrX > -500 &&
        now - lastPointerMoveMs < CONSTELLATION_LINGER_MS;
      if (isTouchActive || pointerRecentlyMoved) {
        constellationFade = 1;
      } else if (constellationFade > 0.01) {
        constellationFade *= Math.exp(-4.8 * dt);
      } else {
        constellationFade = 0;
      }
      const showConstellation = constellationFade > 0.01 && lastConstellationX > -500;
      let b1D = CONSTELLATION_RADIUS_SQ;
      let b2D = CONSTELLATION_RADIUS_SQ;
      let b3D = CONSTELLATION_RADIUS_SQ;
      let b1X = 0;
      let b1Y = 0;
      let b2X = 0;
      let b2Y = 0;
      let b3X = 0;
      let b3Y = 0;

      const count = isCompact ? MOBILE_AMBIENT : MAX_AMBIENT;
      for (let i = 0; i < count; i++) {
        const m = ambientPool[i];
        const parallaxFactor = m.depth === 0 ? 8 : m.depth === 1 ? 16 : 26;
        m.x += (m.vx + Math.sin(simTime * 0.45 + m.phase) * 4) * dt * speedMul;
        m.y += m.vy * dt * speedMul - scrollDelta * (0.06 + m.depth * 0.07);

        if (m.y < -18) {
          m.y = height + 16;
          m.x = Math.random() * width;
        } else if (m.y > height + 18) {
          m.y = -16;
          m.x = Math.random() * width;
        }
        if (m.x < -18) m.x = width + 16;
        else if (m.x > width + 18) m.x = -16;

        const drawX = m.x - smoothPtrX * parallaxFactor;
        const drawY = m.y - smoothPtrY * parallaxFactor * 0.65;
        const twinkle = 0.68 + 0.32 * Math.sin(simTime * m.twinkleSpeed + m.phase);
        const mobileMoteBoost = isCompact ? (m.colorIdx === 2 ? 1.28 : 1.18) : 1;
        const alpha = Math.min(0.84, m.baseAlpha * twinkle * glowMul * mobileMoteBoost);

        if (showConstellation) {
          const pdx = drawX - lastConstellationX;
          const pdy = drawY - lastConstellationY;
          const distSq = pdx * pdx + pdy * pdy;
          if (distSq < b1D) {
            b3D = b2D;
            b3X = b2X;
            b3Y = b2Y;
            b2D = b1D;
            b2X = b1X;
            b2Y = b1Y;
            b1D = distSq;
            b1X = drawX;
            b1Y = drawY;
          } else if (distSq < b2D) {
            b3D = b2D;
            b3X = b2X;
            b3Y = b2Y;
            b2D = distSq;
            b2X = drawX;
            b2Y = drawY;
          } else if (distSq < b3D) {
            b3D = distSq;
            b3X = drawX;
            b3Y = drawY;
          }
        }

        drawGlowParticle(drawX, drawY, m.radius, alpha, m.colorIdx, 7.2);
      }

      drawCtx.globalAlpha = 1;

      if (showConstellation && b1D < CONSTELLATION_RADIUS_SQ) {
        const baseConstAlpha = isCompact ? 0.19 : 0.14;
        drawCtx.lineWidth = isCompact ? 0.9 : 0.8;
        const t1 = 1 - Math.sqrt(b1D) / CONSTELLATION_RADIUS;
        drawCtx.strokeStyle = `rgba(216,180,254,${(t1 * t1 * baseConstAlpha * constellationFade).toFixed(3)})`;
        drawCtx.beginPath();
        drawCtx.moveTo(lastConstellationX, lastConstellationY);
        drawCtx.lineTo(b1X, b1Y);
        drawCtx.stroke();

        if (b2D < CONSTELLATION_RADIUS_SQ) {
          const t2 = 1 - Math.sqrt(b2D) / CONSTELLATION_RADIUS;
          drawCtx.strokeStyle = `rgba(216,180,254,${(t2 * t2 * (baseConstAlpha * 0.86) * constellationFade).toFixed(3)})`;
          drawCtx.beginPath();
          drawCtx.moveTo(lastConstellationX, lastConstellationY);
          drawCtx.lineTo(b2X, b2Y);
          drawCtx.stroke();

          const cdx = b1X - b2X;
          const cdy = b1Y - b2Y;
          if (cdx * cdx + cdy * cdy < CONSTELLATION_CHORD_SQ) {
            drawCtx.strokeStyle = `rgba(192,132,252,${(Math.min(t1, t2) * (baseConstAlpha * 0.74) * constellationFade).toFixed(3)})`;
            drawCtx.beginPath();
            drawCtx.moveTo(b1X, b1Y);
            drawCtx.lineTo(b2X, b2Y);
            drawCtx.stroke();
          }
        }

        if (b3D < CONSTELLATION_RADIUS_SQ) {
          const t3 = 1 - Math.sqrt(b3D) / CONSTELLATION_RADIUS;
          drawCtx.strokeStyle = `rgba(192,132,252,${(t3 * t3 * (baseConstAlpha * 0.74) * constellationFade).toFixed(3)})`;
          drawCtx.beginPath();
          drawCtx.moveTo(lastConstellationX, lastConstellationY);
          drawCtx.lineTo(b3X, b3Y);
          drawCtx.stroke();
        }
      }

      activeTrailCount = renderPool(trailPool, dt, 2.8);
      activeBurstCount = renderPool(burstPool, dt, 2.4);
      drawCtx.globalAlpha = 1;
      activeRingCount = renderRings(dt);
    };

    const stopLoop = () => {
      if (unsubscribeClock) {
        unsubscribeClock();
        unsubscribeClock = null;
      }
      if (!enteredRef.current) {
        drawCtx.clearRect(0, 0, width, height);
      }
      wrapper.dataset.atmosphereState = "paused";
    };

    const startLoop = () => {
      if (disposed || unsubscribeClock || document.hidden || !enteredRef.current) return;
      wrapper.dataset.atmosphereState = "running";
      unsubscribeClock = subscribeFrameClock({
        isActive: isHighRateNeeded,
        onTick: tick,
      });
    };

    syncLoopRef.current = () => {
      if (enteredRef.current) startLoop();
      else stopLoop();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        pointerTouchActive = false;
        nativeTouchActive = false;
        activeTouchId = null;
        lastPtrX = -999;
        constellationFade = 0;
        syncTouchState();
        stopLoop();
      } else {
        startLoop();
      }
    };

    window.addEventListener("resize", resize);
    window.addEventListener("pointerdown", handlePointerDown, { passive: true });
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerup", handlePointerUp, { passive: true });
    window.addEventListener("pointercancel", handlePointerCancel, { passive: true });
    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    window.addEventListener("touchend", handleTouchEnd, { passive: true });
    window.addEventListener("touchcancel", handleTouchCancel, { passive: true });
    document.addEventListener("pointerleave", handlePointerLeave);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    if (document.hidden || !enteredRef.current) {
      wrapper.dataset.atmosphereState = "paused";
    } else {
      startLoop();
    }

    return () => {
      disposed = true;
      syncLoopRef.current = null;
      stopLoop();
      unsubscribeBurst();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd);
      window.removeEventListener("touchcancel", handleTouchCancel);
      document.removeEventListener("pointerleave", handlePointerLeave);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [prefersReducedMotion]);

  return (
    <div
      ref={wrapperRef}
      aria-hidden="true"
      data-atmosphere-state={prefersReducedMotion ? "disabled" : "idle"}
      className="pointer-events-none fixed inset-0 z-0"
    >
      {!prefersReducedMotion ? (
        <canvas ref={canvasRef} className="block h-full w-full" />
      ) : null}
    </div>
  );
}
