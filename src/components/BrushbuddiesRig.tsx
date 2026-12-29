import { useEffect, useMemo, useRef, useState } from "react";
import type { MotionValue } from "framer-motion";
import {
  brushbuddiesRigLayers,
  brushbuddiesRigManifest,
} from "../assets/rigs/brushbuddies";
import {
  BlinkController,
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
import { notifyFrameActivity, subscribeFrameClock } from "../lib/frameClock";

export interface BrushbuddiesRigProps {
  fallbackSrc: string;
  alt: string;
  width: number;
  height: number;
  entered: boolean;
  isCardEngaged: boolean;
  tapCount: number;
  pointerX?: MotionValue<number>;
  pointerY?: MotionValue<number>;
  tiltY?: MotionValue<number>;
  enablePointerFx: boolean;
  /** Boost to 60fps when pointerX/Y changes (true for desktop cursor, false for synthetic touch ambient drift). */
  boostOnPointerMove?: boolean;
  prefersReducedMotion: boolean;
  className?: string;
  onRigStateChange?: (active: boolean) => void;
}

/**
 * Multi-layer Canvas2D articulated rig for the perched Brushbuddies pair.
 *
 * Independent async motions:
 *   - White & black fluffy tails wag at distinct frequencies with cursor/tap spring inertia
 *   - Both bodies breathe with counter-phase area-preserving squash & stretch
 *   - Both creatures blink asynchronously using their own cropped blink layers (`05a` / `05b`)
 *   - Curious lean toward cursor on fine-pointer desktops (zero React re-renders on pointermove)
 *   - Excited wag burst on card hover or companion tap
 */
export function BrushbuddiesRig({
  fallbackSrc,
  alt,
  width,
  height,
  entered,
  isCardEngaged,
  tapCount,
  pointerX,
  pointerY,
  tiltY,
  enablePointerFx,
  boostOnPointerMove,
  prefersReducedMotion,
  className = "",
  onRigStateChange,
}: BrushbuddiesRigProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rigReady, setRigReady] = useState(false);
  const debugEnabled = useMemo(() => isDebugRigEnabled(), []);

  const enteredRef = useRef(entered);
  const engagedRef = useRef(isCardEngaged);
  const enablePointerRef = useRef(enablePointerFx);
  const boostOnPointerMoveRef = useRef(boostOnPointerMove ?? enablePointerFx);
  const pointerXRef = useRef(pointerX);
  const pointerYRef = useRef(pointerY);
  const tiltYRef = useRef(tiltY);
  const excitementRef = useRef(0);
  const pendingExciteImpulseRef = useRef(0);
  const prevTapRef = useRef(tapCount);
  const prevEngagedRef = useRef(isCardEngaged);
  const syncLoopRef = useRef<(() => void) | null>(null);

  enteredRef.current = entered;
  engagedRef.current = isCardEngaged;
  enablePointerRef.current = enablePointerFx;
  boostOnPointerMoveRef.current = boostOnPointerMove ?? enablePointerFx;
  pointerXRef.current = pointerX;
  pointerYRef.current = pointerY;
  tiltYRef.current = tiltY;

  useEffect(() => {
    syncLoopRef.current?.();
  }, [entered]);

  const showRig = !prefersReducedMotion && rigReady;

  useEffect(() => {
    onRigStateChange?.(showRig);
  }, [showRig, onRigStateChange]);

  useEffect(() => {
    if (!entered || prefersReducedMotion) {
      excitementRef.current = 0;
      pendingExciteImpulseRef.current = 0;
      prevTapRef.current = tapCount;
      return;
    }
    if (tapCount > prevTapRef.current) {
      excitementRef.current = Math.min(1.3, excitementRef.current * 0.4 + 1.0);
      pendingExciteImpulseRef.current += 1;
      notifyFrameActivity(950);
    }
    prevTapRef.current = tapCount;
  }, [entered, tapCount, prefersReducedMotion]);

  useEffect(() => {
    if (!entered || prefersReducedMotion) {
      prevEngagedRef.current = isCardEngaged;
      return;
    }
    if (isCardEngaged !== prevEngagedRef.current) {
      notifyFrameActivity(950);
    }
    if (isCardEngaged && !prevEngagedRef.current) {
      excitementRef.current = Math.min(1.0, excitementRef.current + 0.5);
      pendingExciteImpulseRef.current += 0.5;
    }
    prevEngagedRef.current = isCardEngaged;
  }, [entered, isCardEngaged, prefersReducedMotion]);

  useEffect(() => {
    const container = containerRef.current;
    if (prefersReducedMotion) {
      if (container) container.dataset.rigLoop = "fallback";
      setRigReady(false);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas || !container) return;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d", { willReadFrequently: true });
    } catch {
      ctx = null;
    }
    if (!ctx) {
      container.dataset.rigLoop = "fallback";
      setRigReady(false);
      return;
    }

    const drawCtx = ctx;
    const manifest = brushbuddiesRigManifest;
    // Exclude the legacy combined blink bone; we draw split eye patches parented to each body!
    const drawBones: RigBoneDef[] = manifest.bones
      .filter((b) => b.id !== "05_eyes_blink")
      .sort((a, b) => a.zIndex - b.zIndex);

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

    const whiteTailSpring = new DampedSpring(44, 6.2, degToRad(-20), degToRad(20));
    const blackTailSpring = new DampedSpring(52, 6.8, degToRad(-20), degToRad(20));
    const whiteBlink = new BlinkController({
      minInterval: 3.0,
      maxInterval: 5.4,
      blinkDuration: 0.14,
      doubleChance: 0.25,
      initialDelay: 1.8,
    });
    const blackBlink = new BlinkController({
      minInterval: 3.5,
      maxInterval: 6.1,
      blinkDuration: 0.14,
      doubleChance: 0.2,
      initialDelay: 3.1,
    });

    const whiteEyeBox = manifest.eyeBoxes?.white ?? { x: 0.25, y: 0.45, w: 0.25, h: 0.2 };
    const blackEyeBox = manifest.eyeBoxes?.black ?? { x: 0.62, y: 0.48, w: 0.25, h: 0.2 };

    const extraOverlays = [
      {
        imageId: "05a_white_eyes_blink",
        boneId: "03_white_body",
        opacity: 0,
        clipRect: whiteEyeBox,
      },
      {
        imageId: "05b_black_eyes_blink",
        boneId: "04_black_body",
        opacity: 0,
        clipRect: blackEyeBox,
      },
    ];

    let disposed = false;
    let unsubscribeClock: (() => void) | null = null;
    let isRunning = false;
    let isVisible = isNearViewportOnMount(container);
    let assetsLoaded = false;
    let simTime = 0;
    let lastPtrActivityMs = 0;
    let prevTargetPtrX = 0;
    let prevTargetPtrY = 0;
    let smoothPtrX = 0;
    let smoothPtrY = 0;
    let prevPtrX = 0;
    let smoothTiltY = 0;
    let prevTiltY = 0;
    let smoothEngage = 0;
    let idleWakeRemaining = 1.2;
    let hasPaintedIdleRest = false;

    const images: Record<string, HTMLImageElement> = {};

    const resizeCanvas = () => {
      if (disposed) return false;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const layoutW = container.clientWidth || width;
      const layoutH = container.clientHeight || height;
      const targetW = Math.max(1, Math.round(layoutW * dpr));
      const targetH = Math.max(1, Math.round(layoutH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        // Assigning canvas.width/height clears the backing store; force an immediate repaint even while calm-idle parked.
        hasPaintedIdleRest = false;
        return true;
      }
      return false;
    };

    const evaluatePose = (dt: number) => {
      const targetPtrX =
        enablePointerRef.current && pointerXRef.current ? pointerXRef.current.get() : 0;
      const targetPtrY =
        enablePointerRef.current && pointerYRef.current ? pointerYRef.current.get() : 0;
      const ptrEase = 1 - Math.exp(-8.5 * dt);
      prevPtrX = smoothPtrX;
      smoothPtrX += (targetPtrX - smoothPtrX) * ptrEase;
      smoothPtrY += (targetPtrY - smoothPtrY) * ptrEase;
      const ptrVelX = (smoothPtrX - prevPtrX) / Math.max(dt, 0.008);
      const targetTiltY =
        enablePointerRef.current && tiltYRef.current ? tiltYRef.current.get() : 0;
      prevTiltY = smoothTiltY;
      smoothTiltY += (targetTiltY - smoothTiltY) * (1 - Math.exp(-10.0 * dt));
      const tiltVel = (smoothTiltY - prevTiltY) / Math.max(dt, 0.008);

      smoothEngage += ((engagedRef.current ? 1 : 0) - smoothEngage) * (1 - Math.exp(-7.0 * dt));

      const exc = excitementRef.current;
      const excBurst = pendingExciteImpulseRef.current;
      if (excBurst > 0) {
        pendingExciteImpulseRef.current = 0;
        const strength = Math.min(1.6, excBurst);
        whiteTailSpring.impulse(strength * 4.5);
        blackTailSpring.impulse(-strength * 5.0);
        whiteBlink.triggerBlink();
      }
      if (excitementRef.current > 0.001) {
        excitementRef.current *= Math.exp(-2.1 * dt);
      } else {
        excitementRef.current = 0;
      }

      // Counter-phase fluffy squash-and-stretch breathing
      const wbPhase = simTime * 2.15;
      const bbPhase = simTime * 1.85 + 1.45;
      const wBreath = Math.sin(wbPhase);
      const bBreath = Math.sin(bbPhase);
      const hopPulse = Math.abs(Math.sin(simTime * 12.5)) * exc;

      const wBody = transforms["03_white_body"];
      resetBoneTransform(wBody);
      wBody.scaleY = 1 + 0.022 * wBreath + 0.028 * hopPulse;
      wBody.scaleX = 1 - 0.015 * wBreath - 0.018 * hopPulse;
      wBody.rotRad = smoothPtrX * 0.055 + wBreath * 0.018;
      wBody.ty = -0.018 * hopPulse + smoothPtrY * 0.008;

      const bBody = transforms["04_black_body"];
      resetBoneTransform(bBody);
      bBody.scaleY = 1 + 0.022 * bBreath + 0.024 * hopPulse;
      bBody.scaleX = 1 - 0.015 * bBreath - 0.016 * hopPulse;
      bBody.rotRad = smoothPtrX * 0.068 + bBreath * 0.022;
      bBody.ty = -0.014 * hopPulse - smoothPtrY * 0.006;

      // Independent asynchronous tail wagging (boosted sharply on hover/tap!)
      const wagSpeed = 1 + smoothEngage * 1.1 + exc * 2.4;
      const wagAmp = 1 + smoothEngage * 0.65 + exc * 1.35;

      const wTailTarget = Math.sin(simTime * 3.1 * wagSpeed) * 0.095 * wagAmp - smoothPtrX * 0.06;
      const wTail = transforms["01_white_tail"];
      resetBoneTransform(wTail);
      wTail.rotRad = whiteTailSpring.step(dt, wTailTarget, -ptrVelX * 0.25 - tiltVel * 0.06);

      const bTailTarget =
        Math.sin(simTime * 3.85 * wagSpeed + 1.9) * 0.11 * wagAmp + smoothPtrX * 0.065;
      const bTail = transforms["02_black_tail"];
      resetBoneTransform(bTail);
      bTail.rotRad = blackTailSpring.step(dt, bTailTarget, ptrVelX * 0.28 + tiltVel * 0.06);

      // Independent blinking on each Brushbuddy
      extraOverlays[0].opacity = whiteBlink.step(dt);
      extraOverlays[1].opacity = blackBlink.step(dt);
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
        extraOverlays,
      });
    };

    const stopLoop = () => {
      if (unsubscribeClock) {
        unsubscribeClock();
        unsubscribeClock = null;
      }
      isRunning = false;
      container.dataset.rigLoop = "paused";
    };

    const isHighRateNeeded = () => {
      const now = performance.now();
      return (
        simTime < 1.2 ||
        excitementRef.current > 0.02 ||
        pendingExciteImpulseRef.current > 0 ||
        now - lastPtrActivityMs < 950
      );
    };

    const tick = (now: number, dt: number) => {
      if (disposed || !isVisible || document.hidden || !enteredRef.current) {
        stopLoop();
        return;
      }

      if (boostOnPointerMoveRef.current) {
        const curPtrX = pointerXRef.current ? pointerXRef.current.get() : 0;
        const curPtrY = pointerYRef.current ? pointerYRef.current.get() : 0;
        if (
          Math.abs(curPtrX - prevTargetPtrX) > 0.002 ||
          Math.abs(curPtrY - prevTargetPtrY) > 0.002
        ) {
          prevTargetPtrX = curPtrX;
          prevTargetPtrY = curPtrY;
          lastPtrActivityMs = now;
          notifyFrameActivity(950);
        }
      }

      simTime += dt;
      evaluatePose(dt);

      // Blink & tail-flutter wake windows during calm idle: trigger synchronized with natural
      // async blinks instead of redundant extra timer bursts, so Brushbuddies stays alive and
      // blinks/flutters naturally at 30-60fps while minimizing Chrome Viz root damage-rect expansion.
      const isBlinking = extraOverlays[0].opacity > 0.01 || extraOverlays[1].opacity > 0.01;
      const isInteractive =
        simTime < 1.3 ||
        engagedRef.current ||
        excitementRef.current > 0.02 ||
        pendingExciteImpulseRef.current > 0 ||
        isBlinking ||
        now - lastPtrActivityMs < 1100;

      if (isInteractive) {
        idleWakeRemaining = isBlinking ? Math.max(idleWakeRemaining, 0.14) : Math.max(idleWakeRemaining, 0.35);
        hasPaintedIdleRest = false;
        drawFrame();
        return;
      }

      if (idleWakeRemaining > 0) {
        idleWakeRemaining = Math.max(0, idleWakeRemaining - dt);
        hasPaintedIdleRest = false;
        drawFrame();
        return;
      }

      if (!hasPaintedIdleRest) {
        hasPaintedIdleRest = true;
        drawFrame();
      }
    };

    const startLoop = () => {
      if (
        disposed ||
        !assetsLoaded ||
        isRunning ||
        !isVisible ||
        document.hidden ||
        !enteredRef.current
      ) {
        return;
      }
      isRunning = true;
      container.dataset.rigLoop = "running";
      unsubscribeClock = subscribeFrameClock({
        isActive: isHighRateNeeded,
        onTick: tick,
      });
    };

    syncLoopRef.current = () => {
      if (enteredRef.current) {
        startLoop();
      } else {
        stopLoop();
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    const handleResize = () => {
      const resized = resizeCanvas();
      if (assetsLoaded && (resized || !isRunning)) {
        drawFrame();
        hasPaintedIdleRest = true;
      }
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
        const entries = Object.entries(brushbuddiesRigLayers);
        const loaded = await Promise.all(
          entries.map(async ([id, src]) => [id, await loadRigImage(src)] as const),
        );
        if (disposed) return;
        for (const [id, img] of loaded) {
          images[id] = img;
        }
        assetsLoaded = true;
        container.dataset.rigLoop = "paused";
        resizeCanvas();
        evaluatePose(0.016);
        drawFrame();
        setRigReady(true);
        startLoop();
      } catch {
        if (!disposed) {
          container.dataset.rigLoop = "fallback";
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
      className={`relative h-full w-full ${className}`}
    >
      {/* Preserves `#profile img.companion-shadow`, explicit dimensions & reduced-motion fallback */}
      <img
        src={fallbackSrc}
        alt={alt}
        width={width}
        height={height}
        decoding="async"
        draggable={false}
        style={{ aspectRatio: `${width} / ${height}` }}
        className={`companion-shadow block h-auto w-full object-contain ${
          showRig ? "opacity-0" : "opacity-100"
        }`}
      />

      {!prefersReducedMotion ? (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          style={{ willChange: "transform", contain: "strict" }}
          className={`pointer-events-none absolute inset-0 block h-full w-full ${
            showRig ? "opacity-100" : "opacity-0"
          }`}
        />
      ) : null}
    </div>
  );
}
