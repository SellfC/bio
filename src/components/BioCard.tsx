import { useCallback, useEffect, useRef, useState } from "react";
import {
  animate,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  type AnimationPlaybackControls,
  type MotionValue,
} from "framer-motion";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import { toast } from "sonner";
import {
  curatedArt,
  sanitizeExternalUrl,
  type CompanionArtConfig,
  type ProfileConfig,
} from "../config/profile";
import { copyToClipboard } from "../lib/clipboard";
import { emitBurstFromElement } from "../lib/magicFxBus";
import type { MusicPlayerState } from "../hooks/useMusicPlayer";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { BrushbuddiesRig } from "./BrushbuddiesRig";
import { DiscordIcon, FunPayIcon, GitHubIcon, TelegramIcon } from "./icons/BrandIcons";
import { MusicPlayer } from "./MusicPlayer";

interface BioCardProps {
  profile: ProfileConfig;
  entered: boolean;
  enablePointerFx: boolean;
  enableTouchAmbient?: boolean;
  scrollTiltX?: MotionValue<number>;
  music: MusicPlayerState;
  playerRef?: React.RefObject<HTMLElement | null>;
  playerDismissed?: boolean;
  onDismissPlayer?: () => void;
  onRestorePlayer?: () => void;
  pointerX?: MotionValue<number>;
  pointerY?: MotionValue<number>;
  onEngageChange: (engaged: boolean) => void;
}

const SPRING_TILT = { stiffness: 135, damping: 24, mass: 0.72 };
const SPRING_SPOT = { stiffness: 190, damping: 28, mass: 0.55 };
const SPOTLIGHT_HALF_SIZE = 280;

interface PerchedCompanionProps {
  companion: CompanionArtConfig;
  entered: boolean;
  isCardEngaged: boolean;
  pointerX?: MotionValue<number>;
  pointerY?: MotionValue<number>;
  tiltY?: MotionValue<number>;
  enablePointerFx: boolean;
  enableAmbientParallax: boolean;
  prefersReducedMotion: boolean;
}

/**
 * Interactive perched Brushbuddies companion mounted inside BioCard's 3D tilt stage
 * with interruptible <=2-keyframe spring response (G3).
 */
function PerchedCompanion({
  companion,
  entered,
  isCardEngaged,
  pointerX,
  pointerY,
  tiltY,
  enablePointerFx,
  enableAmbientParallax,
  prefersReducedMotion,
}: PerchedCompanionProps) {
  const hopY = useMotionValue(0);
  const hopRotate = useMotionValue(0);
  const tapCountRef = useRef(0);
  const [tapCount, setTapCount] = useState(0);
  const [rigActive, setRigActive] = useState(false);
  const controlsRef = useRef<AnimationPlaybackControls[]>([]);
  const useAnimatedRig = companion.image === curatedArt.brushbuddiesPair;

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
    <motion.div
      initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.92 }}
      animate={
        !entered
          ? prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 12, scale: 0.92 }
          : prefersReducedMotion
            ? { opacity: 1 }
            : { opacity: 1, y: 0, scale: 1 }
      }
      transition={
        prefersReducedMotion
          ? { duration: 0.2, ease: "easeOut" }
          : { type: "spring", stiffness: 210, damping: 20, mass: 0.75, delay: 0.22 }
      }
      style={enableAmbientParallax ? { z: 18 } : undefined}
      className="absolute -top-[46px] right-4 z-30 w-[62px] select-none sm:-top-[56px] sm:right-6 sm:w-[74px] lg:-top-[62px] lg:right-7 lg:w-[82px]"
    >
      <motion.button
        type="button"
        onClick={(event) => {
          triggerSpringHop();
          if (!prefersReducedMotion) {
            emitBurstFromElement(event.currentTarget, "mixed", 12);
          }
        }}
        onPointerEnter={(event) => {
          if (!enablePointerFx || event.pointerType === "touch") return;
          triggerSpringHop();
        }}
        aria-label={`Погладить кисточников: ${companion.alt}`}
        title={companion.alt}
        style={prefersReducedMotion ? undefined : { y: hopY, rotate: hopRotate }}
        className="relative block w-full cursor-pointer rounded-2xl bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]/70"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-3 -inset-y-1.5 -z-10 rounded-full bg-[radial-gradient(ellipse_64%_50%_at_50%_76%,rgba(5,3,10,0.74)_0%,rgba(192,132,252,0.3)_48%,rgba(251,191,36,0.08)_64%,transparent_80%)]"
        />
        <div className={entered && !rigActive ? "animate-companion-bob" : undefined}>
          {useAnimatedRig ? (
            <BrushbuddiesRig
              fallbackSrc={companion.image}
              alt=""
              width={companion.width}
              height={companion.height}
              entered={entered}
              isCardEngaged={isCardEngaged}
              tapCount={tapCount}
              pointerX={pointerX}
              pointerY={pointerY}
              tiltY={tiltY}
              enablePointerFx={enableAmbientParallax}
              boostOnPointerMove={enablePointerFx}
              prefersReducedMotion={prefersReducedMotion}
              onRigStateChange={setRigActive}
            />
          ) : (
            <img
              src={companion.image}
              alt=""
              width={companion.width}
              height={companion.height}
              decoding="async"
              draggable={false}
              style={{
                aspectRatio: `${companion.width} / ${companion.height}`,
              }}
              className="companion-shadow block h-auto w-full object-contain"
            />
          )}
        </div>
      </motion.button>
    </motion.div>
  );
}

