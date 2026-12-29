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

const MAX_AMBIENT = 30;
const MOBILE_AMBIENT = 22;
const STAMP_SIZE = 48;
const TRAIL_POOL_SIZE = 36;
const BURST_POOL_SIZE = 48;
const RING_POOL_SIZE = 10;
const CONSTELLATION_RADIUS = 152;
const CONSTELLATION_RADIUS_SQ = CONSTELLATION_RADIUS * CONSTELLATION_RADIUS;
const CONSTELLATION_CHORD_SQ = 118 * 118;
const CONSTELLATION_LINGER_MS = 1350;
const IDLE_SLEEP_MS = 1400;
const TAP_MAX_DRAG_PX = 14;
const TAP_THROTTLE_MS = 280;
const RUNE_DASH = [4, 7];
const EMPTY_DASH: number[] = [];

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

function createAmbientPool(width: number, height: number): AmbientMote[] {
  const pool: AmbientMote[] = [];
  for (let i = 0; i < MAX_AMBIENT; i++) {
    const depth = i % 3;
    const isLantern = i % 7 === 0;
    const isInk = !isLantern && i % 2 === 0;
    const depthScale = depth === 0 ? 0.65 : depth === 1 ? 0.94 : 1.24;
    pool.push({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 8 * depthScale,
      vy: -(5 + Math.random() * 10) * depthScale,
      radius: (isLantern ? 1.85 : 1.2 + Math.random() * 1.4) * depthScale,
      depth,
      baseAlpha: isLantern ? 0.36 + Math.random() * 0.16 : 0.22 + Math.random() * 0.16,
      phase: Math.random() * Math.PI * 2,
      twinkleSpeed: 0.95 + Math.random() * 1.35,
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

/**
 * Smart on-demand HiDPI (`dpr <= 1.5`) Witch Hat Atelier starlight & magic FX canvas:
 * - Renders razor-sharp starlight motes, click bursts, rune rings, pointer/touch spark trails,
 *   and constellation threads at smooth 60fps during any user interaction or scroll.
 * - After ~1.4s of complete stillness (all bursts, trails, rings, constellations, and scroll
 *   settled), paints one final clean starlight frame and unsubscribes from `frameClock` completely
 *   (0.0% idle GPU, zero fullscreen dirty-rects sent to Chrome Viz / Windows DWM).
 * - Wakes instantaneously on any pointermove, touch, scroll, resize, or magic burst event.
 */
export function MagicAtmosphereCanvas({
  pointerX,
  pointerY,
  enablePointerFx,
  isMusicPlaying,
  entered,
}: MagicAtmosphereCanvasProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const pointerXRef = useRef(pointerX);
  const pointerYRef = useRef(pointerY);
  const enablePointerRef = useRef(enablePointerFx);
  const musicPlayingRef = useRef(isMusicPlaying);
  const enteredRef = useRef(entered);
  const syncLoopRef = useRef<(() => void) | null>(null);

  pointerXRef.current = pointerX;
  pointerYRef.current = pointerY;
  enablePointerRef.current = enablePointerFx;
  musicPlayingRef.current = isMusicPlaying;
  enteredRef.current = entered;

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

    let width = window.innerWidth || 1280;
    let height = window.innerHeight || 720;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    wrapper.dataset.canvasDpr = String(dpr);

    const resize = () => {
      width = window.innerWidth || 1280;
      height = window.innerHeight || 720;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      wrapper.dataset.canvasDpr = String(dpr);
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
      p.alpha = (isTouch ? 0.52 : 0.4) + Math.random() * 0.12;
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
        p.alpha = 0.6 + Math.random() * 0.24;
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
      r.alpha = palette === "lantern" ? 0.4 : 0.44;
      r.colorIdx = palette === "lantern" ? 2 : palette === "amethyst" ? 0 : burstSeed % 3 === 0 ? 2 : 0;
    };

    let disposed = false;
    let unsubscribeClock: (() => void) | null = null;
    let lastExternalBurstMs = -1000;
    let lastActivityMs = -10000;
    let lastPointerMoveMs = -10000;
    let lastScrollY = typeof window.scrollY === "number" ? window.scrollY : 0;
    let simTime = 0;
    let smoothPtrX = 0;
    let smoothPtrY = 0;
    let smoothScrollY = lastScrollY;
    let musicBoost = 0;
    let activeTrailCount = 0;
    let activeBurstCount = 0;
    let activeRingCount = 0;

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

    const stopLoop = (nextState: "paused" | "sleeping" = "paused") => {
      if (unsubscribeClock) {
        unsubscribeClock();
        unsubscribeClock = null;
      }
      drawCtx.globalAlpha = 1;
      drawCtx.clearRect(0, 0, width, height);
      // Hide sleeping fullscreen canvas layer so Chrome Viz never composites a 1920x1200 transparent bitmap during idle rig ticks
      canvas.style.display = "none";
      wrapper.dataset.atmosphereState = nextState;
    };

    const isHighRateNeeded = () => true;

    let activeAlpha = 1;
    const drawAmbientField = (dt: number, scrollDelta: number, speedMul: number, glowMul: number, isCompact: boolean, showConstellation: boolean) => {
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
        const mobileMoteBoost = isCompact ? (m.colorIdx === 2 ? 1.24 : 1.16) : 1;
        const alpha = Math.min(0.84, m.baseAlpha * twinkle * glowMul * mobileMoteBoost) * activeAlpha;

        if (showConstellation) {
          const pdx = drawX - lastConstellationX;
          const pdy = drawY - lastConstellationY;
          const distSq = pdx * pdx + pdy * pdy;
          if (distSq < b1D) {
            b3D = b2D; b3X = b2X; b3Y = b2Y;
            b2D = b1D; b2X = b1X; b2Y = b1Y;
            b1D = distSq; b1X = drawX; b1Y = drawY;
          } else if (distSq < b2D) {
            b3D = b2D; b3X = b2X; b3Y = b2Y;
            b2D = distSq; b2X = drawX; b2Y = drawY;
          } else if (distSq < b3D) {
            b3D = distSq; b3X = drawX; b3Y = drawY;
          }
        }

        if (alpha > 0.008) {
          drawGlowParticle(drawX, drawY, m.radius, alpha, m.colorIdx, 6.8);
        }
      }
      return { b1D, b2D, b3D, b1X, b1Y, b2X, b2Y, b3X, b3Y };
    };

    const tick = (now: number, dt: number) => {
      if (disposed || document.hidden || !enteredRef.current) {
        stopLoop("paused");
        return;
      }

      const rawScrollNow = typeof window.scrollY === "number" ? window.scrollY : 0;
      if (Math.abs(rawScrollNow - lastScrollY) > 0.25) {
        lastScrollY = rawScrollNow;
        lastActivityMs = now;
        notifyFrameActivity(950);
      }

      simTime += dt;

      const targetPtrX = enablePointerRef.current ? pointerXRef.current.get() : 0;
      const targetPtrY = enablePointerRef.current ? pointerYRef.current.get() : 0;
      const ease = 1 - Math.exp(-5.0 * dt);
      smoothPtrX += (targetPtrX - smoothPtrX) * ease;
      smoothPtrY += (targetPtrY - smoothPtrY) * ease;

      const prevScroll = smoothScrollY;
      smoothScrollY += (rawScrollNow - smoothScrollY) * (1 - Math.exp(-7.0 * dt));
      const scrollDelta = smoothScrollY - prevScroll;

      const targetBoost = musicPlayingRef.current ? 1 : 0;
      musicBoost += (targetBoost - musicBoost) * (1 - Math.exp(-3.5 * dt));
      const speedMul = 1 + musicBoost * 0.28;
      const glowMul = 1 + musicBoost * 0.22;

      const idleMs = now - lastActivityMs;
      const targetAlpha =
        isTouchActive || idleMs < IDLE_SLEEP_MS - 350 || hasPendingFx() ? 1 : 0;
      activeAlpha += (targetAlpha - activeAlpha) * (1 - Math.exp(-(targetAlpha > activeAlpha ? 10 : 5.5) * dt));

      drawCtx.globalAlpha = 1;
      drawCtx.clearRect(0, 0, width, height);

      const isCompact = width < 768;
      const pointerRecentlyMoved =
        enablePointerRef.current &&
        lastPtrX > -500 &&
        now - lastPointerMoveMs < CONSTELLATION_LINGER_MS;
      if (isTouchActive || pointerRecentlyMoved) {
        constellationFade = 1;
      } else if (constellationFade > 0.01) {
        constellationFade *= Math.exp(-5.4 * dt);
      } else {
        constellationFade = 0;
      }
      const showConstellation = constellationFade > 0.01 && lastConstellationX > -500;
      const { b1D, b2D, b3D, b1X, b1Y, b2X, b2Y, b3X, b3Y } = drawAmbientField(
        dt,
        scrollDelta,
        speedMul,
        glowMul,
        isCompact,
        showConstellation,
      );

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

      // Go to zero-GPU sleep once all bursts, trails, rings, constellations, fade-out, and scroll have settled
      const ptrSettled =
        !enablePointerRef.current ||
        (Math.abs(targetPtrX - smoothPtrX) < 0.004 && Math.abs(targetPtrY - smoothPtrY) < 0.004);
      const scrollSettled = Math.abs(rawScrollNow - smoothScrollY) < 0.5;
      const idleElapsed = idleMs >= IDLE_SLEEP_MS;
      if (
        idleElapsed &&
        activeAlpha < 0.02 &&
        !isTouchActive &&
        activeTrailCount === 0 &&
        activeBurstCount === 0 &&
        activeRingCount === 0 &&
        constellationFade === 0 &&
        ptrSettled &&
        scrollSettled &&
        !hasPendingFx()
      ) {
        activeAlpha = 0;
        stopLoop("sleeping");
      }
    };

    const startLoop = (wakeDurationMs = 950) => {
      if (disposed || document.hidden || !enteredRef.current) return;
      lastActivityMs = performance.now();
      activeAlpha = Math.max(activeAlpha, 0.35);
      notifyFrameActivity(wakeDurationMs);
      if (unsubscribeClock) return;
      canvas.style.display = "block";
      wrapper.dataset.atmosphereState = "running";
      unsubscribeClock = subscribeFrameClock({
        isActive: isHighRateNeeded,
        onTick: tick,
      });
    };

    const markActivity = (durationMs = 950) => {
      lastActivityMs = performance.now();
      notifyFrameActivity(durationMs);
      if (enteredRef.current && !document.hidden && !unsubscribeClock) {
        startLoop(durationMs);
      }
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
      if (enteredRef.current && !document.hidden && !unsubscribeClock) {
        startLoop(1100);
      }
    });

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
      spawnBurst(x, y, "mixed", 7);
      spawnRing(x, y, "mixed");
      markActivity(1000);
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
      pointerTouchActive = true;
      syncTouchState();
      beginTouchAt(event.clientX, event.clientY);
      markActivity();
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (!enteredRef.current) return;
      const now = performance.now();
      if (event.pointerType === "touch") {
        if (!pointerTouchActive) {
          pointerTouchActive = true;
          syncTouchState();
          beginTouchAt(event.clientX, event.clientY);
          markActivity();
          return;
        }
        moveTouchTo(event.clientX, event.clientY);
        markActivity();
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
        markActivity();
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
      markActivity();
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
      const touch = event.touches[0];
      nativeTouchActive = true;
      activeTouchId = touch.identifier;
      if (!pointerTouchActive) {
        beginTouchAt(touch.clientX, touch.clientY);
      }
      syncTouchState();
      markActivity();
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (!enteredRef.current || !nativeTouchActive || pointerTouchActive) return;
      const touch = findActiveTouch(event.touches);
      if (!touch) return;
      moveTouchTo(touch.clientX, touch.clientY);
      markActivity();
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

    const handleScroll = () => {
      if (!enteredRef.current || document.hidden) return;
      markActivity(950);
    };

    const handleResize = () => {
      resize();
      if (enteredRef.current && !document.hidden && unsubscribeClock) {
        markActivity(600);
      }
    };

    syncLoopRef.current = () => {
      if (enteredRef.current) startLoop(1200);
      else stopLoop("paused");
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        pointerTouchActive = false;
        nativeTouchActive = false;
        activeTouchId = null;
        lastPtrX = -999;
        constellationFade = 0;
        syncTouchState();
        stopLoop("paused");
      } else if (enteredRef.current) {
        startLoop(1000);
      }
    };

    window.addEventListener("resize", handleResize);
    window.addEventListener("scroll", handleScroll, { passive: true });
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
      canvas.style.display = "none";
      wrapper.dataset.atmosphereState = "paused";
    } else {
      startLoop(1200);
    }

    return () => {
      disposed = true;
      syncLoopRef.current = null;
      stopLoop("paused");
      unsubscribeBurst();
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("scroll", handleScroll);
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
