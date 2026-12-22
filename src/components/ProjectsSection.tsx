import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  animate,
  motion,
  useMotionValue,
  useSpring,
  type AnimationPlaybackControls,
  type MotionValue,
} from "framer-motion";
import { ArrowUp, ArrowUpRight, Bot, Globe, Wrench } from "lucide-react";
import {
  curatedArt,
  resolveOptionalImage,
  sanitizeExternalUrl,
  type CompanionArtConfig,
  type GithubContact,
  type ProjectCategory,
  type ProjectItem,
  type ProjectsSectionConfig,
} from "../config/profile";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { emitBurstFromElement } from "../lib/magicFxBus";
import { isNearViewportOnMount } from "../lib/rigEngine";
import { subscribeFrameClock } from "../lib/frameClock";
import {
  sampleRoundedRectPerimeter,
  wrapAngleDelta,
  type PerimeterPose,
} from "../lib/perimeterPath";
import { CurledBrushbuddyRig } from "./CurledBrushbuddyRig";
import { GitHubIcon } from "./icons/BrandIcons";
import { SlidingTabIndicator } from "./SlidingTabIndicator";

interface ProjectsSectionProps {
  section: ProjectsSectionConfig;
  projects: readonly ProjectItem[];
  github?: GithubContact;
  backToTopLabel: string;
  entered?: boolean;
  enablePointerFx: boolean;
  enableTouchAmbient?: boolean;
  scrollTiltX?: MotionValue<number>;
  pointerX?: MotionValue<number>;
  pointerY?: MotionValue<number>;
  onBackToTop?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
}

type FilterCategory = "all" | ProjectCategory;

const CATEGORY_ORDER: readonly ProjectCategory[] = ["web", "github", "bot", "tool"];
const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const SPRING_SPOT = { stiffness: 190, damping: 28, mass: 0.55 };
const CARD_SPOT_HALF = 220;
const CARD_STAGGER_DELAYS = [0, 0.045, 0.08, 0.105] as const;