export function BioCard({
  profile,
  entered,
  enablePointerFx,
  enableTouchAmbient = false,
  scrollTiltX,
  music,
  playerRef,
  playerDismissed = false,
  onDismissPlayer,
  onRestorePlayer,
  pointerX,
  pointerY,
  onEngageChange,
}: BioCardProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const cardRef = useRef<HTMLElement | null>(null);
  const copyResetTimerRef = useRef<number | null>(null);
  const copyAttemptRef = useRef(0);
  const isHoveredRef = useRef(false);
  const isFocusedRef = useRef(false);
  const [copiedDiscord, setCopiedDiscord] = useState(false);
  const [cardEngaged, setCardEngaged] = useState(false);
  const [keep3dStage, setKeep3dStage] = useState(false);
  const flat3dTimerRef = useRef<number | null>(null);

  const syncEngage = useCallback(() => {
    const next = isHoveredRef.current || isFocusedRef.current;
    setCardEngaged(next);
    onEngageChange(next);
    if (flat3dTimerRef.current !== null) {
      window.clearTimeout(flat3dTimerRef.current);
      flat3dTimerRef.current = null;
    }
    if (next) {
      setKeep3dStage(true);
    } else {
      // Wait for rotateX/rotateY spring to settle back to 0° before flattening preserve-3d (avoids mid-tilt Z-pop)
      flat3dTimerRef.current = window.setTimeout(() => {
        flat3dTimerRef.current = null;
        setKeep3dStage(false);
      }, 480);
    }
  }, [onEngageChange]);

  // Compositor-only cursor-tracked amethyst spotlight (transform translate, zero per-frame gradient repaint)
  const spotRawX = useMotionValue(180 - SPOTLIGHT_HALF_SIZE);
  const spotRawY = useMotionValue(120 - SPOTLIGHT_HALF_SIZE);
  const spotOpacity = useMotionValue(0);
  const tiltRawX = useMotionValue(0);
  const tiltRawY = useMotionValue(0);

  const spotX = useSpring(spotRawX, SPRING_SPOT);
  const spotY = useSpring(spotRawY, SPRING_SPOT);
  const rotateX = useSpring(tiltRawX, SPRING_TILT);
  const rotateY = useSpring(tiltRawY, SPRING_TILT);
  const smoothSpotOpacity = useSpring(spotOpacity, { stiffness: 220, damping: 28 });
  const enableAmbientParallax = enablePointerFx || enableTouchAmbient;
  const scrollLightY = useTransform(scrollTiltX ?? tiltRawX, [-2.2, 2.2], [-18, 18]);

  useEffect(() => {
    if (!enablePointerFx) {
      spotOpacity.set(0);
      tiltRawX.set(0);
      tiltRawY.set(0);
    }
  }, [enablePointerFx, spotOpacity, tiltRawX, tiltRawY]);

  useEffect(() => {
    return () => {
      copyAttemptRef.current += 1;
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
      if (flat3dTimerRef.current !== null) {
        window.clearTimeout(flat3dTimerRef.current);
      }
    };
  }, []);

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (!enablePointerFx || !cardRef.current) return;
      if (event.pointerType === "touch") return;
      const rect = cardRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;

      spotRawX.set(localX - SPOTLIGHT_HALF_SIZE);
      spotRawY.set(localY - SPOTLIGHT_HALF_SIZE);

      const normX = localX / rect.width - 0.5;
      const normY = localY / rect.height - 0.5;
      tiltRawX.set(-normY * 4.5);
      tiltRawY.set(normX * 4.5);
    },
    [enablePointerFx, spotRawX, spotRawY, tiltRawX, tiltRawY],
  );

  const handlePointerEnter = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (event.pointerType === "touch") return;
      isHoveredRef.current = true;
      syncEngage();
      if (enablePointerFx) {
        if (cardRef.current) {
          const rect = cardRef.current.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const initX = event.clientX - rect.left - SPOTLIGHT_HALF_SIZE;
            const initY = event.clientY - rect.top - SPOTLIGHT_HALF_SIZE;
            spotRawX.set(initX);
            spotRawY.set(initY);
            spotX.jump(initX);
            spotY.jump(initY);
          }
        }
        spotOpacity.set(1);
      }
    },
    [enablePointerFx, spotOpacity, spotRawX, spotRawY, spotX, spotY, syncEngage],
  );

  const handlePointerLeave = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (event.pointerType === "touch") return;
      isHoveredRef.current = false;
      syncEngage();
      spotOpacity.set(0);
      tiltRawX.set(0);
      tiltRawY.set(0);
    },
    [spotOpacity, syncEngage, tiltRawX, tiltRawY],
  );

  const handleCopyDiscord = useCallback(
    async (event: React.MouseEvent<HTMLButtonElement>) => {
      if (!profile.discord.tag.trim()) return;
      const targetBtn = event.currentTarget;
      const attemptId = ++copyAttemptRef.current;
      const ok = await copyToClipboard(profile.discord.tag);
      // Ignore stale async results if the user triggered a newer copy attempt
      if (attemptId !== copyAttemptRef.current) return;

      if (ok) {
        setCopiedDiscord(true);
        if (!prefersReducedMotion) {
          emitBurstFromElement(targetBtn, "amethyst", 12);
        }
        toast.success("Discord скопирован", {
          id: "discord-copy",
          description: profile.discord.tag,
          duration: 2400,
        });

        if (copyResetTimerRef.current !== null) {
          window.clearTimeout(copyResetTimerRef.current);
        }
        copyResetTimerRef.current = window.setTimeout(() => {
          setCopiedDiscord(false);
        }, 1800);
      } else {
        if (copyResetTimerRef.current !== null) {
          window.clearTimeout(copyResetTimerRef.current);
          copyResetTimerRef.current = null;
        }
        setCopiedDiscord(false);
        toast.error("Не удалось скопировать", {
          id: "discord-copy",
          description: `Скопируйте вручную: ${profile.discord.tag}`,
          duration: 3400,
        });
      }
    },
    [prefersReducedMotion, profile.discord.tag],
  );

  const discordUrl = sanitizeExternalUrl(profile.discord.url);
  const hasDiscordTag = profile.discord.tag.trim().length > 0;
  const githubUrl = sanitizeExternalUrl(profile.github?.url);
  const hasStatusText = profile.statusText.trim().length > 0;
  const hasBioText = profile.bio.trim().length > 0;
  const avatarSrc = profile.avatar || profile.characterFull;

  const initialCardState = prefersReducedMotion
    ? { opacity: 0 }
    : { opacity: 0, y: 16, scale: 0.96 };

  const animateCardState = !entered
    ? initialCardState
    : prefersReducedMotion
      ? { opacity: 1 }
      : { opacity: 1, y: 0, scale: 1 };

  return (
    <motion.div
      data-testid="bio-card-3d-stage"
      initial={initialCardState}
      animate={animateCardState}
      transition={
        prefersReducedMotion
          ? { duration: 0.2, ease: "easeOut" }
          : { type: "spring", stiffness: 150, damping: 24, mass: 0.85 }
      }
      style={
        enablePointerFx
          ? {
              rotateX,
              rotateY,
              transformPerspective: 1100,
              transformStyle: keep3dStage ? "preserve-3d" : "flat",
            }
          : enableTouchAmbient && scrollTiltX
            ? {
                rotateX: scrollTiltX,
                transformPerspective: 1100,
                transformStyle: "preserve-3d",
              }
            : undefined
      }
      className="relative z-20 w-full max-w-[440px] md:-mt-4 md:max-w-[468px] lg:-mt-6 lg:max-w-[520px]"
    >
      {/* Perched Brushbuddies physically attached to the tilting 3D card stage */}
      {profile.companionArt ? (
        <PerchedCompanion
          companion={profile.companionArt}
          entered={entered}
          isCardEngaged={cardEngaged}
          pointerX={pointerX}
          pointerY={pointerY}
          tiltY={enablePointerFx ? rotateY : scrollTiltX}
          enablePointerFx={enablePointerFx}
          enableAmbientParallax={enableAmbientParallax}
          prefersReducedMotion={prefersReducedMotion}
        />
      ) : null}

      <section
        ref={cardRef}
        aria-label={`Профиль ${profile.nickname}`}
        onPointerMove={handlePointerMove}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onFocusCapture={() => {
          isFocusedRef.current = true;
          syncEngage();
        }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            isFocusedRef.current = false;
            syncEngage();
          }
        }}
        className="bio-glass-surface bio-card-sheen relative z-20 w-full overflow-hidden rounded-3xl p-5 sm:p-6 lg:p-7"
      >
        <span aria-hidden="true" className="glass-top-specular" />
        {/* Subtle radial-faded Witch Hat Atelier Olruggio glass etching (deferred until entered so LCP stays uncluttered) */}
        {entered && profile.cardBackdropArt ? (
          profile.cardBackdropArt === curatedArt.olruggioSittingManga &&
          (profile.cardBackdropTone ?? "ink") === "ink" ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
            >
              <img
                src={curatedArt.olruggioEtching}
                alt=""
                width={560}
                height={545}
                loading="lazy"
                fetchPriority="low"
                decoding="async"
                draggable={false}
                className="h-full w-full scale-[1.06] object-cover object-[56%_22%] opacity-[0.16]"
              />
            </div>
          ) : (
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 z-0 overflow-hidden ${
                (profile.cardBackdropTone ?? "ink") === "ink"
                  ? "opacity-[0.075] mix-blend-screen"
                  : "opacity-[0.07] mix-blend-screen"
              }`}
              style={{
                maskImage:
                  "radial-gradient(ellipse 74% 72% at 86% 26%, #000 0%, rgba(0,0,0,0.46) 46%, transparent 78%)",
                WebkitMaskImage:
                  "radial-gradient(ellipse 74% 72% at 86% 26%, #000 0%, rgba(0,0,0,0.46) 46%, transparent 78%)",
              }}
            >
              {(profile.cardBackdropTone ?? "ink") === "ink" ? (
                <img
                  src={profile.cardBackdropArt}
                  alt=""
                  width={340}
                  height={340}
                  loading="lazy"
                  fetchPriority="low"
                  decoding="async"
                  draggable={false}
                  className="absolute -top-2 -right-16 h-[300px] w-[300px] object-contain grayscale invert contrast-125 sm:-right-20 sm:h-[340px] sm:w-[340px]"
                />
              ) : (
                <img
                  src={profile.cardBackdropArt}
                  alt=""
                  width={340}
                  height={340}
                  loading="lazy"
                  fetchPriority="low"
                  decoding="async"
                  draggable={false}
                  className="h-full w-full object-cover object-top"
                />
              )}
            </div>
          )
        ) : null}

        {/* Fine-pointer cursor spotlight OR touch-native autonomous breathing light + glass shimmer */}
        {enablePointerFx ? (
          <motion.div
            aria-hidden="true"
            data-testid="bio-card-pointer-spotlight"
            className="pointer-events-none absolute top-0 left-0 z-0 h-[560px] w-[560px] rounded-full"
            style={{
              x: spotX,
              y: spotY,
              opacity: smoothSpotOpacity,
              background:
                "radial-gradient(circle at center, rgba(192, 132, 252, 0.13) 0%, rgba(139, 92, 246, 0.05) 42%, transparent 72%)",
            }}
          />
        ) : enableTouchAmbient ? (
          <>
            <motion.div
              aria-hidden="true"
              style={scrollTiltX ? { y: scrollLightY } : undefined}
              className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
            >
              <div
                data-testid="bio-card-ambient-spotlight"
                className={`pointer-events-none absolute -top-20 -left-24 h-[420px] w-[420px] rounded-full ${
                  entered ? "ambient-spotlight-drift" : "opacity-0"
                }`}
                style={{
                  background:
                    "radial-gradient(circle at 46% 46%, rgba(192, 132, 252, 0.18) 0%, rgba(139, 92, 246, 0.085) 38%, rgba(251, 191, 36, 0.04) 56%, transparent 74%)",
                }}
              />
            </motion.div>
            <span
              aria-hidden="true"
              data-testid="bio-card-specular-sweep"
              className={entered ? "mobile-specular-sweep" : "opacity-0"}
            />
          </>
        ) : null}

        <div className="relative z-10 flex flex-col gap-3.5 sm:gap-4">
          {/* Header: Clean Static Portrait + Handle & Status */}
          <header className="flex items-center gap-3.5 sm:gap-4">
            <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-[#C084FC]/30 bg-[#090512] shadow-[0_8px_24px_-12px_rgba(0,0,0,0.85)] sm:h-[72px] sm:w-[72px]">
              <img
                src={avatarSrc}
                alt={profile.nickname}
                width={72}
                height={72}
                decoding="async"
                draggable={false}
                className="h-full w-full object-cover object-top"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_58%,rgba(12,7,22,0.36)_100%)]"
              />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <h1 className="font-display max-w-full truncate text-xl font-semibold tracking-tight text-[#F4F0FA] sm:text-2xl">
                  {profile.nickname}
                </h1>
                {profile.age ? (
                  <span className="font-mono-meta shrink-0 text-xs text-[#9B8FB6]">
                    {profile.age}
                  </span>
                ) : null}
              </div>

              {hasStatusText ? (
                <p className="mt-1 flex items-center text-xs text-[#B2A7C8]">
                  <span className="truncate">{profile.statusText}</span>
                </p>
              ) : null}
            </div>
          </header>

          {/* Short personal bio */}
          {hasBioText ? (
            <p className="text-sm leading-relaxed text-[#D0C8E1]">{profile.bio}</p>
          ) : null}

          {/* Contact links */}
          <nav aria-label="Ссылки и контакты" className="flex flex-col gap-2 sm:gap-2.5">
            {/* Discord: copy-to-clipboard when tag is set, or direct external link when only url is set */}
            {hasDiscordTag ? (
              <div className="flex items-stretch gap-2">
                <button
                  type="button"
                  onClick={handleCopyDiscord}
                  title={profile.discord.hint}
                  aria-label={`Скопировать Discord: ${profile.discord.tag}`}
                  className="interactive-row group flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#8B5CF6]/12 text-[#C084FC] transition-colors duration-150 ease-out group-hover:bg-[#8B5CF6]/20">
                      <DiscordIcon className="h-[18px] w-[18px]" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-[#F4F0FA]">
                        {profile.discord.label}
                      </span>
                      <span className="font-mono-meta block truncate text-xs text-[#B2A7C8]">
                        {profile.discord.tag}
                      </span>
                    </span>
                  </span>

                  {/* Fixed-slot Copy/Check swap prevents row width jitter on click */}
                  <span
                    aria-hidden="true"
                    className="inline-grid h-4 w-4 shrink-0 place-items-center text-[#9B8FB6]"
                  >
                    <Copy
                      className={`col-start-1 row-start-1 h-4 w-4 transition-[opacity,transform,color] duration-150 ease-out group-hover:text-[#F4F0FA] ${
                        copiedDiscord ? "opacity-0 motion-safe:scale-75" : "scale-100 opacity-100"
                      }`}
                    />
                    <Check
                      className={`col-start-1 row-start-1 h-4 w-4 text-[#C084FC] transition-[opacity,transform] duration-150 ease-out ${
                        copiedDiscord ? "scale-100 opacity-100" : "opacity-0 motion-safe:scale-75"
                      }`}
                    />
                  </span>
                </button>

                {discordUrl ? (
                  <a
                    href={discordUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Открыть профиль Discord"
                    className="interactive-row group flex w-12 shrink-0 items-center justify-center rounded-2xl text-[#B2A7C8] hover:text-[#F4F0FA]"
                  >
                    <ArrowUpRight
                      className="h-4 w-4 transition-[transform,color] duration-150 ease-out motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5"
                      aria-hidden="true"
                    />
                  </a>
                ) : null}
              </div>
            ) : discordUrl ? (
              <a
                href={discordUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Открыть профиль Discord"
                className="interactive-row group flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#8B5CF6]/12 text-[#C084FC] transition-colors duration-150 ease-out group-hover:bg-[#8B5CF6]/20">
                    <DiscordIcon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-[#F4F0FA]">
                      {profile.discord.label}
                    </span>
                    <span className="font-mono-meta block truncate text-xs text-[#B2A7C8]">
                      {profile.discord.handle || "Профиль"}
                    </span>
                  </span>
                </span>

                <ArrowUpRight
                  className="h-4 w-4 shrink-0 text-[#9B8FB6] transition-[transform,color] duration-150 ease-out group-hover:text-[#F4F0FA] motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5"
                  aria-hidden="true"
                />
              </a>
            ) : null}

            {/* Optional GitHub profile link */}
            {profile.github && githubUrl ? (
              <a
                href={githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="interactive-row group flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#8B5CF6]/12 text-[#C084FC] transition-colors duration-150 ease-out group-hover:bg-[#8B5CF6]/20">
                    <GitHubIcon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-[#F4F0FA]">
                      {profile.github.label}
                    </span>
                    <span className="font-mono-meta block truncate text-xs text-[#B2A7C8]">
                      {profile.github.handle}
                    </span>
                  </span>
                </span>

                <ArrowUpRight
                  className="h-4 w-4 shrink-0 text-[#9B8FB6] transition-[transform,color] duration-150 ease-out group-hover:text-[#F4F0FA] motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5"
                  aria-hidden="true"
                />
              </a>
            ) : null}

            {/* External contacts: Telegram & FunPay in balanced 2-col grid on sm+ */}
            {profile.links.length > 0 ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-2.5">
                {profile.links.map((link) => {
                  const safeLinkUrl = sanitizeExternalUrl(link.url);
                  if (!safeLinkUrl) return null;
                  const Icon = link.id === "telegram" ? TelegramIcon : FunPayIcon;
                  const spanSingle = profile.links.length === 1;
                  return (
                    <a
                      key={link.id}
                      href={safeLinkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`interactive-row group flex min-w-0 items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2.5 ${
                        spanSingle ? "sm:col-span-2" : ""
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#8B5CF6]/12 text-[#C084FC] transition-colors duration-150 ease-out group-hover:bg-[#8B5CF6]/20">
                          <Icon className="h-[18px] w-[18px]" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-[#F4F0FA]">
                            {link.label}
                          </span>
                          <span className="block truncate text-xs text-[#B2A7C8]">
                            {link.handle}
                          </span>
                        </span>
                      </span>

                      <ArrowUpRight
                        className="h-4 w-4 shrink-0 text-[#9B8FB6] transition-[transform,color] duration-150 ease-out group-hover:text-[#F4F0FA] motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5"
                        aria-hidden="true"
                      />
                    </a>
                  );
                })}
              </div>
            ) : null}
          </nav>

          {/* Compact integrated music player (standby, active, or collapsed restore row) */}
          <MusicPlayer
            player={music}
            containerRef={playerRef}
            isDismissed={playerDismissed}
            onDismiss={onDismissPlayer}
            onRestore={onRestorePlayer}
          />
        </div>
      </section>
    </motion.div>
  );
}
