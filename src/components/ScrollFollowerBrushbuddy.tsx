import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  animate,
  motion,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
  useVelocity,
  type AnimationPlaybackControls,
  type MotionValue,
} from "framer-motion";
import {
  followerBrushbuddyRigLayers,
  followerBrushbuddyRigManifest,
} from "../assets/rigs/brushbuddy-follower";
import type { ScrollCompanionConfig } from "../config/profile";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { emitBurstFromElement, emitMagicBurst } from "../lib/magicFxBus";
import {
  BlinkController,
  DampedSpring,
  createIdentityTransform,
  degToRad,
  drawRigHierarchy,
  isDebugRigEnabled,
  loadRigImage,
  resetBoneTransform,
  type Affine2D,
  type RigBoneDef,
  type RigBoneTransform,
  type RigDebugTuning,
} from "../lib/rigEngine";

export interface ScrollFollowerBrushbuddyProps {
  companion: ScrollCompanionConfig;
  entered: boolean;
  hasProjects: boolean;
  activeSection: "profile" | "projects";
  pointerX: MotionValue<number>;
  pointerY: MotionValue<number>;
  enablePointerFx: boolean;
  onNavigate: (target: "profile" | "projects", event?: React.MouseEvent<HTMLElement>) => void;
}

const BLEED_PCT = 14;
const CANVAS_PCT = 100 + BLEED_PCT * 2;
const INSET_PAD = BLEED_PCT / CANVAS_PCT;

const FLIGHT_SPRING_Y = { stiffness: 115, damping: 21, mass: 0.75 };
const FLIGHT_SPRING_X = { stiffness: 110, damping: 22 };
const FLIGHT_SPRING_TILT = { stiffness: 170, damping: 22, mass: 0.55 };

/**
 * Scroll-linked flying Brushbuddy talisman traveling along the right margin on desktop (`xl+`).
 * Zero React `useState` in scroll/pointermove; pauses Canvas2D when narrow, hidden, or before entry.
 */
