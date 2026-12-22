import { useEffect, useMemo, useRef, useState } from "react";
import type { MotionValue } from "framer-motion";
import {
  curledBrushbuddyRigLayers,
  curledBrushbuddyRigManifest,
} from "../assets/rigs/brushbuddy-curled";
import {
  DampedSpring,
  createIdentityTransform,
  degToRad,
  drawRigHierarchy,
  isDebugRigEnabled,
  isNearViewportOnMount,
  loadRigImage,
  resetBoneTransform,
  type Affine2D,
  type RigBoneDef,
  type RigBoneTransform,
  type RigDebugTuning,
} from "../lib/rigEngine";

export interface CurledBrushbuddyRigProps {
  fallbackSrc: string;
  alt: string;
  width: number;
  height: number;
  entered?: boolean;
  isHovered: boolean;
  tapCount: number;
  pointerX?: MotionValue<number>;
  pointerY?: MotionValue<number>;
  enablePointerFx: boolean;
  prefersReducedMotion: boolean;
  facingScaleX?: number;
  crawlSpeed?: MotionValue<number>;
  className?: string;
  onRigStateChange?: (active: boolean) => void;
}

const BLEED_PCT = 14;
const CANVAS_PCT = 100 + BLEED_PCT * 2;
const INSET_PAD = BLEED_PCT / CANVAS_PCT;
const MIN_ACTIVE_FRAME_MS = 15.5;
const MIN_IDLE_FRAME_MS = 32.0;

/**
 * Multi-layer 60fps Canvas2D rig for the snoozing curled Brushbuddy in `ProjectsSection`.
 *
 * - Idle: rhythmic breathing, lazy phase-lagged tail sway, gentle head snooze, rare tip twitches.
 * - Awake (hover or click): smoothly opens round ink eyes (~1.6s hold), lifts head toward cursor,
 *   and fires a joyful damped-spring tail wag impulse.
 */
