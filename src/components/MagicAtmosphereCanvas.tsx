import { useEffect, useRef } from "react";
import type { MotionValue } from "framer-motion";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { subscribeMagicBurst, type MagicBurstPalette } from "../lib/magicFxBus";

export interface MagicAtmosphereCanvasProps {
  pointerX: MotionValue<number>;
  pointerY: MotionValue<number>;
  enablePointerFx: boolean;
  isMusicPlaying: boolean;
  entered: boolean;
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

const MAX_AMBIENT = 48;
const MOBILE_AMBIENT = 24;
const TRAIL_POOL_SIZE = 36;
const BURST_POOL_SIZE = 48;
const RING_POOL_SIZE = 10;
const CONSTELLATION_RADIUS = 145;
const CONSTELLATION_RADIUS_SQ = CONSTELLATION_RADIUS * CONSTELLATION_RADIUS;
const CONSTELLATION_CHORD_SQ = 115 * 115;
const RUNE_DASH = [4, 7];
const EMPTY_DASH: number[] = [];

const COLOR_PREFIXES = [
  "rgba(192,132,252,", // silver-amethyst
  "rgba(139,92,246,",  // violet ink
  "rgba(251,191,36,",  // warm lantern amber
] as const;

function pickColorIndex(palette: MagicBurstPalette | undefined, seed: number): number {
  if (palette === "amethyst") return seed % 3 === 0 ? 1 : 0;
  if (palette === "lantern") return seed % 3 === 0 ? 0 : 2;
  const r = seed % 5;
  if (r === 0) return 2;
  if (r <= 2) return 1;
  return 0;
}

function createAmbientPool(width: number, height: number): AmbientMote[] {
  const pool: AmbientMote[] = [];
  for (let i = 0; i < MAX_AMBIENT; i++) {
    const depth = i % 3;
    const isLantern = i % 7 === 0;
    const isInk = !isLantern && i % 2 === 0;
    const depthScale = depth === 0 ? 0.55 : depth === 1 ? 0.88 : 1.25;
    pool.push({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 9 * depthScale,
      vy: -(6 + Math.random() * 11) * depthScale,
      radius: (isLantern ? 1.8 : 1.2 + Math.random() * 1.4) * depthScale,
      depth,
      baseAlpha: isLantern ? 0.24 + Math.random() * 0.16 : 0.13 + Math.random() * 0.15,
      phase: Math.random() * Math.PI * 2,
      twinkleSpeed: 0.9 + Math.random() * 1.4,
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
      alpha: 0.36,
      colorIdx: 0,
    });
  }
  return pool;
}

/**
 * Lightweight 60fps Canvas2D Witch Hat Atelier atmosphere:
 * 3-depth floating ink motes & rare amber lantern sparks, fine-pointer micro-spark trail,
 * ultra-subtle cursor constellation threads, subtle music reactivity, and interactive click
 * bursts with expanding glyph rings (0 per-frame allocations).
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
    let width = window.innerWidth || 1280;
    let height = window.innerHeight || 720;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth || 1280;
      height = window.innerHeight || 720;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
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

    const spawnTrail = (x: number, y: number, vx: number, vy: number) => {
      const p = trailPool[trailHead];
      trailHead = (trailHead + 1) % TRAIL_POOL_SIZE;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = vx * 0.14 + (Math.random() - 0.5) * 14;
      p.vy = vy * 0.14 - 8 - Math.random() * 14;
      p.life = 0;
      p.maxLife = 0.48 + Math.random() * 0.34;
      p.radius = 1.0 + Math.random() * 1.3;
      p.alpha = 0.32 + Math.random() * 0.08;
      p.colorIdx = Math.random() < 0.22 ? 2 : Math.random() < 0.5 ? 0 : 1;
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
        p.radius = 1.3 + Math.random() * 2.1;
        p.alpha = 0.52 + Math.random() * 0.22;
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
      r.alpha = palette === "lantern" ? 0.34 : 0.38;
      r.colorIdx = palette === "lantern" ? 2 : palette === "amethyst" ? 0 : burstSeed % 3 === 0 ? 2 : 0;
    };

    const unsubscribeBurst = subscribeMagicBurst((event) => {
      const count = event.count ?? 12;
      spawnBurst(event.x, event.y, event.palette, count);
      if (event.ring ?? count >= 6) {
        spawnRing(event.x, event.y, event.palette);
      }
    });

    let lastPtrX = -999;
    let lastPtrY = -999;
    let trailAccum = 0;
    const handlePointerMove = (event: PointerEvent) => {
      if (!enablePointerRef.current || !enteredRef.current || event.pointerType === "touch") {
        return;
      }
      if (lastPtrX < -500) {
        lastPtrX = event.clientX;
        lastPtrY = event.clientY;
        return;
      }
      const dx = event.clientX - lastPtrX;
      const dy = event.clientY - lastPtrY;
      lastPtrX = event.clientX;
      lastPtrY = event.clientY;
      trailAccum += Math.hypot(dx, dy);
      if (trailAccum >= 24) {
        trailAccum = 0;
        spawnTrail(event.clientX, event.clientY, dx * 4, dy * 4);
      }
    };

    const handlePointerLeave = () => {
      lastPtrX = -999;
      lastPtrY = -999;
      trailAccum = 0;
    };

    let disposed = false;
    let rafId = 0;
    let isRunning = false;
    let lastTime = 0;
    let simTime = 0;
    let smoothPtrX = 0;
    let smoothPtrY = 0;
    let smoothScrollY = typeof window.scrollY === "number" ? window.scrollY : 0;
    let musicBoost = 0;

    const renderPool = (pool: SparkParticle[], dt: number, drag: number) => {
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        if (!p.active) continue;
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          continue;
        }
        const damp = Math.exp(-drag * dt);
        p.vx *= damp;
        p.vy = p.vy * damp - 12 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const progress = p.life / p.maxLife;
        const fade = (1 - progress) * (1 - progress);
        const alpha = p.alpha * fade;
        const r = p.radius * (1 - progress * 0.45);
        const prefix = COLOR_PREFIXES[p.colorIdx];

        drawCtx.fillStyle = `${prefix}${(alpha * 0.32).toFixed(3)})`;
        drawCtx.beginPath();
        drawCtx.arc(p.x, p.y, r * 2.6, 0, Math.PI * 2);
        drawCtx.fill();

        drawCtx.fillStyle = `${prefix}${alpha.toFixed(3)})`;
        drawCtx.beginPath();
        drawCtx.arc(p.x, p.y, r, 0, Math.PI * 2);
        drawCtx.fill();
      }
    };

    const renderRings = (dt: number) => {
      const hasDash = typeof drawCtx.setLineDash === "function";
      for (let i = 0; i < ringPool.length; i++) {
        const ring = ringPool[i];
        if (!ring.active) continue;
        ring.life += dt;
        if (ring.life >= ring.maxLife) {
          ring.active = false;
          continue;
        }
        const progress = ring.life / ring.maxLife;
        const inv = 1 - progress;
        const eased = 1 - inv * inv * inv;
        const radius = ring.startR + (ring.endR - ring.startR) * eased;
        const alpha = ring.alpha * inv * inv;
        const prefix = COLOR_PREFIXES[ring.colorIdx];

        drawCtx.lineWidth = 1.1;
        drawCtx.strokeStyle = `${prefix}${alpha.toFixed(3)})`;
        drawCtx.beginPath();
        drawCtx.arc(ring.x, ring.y, radius, 0, Math.PI * 2);
        drawCtx.stroke();

        // Delicate inner dashed rune arc
        if (hasDash) {
          drawCtx.setLineDash(RUNE_DASH);
          drawCtx.lineWidth = 0.8;
          drawCtx.strokeStyle = `${prefix}${(alpha * 0.62).toFixed(3)})`;
          drawCtx.beginPath();
          drawCtx.arc(ring.x, ring.y, radius * 0.72, progress * 0.9, progress * 0.9 + Math.PI * 1.45);
          drawCtx.stroke();
          drawCtx.setLineDash(EMPTY_DASH);
        }
      }
    };

    const tick = (now: number) => {
      if (disposed || document.hidden || !enteredRef.current) {
        stopLoop();
        return;
      }

      const dt =
        lastTime === 0 ? 0.016 : Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      simTime += dt;

      const targetPtrX = enablePointerRef.current ? pointerXRef.current.get() : 0;
      const targetPtrY = enablePointerRef.current ? pointerYRef.current.get() : 0;
      const ease = 1 - Math.exp(-4.5 * dt);
      smoothPtrX += (targetPtrX - smoothPtrX) * ease;
      smoothPtrY += (targetPtrY - smoothPtrY) * ease;

      const targetScroll = typeof window.scrollY === "number" ? window.scrollY : 0;
      const prevScroll = smoothScrollY;
      smoothScrollY += (targetScroll - smoothScrollY) * (1 - Math.exp(-6.0 * dt));
      const scrollDelta = smoothScrollY - prevScroll;

      const targetBoost = musicPlayingRef.current ? 1 : 0;
      musicBoost += (targetBoost - musicBoost) * (1 - Math.exp(-3.0 * dt));
      const speedMul = 1 + musicBoost * 0.35;
      const glowMul = 1 + musicBoost * 0.32;

      drawCtx.clearRect(0, 0, width, height);

      const showConstellation = enablePointerRef.current && lastPtrX > -500;
      let b1D = CONSTELLATION_RADIUS_SQ;
      let b2D = CONSTELLATION_RADIUS_SQ;
      let b3D = CONSTELLATION_RADIUS_SQ;
      let b1X = 0;
      let b1Y = 0;
      let b2X = 0;
      let b2Y = 0;
      let b3X = 0;
      let b3Y = 0;

      const count = width < 768 ? MOBILE_AMBIENT : MAX_AMBIENT;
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
        const twinkle = 0.72 + 0.28 * Math.sin(simTime * m.twinkleSpeed + m.phase);
        const alpha = Math.min(0.55, m.baseAlpha * twinkle * glowMul);
        const prefix = COLOR_PREFIXES[m.colorIdx];

        if (showConstellation) {
          const pdx = drawX - lastPtrX;
          const pdy = drawY - lastPtrY;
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

        // Soft outer halo (composited flat circles avoid expensive shadowBlur on Canvas2D)
        drawCtx.fillStyle = `${prefix}${(alpha * 0.26).toFixed(3)})`;
        drawCtx.beginPath();
        drawCtx.arc(drawX, drawY, m.radius * 3.1, 0, Math.PI * 2);
        drawCtx.fill();

        drawCtx.fillStyle = `${prefix}${alpha.toFixed(3)})`;
        drawCtx.beginPath();
        drawCtx.arc(drawX, drawY, m.radius, 0, Math.PI * 2);
        drawCtx.fill();
      }

      // Ultra-subtle zero-allocation constellation threads to nearest 2-3 motes near fine pointer
      if (showConstellation && b1D < CONSTELLATION_RADIUS_SQ) {
        drawCtx.lineWidth = 0.75;
        const t1 = 1 - Math.sqrt(b1D) / CONSTELLATION_RADIUS;
        drawCtx.strokeStyle = `rgba(216,180,254,${(t1 * t1 * 0.11).toFixed(3)})`;
        drawCtx.beginPath();
        drawCtx.moveTo(lastPtrX, lastPtrY);
        drawCtx.lineTo(b1X, b1Y);
        drawCtx.stroke();

        if (b2D < CONSTELLATION_RADIUS_SQ) {
          const t2 = 1 - Math.sqrt(b2D) / CONSTELLATION_RADIUS;
          drawCtx.strokeStyle = `rgba(216,180,254,${(t2 * t2 * 0.095).toFixed(3)})`;
          drawCtx.beginPath();
          drawCtx.moveTo(lastPtrX, lastPtrY);
          drawCtx.lineTo(b2X, b2Y);
          drawCtx.stroke();

          const cdx = b1X - b2X;
          const cdy = b1Y - b2Y;
          if (cdx * cdx + cdy * cdy < CONSTELLATION_CHORD_SQ) {
            drawCtx.strokeStyle = `rgba(192,132,252,${(Math.min(t1, t2) * 0.08).toFixed(3)})`;
            drawCtx.beginPath();
            drawCtx.moveTo(b1X, b1Y);
            drawCtx.lineTo(b2X, b2Y);
            drawCtx.stroke();
          }
        }

        if (b3D < CONSTELLATION_RADIUS_SQ) {
          const t3 = 1 - Math.sqrt(b3D) / CONSTELLATION_RADIUS;
          drawCtx.strokeStyle = `rgba(192,132,252,${(t3 * t3 * 0.08).toFixed(3)})`;
          drawCtx.beginPath();
          drawCtx.moveTo(lastPtrX, lastPtrY);
          drawCtx.lineTo(b3X, b3Y);
          drawCtx.stroke();
        }
      }

      renderPool(trailPool, dt, 2.8);
      renderPool(burstPool, dt, 2.4);
      renderRings(dt);

      rafId = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      isRunning = false;
      lastTime = 0;
      if (!enteredRef.current) {
        drawCtx.clearRect(0, 0, width, height);
      }
      wrapper.dataset.atmosphereState = "paused";
    };

    const startLoop = () => {
      if (disposed || isRunning || document.hidden || !enteredRef.current) return;
      isRunning = true;
      lastTime = 0;
      wrapper.dataset.atmosphereState = "running";
      rafId = window.requestAnimationFrame(tick);
    };

    syncLoopRef.current = () => {
      if (enteredRef.current) startLoop();
      else stopLoop();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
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
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      unsubscribeBurst();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerleave", handlePointerLeave);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [prefersReducedMotion]);

  return (
    <div
      ref={wrapperRef}
      aria-hidden="true"
      data-atmosphere-state={prefersReducedMotion ? "disabled" : "idle"}
      className="pointer-events-none fixed inset-0 z-[1]"
    >
      {!prefersReducedMotion ? (
        <canvas ref={canvasRef} className="block h-full w-full" />
      ) : null}
    </div>
  );
}
