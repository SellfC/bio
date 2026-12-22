import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  animate,
  motion,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
  type AnimationPlaybackControls,
  type MotionValue,
} from "framer-motion";
import {
  crawlerBrushbuddyRigLayers,
  crawlerBrushbuddyRigManifest,
} from "../assets/rigs/brushbuddy-crawler";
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
  isNearViewportOnMount,
  loadRigImage,
  resetBoneTransform,
  type Affine2D,
  type RigBoneDef,
  type RigBoneTransform,
  type RigDebugTuning,
} from "../lib/rigEngine";

export interface ScrollFollowerBrushbuddyProps {
  companion: ScrollCompanionConfig;
  seamRef: React.RefObject<HTMLElement | null>;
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
const SEAM_SPRING = { stiffness: 62, damping: 22, mass: 1.05 };
const MIN_ACTIVE_FRAME_MS = 15.5;
const MIN_IDLE_FRAME_MS = 32.0;

/**
 * Scroll-driven side-view Brushbuddy crawling left <-> right directly along the Hero/Projects divider seam.
 * Uses 1:1 horizontal-delta paw stride, smooth turnaround (`facingScaleX`), zero `useState` on scroll/pointermove,
 * and automatic `IntersectionObserver` / `document.hidden` / `prefers-reduced-motion` pauses.
 */
export function ScrollFollowerBrushbuddy({
  companion,
  seamRef,
  entered,
  hasProjects,
  activeSection,
  pointerX,
  pointerY,
  enablePointerFx,
  onNavigate,
}: ScrollFollowerBrushbuddyProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const trackRef = useRef<HTMLDivElement | null>(null);
  const crawlerWrapRef = useRef<HTMLDivElement | null>(null);
  const rigContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [rigReady, setRigReady] = useState(false);
  const debugEnabled = useMemo(() => isDebugRigEnabled(), []);

  const enteredRef = useRef(entered);
  const enablePointerRef = useRef(enablePointerFx);
  const pointerXRef = useRef(pointerX);
  const pointerYRef = useRef(pointerY);
  const reducedRef = useRef(prefersReducedMotion);
  const pendingTapImpulseRef = useRef(0);
  const syncLoopRef = useRef<(() => void) | null>(null);

  enteredRef.current = entered;
  enablePointerRef.current = enablePointerFx;
  pointerXRef.current = pointerX;
  pointerYRef.current = pointerY;
  reducedRef.current = prefersReducedMotion;

  // Bind crawl progress strictly to the Hero <-> Projects divider corridor
  const { scrollYProgress } = useScroll({
    target: seamRef,
    offset: ["start end", "end start"],
  });
  const smoothProgress = useSpring(scrollYProgress, SEAM_SPRING);
  const maxTravelX = useMotionValue(0);

  useEffect(() => {
    const track = trackRef.current;
    const wrap = crawlerWrapRef.current;
    if (!track || !wrap) return;

    const measure = () => {
      const trackW = track.clientWidth || 0;
      const spriteW = wrap.offsetWidth || 88;
      maxTravelX.set(Math.max(0, trackW - spriteW));
    };

    measure();

    let roRafId = 0;
    const scheduleMeasure = () => {
      if (roRafId !== 0) return;
      roRafId = window.requestAnimationFrame(() => {
        roRafId = 0;
        measure();
      });
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(scheduleMeasure);
      ro.observe(track);
      ro.observe(wrap);
    }

    window.addEventListener("resize", scheduleMeasure);
    return () => {
      window.removeEventListener("resize", scheduleMeasure);
      if (roRafId !== 0) window.cancelAnimationFrame(roRafId);
      ro?.disconnect();
    };
  }, [maxTravelX, hasProjects]);

  const crawlerX = useTransform([smoothProgress, maxTravelX], (latest: number[]) => {
    const p = latest[0] ?? 0;
    const maxX = latest[1] ?? 0;
    return Math.max(0, Math.min(maxX, p * maxX));
  });
  const crawlerXRef = useRef(crawlerX);
  crawlerXRef.current = crawlerX;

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
  }, [entered]);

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
    const manifest = crawlerBrushbuddyRigManifest;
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

    const tailSpring = new DampedSpring(44, 6.2, degToRad(-18), degToRad(18));
    const headSpring = new DampedSpring(48, 7.6, degToRad(-10), degToRad(10));
    const blinkCtrl = new BlinkController({
      minInterval: 3.1,
      maxInterval: 5.8,
      blinkDuration: 0.14,
      doubleChance: 0.22,
      initialDelay: 2.0,
    });

    const eyeBox = manifest.eyeBoxes?.primary ?? { x: 0.72, y: 0.3, w: 0.16, h: 0.18 };
    const extraOverlays = [
      {
        imageId: "06_eyes_blink",
        boneId: "03_body_front_head",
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
    let stridePhase = 0;
    let lastDrawTime = 0;
    let lastSparkTime = 0;
    let prevX = crawlerXRef.current.get();
    let smoothSpeed = 0;
    let smoothCrawlBlend = 0;
    let facingAccumDx = 0;
    let targetFacing: 1 | -1 = 1;
    let currentFacing = 1;
    let lastFacingAttr = "right";
    let smoothPtrX = 0;
    let smoothPtrY = 0;

    const images: Record<string, HTMLImageElement> = {};

    const resizeCanvas = () => {
      if (disposed) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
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
      !disposed && assetsLoaded && enteredRef.current && isVisible && !document.hidden;

    const evaluatePose = (dt: number, nowMs: number) => {
      const targetPtrX =
        enablePointerRef.current && pointerXRef.current ? pointerXRef.current.get() : 0;
      const targetPtrY =
        enablePointerRef.current && pointerYRef.current ? pointerYRef.current.get() : 0;
      const ptrEase = 1 - Math.exp(-7.5 * dt);
      smoothPtrX += (targetPtrX - smoothPtrX) * ptrEase;
      smoothPtrY += (targetPtrY - smoothPtrY) * ptrEase;

      const curX = crawlerXRef.current.get();
      const dx = curX - prevX;
      prevX = curX;
      const rawSpeed = Math.abs(dx) / Math.max(dt, 0.008);
      smoothSpeed += (rawSpeed - smoothSpeed) * (1 - Math.exp(-6.5 * dt));
      const rawBlend = Math.min(1, smoothSpeed / 42);
      const easedBlendTarget = rawBlend * rawBlend * (3 - 2 * rawBlend);
      smoothCrawlBlend += (easedBlendTarget - smoothCrawlBlend) * (1 - Math.exp(-7.5 * dt));
      const crawlBlend = smoothCrawlBlend;

      // Accumulate same-sign travel before flipping direction so tiny spring recoil never snaps facing
      if (Math.abs(dx) > 0.04) {
        if ((dx > 0 && facingAccumDx < 0) || (dx < 0 && facingAccumDx > 0)) {
          facingAccumDx = 0;
        }
        facingAccumDx += dx;
        if (facingAccumDx >= 5) {
          targetFacing = 1;
          facingAccumDx = 5;
        } else if (facingAccumDx <= -5) {
          targetFacing = -1;
          facingAccumDx = -5;
        }
      }

      const nextFacingAttr = targetFacing > 0 ? "right" : "left";
      if (nextFacingAttr !== lastFacingAttr) {
        lastFacingAttr = nextFacingAttr;
        const wrap = crawlerWrapRef.current;
        if (wrap) wrap.dataset.facing = nextFacingAttr;
      }
      currentFacing += (targetFacing - currentFacing) * (1 - Math.exp(-9.5 * dt));
      if (Math.abs(currentFacing) < 0.12) {
        currentFacing = targetFacing > 0 ? 0.12 : -0.12;
      }
      const turnProgress = Math.max(0, 1 - Math.abs(currentFacing));

      // Smooth distance-synced paw stride phase
      stridePhase += Math.abs(dx) * 0.125;
      const stride = Math.sin(stridePhase);
      const strideCos = Math.cos(stridePhase);

      // Throttled dust sparks along the seam line behind the tail while scurrying (no ring spam)
      if (
        smoothSpeed > 45 &&
        enteredRef.current &&
        !reducedRef.current &&
        nowMs - lastSparkTime >= 220
      ) {
        const btn = buttonRef.current;
        if (btn) {
          lastSparkTime = nowMs;
          const rect = btn.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            emitMagicBurst({
              x: rect.left + rect.width * (targetFacing > 0 ? 0.14 : 0.86),
              y: rect.bottom - 6,
              palette: targetFacing > 0 ? "amethyst" : "lantern",
              count: 2,
              ring: false,
            });
          }
        }
      }

      const tapBurst = pendingTapImpulseRef.current;
      if (tapBurst > 0) {
        pendingTapImpulseRef.current = 0;
        tailSpring.impulse(Math.min(1.4, tapBurst) * 4.5);
        headSpring.impulse(-Math.min(1.4, tapBurst) * 1.5);
        blinkCtrl.triggerBlink();
      }

      // Cozy idle breathing + inchworm spine arch during crawl + gentle crouch mid-turnaround
      const breath = Math.sin(simTime * 2.1);
      const backTr = transforms["02_body_back"];
      resetBoneTransform(backTr);
      backTr.scaleY =
        (1 + 0.022 * breath - 0.036 * stride * crawlBlend) * (1 - 0.07 * turnProgress);
      backTr.scaleX = 1 - 0.014 * breath + 0.045 * stride * crawlBlend;
      backTr.ty = -0.016 * Math.abs(strideCos) * crawlBlend + 0.03 * turnProgress;
      backTr.rotRad = 0.025 * stride * crawlBlend;

      // Front torso & head counter-arch with subtle cursor curiosity when resting
      const frontTr = transforms["03_body_front_head"];
      resetBoneTransform(frontTr);
      const headTarget =
        -0.03 * stride * crawlBlend +
        (1 - crawlBlend) * (breath * 0.02 - smoothPtrY * 0.03 * targetFacing);
      frontTr.rotRad = headSpring.step(dt, headTarget, 0);
      frontTr.ty = -0.012 * Math.max(0, strideCos) * crawlBlend;

      // Counter-phase paw stride (paws_a vs paws_b)
      const pawsA = transforms["04_paws_a"];
      resetBoneTransform(pawsA);
      pawsA.rotRad = degToRad(18) * stride * crawlBlend;
      pawsA.ty = -0.016 * Math.max(0, strideCos) * crawlBlend;

      const pawsB = transforms["05_paws_b"];
      resetBoneTransform(pawsB);
      pawsB.rotRad = degToRad(-18) * stride * crawlBlend;
      pawsB.ty = -0.016 * Math.max(0, -strideCos) * crawlBlend;

      // Energetic trailing tail wave while crawling; lazy sway at rest
      const tailTarget =
        Math.sin(simTime * (2.2 + crawlBlend * 3.8)) * (0.065 + crawlBlend * 0.08) +
        stride * 0.075 * crawlBlend;
      const tailTr = transforms["01_tail"];
      resetBoneTransform(tailTr);
      tailTr.rotRad = tailSpring.step(dt, tailTarget, 0);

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
        facingScaleX: currentFacing,
        extraOverlays,
      });
    };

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

      const xMoving = Math.abs(crawlerXRef.current.get() - prevX) > 0.05;
      const isActive =
        simTime < 1.2 ||
        xMoving ||
        smoothSpeed > 1 ||
        smoothCrawlBlend > 0.02 ||
        pendingTapImpulseRef.current > 0 ||
        extraOverlays[0].opacity > 0.01;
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

      evaluatePose(dt, now);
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

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("resize", handleResize);

    const loadAllLayers = async () => {
      try {
        const entries = Object.entries(crawlerBrushbuddyRigLayers);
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
      io?.disconnect();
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
    <div
      ref={trackRef}
      data-testid="scroll-follower-brushbuddy"
      data-visible={entered ? "true" : "false"}
      className="pointer-events-none relative h-[54px] w-full select-none sm:h-[64px] lg:h-[72px]"
    >
      {/* Glowing ink-brush seam illumination following the crawling Brushbuddy (color-stops only, zero filter blur) */}
      <motion.div
        aria-hidden="true"
        data-testid="seam-ink-glow"
        initial={false}
        animate={entered ? { opacity: 1 } : { opacity: 0 }}
        transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
        style={prefersReducedMotion ? { x: 0 } : { x: crawlerX }}
        className="pointer-events-none absolute -bottom-[5px] left-0 h-[10px] w-[96px] sm:w-[128px] lg:w-[144px]"
      >
        <div
          className="h-full w-full -translate-x-[12.5%] rounded-full sm:-translate-x-[18%]"
          style={{
            background:
              "radial-gradient(ellipse at 50% 50%, rgba(192, 132, 252, 0.52) 0%, rgba(251, 191, 36, 0.28) 38%, rgba(139, 92, 246, 0.12) 66%, transparent 100%)",
          }}
        />
      </motion.div>

      <motion.div
        ref={crawlerWrapRef}
        data-facing="right"
        initial={false}
        animate={entered ? { opacity: 1 } : { opacity: 0 }}
        transition={{ duration: 0.24, ease: "easeOut" }}
        style={prefersReducedMotion ? { x: 0 } : { x: crawlerX }}
        className="pointer-events-none absolute bottom-0 left-0 w-[72px] sm:w-[88px] lg:w-[100px]"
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
          className="pointer-events-auto group relative block min-h-11 w-full cursor-pointer rounded-xl bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]/70 disabled:pointer-events-none"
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
                className={`pointer-events-none absolute block ${
                  showRig ? "opacity-100" : "opacity-0"
                }`}
              />
            ) : null}
          </div>
        </motion.button>
      </motion.div>
    </div>
  );
}