export function CurledBrushbuddyRig({
  fallbackSrc,
  alt,
  width,
  height,
  entered = true,
  isHovered,
  tapCount,
  pointerX,
  pointerY,
  enablePointerFx,
  prefersReducedMotion,
  facingScaleX = 1,
  crawlSpeed,
  className = "",
  onRigStateChange,
}: CurledBrushbuddyRigProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rigReady, setRigReady] = useState(false);
  const debugEnabled = useMemo(() => isDebugRigEnabled(), []);

  const enteredRef = useRef(entered);
  const hoveredRef = useRef(isHovered);
  const enablePointerRef = useRef(enablePointerFx);
  const pointerXRef = useRef(pointerX);
  const pointerYRef = useRef(pointerY);
  const facingRef = useRef(facingScaleX);
  const crawlSpeedRef = useRef(crawlSpeed);
  const awakeHoldRef = useRef(0);
  const pendingWakeImpulseRef = useRef(0);
  const prevTapRef = useRef(tapCount);
  const prevHoveredRef = useRef(isHovered);
  const syncLoopRef = useRef<(() => void) | null>(null);

  enteredRef.current = entered;
  hoveredRef.current = isHovered;
  enablePointerRef.current = enablePointerFx;
  pointerXRef.current = pointerX;
  pointerYRef.current = pointerY;
  facingRef.current = facingScaleX;
  crawlSpeedRef.current = crawlSpeed;

  useEffect(() => {
    syncLoopRef.current?.();
  }, [entered]);

  const showRig = !prefersReducedMotion && rigReady;

  useEffect(() => {
    onRigStateChange?.(showRig);
  }, [showRig, onRigStateChange]);

  useEffect(() => {
    if (prefersReducedMotion) {
      awakeHoldRef.current = 0;
      pendingWakeImpulseRef.current = 0;
      prevTapRef.current = tapCount;
      return;
    }
    if (tapCount > prevTapRef.current) {
      awakeHoldRef.current = Math.max(awakeHoldRef.current, 1.6);
      pendingWakeImpulseRef.current += 1.0;
    }
    prevTapRef.current = tapCount;
  }, [tapCount, prefersReducedMotion]);

  useEffect(() => {
    if (prefersReducedMotion) {
      prevHoveredRef.current = isHovered;
      return;
    }
    if (isHovered && !prevHoveredRef.current) {
      awakeHoldRef.current = Math.max(awakeHoldRef.current, 1.6);
      pendingWakeImpulseRef.current += 0.65;
    }
    prevHoveredRef.current = isHovered;
  }, [isHovered, prefersReducedMotion]);

  useEffect(() => {
    const container = containerRef.current;
    if (prefersReducedMotion) {
      if (container) {
        container.dataset.rigLoop = "fallback";
        container.dataset.awake = "false";
      }
      setRigReady(false);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas || !container) return;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      ctx = null;
    }
    if (!ctx) {
      container.dataset.rigLoop = "fallback";
      container.dataset.awake = "false";
      setRigReady(false);
      return;
    }

    const drawCtx = ctx;
    const manifest = curledBrushbuddyRigManifest;
    const drawBones: RigBoneDef[] = [...manifest.bones].sort((a, b) => a.zIndex - b.zIndex);

    const byIdCache: Record<string, RigBoneDef> = {};
    const computedCache: Record<string, boolean> = {};
    const worldCache: Record<string, Affine2D> = {};
    const localScratch: Affine2D = [1, 0, 0, 1, 0, 0];
    const transforms: Record<string, RigBoneTransform> = {};
    for (let i = 0; i < manifest.bones.length; i++) {
      const b = manifest.bones[i];
      byIdCache[b.id] = b;
      computedCache[b.id] = false;
      worldCache[b.id] = [1, 0, 0, 1, 0, 0];
      transforms[b.id] = createIdentityTransform();
    }

    const debugTuning: RigDebugTuning = {
      enabled: debugEnabled,
      selectedBoneId: null,
      physicsScale: 1,
      testAngleDeg: 0,
      pivotOverrides: {},
    };

    const tailSpring = new DampedSpring(40, 6.0, degToRad(-15), degToRad(15));
    const headSpring = new DampedSpring(46, 7.6, degToRad(-9), degToRad(9));

    const eyeBox = manifest.eyeBoxes?.primary ?? { x: 0.1, y: 0.34, w: 0.14, h: 0.15 };
    const extraOverlays = [
      {
        imageId: "04_eyes_awake",
        boneId: "03_head",
        opacity: 0,
        clipRect: eyeBox,
      },
    ];

    let disposed = false;
    let rafId = 0;
    let isRunning = false;
    let isVisible = isNearViewportOnMount(container);
    let assetsLoaded = false;
    let simTime = 0;
    let crawlPhase = 0;
    let lastDrawTime = 0;
    let smoothPtrX = 0;
    let smoothPtrY = 0;
    let awakeBlend = 0;
    let lastAwakeAttr = "false";
    let twitchTimer = 4.6 + Math.random() * 3.0;

    const images: Record<string, HTMLImageElement> = {};

    const resizeCanvas = () => {
      if (disposed) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const baseW = container.clientWidth || width;
      const baseH = container.clientHeight || height;
      const targetW = Math.max(1, Math.round(baseW * (CANVAS_PCT / 100) * dpr));
      const targetH = Math.max(1, Math.round(baseH * (CANVAS_PCT / 100) * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    const evaluatePose = (dt: number) => {
      const targetPtrX =
        enablePointerRef.current && pointerXRef.current ? pointerXRef.current.get() : 0;
      const targetPtrY =
        enablePointerRef.current && pointerYRef.current ? pointerYRef.current.get() : 0;
      const ease = 1 - Math.exp(-7.5 * dt);
      smoothPtrX += (targetPtrX - smoothPtrX) * ease;
      smoothPtrY += (targetPtrY - smoothPtrY) * ease;

      const wakeBurst = pendingWakeImpulseRef.current;
      if (wakeBurst > 0) {
        pendingWakeImpulseRef.current = 0;
        const strength = Math.min(1.5, wakeBurst);
        tailSpring.impulse(strength * 3.8);
        headSpring.impulse(-strength * 1.4);
      }

      if (hoveredRef.current) {
        awakeHoldRef.current = Math.max(awakeHoldRef.current, 1.6);
      } else if (awakeHoldRef.current > 0) {
        awakeHoldRef.current = Math.max(0, awakeHoldRef.current - dt);
      }

      const targetAwake = awakeHoldRef.current > 0 ? 1 : 0;
      const blendRate = targetAwake > awakeBlend ? 12.0 : 4.2;
      awakeBlend += (targetAwake - awakeBlend) * (1 - Math.exp(-blendRate * dt));

      const awakeAttr = awakeBlend > 0.25 ? "true" : "false";
      if (awakeAttr !== lastAwakeAttr) {
        lastAwakeAttr = awakeAttr;
        container.dataset.awake = awakeAttr;
      }

      // Occasional sleepy tail-tip twitch
      twitchTimer -= dt;
      if (twitchTimer <= 0) {
        twitchTimer = 4.6 + Math.random() * 3.6;
        if (awakeBlend < 0.2) {
          tailSpring.impulse((Math.random() < 0.5 ? -1 : 1) * 1.35);
        }
      }

      // Gentle crawling inchworm ripple when orbiting around a button (fades cleanly to 0 when hovered)
      const speed = crawlSpeedRef.current ? Math.max(0, crawlSpeedRef.current.get()) : 0;
      crawlPhase += dt * speed * 5.2;
      const crawlWave = Math.sin(crawlPhase) * speed;

      // ~3.8s cozy breathing cycle
      const breathPhase = simTime * ((Math.PI * 2) / 3.8);
      const breath = Math.sin(breathPhase);

      const bodyTr = transforms["02_body"];
      resetBoneTransform(bodyTr);
      bodyTr.scaleY = 1 + 0.024 * breath + 0.016 * awakeBlend - 0.038 * crawlWave;
      bodyTr.scaleX = 1 - 0.016 * breath - 0.010 * awakeBlend + 0.05 * crawlWave;
      bodyTr.rotRad = breath * 0.012 + crawlWave * 0.032;

      // Lazy sleepy tail sway that speeds up & widens joyfully when woken or crawling
      const wagSpeed = 1 + awakeBlend * 2.1 + speed * 0.65;
      const wagAmp = 0.048 + awakeBlend * 0.092 + speed * 0.055;
      const tailTarget =
        Math.sin(simTime * 1.65 * wagSpeed - 0.8) * wagAmp + crawlWave * 0.065;
      const tailTr = transforms["01_tail"];
      resetBoneTransform(tailTr);
      tailTr.rotRad = tailSpring.step(dt, tailTarget, smoothPtrX * awakeBlend * 0.2);

      // Sleepy bob that lifts attentively toward cursor when awake
      const headTarget =
        breath * 0.02 +
        crawlWave * 0.038 +
        awakeBlend * (-0.055 + smoothPtrX * 0.045 - smoothPtrY * 0.025);
      const headTr = transforms["03_head"];
      resetBoneTransform(headTr);
      headTr.rotRad = headSpring.step(dt, headTarget, 0);
      headTr.ty = -0.006 * breath - 0.012 * awakeBlend;

      extraOverlays[0].opacity = Math.min(1, Math.max(0, awakeBlend));
    };

    const drawFrame = () => {
      if (disposed || !assetsLoaded) return;
      drawRigHierarchy({
        ctx: drawCtx,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        manifest,
        images,
        transforms,
        debug: debugEnabled ? debugTuning : undefined,
        worldCache,
        localScratch,
        sortedBones: drawBones,
        byIdCache,
        computedCache,
        insetPad: INSET_PAD,
        facingScaleX: facingRef.current,
        extraOverlays,
      });
    };

    const shouldRun = () =>
      !disposed && assetsLoaded && enteredRef.current && isVisible && !document.hidden;

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      isRunning = false;
      lastDrawTime = 0;
      container.dataset.rigLoop = "paused";
    };

    const tick = (now: number) => {
      if (!shouldRun()) {
        stopLoop();
        return;
      }

      const speedNow = crawlSpeedRef.current ? Math.max(0, crawlSpeedRef.current.get()) : 0;
      const isActive =
        simTime < 1.2 ||
        hoveredRef.current ||
        awakeHoldRef.current > 0 ||
        awakeBlend > 0.02 ||
        pendingWakeImpulseRef.current > 0 ||
        speedNow > 0.08;
      const minInterval = isActive ? MIN_ACTIVE_FRAME_MS : MIN_IDLE_FRAME_MS;

      if (lastDrawTime !== 0 && now - lastDrawTime < minInterval) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      const dt =
        lastDrawTime === 0
          ? 0.016
          : Math.min(0.05, Math.max(0.001, (now - lastDrawTime) / 1000));
      lastDrawTime = now;
      simTime += dt;

      evaluatePose(dt);
      drawFrame();
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (isRunning || !shouldRun()) return;
      isRunning = true;
      lastDrawTime = 0;
      container.dataset.rigLoop = "running";
      rafId = window.requestAnimationFrame(tick);
    };

    syncLoopRef.current = () => {
      if (shouldRun()) startLoop();
      else stopLoop();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    const handleResize = () => {
      resizeCanvas();
      if (assetsLoaded && !isRunning) drawFrame();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("resize", handleResize);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          const latest = entries[entries.length - 1];
          isVisible = latest ? latest.isIntersecting : true;
          if (isVisible) startLoop();
          else stopLoop();
        },
        { threshold: 0.02 },
      );
      io.observe(container);
    }

    let roRafId = 0;
    const scheduleResize = () => {
      if (roRafId !== 0) return;
      roRafId = window.requestAnimationFrame(() => {
        roRafId = 0;
        handleResize();
      });
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(scheduleResize);
      ro.observe(container);
    }

    const loadAllLayers = async () => {
      try {
        const entries = Object.entries(curledBrushbuddyRigLayers);
        const loaded = await Promise.all(
          entries.map(async ([id, src]) => [id, await loadRigImage(src)] as const),
        );
        if (disposed) return;
        for (const [id, img] of loaded) {
          images[id] = img;
        }
        assetsLoaded = true;
        container.dataset.rigLoop = "paused";
        container.dataset.awake = "false";
        resizeCanvas();
        evaluatePose(0.016);
        drawFrame();
        setRigReady(true);
        startLoop();
      } catch {
        if (!disposed) {
          container.dataset.rigLoop = "fallback";
          container.dataset.awake = "false";
          setRigReady(false);
        }
      }
    };

    void loadAllLayers();

    return () => {
      disposed = true;
      syncLoopRef.current = null;
      stopLoop();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("resize", handleResize);
      if (roRafId !== 0) window.cancelAnimationFrame(roRafId);
      io?.disconnect();
      ro?.disconnect();
    };
  }, [width, height, prefersReducedMotion, debugEnabled]);

  return (
    <div
      ref={containerRef}
      data-rig-active={showRig ? "true" : "false"}
      data-awake="false"
      className={`relative h-full w-full ${className}`}
    >
      <img
        src={fallbackSrc}
        alt={alt}
        width={width}
        height={height}
        loading="lazy"
        decoding="async"
        draggable={false}
        style={{
          aspectRatio: `${width} / ${height}`,
          transform: facingScaleX < 0 ? "scaleX(-1)" : undefined,
        }}
        className={`companion-shadow block h-auto w-full object-contain ${
          showRig ? "opacity-0" : "opacity-100"
        }`}
      />

      {!prefersReducedMotion ? (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          style={{
            inset: `-${BLEED_PCT}%`,
            width: `${CANVAS_PCT}%`,
            height: `${CANVAS_PCT}%`,
          }}
          className={`pointer-events-none absolute block ${
            showRig ? "opacity-100" : "opacity-0"
          }`}
        />
      ) : null}
    </div>
  );
}
