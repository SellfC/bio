import { useCallback, useEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from "framer-motion";
import {
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  MoonStar,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import type { ProfileConfig } from "../config/profile";
import { copyToClipboard } from "../lib/clipboard";
import type { AmbientAudioState } from "../hooks/useAmbientAudio";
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
  const prefersReducedMotion = useReducedMotion();
  const cardRef = useRef<HTMLElement | null>(null);
  const copyResetTimerRef = useRef<number | null>(null);
  const isHoveredRef = useRef(false);
  const isFocusedRef = useRef(false);
  const [copiedDiscord, setCopiedDiscord] = useState(false);

  const syncEngage = useCallback(() => {
    onEngageChange(isHoveredRef.current || isFocusedRef.current);
  }, [onEngageChange]);

  // Cursor-tracked radial amethyst spotlight & subtle 3D tilt (zero React state on pointermove)
  const spotX = useMotionValue(180);
  const spotY = useMotionValue(120);
  const spotOpacity = useMotionValue(0);
  const tiltRawX = useMotionValue(0);
  const tiltRawY = useMotionValue(0);

  const rotateX = useSpring(tiltRawX, SPRING_TILT);
  const rotateY = useSpring(tiltRawY, SPRING_TILT);
  const smoothSpotOpacity = useSpring(spotOpacity, { stiffness: 220, damping: 28 });

  const spotlightBackground = useMotionTemplate`radial-gradient(280px circle at ${spotX}px ${spotY}px, rgba(192, 132, 252, 0.13), rgba(139, 92, 246, 0.05) 42%, transparent 74%)`;

  useEffect(() => {
    if (!enablePointerFx) {
      spotOpacity.set(0);
      tiltRawX.set(0);
      tiltRawY.set(0);
    }
  }, [enablePointerFx, spotOpacity, tiltRawX, tiltRawY]);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (!enablePointerFx || !cardRef.current) return;
      if (event.pointerType && event.pointerType !== "mouse") return;
      const rect = cardRef.current.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;

      spotX.set(localX);
      spotY.set(localY);

      const normX = localX / rect.width - 0.5;
      const normY = localY / rect.height - 0.5;
      tiltRawX.set(-normY * 4.5);
      tiltRawY.set(normX * 4.5);
    },
    [enablePointerFx, spotX, spotY, tiltRawX, tiltRawY],
  );

  const handlePointerEnter = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (event.pointerType === "touch") return;
      isHoveredRef.current = true;
      syncEngage();
      if (enablePointerFx) {
        spotOpacity.set(1);
      }
    },
    [enablePointerFx, spotOpacity, syncEngage],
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
    const ok = await copyToClipboard(profile.discord.tag);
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
  const hasDiscordUrl = Boolean(profile.discord.url?.trim());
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
              transformStyle: "preserve-3d",
            }
          : undefined
      }
      className="bio-glass-surface relative z-20 w-full max-w-[416px] overflow-hidden rounded-[26px] p-4 sm:p-6"
    >
      {/* Fine-pointer cursor spotlight overlay */}
      {enablePointerFx ? (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 rounded-[26px]"
          style={{
            opacity: smoothSpotOpacity,
            background: spotlightBackground,
          }}
        />
      ) : null}

      {/* Top hairline amethyst highlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-[#C084FC]/40 to-transparent"
      />

      <div className="relative z-10 flex flex-col gap-4 sm:gap-5">
        {/* Header: Interactive Avatar + Handle + Optional Audio Toggle */}
        <header className="flex items-start justify-between gap-3.5">
          <div className="flex min-w-0 items-center gap-3.5 sm:gap-4">
            <button
              type="button"
              onClick={onCycleMood}
              aria-label={
                activeMood
                  ? `Сменить кадр персонажа. Сейчас: ${activeMood.label}`
                  : `Аватар ${profile.nickname}`
              }
              className="avatar-trigger group relative shrink-0 cursor-pointer rounded-2xl bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]/70 active:scale-[0.96]"
            >
              <div className="avatar-ring relative h-[74px] w-[74px] overflow-hidden rounded-2xl border border-[#C084FC]/28 bg-[#090512] shadow-[0_8px_28px_-10px_rgba(139,92,246,0.45)] transition-[border-color] duration-200 sm:h-[84px] sm:w-[84px]">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.div
                    key={activeMood?.id ?? "fallback"}
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, scale: 1.05, clipPath: "inset(0% 0% 14% 0%)" }
                    }
                    animate={
                      prefersReducedMotion
                        ? { opacity: 1 }
                        : { opacity: 1, scale: 1, clipPath: "inset(0% 0% 0% 0%)" }
                    }
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, scale: 0.97 }
                    }
                    transition={{ duration: 0.24, ease: EASE_OUT }}
                    className="relative h-full w-full"
                  >
                    <img
                      src={activeMood?.image ?? profile.characterFull}
                      alt={
                        activeMood
                          ? `${profile.nickname} — ${activeMood.label}`
                          : profile.nickname
                      }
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

              {/* Subtle status dot */}
              <span
                aria-hidden="true"
                className="absolute -right-1 -bottom-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#0C0716]"
              >
                <span className="h-2.5 w-2.5 rounded-full bg-[#A855F7] shadow-[0_0_10px_rgba(168,85,247,0.85)]" />
              </span>
            </button>

            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h1 className="font-display max-w-full truncate text-xl font-semibold tracking-tight text-[#F4F0FA] sm:text-2xl">
                  {profile.nickname}
                </h1>
                {profile.age ? (
                  <span className="font-mono-meta shrink-0 text-xs text-[#8D81A8]">
                    {profile.age}
                  </span>
                ) : null}
              </div>

              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[#9C90B5]">
                <span className="truncate">{profile.statusText}</span>
              </p>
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
              className="interactive-pill flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-[#B9AED1]"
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
        <p className="text-sm leading-relaxed text-[#C9C0DA]">{profile.bio}</p>

        {/* Contact links */}
        <nav aria-label="Ссылки и контакты" className="flex flex-col gap-2.5">
          {/* Discord: click-to-copy + optional external link */}
          <div className="flex items-stretch gap-2">
            <button
              type="button"
              onClick={handleCopyDiscord}
              title={profile.discord.hint}
              aria-label={`Скопировать Discord: ${profile.discord.tag}`}
              className="interactive-row group flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left sm:py-3.5"
            >
              <span className="flex min-w-0 items-center gap-3.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#8B5CF6]/12 text-[#C084FC] transition-colors duration-200 group-hover:bg-[#8B5CF6]/20">
                  <DiscordIcon className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-[#F4F0FA]">
                    {profile.discord.label}
                  </span>
                  <span className="font-mono-meta block truncate text-xs text-[#9C90B5]">
                    {profile.discord.tag}
                  </span>
                </span>
              </span>

              <span className="flex shrink-0 items-center gap-1.5 text-xs text-[#8D81A8]">
                {copiedDiscord ? (
                  <>
                    <Check className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                    <span className="hidden text-[#C084FC] sm:inline">Скопировано</span>
                  </>
                ) : (
                  <Copy className="h-4 w-4 transition-colors duration-200 group-hover:text-[#F4F0FA]" aria-hidden="true" />
                )}
              </span>
            </button>

            {hasDiscordUrl ? (
              <a
                href={profile.discord.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Открыть профиль Discord"
                className="interactive-row flex w-12 shrink-0 items-center justify-center rounded-2xl text-[#9C90B5] hover:text-[#F4F0FA]"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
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
                <span className="flex min-w-0 items-center gap-3.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#8B5CF6]/12 text-[#C084FC] transition-colors duration-200 group-hover:bg-[#8B5CF6]/20">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-[#F4F0FA]">
                      {link.label}
                    </span>
                    <span className="block truncate text-xs text-[#9C90B5]">
                      {link.handle}
                    </span>
                  </span>
                </span>

                <ArrowUpRight
                  className="h-4 w-4 shrink-0 text-[#8D81A8] transition-[transform,color] duration-200 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#F4F0FA]"
                  aria-hidden="true"
                />
              </a>
            );
          })}
        </nav>

        {/* Footer: Compact mood frame switcher */}
        <footer className="flex items-center justify-between gap-3 border-t border-[#C084FC]/[0.11] pt-3.5 sm:pt-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {profile.moods.length > 1 ? (
              <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
                {profile.moods.map((mood, idx) => (
                  <span
                    key={mood.id}
                    className={`h-1.5 w-1.5 rounded-full bg-[#C084FC] transition-[transform,opacity] duration-200 ${
                      idx === safeMoodIndex
                        ? "scale-125 opacity-100"
                        : "scale-90 opacity-25"
                    }`}
                  />
                ))}
              </div>
            ) : null}
            {activeMood ? (
              <div className="min-w-0 leading-snug">
                <span className="block truncate text-xs font-medium text-[#E3DBF2]">
                  {activeMood.label}
                </span>
                <span className="block truncate text-xs text-[#8D81A8]">
                  {activeMood.caption}
                </span>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onCycleMood}
            className="interactive-pill inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[#D2C7E6]"
          >
            <MoonStar className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
            <span>{profile.moodActionLabel}</span>
          </button>
        </footer>
      </div>
    </motion.section>
  );
}