function CategoryIcon({ category }: { category: ProjectCategory }) {
  switch (category) {
    case "web":
      return <Globe className="h-3.5 w-3.5" aria-hidden="true" />;
    case "github":
      return <GitHubIcon className="h-3.5 w-3.5" aria-hidden="true" />;
    case "bot":
      return <Bot className="h-3.5 w-3.5" aria-hidden="true" />;
    case "tool":
      return <Wrench className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

interface CompanionAccentProps {
  companion: CompanionArtConfig;
  entered: boolean;
  enablePointerFx: boolean;
  enableAmbientParallax: boolean;
  prefersReducedMotion: boolean;
  pointerX?: MotionValue<number>;
  pointerY?: MotionValue<number>;
}

/**
 * Interactive Witch Hat Atelier Brushbuddy accent with interruptible <=2-keyframe spring response (G3).
 */
function getProjectSpanClasses(
  index: number,
  total: number,
  isFeatured: boolean,
  featuredAtZero: boolean,
): string {
  if (total === 1) return "md:col-span-2 lg:col-span-12";
  if (total === 2) return "lg:col-span-6";
  if (total === 3) {
    if (isFeatured && featuredAtZero) return "md:col-span-2 lg:col-span-12";
    return featuredAtZero ? "lg:col-span-6" : "lg:col-span-4";
  }
  if (total === 4 && featuredAtZero) {
    if (index === 0) return "lg:col-span-7";
    if (index === 1) return "lg:col-span-5";
    return "lg:col-span-6";
  }
  if (isFeatured && featuredAtZero && total % 2 === 1) return "md:col-span-2 lg:col-span-12";
  if (featuredAtZero && index === 0) return "lg:col-span-7";
  if (featuredAtZero && index === 1) return "lg:col-span-5";
  return "lg:col-span-6";
}

function ProjectsCompanion({
  companion,
  entered,
  enablePointerFx,
  enableAmbientParallax,
  prefersReducedMotion,
  pointerX,
  pointerY,
}: CompanionAccentProps) {
  const hopY = useMotionValue(0);
  const hopRotate = useMotionValue(0);
  const tapCountRef = useRef(0);
  const [tapCount, setTapCount] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [rigActive, setRigActive] = useState(false);
  const controlsRef = useRef<AnimationPlaybackControls[]>([]);
  const useAnimatedRig = companion.image === curatedArt.brushbuddyCurled;

  const stopActiveAnimations = useCallback(() => {
    for (const ctrl of controlsRef.current) {
      ctrl.stop();
    }
    controlsRef.current = [];
  }, []);

  useEffect(() => {
    if (prefersReducedMotion) {
      stopActiveAnimations();
      hopY.set(0);
      hopRotate.set(0);
    }
  }, [prefersReducedMotion, stopActiveAnimations, hopY, hopRotate]);

  useEffect(() => stopActiveAnimations, [stopActiveAnimations]);

  const triggerSpringHop = useCallback(() => {
    if (prefersReducedMotion) return;
    stopActiveAnimations();
    tapCountRef.current += 1;
    setTapCount((prev) => prev + 1);
    const tiltDir = tapCountRef.current % 2 === 0 ? -1 : 1;

    // Two-keyframe velocity impulse from live state (framer-motion v12 spring constraint G3)
    const curY = hopY.get();
    if (Math.abs(curY) < 0.25) {
      hopY.set(-0.6);
    }
    const yAnim = animate(hopY, 0, {
      type: "spring",
      stiffness: 280,
      damping: 14,
      mass: 0.7,
      velocity: curY < -6 ? -115 : -195,
    });

    const curRot = hopRotate.get();
    if (Math.abs(curRot) < 0.15) {
      hopRotate.set(tiltDir * 0.4);
    }
    const rotAnim = animate(hopRotate, 0, {
      type: "spring",
      stiffness: 240,
      damping: 13,
      mass: 0.72,
      velocity: tiltDir * 24,
    });

    controlsRef.current = [yAnim, rotAnim];
  }, [prefersReducedMotion, stopActiveAnimations, hopY, hopRotate]);

  return (
    <motion.button
      type="button"
      onClick={(event) => {
        triggerSpringHop();
        if (!prefersReducedMotion) {
          emitBurstFromElement(event.currentTarget, "lantern", 12);
        }
      }}
      onPointerEnter={(event) => {
        if (!enablePointerFx || event.pointerType === "touch") return;
        setIsHovered(true);
        triggerSpringHop();
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "touch") return;
        setIsHovered(false);
      }}
      onFocus={() => setIsHovered(true)}
      onBlur={() => setIsHovered(false)}
      aria-label={`Погладить кисточника: ${companion.alt}`}
      title={companion.alt}
      style={prefersReducedMotion ? undefined : { y: hopY, rotate: hopRotate }}
      className="group relative flex shrink-0 cursor-pointer items-center justify-center rounded-2xl bg-transparent p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]/70"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -inset-2.5 rounded-full bg-[radial-gradient(circle,rgba(192,132,252,0.34)_0%,rgba(251,191,36,0.12)_48%,transparent_74%)] opacity-65 transition-opacity duration-200 ease-out group-hover:opacity-100"
      />
      <div className={rigActive ? "relative w-[72px] sm:w-[88px]" : "animate-companion-snooze relative w-[72px] sm:w-[88px]"}>
        {useAnimatedRig ? (
          <CurledBrushbuddyRig
            fallbackSrc={companion.image}
            alt={companion.alt}
            width={companion.width}
            height={companion.height}
            entered={entered}
            isHovered={isHovered}
            tapCount={tapCount}
            pointerX={pointerX}
            pointerY={pointerY}
            enablePointerFx={enableAmbientParallax}
            prefersReducedMotion={prefersReducedMotion}
            onRigStateChange={setRigActive}
          />
        ) : (
          <img
            src={companion.image}
            alt={companion.alt}
            width={companion.width}
            height={companion.height}
            loading="lazy"
            decoding="async"
            draggable={false}
            style={{ aspectRatio: `${companion.width} / ${companion.height}` }}
            className="companion-shadow block h-auto w-full object-contain"
          />
        )}
      </div>
    </motion.button>
  );
}

interface GithubOrbitCompanionProps {
  githubUrl: string;
  githubLabel: string;
  companion: CompanionArtConfig;
  entered: boolean;
  enablePointerFx: boolean;
  enableAmbientParallax: boolean;
  prefersReducedMotion: boolean;
  pointerX?: MotionValue<number>;
  pointerY?: MotionValue<number>;
}

const ORBIT_SPEED_PX_S = 30;

/**
 * Wraps the "Весь GitHub" CTA with an orbiting Brushbuddy smoothly traversing
 * the button's rounded-rectangle perimeter via rAF-driven GPU transforms (zero React re-renders).
 */
function GithubOrbitCompanion({
  githubUrl,
  githubLabel,
  companion,
  entered,
  enablePointerFx,
  enableAmbientParallax,
  prefersReducedMotion,
  pointerX,
  pointerY,
}: GithubOrbitCompanionProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLAnchorElement | null>(null);
  const moverRef = useRef<HTMLDivElement | null>(null);
  const enteredRef = useRef(entered);
  const isHoveredRef = useRef(false);
  const syncLoopRef = useRef<(() => void) | null>(null);
  const hopY = useMotionValue(0);
  const hopRotate = useMotionValue(0);
  const crawlSpeedMv = useMotionValue(prefersReducedMotion ? 0 : 1);
  const tapCountRef = useRef(0);
  const [tapCount, setTapCount] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const controlsRef = useRef<AnimationPlaybackControls[]>([]);
  const useAnimatedRig = companion.image === curatedArt.brushbuddyCurled;

  enteredRef.current = entered;
  isHoveredRef.current = isHovered;

  useEffect(() => {
    syncLoopRef.current?.();
  }, [entered]);

  const stopActiveAnimations = useCallback(() => {
    for (const ctrl of controlsRef.current) {
      ctrl.stop();
    }
    controlsRef.current = [];
  }, []);

  useEffect(() => {
    if (prefersReducedMotion) {
      stopActiveAnimations();
      hopY.set(0);
      hopRotate.set(0);
      crawlSpeedMv.set(0);
    }
  }, [prefersReducedMotion, stopActiveAnimations, hopY, hopRotate, crawlSpeedMv]);

  useEffect(() => stopActiveAnimations, [stopActiveAnimations]);

  const triggerSpringHop = useCallback(() => {
    if (prefersReducedMotion) return;
    stopActiveAnimations();
    tapCountRef.current += 1;
    setTapCount((prev) => prev + 1);
    const tiltDir = tapCountRef.current % 2 === 0 ? -1 : 1;

    const curY = hopY.get();
    if (Math.abs(curY) < 0.25) hopY.set(-0.6);
    const yAnim = animate(hopY, 0, {
      type: "spring",
      stiffness: 280,
      damping: 14,
      mass: 0.7,
      velocity: curY < -6 ? -115 : -195,
    });

    const curRot = hopRotate.get();
    if (Math.abs(curRot) < 0.15) hopRotate.set(tiltDir * 0.4);
    const rotAnim = animate(hopRotate, 0, {
      type: "spring",
      stiffness: 240,
      damping: 13,
      mass: 0.72,
      velocity: tiltDir * 24,
    });

    controlsRef.current = [yAnim, rotAnim];
  }, [prefersReducedMotion, stopActiveAnimations, hopY, hopRotate]);

  useEffect(() => {
    const stage = stageRef.current;
    const btn = buttonRef.current;
    const mover = moverRef.current;
    if (!stage || !btn || !mover) return;

    const poseScratch: PerimeterPose = {
      x: 0,
      y: 0,
      angleDeg: 0,
      perimeter: 1,
      cornerProximity: 0,
    };
    let rectW = btn.offsetWidth || 142;
    let rectH = btn.offsetHeight || 40;
    let rectR = 12;
    let effectiveR = 16;
    let spriteW = mover.offsetWidth || 52;
    let spriteH = mover.offsetHeight || Math.round(spriteW * (companion.height / companion.width));

    const readGeometry = () => {
      rectW = btn.offsetWidth || 142;
      rectH = btn.offsetHeight || 40;
      spriteW = mover.offsetWidth || 52;
      spriteH = mover.offsetHeight || Math.round(spriteW * (companion.height / companion.width));
      try {
        const parsed = parseFloat(window.getComputedStyle(btn).borderTopLeftRadius || "12");
        rectR = Number.isFinite(parsed) ? Math.max(0, parsed) : 12;
      } catch {
        rectR = 12;
      }
      effectiveR = Math.min(rectR + 4, rectW * 0.5, rectH * 0.5);
    };

    const applyTransform = (x: number, y: number, angleDeg: number) => {
      const tx = x - spriteW * 0.5;
      const ty = y - spriteH * 0.94;
      mover.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) rotate(${angleDeg.toFixed(2)}deg)`;
    };

    readGeometry();

    if (prefersReducedMotion) {
      crawlSpeedMv.set(0);
      applyTransform(Math.max(spriteW * 0.5, rectW - rectR - 18), 0, 0);
      mover.dataset.orbitLoop = "fallback";
      return;
    }

    let disposed = false;
    let unsubscribeClock: (() => void) | null = null;
    let isRunning = false;
    let isVisible = isNearViewportOnMount(stage);
    let distance = Math.max(0, rectW * 0.35);
    let speedMul = 1;
    let smoothAngleDeg = 0;

    const placeAtDistance = (snapAngle: boolean) => {
      sampleRoundedRectPerimeter(distance, rectW, rectH, effectiveR, poseScratch);
      if (snapAngle) {
        smoothAngleDeg = poseScratch.angleDeg;
      }
      applyTransform(poseScratch.x, poseScratch.y, smoothAngleDeg);
    };

    placeAtDistance(true);

    const shouldRun = () =>
      !disposed && enteredRef.current && isVisible && !document.hidden;

    const stopLoop = () => {
      if (unsubscribeClock) {
        unsubscribeClock();
        unsubscribeClock = null;
      }
      isRunning = false;
      mover.dataset.orbitLoop = "paused";
    };

    const tick = (_now: number, dt: number) => {
      if (!shouldRun()) {
        stopLoop();
        return;
      }

      const targetMul = isHoveredRef.current ? 0 : 1;
      speedMul += (targetMul - speedMul) * (1 - Math.exp(-7.0 * dt));
      crawlSpeedMv.set(speedMul);

      // Smoothly decelerate on rounded corner arcs and ease tangent angle along shortest arc
      const cornerSlow = 1 - 0.34 * (poseScratch.cornerProximity ?? 0);
      const perimeter = poseScratch.perimeter > 1 ? poseScratch.perimeter : 2 * (rectW + rectH);
      distance = (distance + ORBIT_SPEED_PX_S * speedMul * cornerSlow * dt) % perimeter;
      sampleRoundedRectPerimeter(distance, rectW, rectH, effectiveR, poseScratch);
      smoothAngleDeg +=
        wrapAngleDelta(smoothAngleDeg, poseScratch.angleDeg) * (1 - Math.exp(-7.5 * dt));
      applyTransform(poseScratch.x, poseScratch.y, smoothAngleDeg);
    };

    const startLoop = () => {
      if (isRunning || !shouldRun()) return;
      isRunning = true;
      mover.dataset.orbitLoop = "running";
      unsubscribeClock = subscribeFrameClock({
        onTick: tick,
      });
    };

    syncLoopRef.current = () => {
      if (shouldRun()) startLoop();
      else stopLoop();
    };

    const handleVisibility = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    let roRafId = 0;
    const scheduleMeasure = () => {
      if (roRafId !== 0) return;
      roRafId = window.requestAnimationFrame(() => {
        roRafId = 0;
        readGeometry();
        placeAtDistance(false);
      });
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(scheduleMeasure);
      ro.observe(btn);
      ro.observe(mover);
    }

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
      io.observe(stage);
    }

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("resize", scheduleMeasure);
    mover.dataset.orbitLoop = "paused";
    startLoop();

    return () => {
      disposed = true;
      syncLoopRef.current = null;
      stopLoop();
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("resize", scheduleMeasure);
      if (roRafId !== 0) window.cancelAnimationFrame(roRafId);
      ro?.disconnect();
      io?.disconnect();
    };
  }, [prefersReducedMotion, companion.width, companion.height, crawlSpeedMv]);

  return (
    <div className="my-10 mx-11 inline-flex shrink-0 items-center justify-center sm:my-8 sm:mx-10">
      <div
        ref={stageRef}
        data-testid="github-orbit-stage"
        className="relative inline-flex"
      >
        <a
          ref={buttonRef}
          href={githubUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="interactive-pill touch-pill-btn group relative z-10 inline-flex min-h-11 items-center gap-2 rounded-xl px-3.5 text-xs font-medium text-[#DBD2EC]"
        >
          <GitHubIcon className="h-4 w-4 text-[#C084FC]" />
          <span>{githubLabel}</span>
          <ArrowUpRight
            className="h-3.5 w-3.5 text-[#9B8FB6] transition-[transform,color] duration-150 ease-out group-hover:text-[#F4F0FA] motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5"
            aria-hidden="true"
          />
        </a>

        {/* Orbiting perimeter track: clicks pass cleanly through to the GitHub link except on the creature */}
        <div className="pointer-events-none absolute inset-0 z-20">
          <div
            ref={moverRef}
            data-testid="github-orbit-mover"
            style={{ transformOrigin: "50% 94%" }}
            className="pointer-events-none absolute top-0 left-0 w-[50px] sm:w-[54px]"
          >
            <motion.button
              type="button"
              onClick={(event) => {
                triggerSpringHop();
                if (!prefersReducedMotion) {
                  emitBurstFromElement(event.currentTarget, "lantern", 12);
                }
              }}
              onPointerEnter={(event) => {
                if (!enablePointerFx || event.pointerType === "touch") return;
                setIsHovered(true);
                triggerSpringHop();
              }}
              onPointerLeave={(event) => {
                if (event.pointerType === "touch") return;
                setIsHovered(false);
              }}
              onFocus={() => setIsHovered(true)}
              onBlur={() => setIsHovered(false)}
              aria-label={`Погладить кисточника: ${companion.alt}`}
              title={companion.alt}
              style={prefersReducedMotion ? undefined : { y: hopY, rotate: hopRotate }}
              className="pointer-events-auto group relative block w-full cursor-pointer rounded-xl bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]/70"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -inset-1.5 rounded-full bg-[radial-gradient(circle,rgba(192,132,252,0.26)_0%,rgba(251,191,36,0.08)_46%,transparent_74%)] opacity-55 transition-opacity duration-200 ease-out group-hover:opacity-100"
              />
              <div className="relative w-full">
                {useAnimatedRig ? (
                  <CurledBrushbuddyRig
                    fallbackSrc={companion.image}
                    alt={companion.alt}
                    width={companion.width}
                    height={companion.height}
                    entered={entered}
                    isHovered={isHovered}
                    tapCount={tapCount}
                    pointerX={pointerX}
                    pointerY={pointerY}
                    enablePointerFx={enableAmbientParallax}
                    prefersReducedMotion={prefersReducedMotion}
                    facingScaleX={-1}
                    crawlSpeed={crawlSpeedMv}
                  />
                ) : (
                  <img
                    src={companion.image}
                    alt={companion.alt}
                    width={companion.width}
                    height={companion.height}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    style={{
                      aspectRatio: `${companion.width} / ${companion.height}`,
                      transform: "scaleX(-1)",
                    }}
                    className="companion-shadow block h-auto w-full object-contain"
                  />
                )}
              </div>
            </motion.button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface ProjectCardProps {
  project: ProjectItem;
  index: number;
  spanClass: string;
  hasFiltered: boolean;
  categoryLabel: string;
  featuredLabel: string;
  repoLinkLabel: string;
  liveLinkLabel: string;
  enablePointerFx: boolean;
  enableTouchAmbient: boolean;
  scrollTiltX?: MotionValue<number>;
  prefersReducedMotion: boolean;
}

function ProjectCard({
  project,
  index,
  spanClass,
  hasFiltered,
  categoryLabel,
  featuredLabel,
  repoLinkLabel,
  liveLinkLabel,
  enablePointerFx,
  enableTouchAmbient,
  scrollTiltX,
  prefersReducedMotion,
}: ProjectCardProps) {
  const cardRef = useRef<HTMLElement | null>(null);
  const spotRawX = useMotionValue(120 - CARD_SPOT_HALF);
  const spotRawY = useMotionValue(80 - CARD_SPOT_HALF);
  const spotOpacity = useMotionValue(0);

  const spotX = useSpring(spotRawX, SPRING_SPOT);
  const spotY = useSpring(spotRawY, SPRING_SPOT);
  const smoothSpotOpacity = useSpring(spotOpacity, { stiffness: 220, damping: 28 });

  useEffect(() => {
    if (!enablePointerFx) {
      spotOpacity.set(0);
    }
  }, [enablePointerFx, spotOpacity]);

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (!enablePointerFx || !cardRef.current || event.pointerType === "touch") return;
      const rect = cardRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      spotRawX.set(event.clientX - rect.left - CARD_SPOT_HALF);
      spotRawY.set(event.clientY - rect.top - CARD_SPOT_HALF);
    },
    [enablePointerFx, spotRawX, spotRawY],
  );

  const handlePointerEnter = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (!enablePointerFx || !cardRef.current || event.pointerType === "touch") return;
      const rect = cardRef.current.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const initX = event.clientX - rect.left - CARD_SPOT_HALF;
        const initY = event.clientY - rect.top - CARD_SPOT_HALF;
        spotRawX.set(initX);
        spotRawY.set(initY);
        spotX.jump(initX);
        spotY.jump(initY);
      }
      spotOpacity.set(1);
    },
    [enablePointerFx, spotOpacity, spotRawX, spotRawY, spotX, spotY],
  );

  const handlePointerLeave = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (event.pointerType === "touch") return;
      spotOpacity.set(0);
    },
    [spotOpacity],
  );

  const repoUrl = sanitizeExternalUrl(project.repoUrl);
  const liveUrl = sanitizeExternalUrl(project.liveUrl);
  const previewSrc = resolveOptionalImage(project.previewImage);
  const entranceDelay = CARD_STAGGER_DELAYS[Math.min(index, CARD_STAGGER_DELAYS.length - 1)];

  // Initial scroll arrival uses viewport={{ once: true, amount: "some" }}.
  // After any category filter click (or when prefers-reduced-motion toggles on dynamically),
  // animate directly to { opacity: 1, y: 0 } so remounted or off-screen cards can never stall at opacity 0.
  const useImmediateAnimate = prefersReducedMotion || hasFiltered;

  return (
    <motion.article
      ref={cardRef}
      onPointerMove={handlePointerMove}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      style={
        !enablePointerFx && enableTouchAmbient && scrollTiltX
          ? { rotateX: scrollTiltX, transformPerspective: 1100 }
          : undefined
      }
      initial={
        prefersReducedMotion
          ? false
          : hasFiltered
            ? { opacity: 0, y: 8 }
            : { opacity: 0, y: 14 }
      }
      animate={useImmediateAnimate ? { opacity: 1, y: 0 } : undefined}
      whileInView={useImmediateAnimate ? undefined : { opacity: 1, y: 0 }}
      viewport={useImmediateAnimate ? undefined : { once: true, amount: "some" }}
      transition={
        prefersReducedMotion
          ? { duration: 0 }
          : hasFiltered
            ? { duration: 0.28, delay: entranceDelay * 0.6, ease: EASE_OUT }
            : { duration: 0.44, delay: entranceDelay, ease: EASE_OUT }
      }
      className={`project-glass-card project-card-sheen relative flex flex-col justify-between overflow-hidden rounded-3xl p-5 sm:p-6 lg:p-7 ${
        project.featured ? "project-glass-card-featured" : ""
      } ${spanClass}`}
    >
      {project.featured ? <span aria-hidden="true" className="glass-top-specular" /> : null}
      {/* Fine-pointer cursor spotlight OR touch-native ambient light on featured card */}
      {enablePointerFx ? (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 z-0 h-[440px] w-[440px] rounded-full"
          style={{
            x: spotX,
            y: spotY,
            opacity: smoothSpotOpacity,
            background:
              "radial-gradient(circle at center, rgba(192, 132, 252, 0.11) 0%, rgba(139, 92, 246, 0.04) 44%, transparent 72%)",
          }}
        />
      ) : enableTouchAmbient && project.featured ? (
        <>
          <div
            aria-hidden="true"
            data-testid="featured-project-ambient-spotlight"
            className="ambient-spotlight-drift pointer-events-none absolute -top-24 -left-24 z-0 h-[360px] w-[360px] rounded-full"
            style={{
              background:
                "radial-gradient(circle at 46% 46%, rgba(192, 132, 252, 0.16) 0%, rgba(139, 92, 246, 0.075) 40%, rgba(251, 191, 36, 0.035) 58%, transparent 74%)",
            }}
          />
          <span aria-hidden="true" className="mobile-specular-sweep" />
        </>
      ) : null}

      <div className="relative z-10 flex flex-col gap-3.5">
        {/* Card metadata line: category + featured + year */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C084FC]">
              <CategoryIcon category={project.category} />
              <span>{categoryLabel}</span>
            </span>
            {project.featured ? (
              <span className="rounded-md border border-[#C084FC]/28 bg-[#8B5CF6]/14 px-2 py-0.5 text-[11px] font-medium text-[#DFC4FF]">
                {featuredLabel}
              </span>
            ) : null}
          </div>

          {project.year ? (
            <span className="font-mono-meta shrink-0 text-xs tabular-nums text-[#9B8FB6]">
              {project.year}
            </span>
          ) : null}
        </div>

        {/* Optional preview frame */}
        {previewSrc ? (
          <div className="relative aspect-[16/9] w-full overflow-hidden rounded-2xl border border-[#C084FC]/14 bg-[#090512]">
            <img
              src={previewSrc}
              alt={project.title}
              width={1600}
              height={900}
              loading="lazy"
              decoding="async"
              draggable={false}
              className="h-full w-full object-cover"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0616]/55 via-transparent to-transparent"
            />
          </div>
        ) : null}

        <div>
          <h3 className="font-display text-base font-semibold tracking-tight text-[#F4F0FA] sm:text-lg">
            {project.title}
          </h3>
          <p className="mt-2 text-sm leading-relaxed text-[#C9C0DF]">{project.summary}</p>
        </div>

        {/* Tech stack tags */}
        {project.stack.length > 0 ? (
          <ul aria-label={`Стек проекта ${project.title}`} className="flex flex-wrap gap-1.5 pt-0.5">
            {project.stack.map((tech, techIndex) => (
              <li
                key={`${tech}-${techIndex}`}
                className="font-mono-meta rounded-lg border border-[#C084FC]/[0.14] bg-[#120C20]/75 px-2.5 py-1 text-[11px] text-[#C6BCDD]"
              >
                {tech}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {/* Action links */}
      {repoUrl || liveUrl ? (
        <div className="relative z-10 mt-5 flex flex-wrap items-center gap-2.5 border-t border-[#C084FC]/[0.1] pt-4">
          {repoUrl ? (
            <a
              href={repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Открыть репозиторий ${project.title} на GitHub`}
              className="interactive-pill touch-pill-btn group inline-flex min-h-11 items-center gap-2 rounded-xl px-3.5 text-xs font-medium text-[#E4DCF5]"
            >
              <GitHubIcon className="h-4 w-4 text-[#C084FC]" />
              <span>{repoLinkLabel}</span>
              <ArrowUpRight
                className="h-3.5 w-3.5 text-[#9B8FB6] transition-[transform,color] duration-150 ease-out group-hover:text-[#F4F0FA] motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5"
                aria-hidden="true"
              />
            </a>
          ) : null}

          {liveUrl ? (
            <a
              href={liveUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Открыть сайт проекта ${project.title}`}
              className="interactive-pill touch-pill-btn group inline-flex min-h-11 items-center gap-2 rounded-xl px-3.5 text-xs font-medium text-[#E4DCF5]"
            >
              <span>{liveLinkLabel}</span>
              <ArrowUpRight
                className="h-3.5 w-3.5 text-[#C084FC] transition-[transform,color] duration-150 ease-out group-hover:text-[#F4F0FA] motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5"
                aria-hidden="true"
              />
            </a>
          ) : null}
        </div>
      ) : null}
    </motion.article>
  );
}

export function ProjectsSection({
  section,
  projects,
  github,
  backToTopLabel,
  entered = true,
  enablePointerFx,
  enableTouchAmbient = false,
  scrollTiltX,
  pointerX,
  pointerY,
  onBackToTop,
}: ProjectsSectionProps) {
  const enableAmbientParallax = enablePointerFx || enableTouchAmbient;
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [activeCategory, setActiveCategory] = useState<FilterCategory>("all");
  const [hasFiltered, setHasFiltered] = useState(false);
  const filterGroupRef = useRef<HTMLDivElement | null>(null);

  const availableCategories = useMemo<FilterCategory[]>(() => {
    const present = new Set<ProjectCategory>();
    for (const item of projects) {
      present.add(item.category);
    }
    const ordered = CATEGORY_ORDER.filter((cat) => present.has(cat));
    return ["all", ...ordered];
  }, [projects]);

  useEffect(() => {
    if (activeCategory !== "all" && !availableCategories.includes(activeCategory)) {
      setActiveCategory("all");
    }
  }, [activeCategory, availableCategories]);

  const filteredProjects = useMemo(() => {
    if (activeCategory === "all") return projects;
    return projects.filter((item) => item.category === activeCategory);
  }, [projects, activeCategory]);

  const githubUrl = sanitizeExternalUrl(github?.url);
  const featuredAtZero = Boolean(filteredProjects[0]?.featured);

  if (projects.length === 0) {
    return null;
  }

  return (
    <section
      id="projects"
      aria-labelledby="projects-heading"
      className="relative z-10 mx-auto w-full max-w-6xl scroll-mt-20 px-4 pt-12 pb-20 sm:scroll-mt-24 sm:px-6 sm:pt-16 sm:pb-24 2xl:max-w-[1260px]"
    >
      {/* Non-fixed subtle radial wash giving #projects depth with zero extra fullscreen fixed layer */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-10 bottom-0 -z-10"
        style={{
          background:
            "radial-gradient(640px 440px at 78% 18%, rgba(139, 92, 246, 0.11) 0%, rgba(12, 7, 22, 0.18) 48%, transparent 74%), radial-gradient(520px 380px at 18% 82%, rgba(192, 132, 252, 0.07) 0%, transparent 72%)",
        }}
      />
      {/* Header row with title, subtitle, optional GitHub CTA & curled Brushbuddy */}
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2
            id="projects-heading"
            className="font-display text-2xl font-semibold tracking-tight text-[#F4F0FA] sm:text-3xl"
          >
            {section.title}
          </h2>
          {section.subtitle ? (
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#B2A7C8]">
              {section.subtitle}
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-center sm:justify-end">
          {githubUrl && section.companionArt ? (
            <GithubOrbitCompanion
              githubUrl={githubUrl}
              githubLabel={section.githubProfileCta}
              companion={section.companionArt}
              entered={entered}
              enablePointerFx={enablePointerFx}
              enableAmbientParallax={enableAmbientParallax}
              prefersReducedMotion={prefersReducedMotion}
              pointerX={pointerX}
              pointerY={pointerY}
            />
          ) : (
            <>
              {githubUrl ? (
                <a
                  href={githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="interactive-pill touch-pill-btn group inline-flex min-h-11 items-center gap-2 rounded-xl px-3.5 text-xs font-medium text-[#DBD2EC]"
                >
                  <GitHubIcon className="h-4 w-4 text-[#C084FC]" />
                  <span>{section.githubProfileCta}</span>
                  <ArrowUpRight
                    className="h-3.5 w-3.5 text-[#9B8FB6] transition-[transform,color] duration-150 ease-out group-hover:text-[#F4F0FA] motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5"
                    aria-hidden="true"
                  />
                </a>
              ) : null}

              {section.companionArt ? (
                <ProjectsCompanion
                  companion={section.companionArt}
                  entered={entered}
                  enablePointerFx={enablePointerFx}
                  enableAmbientParallax={enableAmbientParallax}
                  prefersReducedMotion={prefersReducedMotion}
                  pointerX={pointerX}
                  pointerY={pointerY}
                />
              ) : null}
            </>
          )}
        </div>
      </div>

      {/* Category filters with deterministic GPU sliding pill */}
      {availableCategories.length > 2 ? (
        <div
          ref={filterGroupRef}
          data-indicator-ready="false"
          role="group"
          aria-label="Фильтр проектов по категориям"
          className="relative mt-6 flex flex-wrap items-center gap-2"
        >
          <SlidingTabIndicator
            containerRef={filterGroupRef}
            activeKey={activeCategory}
            layoutKey={availableCategories.join(",")}
            prefersReducedMotion={prefersReducedMotion}
            className="rounded-xl border border-[#C084FC]/34 bg-[#8B5CF6]/22"
          />
          {availableCategories.map((categoryKey) => {
            const isActive = activeCategory === categoryKey;
            const label =
              categoryKey === "all"
                ? section.allCategoryLabel
                : section.categoryLabels[categoryKey];
            return (
              <button
                key={categoryKey}
                type="button"
                data-tab-key={categoryKey}
                data-tab-active={isActive ? "true" : "false"}
                aria-pressed={isActive}
                onClick={() => {
                  setHasFiltered(true);
                  setActiveCategory(categoryKey);
                }}
                className={`touch-pill-btn relative z-10 inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border px-3.5 text-xs font-medium transition-[color,transform,border-color,background-color] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]/70 motion-safe:active:scale-[0.97] ${
                  isActive
                    ? "border-transparent text-[#F4F0FA]"
                    : "border-[#C084FC]/[0.12] bg-[#120C20]/60 text-[#B2A7C8] active:border-[#C084FC]/32 active:text-[#F4F0FA] hover:border-[#C084FC]/24 hover:text-[#EAE3F7]"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Balanced 12-column bento projects grid */}
      {filteredProjects.length > 0 ? (
        <div className="mt-6 grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2 lg:grid-cols-12">
          {filteredProjects.map((project, index) => (
            <ProjectCard
              key={project.id}
              project={project}
              index={index}
              spanClass={getProjectSpanClasses(
                index,
                filteredProjects.length,
                Boolean(project.featured),
                featuredAtZero,
              )}
              hasFiltered={hasFiltered}
              categoryLabel={section.categoryLabels[project.category]}
              featuredLabel={section.featuredLabel}
              repoLinkLabel={section.repoLinkLabel}
              liveLinkLabel={section.liveLinkLabel}
              enablePointerFx={enablePointerFx}
              enableTouchAmbient={enableTouchAmbient}
              scrollTiltX={scrollTiltX}
              prefersReducedMotion={prefersReducedMotion}
            />
          ))}
        </div>
      ) : (
        <p className="mt-8 rounded-2xl border border-[#C084FC]/[0.12] bg-[#0C0716]/70 px-5 py-6 text-center text-sm text-[#9B8FB6]">
          {section.emptyCategoryLabel}
        </p>
      )}

      {/* Quiet footer with back-to-top anchor */}
      <footer className="mt-12 flex items-center justify-end border-t border-[#C084FC]/[0.1] pt-6">
        <a
          href="#profile"
          onClick={onBackToTop}
          className="interactive-pill touch-pill-btn group inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-xs font-medium text-[#C6BCDD]"
        >
          <span>{backToTopLabel}</span>
          <ArrowUp
            className="h-3.5 w-3.5 text-[#C084FC] transition-[transform,color] duration-150 ease-out group-hover:text-[#F4F0FA] motion-safe:group-hover:-translate-y-0.5"
            aria-hidden="true"
          />
        </a>
      </footer>
    </section>
  );
}
