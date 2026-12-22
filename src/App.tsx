import { useCallback, useEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
  useVelocity,
} from "framer-motion";
import { ArrowDown, Music } from "lucide-react";
import { Toaster } from "sonner";
import { ArcaneSigilBackdrop } from "./components/ArcaneSigilBackdrop";
import { BioCard } from "./components/BioCard";
import { CharacterStage } from "./components/CharacterStage";
import { EnterCurtain } from "./components/EnterCurtain";
import { FloatingMusicDock } from "./components/FloatingMusicDock";
import { MagicAtmosphereCanvas } from "./components/MagicAtmosphereCanvas";
import { ProjectsSection } from "./components/ProjectsSection";
import { ScrollFollowerBrushbuddy } from "./components/ScrollFollowerBrushbuddy";
import { SlidingTabIndicator } from "./components/SlidingTabIndicator";
import { profile as defaultProfile, type ProfileConfig } from "./config/profile";
import { useFinePointer } from "./hooks/useFinePointer";
import { useMediaQuery } from "./hooks/useMediaQuery";
import { useMusicPlayer } from "./hooks/useMusicPlayer";
import { emitMagicBurst } from "./lib/magicFxBus";

interface AppProps {
  config?: ProfileConfig;
}

const SCROLL_SPRING = { stiffness: 95, damping: 26, mass: 0.85 };
const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const PLAYER_DISMISSED_STORAGE_KEY = "mybio.playerDismissed";

