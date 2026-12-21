import { useCallback, useEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useSpring,
} from "framer-motion";
import {
  ArrowUpRight,
  Check,
  Copy,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import type { ProfileConfig } from "../config/profile";
import { copyToClipboard } from "../lib/clipboard";
import type { AmbientAudioState } from "../hooks/useAmbientAudio";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { DiscordIcon, FunPayIcon, TelegramIcon } from "./icons/BrandIcons";

interface BioCardProps {
  profile: ProfileConfig;
  entered: boolean;
  moodIndex: number;
  enablePointerFx: boolean;
  audio: AmbientAudioState;
  onCycleMood: () => void;
  onEngageChange: (engaged: boolean) => void;
}

const SPRING_TILT = { stiffness: 180, damping: 24, mass: 0.55 };
const SPRING_SPOT = { stiffness: 260, damping: 30, mass: 0.4 };
const SPOTLIGHT_HALF_SIZE = 280;
const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];

export function BioCard({
  profile,
  entered,
  moodIndex,
  enablePointerFx,
  audio,
  onCycleMood,
  onEngageChange,
}: BioCardProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const cardRef = useRef<HTMLElement | null>(null);
  const copyResetTimerRef = useRef<number | null>(null);
  const copyAttemptRef = useRef(0);
  const isHoveredRef = useRef(false);
  const isFocusedRef = useRef(false);
  const [copiedDiscord, setCopiedDiscord] = useState(false);

  const syncEngage = useCallback(() => {
    onEngageChange(isHoveredRef.current || isFocusedRef.current);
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

  useEffect(() => {
    if (!enablePointerFx) {
      spotOpacity.set(0);
      tiltRawX.set(0);
      tiltRawY.set(0);
    }
  }, [enablePointerFx, spotOpacity, tiltRawX, tiltRawY]);

  // Warm browser image cache for alternate mood frames once the user enters
  useEffect(() => {
    if (!entered || typeof Image === "undefined") return;
    const preloaded: HTMLImageElement[] = [];
    for (const mood of profile.moods.slice(1)) {
      if (!mood.image) continue;
      const img = new Image();
      img.decoding = "async";
      img.src = mood.image;
      preloaded.push(img);
    }
    return () => {
      preloaded.length = 0;
    };
  }, [entered, profile.moods]);

  useEffect(() => {
    return () => {
      copyAttemptRef.current += 1;
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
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

  const handleCopyDiscord = useCallback(async () => {
    const attemptId = ++copyAttemptRef.current;
    const ok = await copyToClipboard(profile.discord.tag);
    // Ignore stale async results if the user triggered a newer copy attempt
    if (attemptId !== copyAttemptRef.current) return;

    if (ok) {
      setCopiedDiscord(true);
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
  }, [profile.discord.tag]);

  const safeMoodIndex =
    profile.moods.length > 0 ? ((moodIndex % profile.moods.length) + profile.moods.length) % profile.moods.length : -1;
  const activeMood = safeMoodIndex >= 0 ? profile.moods[safeMoodIndex] : null;
  const rawDiscordUrl = profile.discord.url?.trim() ?? "";
  const discordUrl = /^https?:\/\//i.test(rawDiscordUrl) ? rawDiscordUrl : "";
  const hasStatusText = profile.statusText.trim().length > 0;
  const hasBioText = profile.bio.trim().length > 0;
  const audioActionBase = audio.isMuted || !audio.isPlaying ? "Включить музыку" : "Выключить звук";
  const audioAriaLabel = audio.title ? `${audioActionBase}: ${audio.title}` : audioActionBase;

  const initialCardState = prefersReducedMotion
    ? { opacity: 0 }
    : { opacity: 0, y: 16, scale: 0.96 };

  const animateCardState = !entered
    ? initialCardState
    : prefersReducedMotion
      ? { opacity: 1 }
      : { opacity: 1, y: 0, scale: 1 };

  return (
    <motion.section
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
      initial={initialCardState}
      animate={animateCardState}
      transition={
        prefersReducedMotion
          ? { duration: 0.2, ease: "easeOut" }
          : { type: "spring", duration: 0.54, bounce: 0.12 }
      }
      style={
        enablePointerFx
          ? {
              rotateX,
              rotateY,
              transformPerspective: 1100,
            }
          : undefined
      }
      className="bio-glass-surface relative z-20 w-full max-w-[416px] overflow-hidden rounded-3xl p-4 sm:p-6"
    >
      {/* Fine-pointer GPU-composited cursor spotlight overlay */}
      {enablePointerFx ? (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 z-0 h-[560px] w-[560px] rounded-full"
          style={{
            x: spotX,
            y: spotY,
            opacity: smoothSpotOpacity,
            background:
              "radial-gradient(circle at center, rgba(192, 132, 252, 0.13) 0%, rgba(139, 92, 246, 0.05) 42%, transparent 72%)",
          }}
        />
      ) : null}

      <div className="relative z-10 flex flex-col gap-4 sm:gap-5">
        {/* Header: Interactive Avatar + Handle + Optional Audio Toggle */}
        <header className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <button
              type="button"
              onClick={onCycleMood}
              aria-label={
                activeMood
                  ? `Сменить кадр персонажа. Сейчас: ${activeMood.label}`
                  : `Аватар ${profile.nickname}`
              }
              className="avatar-trigger group relative shrink-0 cursor-pointer rounded-2xl bg-transparent p-0 transition-transform duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]/70 motion-safe:active:scale-[0.96]"
            >
              <div className="avatar-ring relative h-[72px] w-[72px] overflow-hidden rounded-2xl border border-[#C084FC]/28 bg-[#090512] shadow-[0_8px_24px_-12px_rgba(0,0,0,0.85)] outline-1 -outline-offset-2 outline-white/10 transition-[border-color] duration-150 ease-out sm:h-20 sm:w-20">
                <AnimatePresence mode="sync" initial={false}>
                  <motion.div
                    key={activeMood?.id ?? "fallback"}
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, scale: 1.04, clipPath: "inset(0% 0% 14% 0%)" }
                    }
                    animate={
                      prefersReducedMotion
                        ? { opacity: 1 }
                        : { opacity: 1, scale: 1, clipPath: "inset(0% 0% 0% 0%)" }
                    }
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, scale: 0.98 }
                    }
                    transition={{ duration: 0.22, ease: EASE_OUT }}
                    className="absolute inset-0 h-full w-full"
                  >
                    <img
                      src={activeMood?.image ?? profile.characterFull}
                      alt={
                        activeMood
                          ? `${profile.nickname} — ${activeMood.label}`
                          : profile.nickname
                      }
                      width={80}
                      height={80}
                      decoding="async"
                      draggable={false}
                      className={`h-full w-full object-cover object-top ${
                        activeMood?.tone === "manga" ? "manga-portrait-tone" : ""
                      }`}
                    />
                    {activeMood?.tone === "manga" ? (
                      <>
                        {/* Soft amethyst wash prevents raw B&W manga frames from flashing harsh white */}
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 bg-[#7C3AED]/[0.18] mix-blend-multiply"
                        />
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_36%,rgba(12,7,22,0.68)_100%)]"
                        />
                      </>
                    ) : (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_58%,rgba(12,7,22,0.34)_100%)]"
                      />
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </button>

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
          </div>

          {/* Optional audio control — only rendered when profile.audio.src is configured */}
          {audio.hasAudio ? (
            <button
              type="button"
              onClick={audio.toggleAudio}
              aria-label={audioAriaLabel}
              title={audioAriaLabel}
              aria-pressed={!audio.isMuted && audio.isPlaying}
              className="interactive-pill touch-icon-btn flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-[#C2B7D9]"
            >
              {audio.isMuted || !audio.isPlaying ? (
                <VolumeX className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
              )}
            </button>
          ) : null}
        </header>

        {/* Short personal bio */}
        {hasBioText ? (
          <p className="text-sm leading-relaxed text-[#D0C8E1]">{profile.bio}</p>
        ) : null}

        {/* Contact links */}
        <nav aria-label="Ссылки и контакты" className="flex flex-col gap-3">
          {/* Discord: click-to-copy + optional external link */}
          <div className="flex items-stretch gap-2">
            <button
              type="button"
              onClick={handleCopyDiscord}
              title={profile.discord.hint}
              aria-label={`Скопировать Discord: ${profile.discord.tag}`}
              className="interactive-row group flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left sm:py-3.5"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#8B5CF6]/12 text-[#C084FC] transition-colors duration-150 ease-out group-hover:bg-[#8B5CF6]/20">
                  <DiscordIcon className="h-5 w-5" />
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

          {/* External contacts: Telegram & FunPay */}
          {profile.links.map((link) => {
            const Icon = link.id === "telegram" ? TelegramIcon : FunPayIcon;
            return (
              <a
                key={link.id}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="interactive-row group flex items-center justify-between gap-3 rounded-2xl px-4 py-3 sm:py-3.5"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#8B5CF6]/12 text-[#C084FC] transition-colors duration-150 ease-out group-hover:bg-[#8B5CF6]/20">
                    <Icon className="h-5 w-5" />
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
        </nav>

        {/* Footer: Compact mood frame switcher */}
        {activeMood ? (
          <footer className="flex items-center justify-between gap-3 border-t border-[#C084FC]/[0.12] pt-4">
            <div className="flex min-w-0 items-center gap-3">
              {profile.moods.length > 1 ? (
                <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
                  {profile.moods.map((mood, idx) => (
                    <span
                      key={mood.id}
                      className={`h-1.5 w-1.5 rounded-full bg-[#C084FC] transition-[transform,opacity] duration-150 ease-out ${
                        idx === safeMoodIndex
                          ? "scale-125 opacity-100"
                          : "scale-90 opacity-25"
                      }`}
                    />
                  ))}
                </div>
              ) : null}
              <div className="min-w-0 leading-snug">
                <span className="block truncate text-xs font-medium text-[#E8E1F5]">
                  {activeMood.label}
                </span>
                <span className="block truncate text-xs text-[#9B8FB6]">
                  {activeMood.caption}
                </span>
              </div>
            </div>

            {profile.moods.length > 1 ? (
              <button
                type="button"
                onClick={onCycleMood}
                className="interactive-pill touch-pill-btn inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl px-4 text-xs font-medium text-[#DBD2EC]"
              >
                <span>{profile.moodActionLabel}</span>
              </button>
            ) : null}
          </footer>
        ) : null}
      </div>
    </motion.section>
  );
}