export function ScrollFollowerBrushbuddy({
  companion,
  entered,
  hasProjects,
  activeSection,
  pointerX,
  pointerY,
  enablePointerFx,
  onNavigate,
}: ScrollFollowerBrushbuddyProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const isWideDesktop = useMediaQuery("(min-width: 1280px)");
  const rigContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [rigReady, setRigReady] = useState(false);
  const debugEnabled = useMemo(() => isDebugRigEnabled(), []);

  const enteredRef = useRef(entered);
  const wideRef = useRef(isWideDesktop);
  const enablePointerRef = useRef(enablePointerFx);
  const pointerXRef = useRef(pointerX);
  const pointerYRef = useRef(pointerY);
  const reducedRef = useRef(prefersReducedMotion);
  const pendingTapImpulseRef = useRef(0);
  const syncLoopRef = useRef<(() => void) | null>(null);

  enteredRef.current = entered;
  wideRef.current = isWideDesktop;
  enablePointerRef.current = enablePointerFx;
  pointerXRef.current = pointerX;
  pointerYRef.current = pointerY;
  reducedRef.current = prefersReducedMotion;

  // Scroll-linked trajectory (strictly GPU transform, zero React state)
  const { scrollY, scrollYProgress } = useScroll();
  const scrollVelocity = useVelocity(scrollY);
  const maxTravelY = useMotionValue(
    typeof window !== "undefined" ? Math.max(120, (window.innerHeight || 800) - 210) : 520,
  );

  useEffect(() => {
    const updateTravel = () => {
      maxTravelY.set(Math.max(120, (window.innerHeight || 800) - 210));
    };
    updateTravel();
    window.addEventListener("resize", updateTravel);
    return () => window.removeEventListener("resize", updateTravel);
  }, [maxTravelY]);

  const rawFlightY = useTransform([scrollYProgress, maxTravelY], (latest: number[]) => {
    const p = latest[0] ?? 0;
    const maxT = latest[1] ?? 520;
    return 96 + p * maxT;
  });
  const rawArcX = useTransform(scrollYProgress, [0, 0.5, 1], [0, -10, 0]);
  const rawTilt = useTransform(scrollVelocity, [-2400, 0, 2400], [-14, 0, 14]);

  const flightY = useSpring(rawFlightY, FLIGHT_SPRING_Y);
  const flightX = useSpring(rawArcX, FLIGHT_SPRING_X);
  const flightRotate = useSpring(rawTilt, FLIGHT_SPRING_TILT);

  // Interruptible <=2-keyframe spring hop on click (G3)
  const hopY = useMotionValue(0);
  const hopRotate = useMotionValue(0);
  const hopControlsRef = useRef<AnimationPlaybackControls[]>([]);

  const stopHop = useCallback(() => {
    for (const ctrl of hopControlsRef.current) {
      ctrl.stop();
    }
    hopControlsRef.current = [];
  }, []);

  useEffect(() => {
    if (prefersReducedMotion) {
      stopHop();
      hopY.set(0);
      hopRotate.set(0);
    }
  }, [prefersReducedMotion, stopHop, hopY, hopRotate]);

  useEffect(() => stopHop, [stopHop]);

  useEffect(() => {
    syncLoopRef.current?.();
  }, [entered, isWideDesktop]);

  const scrollVelRef = useRef(scrollVelocity);
  scrollVelRef.current = scrollVelocity;

  const showRig = !prefersReducedMotion && rigReady;

  useEffect(() => {
    if (!hasProjects) return;
    const container = rigContainerRef.current;
    if (prefersReducedMotion) {
      if (container) container.dataset.rigLoop = "fallback";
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
      setRigReady(false);
      return;
    }

    const drawCtx = ctx;
    const manifest = followerBrushbuddyRigManifest;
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

    const tailSpring = new DampedSpring(46, 6.2, degToRad(-18), degToRad(18));
    const blinkCtrl = new BlinkController({
      minInterval: 3.1,
      maxInterval: 5.6,
      blinkDuration: 0.14,
      doubleChance: 0.22,
      initialDelay: 2.2,
    });

    const eyeBox = manifest.eyeBoxes?.primary ?? { x: 0.38, y: 0.14, w: 0.22, h: 0.12 };
    const extraOverlays = [
      {
        imageId: "03_eyes_blink",
        boneId: "01_body",
        opacity: 0,
        clipRect: eyeBox,
      },
    ];

    let disposed = false;
    let rafId = 0;
    let isRunning = false;
    let assetsLoaded = false;
    let simTime = 0;
    let lastTimestamp = 0;
    let lastSparkTime = 0;
    let smoothPtrX = 0;
    let smoothPtrY = 0;
    let smoothVel = 0;

    const images: Record<string, HTMLImageElement> = {};

    const resizeCanvas = () => {
      if (disposed) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const baseW = container.clientWidth || companion.width;
      const baseH = container.clientHeight || companion.height;
      const targetW = Math.max(1, Math.round(baseW * (CANVAS_PCT / 100) * dpr));
      const targetH = Math.max(1, Math.round(baseH * (CANVAS_PCT / 100) * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    const shouldRun = () =>
      !disposed && assetsLoaded && enteredRef.current && wideRef.current && !document.hidden;

    const evaluatePose = (dt: number, nowMs: number) => {
      const targetPtrX =
        enablePointerRef.current && pointerXRef.current ? pointerXRef.current.get() : 0;
      const targetPtrY =
        enablePointerRef.current && pointerYRef.current ? pointerYRef.current.get() : 0;
      const ease = 1 - Math.exp(-8.0 * dt);
      smoothPtrX += (targetPtrX - smoothPtrX) * ease;
      smoothPtrY += (targetPtrY - smoothPtrY) * ease;

      const rawVel = scrollVelRef.current.get();
      smoothVel += (rawVel - smoothVel) * (1 - Math.exp(-10.0 * dt));
      const clampedVel = Math.max(-2400, Math.min(2400, smoothVel));
      const velNorm = clampedVel / 2400; // +1 fast down, -1 fast up
      const speedMag = Math.abs(velNorm);

      // Throttled magic spark trail during fast scroll
      if (
        Math.abs(rawVel) > 380 &&
        enteredRef.current &&
        wideRef.current &&
        !reducedRef.current &&
        nowMs - lastSparkTime >= 210
      ) {
        const btn = buttonRef.current;
        if (btn) {
          lastSparkTime = nowMs;
          const rect = btn.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            emitMagicBurst({
              x: rect.left + rect.width * 0.5,
              y: rect.top + rect.height * 0.52,
              palette: rawVel > 0 ? "amethyst" : "lantern",
              count: 2,
            });
          }
        }
      }

      const tapBurst = pendingTapImpulseRef.current;
      if (tapBurst > 0) {
        pendingTapImpulseRef.current = 0;
        tailSpring.impulse(Math.min(1.4, tapBurst) * 4.8);
        blinkCtrl.triggerBlink();
      }

      // Cozy floating hover bob + speed-responsive squash & stretch
      const bob = Math.sin(simTime * 2.2);
      const bodyTr = transforms["01_body"];
      resetBoneTransform(bodyTr);
      bodyTr.ty = -0.022 * bob;
      bodyTr.scaleY = 1 + 0.02 * bob + 0.055 * speedMag;
      bodyTr.scaleX = 1 - 0.015 * bob - 0.036 * speedMag;
      bodyTr.rotRad = smoothPtrX * 0.05 + velNorm * 0.075;

      // Tail trails behind scroll velocity + lively idle wag
      const tailTarget =
        Math.sin(simTime * (2.6 + speedMag * 3.8)) * (0.068 + speedMag * 0.065) -
        velNorm * 0.24 -
        smoothPtrX * 0.04;
      const tailTr = transforms["02_tail"];
      resetBoneTransform(tailTr);
      tailTr.rotRad = tailSpring.step(dt, tailTarget, -velNorm * 0.55);

      extraOverlays[0].opacity = blinkCtrl.step(dt);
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
        extraOverlays,
      });
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      isRunning = false;
      lastTimestamp = 0;
      container.dataset.rigLoop = "paused";
    };

    const tick = (now: number) => {
      if (!shouldRun()) {
        stopLoop();
        return;
      }
      const dt =
        lastTimestamp === 0
          ? 0.016
          : Math.min(0.05, Math.max(0.001, (now - lastTimestamp) / 1000));
      lastTimestamp = now;
      simTime += dt;

      evaluatePose(dt, now);
      drawFrame();
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (isRunning || !shouldRun()) return;
      isRunning = true;
      lastTimestamp = 0;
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
        const entries = Object.entries(followerBrushbuddyRigLayers);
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
        evaluatePose(0.016, performance.now());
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
      ro?.disconnect();
    };
  }, [hasProjects, companion.width, companion.height, prefersReducedMotion, debugEnabled]);

  if (!hasProjects) {
    return null;
  }

  const targetSection: "profile" | "projects" =
    activeSection === "projects" ? "profile" : "projects";
  const ariaLabel =
    activeSection === "projects" ? companion.toProfileLabel : companion.toProjectsLabel;
  const titleText =
    activeSection === "projects" ? companion.hintToProfile : companion.hintToProjects;

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!entered) return;
    if (!prefersReducedMotion) {
      stopHop();
      pendingTapImpulseRef.current += 1.0;
      const curY = hopY.get();
      if (Math.abs(curY) < 0.25) hopY.set(-0.6);
      const yAnim = animate(hopY, 0, {
        type: "spring",
        stiffness: 280,
        damping: 14,
        mass: 0.7,
        velocity: curY < -6 ? -110 : -185,
      });
      const curRot = hopRotate.get();
      if (Math.abs(curRot) < 0.15) hopRotate.set(0.4);
      const rotAnim = animate(hopRotate, 0, {
        type: "spring",
        stiffness: 240,
        damping: 13,
        mass: 0.72,
        velocity: 22,
      });
      hopControlsRef.current = [yAnim, rotAnim];
      emitBurstFromElement(event.currentTarget, "mixed", 12);
    }
    onNavigate(targetSection, event);
  };

  return (
    <motion.div
      data-testid="scroll-follower-brushbuddy"
      data-visible={entered ? "true" : "false"}
      initial={false}
      animate={
        !entered
          ? { opacity: 0, scale: prefersReducedMotion ? 1 : 0.85 }
          : { opacity: 1, scale: 1 }
      }
      transition={
        prefersReducedMotion
          ? { duration: 0.18, ease: "easeOut" }
          : { type: "spring", stiffness: 220, damping: 22, mass: 0.7 }
      }
      style={
        prefersReducedMotion
          ? { y: 112 }
          : {
              x: flightX,
              y: flightY,
              rotate: flightRotate,
            }
      }
      className="pointer-events-none fixed top-0 right-3 z-30 hidden select-none xl:block 2xl:right-7"
    >
      <motion.button
        ref={buttonRef}
        type="button"
        onClick={handleClick}
        disabled={!entered}
        tabIndex={entered ? 0 : -1}
        aria-label={ariaLabel}
        title={titleText}
        style={prefersReducedMotion ? undefined : { y: hopY, rotate: hopRotate }}
        className="pointer-events-auto group relative block w-[74px] cursor-pointer rounded-2xl bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]/70 disabled:pointer-events-none 2xl:w-[86px]"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-2 rounded-full bg-[radial-gradient(circle,rgba(192,132,252,0.26)_0%,rgba(251,191,36,0.1)_46%,transparent_72%)] opacity-0 transition-opacity duration-200 ease-out group-hover:opacity-100"
        />
        <div
          ref={rigContainerRef}
          data-rig-active={showRig ? "true" : "false"}
          className="relative w-full"
        >
          <img
            src={companion.image}
            alt={companion.alt}
            width={companion.width}
            height={companion.height}
            loading="lazy"
            decoding="async"
            draggable={false}
            style={{ aspectRatio: `${companion.width} / ${companion.height}` }}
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
              className={`companion-shadow pointer-events-none absolute block ${
                showRig ? "opacity-100" : "opacity-0"
              }`}
            />
          ) : null}
        </div>
      </motion.button>
    </motion.div>
  );
}