function readPlayerDismissed(): boolean {
  try {
    return typeof window !== "undefined" &&
      window.sessionStorage.getItem(PLAYER_DISMISSED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writePlayerDismissed(dismissed: boolean): void {
  try {
    if (typeof window === "undefined") return;
    if (dismissed) {
      window.sessionStorage.setItem(PLAYER_DISMISSED_STORAGE_KEY, "1");
    } else {
      window.sessionStorage.removeItem(PLAYER_DISMISSED_STORAGE_KEY);
    }
  } catch {
    // Ignore storage failures in restricted/private browsing contexts
  }
}

export function App({ config = defaultProfile }: AppProps) {
  const [entered, setEntered] = useState(false);
  const [nudgeCount, setNudgeCount] = useState(0);
  const [isEngaged, setIsEngaged] = useState(false);
  const [activeSection, setActiveSection] = useState<"profile" | "projects">("profile");
  const [playerDismissed, setPlayerDismissed] = useState<boolean>(() => readPlayerDismissed());
  const [embeddedPlayerPastTop, setEmbeddedPlayerPastTop] = useState(false);
  const [isHeroVisible, setIsHeroVisible] = useState(true);
  const [isDocHidden, setIsDocHidden] = useState(() =>
    typeof document !== "undefined" ? document.hidden : false,
  );

  const heroRef = useRef<HTMLElement | null>(null);
  const embeddedPlayerRef = useRef<HTMLElement | null>(null);
  const embeddedPlayerPastTopRef = useRef(false);
  const seamZoneRef = useRef<HTMLDivElement | null>(null);
  const projectsSentinelRef = useRef<HTMLDivElement | null>(null);
  const navListRef = useRef<HTMLDivElement | null>(null);
  const programmaticTargetRef = useRef<"profile" | "projects" | null>(null);
  const scrollLockTimerRef = useRef<number | null>(null);
  const scrollEndCleanupRef = useRef<(() => void) | null>(null);

  const isFinePointer = useFinePointer();
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const enablePointerFx = isFinePointer && !prefersReducedMotion;
  const enableTouchAmbient = !isFinePointer && !prefersReducedMotion;
  const enableSceneParallax = !prefersReducedMotion;
  const hasProjects = config.projects.length > 0;
  const isDockVisible = entered && !playerDismissed && embeddedPlayerPastTop;

  const music = useMusicPlayer(config.playlist);
  const { startOnEnter, pause: pauseMusic } = music;

  // Normalized [-1, 1] viewport pointer coordinates updated without React state
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);

  // Scroll-driven compositor-only atmosphere & hero handoff (zero useState in scroll, zero CSS scale on WebGL ancestors)
  const { scrollY } = useScroll();
  const scrollVelocity = useVelocity(scrollY);
  const rawScrollTiltX = useTransform(scrollVelocity, [-1500, 1500], [2.2, -2.2]);
  const scrollTiltX = useSpring(rawScrollTiltX, { stiffness: 120, damping: 24, mass: 0.78 });
  const rawSwipeWind = useTransform(scrollVelocity, (v) => Math.min(1, Math.abs(v) / 850));
  const swipeWind = useSpring(rawSwipeWind, { stiffness: 110, damping: 22, mass: 0.75 });

  const { scrollYProgress: heroScrollProgress } = useScroll({
    target: heroRef,
    offset: ["start start", "end start"],
  });
  const smoothHeroScroll = useSpring(heroScrollProgress, SCROLL_SPRING);

  const ambientHeroY = useTransform(smoothHeroScroll, [0, 1], [0, -72]);
  const ambientHeroOpacity = useTransform(smoothHeroScroll, [0, 1], [1, 0.38]);
  const ambientProjectsOpacity = useTransform(smoothHeroScroll, [0.22, 0.92], [0, 0.88]);
  const heroStageY = useTransform(smoothHeroScroll, [0, 1], [0, -28]);
  const heroStageOpacity = useTransform(smoothHeroScroll, [0.25, 0.98], [1, 0.28]);
  const sigilScrollOpacity = useTransform(smoothHeroScroll, [0.18, 0.85], [1, 0]);
  const projectsArcOpacity = useTransform(smoothHeroScroll, [0.32, 0.9], [0, 0.92]);
  const scrollCueOpacity = useTransform(smoothHeroScroll, [0, 0.24], [1, 0]);
  const scrollCueY = useTransform(smoothHeroScroll, [0, 0.24], [0, -10]);
  const seamScaleX = useTransform(smoothHeroScroll, [0.06, 0.72], [0.32, 1]);
  const seamOpacity = useTransform(smoothHeroScroll, [0.04, 0.55], [0.25, 1]);

  useEffect(() => {
    document.title = config.pageTitle;
  }, [config.pageTitle]);

  // Lock page scroll behind EnterCurtain via height-clamped outer wrapper, html/body overflow lock,
  // and temporary non-passive wheel/touchmove guards removed immediately upon entering.
  useEffect(() => {
    if (entered) return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    html.scrollTop = 0;
    body.scrollTop = 0;
    if (typeof window.scrollTo === "function" && window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    const blockScroll = (event: WheelEvent | TouchEvent) => {
      if (event.cancelable) {
        event.preventDefault();
      }
    };
    window.addEventListener("wheel", blockScroll, { passive: false });
    window.addEventListener("touchmove", blockScroll, { passive: false });
    return () => {
      window.removeEventListener("wheel", blockScroll);
      window.removeEventListener("touchmove", blockScroll);
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
    };
  }, [entered]);

  useEffect(() => {
    if (!entered || prefersReducedMotion) {
      pointerX.set(0);
      pointerY.set(0);
      return;
    }

    if (enablePointerFx) {
      const handlePointerMove = (event: PointerEvent) => {
        if (event.pointerType === "touch") return;
        const w = window.innerWidth || 1;
        const h = window.innerHeight || 1;
        pointerX.set((event.clientX / w) * 2 - 1);
        pointerY.set((event.clientY / h) * 2 - 1);
      };

      const handlePointerLeave = () => {
        pointerX.set(0);
        pointerY.set(0);
      };

      window.addEventListener("pointermove", handlePointerMove, { passive: true });
      document.addEventListener("pointerleave", handlePointerLeave);

      return () => {
        window.removeEventListener("pointermove", handlePointerMove);
        document.removeEventListener("pointerleave", handlePointerLeave);
      };
    }

    // Touch/coarse-pointer ambient breathing drift + vertical scroll velocity depth (0 React state)
    if (!enableTouchAmbient || typeof window.requestAnimationFrame !== "function") {
      pointerX.set(0);
      pointerY.set(0);
      return;
    }

    let disposed = false;
    let rafId = 0;
    let lastTs = 0;
    let simTime = 0;

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTs = 0;
    };

    const tick = (now: number) => {
      if (disposed || document.hidden) {
        stopLoop();
        return;
      }
      const dt = lastTs === 0 ? 0.016 : Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      simTime += dt;

      const vNorm = Math.max(-1, Math.min(1, scrollVelocity.get() / 1200));
      const driftX = Math.sin(simTime * 0.42) * 0.36 + Math.sin(simTime * 0.19 + 1.3) * 0.14;
      const driftY = Math.cos(simTime * 0.34 + 0.5) * 0.24 + vNorm * 0.55;
      pointerX.set(Math.max(-1, Math.min(1, driftX)));
      pointerY.set(Math.max(-1, Math.min(1, driftY)));

      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (disposed || rafId !== 0 || document.hidden) return;
      rafId = window.requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    document.addEventListener("visibilitychange", handleVisibility);
    startLoop();

    return () => {
      disposed = true;
      stopLoop();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [enablePointerFx, enableTouchAmbient, entered, prefersReducedMotion, pointerX, pointerY, scrollVelocity]);

  const releaseScrollLock = useCallback(() => {
    programmaticTargetRef.current = null;
    if (scrollLockTimerRef.current !== null) {
      window.clearTimeout(scrollLockTimerRef.current);
      scrollLockTimerRef.current = null;
    }
    if (scrollEndCleanupRef.current) {
      scrollEndCleanupRef.current();
      scrollEndCleanupRef.current = null;
    }
  }, []);

  useEffect(() => {
    const cancelLockOnUserScroll = () => {
      if (programmaticTargetRef.current !== null) {
        releaseScrollLock();
      }
    };
    const cancelOnScrollKey = (event: KeyboardEvent) => {
      if (
        event.key === "ArrowUp" ||
        event.key === "ArrowDown" ||
        event.key === "PageUp" ||
        event.key === "PageDown" ||
        event.key === "Home" ||
        event.key === "End" ||
        event.key === " "
      ) {
        cancelLockOnUserScroll();
      }
    };
    window.addEventListener("wheel", cancelLockOnUserScroll, { passive: true });
    window.addEventListener("touchstart", cancelLockOnUserScroll, { passive: true });
    window.addEventListener("keydown", cancelOnScrollKey, { passive: true });
    return () => {
      window.removeEventListener("wheel", cancelLockOnUserScroll);
      window.removeEventListener("touchstart", cancelLockOnUserScroll);
      window.removeEventListener("keydown", cancelOnScrollKey);
      releaseScrollLock();
    };
  }, [releaseScrollLock]);

  // Track low-frequency Hero visibility and tab visibility to pause offscreen/hidden CSS animations
  useEffect(() => {
    const handleVisibility = () => setIsDocHidden(document.hidden);
    document.addEventListener("visibilitychange", handleVisibility);

    const heroEl = heroRef.current;
    let observer: IntersectionObserver | null = null;
    if (heroEl && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          const latest = entries[entries.length - 1];
          if (latest) {
            setIsHeroVisible(latest.isIntersecting);
          }
        },
        { threshold: 0.01 },
      );
      observer.observe(heroEl);
    }

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      observer?.disconnect();
    };
  }, []);

  // Track active nav section with IntersectionObserver (respects programmatic scroll-spy lock)
  useEffect(() => {
    if (!hasProjects) {
      setActiveSection("profile");
      return;
    }
    const target = projectsSentinelRef.current;
    if (!target || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries[entries.length - 1];
        if (!latest) return;
        const nextSection: "profile" | "projects" = latest.isIntersecting ? "projects" : "profile";
        if (programmaticTargetRef.current !== null) {
          if (nextSection === programmaticTargetRef.current) {
            releaseScrollLock();
            setActiveSection(nextSection);
          }
          return;
        }
        setActiveSection(nextSection);
      },
      {
        rootMargin: "-18% 0px -28% 0px",
        threshold: 0,
      },
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [hasProjects, releaseScrollLock]);

  // Show FloatingMusicDock only after the embedded BioCard player scrolls past the top edge,
  // with a deadband hysteresis so tiny scroll wobbles near the boundary never flicker the dock.
  useEffect(() => {
    const target = embeddedPlayerRef.current;
    if (!target || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries[entries.length - 1];
        if (!latest) return;
        const rect = latest.boundingClientRect;
        const isZeroRect = !rect || (rect.top === 0 && rect.bottom === 0 && rect.height === 0);
        const wasPastTop = embeddedPlayerPastTopRef.current;
        let nextPastTop = wasPastTop;

        if (!wasPastTop) {
          if (!latest.isIntersecting && (isZeroRect || rect.bottom <= 0)) {
            nextPastTop = true;
          }
        } else {
          if (
            (latest.isIntersecting &&
              (isZeroRect || latest.intersectionRatio >= 0.18 || rect.bottom >= 36)) ||
            (!latest.isIntersecting && !isZeroRect && rect.bottom > 44)
          ) {
            nextPastTop = false;
          }
        }

        if (nextPastTop !== wasPastTop) {
          embeddedPlayerPastTopRef.current = nextPastTop;
          setEmbeddedPlayerPastTop(nextPastTop);
        }
      },
      { threshold: [0, 0.01, 0.18, 0.35] },
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  const handleDismissPlayer = useCallback(() => {
    pauseMusic();
    setPlayerDismissed(true);
    writePlayerDismissed(true);
  }, [pauseMusic]);

  const handleRestorePlayer = useCallback(() => {
    setPlayerDismissed(false);
    writePlayerDismissed(false);
  }, []);

  const navigateToSection = useCallback(
    (target: "profile" | "projects", event?: React.MouseEvent<HTMLElement>) => {
      event?.preventDefault();
      releaseScrollLock();
      programmaticTargetRef.current = target;
      setActiveSection(target);

      const onScrollEnd = () => releaseScrollLock();
      window.addEventListener("scrollend", onScrollEnd, { once: true });
      scrollEndCleanupRef.current = () => window.removeEventListener("scrollend", onScrollEnd);
      scrollLockTimerRef.current = window.setTimeout(releaseScrollLock, 650);

      const behavior: ScrollBehavior = prefersReducedMotion ? "auto" : "smooth";
      if (target === "profile") {
        if (typeof window.scrollTo === "function") {
          window.scrollTo({ top: 0, behavior });
        }
      } else {
        const projectsEl = document.getElementById("projects");
        if (projectsEl && typeof projectsEl.scrollIntoView === "function") {
          projectsEl.scrollIntoView({ behavior, block: "start" });
        }
      }
    },
    [prefersReducedMotion, releaseScrollLock],
  );

  const handleEnter = useCallback(() => {
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    if (typeof window.scrollTo === "function" && window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    setEntered(true);
    if (!playerDismissed) {
      startOnEnter();
    }
    if (!prefersReducedMotion) {
      emitMagicBurst({
        x: (window.innerWidth || 1280) * 0.5,
        y: (window.innerHeight || 720) * 0.48,
        palette: "mixed",
        count: 22,
      });
    }
  }, [playerDismissed, prefersReducedMotion, startOnEnter]);

  const handleCharacterInteract = useCallback(() => {
    setNudgeCount((prev) => prev + 1);
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`relative flex w-full flex-col bg-[#05030A] ${
          entered ? "min-h-[100dvh] overflow-x-clip" : "h-[100dvh] overflow-hidden"
        }`}
      >
        {/* Atmospheric obsidian-amethyst background layers (scroll-linked depth on Hero -> Portfolio) */}
        <motion.div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0"
          style={
            prefersReducedMotion
              ? {
                  y: 0,
                  opacity: 1,
                  background:
                    "radial-gradient(620px 520px at 28% 42%, rgba(139, 92, 246, 0.13) 0%, rgba(12, 7, 22, 0.25) 45%, transparent 72%), radial-gradient(540px 440px at 78% 68%, rgba(192, 132, 252, 0.08) 0%, transparent 70%)",
                }
              : {
                  y: ambientHeroY,
                  opacity: ambientHeroOpacity,
                  background:
                    "radial-gradient(620px 520px at 28% 42%, rgba(139, 92, 246, 0.13) 0%, rgba(12, 7, 22, 0.25) 45%, transparent 72%), radial-gradient(540px 440px at 78% 68%, rgba(192, 132, 252, 0.08) 0%, transparent 70%)",
                }
          }
        />

        {hasProjects ? (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-0"
            style={
              prefersReducedMotion
                ? {
                    opacity: 0.4,
                    background:
                      "radial-gradient(680px 480px at 76% 24%, rgba(139, 92, 246, 0.11) 0%, rgba(12, 7, 22, 0.22) 48%, transparent 74%), radial-gradient(560px 420px at 20% 78%, rgba(192, 132, 252, 0.07) 0%, transparent 70%)",
                  }
                : {
                    opacity: ambientProjectsOpacity,
                    background:
                      "radial-gradient(680px 480px at 76% 24%, rgba(139, 92, 246, 0.11) 0%, rgba(12, 7, 22, 0.22) 48%, transparent 74%), radial-gradient(560px 420px at 20% 78%, rgba(192, 132, 252, 0.07) 0%, transparent 70%)",
                  }
            }
          />
        ) : null}

        {/* Slow drifting obsidian-amethyst aurora washes (color-stops only, zero filter blur per G7) */}
        <div
          aria-hidden="true"
          style={isDocHidden ? { animationPlayState: "paused" } : undefined}
          className={`aurora-wash-a pointer-events-none fixed inset-0 z-0 overflow-hidden ${
            entered && !prefersReducedMotion ? "aurora-drift-a" : ""
          }`}
        />
        <div
          aria-hidden="true"
          style={isDocHidden ? { animationPlayState: "paused" } : undefined}
          className={`aurora-wash-b pointer-events-none fixed inset-0 z-0 overflow-hidden ${
            entered && !prefersReducedMotion ? "aurora-drift-b" : ""
          }`}
        />

        <ArcaneSigilBackdrop
          pointerX={pointerX}
          pointerY={pointerY}
          enablePointerFx={enableSceneParallax}
          scrollY={ambientHeroY}
          scrollOpacity={sigilScrollOpacity}
          projectsArcOpacity={hasProjects ? projectsArcOpacity : undefined}
          entered={entered}
          heroActive={entered && isHeroVisible && !isDocHidden}
          projectsArcActive={entered && hasProjects && !isHeroVisible && !isDocHidden}
        />

        <MagicAtmosphereCanvas
          pointerX={pointerX}
          pointerY={pointerY}
          enablePointerFx={enablePointerFx}
          isMusicPlaying={music.isPlaying && !music.isStandby}
          entered={entered}
        />

        <div
          aria-hidden="true"
          className="grain-overlay pointer-events-none fixed inset-0 z-0"
        />

        {/* Click-to-enter curtain */}
        <EnterCurtain
          visible={!entered}
          prompt={config.entry.prompt}
          hint={config.entry.hint}
          nickname={config.nickname}
          onEnter={handleEnter}
        />

        {/* Main scrollable stage (kept inert behind EnterCurtain until entered) */}
        <main
          aria-hidden={!entered}
          inert={!entered}
          className="relative z-10 flex w-full flex-1 flex-col"
        >
          {/* Compact floating glass navigation (Профиль / Проекты) */}
          {hasProjects ? (
            <motion.nav
              aria-label="Навигация по разделам"
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
              animate={
                !entered
                  ? prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: -10 }
                  : { opacity: 1, y: 0 }
              }
              transition={{ duration: 0.28, ease: EASE_OUT }}
              className="nav-glass-surface fixed left-1/2 z-40 -translate-x-1/2 rounded-2xl p-1"
              style={{
                top: "max(0.875rem, env(safe-area-inset-top, 0px))",
              }}
            >
              <div className="flex items-center">
                <div
                  ref={navListRef}
                  data-indicator-ready="false"
                  className="relative flex items-center gap-1"
                >
                  <SlidingTabIndicator
                    containerRef={navListRef}
                    activeKey={activeSection}
                    prefersReducedMotion={prefersReducedMotion}
                    className="rounded-xl border border-[#C084FC]/30 bg-[#8B5CF6]/22"
                  />
                  {(
                    [
                      {
                        id: "profile" as const,
                        href: "#profile",
                        label: config.navigation.profileLabel,
                      },
                      {
                        id: "projects" as const,
                        href: "#projects",
                        label: config.navigation.projectsLabel,
                      },
                    ] as const
                  ).map((item) => {
                    const isActive = activeSection === item.id;
                    return (
                      <a
                        key={item.id}
                        href={item.href}
                        data-tab-key={item.id}
                        data-tab-active={isActive ? "true" : "false"}
                        aria-current={isActive ? "location" : undefined}
                        onClick={(event) => navigateToSection(item.id, event)}
                        className={`nav-pill-btn relative z-10 inline-flex min-h-11 items-center justify-center rounded-xl border border-transparent px-4 text-xs font-medium transition-[color,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]/70 motion-safe:active:scale-[0.97] ${
                          isActive ? "text-[#F4F0FA]" : "text-[#B2A7C8] hover:text-[#EAE3F7]"
                        }`}
                      >
                        {item.label}
                      </a>
                    );
                  })}
                </div>

                {/* Restore player shortcut kept OUTSIDE navListRef so SlidingTabIndicator never re-measures (G16) */}
                <AnimatePresence initial={false}>
                  {playerDismissed ? (
                    <motion.div
                      key="nav-restore-player-wrap"
                      initial={
                        prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.86 }
                      }
                      animate={
                        prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }
                      }
                      exit={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, scale: 0.86 }
                      }
                      transition={{ duration: 0.16, ease: EASE_OUT }}
                      className="flex shrink-0 items-center"
                    >
                      <span
                        aria-hidden="true"
                        className="mx-1 h-4 w-px bg-[#C084FC]/[0.18]"
                      />
                      <button
                        type="button"
                        data-testid="nav-restore-player"
                        onClick={handleRestorePlayer}
                        aria-label="Включить музыкальный плеер"
                        title="Включить музыкальный плеер"
                        className="player-icon-btn nav-icon-btn inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#C084FC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]/70"
                      >
                        <Music className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>
            </motion.nav>
          ) : null}

          {/* Hero bio scene (full viewport height; zero CSS scale on WebGL character ancestors per G10) */}
          <section
            id="profile"
            ref={heroRef}
            aria-label={config.navigation.profileLabel}
            className="relative flex min-h-[100dvh] w-full flex-col items-center justify-between px-4 sm:px-6"
            style={{
              paddingTop: hasProjects
                ? "calc(5rem + env(safe-area-inset-top, 0px))"
                : "max(1.5rem, env(safe-area-inset-top, 0px))",
              paddingBottom: "max(1rem, env(safe-area-inset-bottom, 0px))",
            }}
          >
            <div className="flex w-full max-w-6xl flex-1 items-center justify-center 2xl:max-w-[1260px]">
              <motion.div
                style={
                  prefersReducedMotion || !hasProjects
                    ? { y: 0, opacity: 1 }
                    : { y: heroStageY, opacity: heroStageOpacity }
                }
                className="flex w-full flex-col items-center justify-center md:flex-row md:items-center md:gap-8 lg:gap-12 xl:gap-16"
              >
                <CharacterStage
                  entered={entered}
                  imageSrc={config.characterFull}
                  weightsSrc={config.characterWeights}
                  alt={config.characterAlt}
                  isEngaged={isEngaged}
                  nudgeCount={nudgeCount}
                  pointerX={pointerX}
                  pointerY={pointerY}
                  enableParallax={enableSceneParallax}
                  swipeWind={enableTouchAmbient ? swipeWind : undefined}
                  onInteract={handleCharacterInteract}
                />

                <BioCard
                  profile={config}
                  entered={entered}
                  enablePointerFx={enablePointerFx}
                  enableTouchAmbient={enableTouchAmbient}
                  scrollTiltX={enableTouchAmbient ? scrollTiltX : undefined}
                  music={music}
                  playerRef={embeddedPlayerRef}
                  playerDismissed={playerDismissed}
                  onDismissPlayer={handleDismissPlayer}
                  onRestorePlayer={handleRestorePlayer}
                  pointerX={pointerX}
                  pointerY={pointerY}
                  onEngageChange={setIsEngaged}
                />
              </motion.div>
            </div>

            {/* Restrained bottom Hero scroll anchor */}
            {hasProjects ? (
              <motion.div
                style={
                  prefersReducedMotion
                    ? { opacity: 1, y: 0 }
                    : { opacity: scrollCueOpacity, y: scrollCueY }
                }
                className="mt-4 flex justify-center pb-0.5 sm:mt-5"
              >
                <a
                  href="#projects"
                  onClick={(event) => navigateToSection("projects", event)}
                  className="interactive-pill touch-pill-btn group inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-xs font-medium text-[#C6BCDD]"
                >
                  <span>{config.navigation.heroScrollLabel}</span>
                  <ArrowDown
                    className="h-3.5 w-3.5 text-[#C084FC] transition-[transform,color] duration-150 ease-out group-hover:text-[#F4F0FA] motion-safe:group-hover:translate-y-0.5"
                    aria-hidden="true"
                  />
                </a>
              </motion.div>
            ) : null}
          </section>

          {/* Atmospheric horizon transition seam corridor with crawling Brushbuddy */}
          {hasProjects ? (
            <div ref={projectsSentinelRef} className="relative w-full">
              <div
                ref={seamZoneRef}
                data-testid="scroll-seam-zone"
                className="relative mx-auto flex w-full max-w-6xl flex-col justify-end px-4 py-5 sm:px-6 sm:py-7 2xl:max-w-[1260px]"
              >
                {config.scrollCompanion ? (
                  <ScrollFollowerBrushbuddy
                    companion={config.scrollCompanion}
                    seamRef={seamZoneRef}
                    entered={entered}
                    hasProjects={hasProjects}
                    activeSection={activeSection}
                    pointerX={pointerX}
                    pointerY={pointerY}
                    enablePointerFx={enableSceneParallax}
                    onNavigate={navigateToSection}
                  />
                ) : null}
                <div
                  aria-hidden="true"
                  className="pointer-events-none flex w-full items-center justify-center"
                >
                  <motion.div
                    style={
                      prefersReducedMotion
                        ? { scaleX: 1, opacity: 1 }
                        : { scaleX: seamScaleX, opacity: seamOpacity }
                    }
                    className="h-px w-full origin-center bg-gradient-to-r from-transparent via-[#C084FC]/35 to-transparent"
                  />
                </div>
              </div>

              <ProjectsSection
                section={config.projectsSection}
                projects={config.projects}
                github={config.github}
                backToTopLabel={config.navigation.backToTopLabel}
                entered={entered}
                enablePointerFx={enablePointerFx}
                enableTouchAmbient={enableTouchAmbient}
                scrollTiltX={enableTouchAmbient ? scrollTiltX : undefined}
                pointerX={pointerX}
                pointerY={pointerY}
                onBackToTop={(event) => navigateToSection("profile", event)}
              />
            </div>
          ) : null}

          {/* Corner liquid-droplet mini-player (shown only after embedded player scrolls past top edge) */}
          <FloatingMusicDock
            player={music}
            visible={isDockVisible}
            onDismiss={handleDismissPlayer}
          />
        </main>

        {/* Single root Sonner toaster (lifts cleanly above FloatingMusicDock on narrow mobile screens) */}
        <Toaster
          theme="dark"
          position="bottom-center"
          offset={20}
          mobileOffset={isDockVisible ? 84 : 16}
          toastOptions={{
            style: {
              background: "rgba(15, 10, 28, 0.96)",
              border: "1px solid rgba(192, 132, 252, 0.24)",
              color: "#F4F0FA",
              boxShadow: "0 14px 36px -12px rgba(0, 0, 0, 0.84)",
            },
          }}
        />
      </div>
    </MotionConfig>
  );
}

export default App;
