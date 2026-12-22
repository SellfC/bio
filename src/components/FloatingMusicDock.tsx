import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronUp,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { formatTrackTime, type MusicPlayerState } from "../hooks/useMusicPlayer";
import { useMediaQuery } from "../hooks/useMediaQuery";

export interface FloatingMusicDockProps {
  player: MusicPlayerState;
  visible: boolean;
  onDismiss: () => void;
}

const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];
const DROPLET_SPRING = { type: "spring" as const, stiffness: 320, damping: 24, mass: 0.78 };

/**
 * Corner floating mini-player that emerges like an obsidian-amethyst droplet from the
 * bottom-left edge when the embedded BioCard player scrolls past the top of the viewport.
 * Shares the single `useMusicPlayer` instance from `App.tsx` for seamless audio continuity.
 */
export function FloatingMusicDock({ player, visible, onDismiss }: FloatingMusicDockProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [expanded, setExpanded] = useState(false);

  const {
    isStandby,
    hasMultipleTracks,
    trackIndex,
    trackCount,
    currentTrack,
    isPlaying,
    isMuted,
    volume,
    currentTime,
    duration,
    hasError,
    togglePlay,
    prevTrack,
    nextTrack,
    toggleMute,
    setVolume,
  } = player;

  useEffect(() => {
    if (!visible || isStandby) {
      setExpanded(false);
    }
  }, [visible, isStandby]);

  const isAudiblyPlaying = isPlaying && !isStandby;
  const effectiveVolume = isStandby || isMuted ? 0 : volume;
  const VolumeIcon =
    isStandby || isMuted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  const playAriaLabel = isStandby
    ? "Воспроизведение недоступно: трек ещё не добавлен"
    : isPlaying
      ? `Пауза: ${currentTrack.title}`
      : `Воспроизвести: ${currentTrack.title}`;

  const muteAriaLabel = isStandby
    ? "Управление звуком недоступно: трек ещё не добавлен"
    : isMuted || volume === 0
      ? "Включить звук"
      : "Выключить звук";

  const subtitleText =
    hasError && !isStandby
      ? "Ошибка трека"
      : currentTrack.artist || (isStandby ? "Плейлист пуст" : formatTrackTime(currentTime));

  return (
    <div className="floating-dock-anchor pointer-events-none fixed z-40 max-w-[calc(100vw-2rem)]">
      <AnimatePresence initial={false}>
        {visible ? (
          <motion.section
            key="floating-music-dock"
            role="region"
            aria-label="Мини-плеер"
            data-testid="floating-music-dock"
            data-player-mode={isStandby ? "standby" : "active"}
            data-reduced-motion={prefersReducedMotion ? "true" : "false"}
            onKeyDown={(event) => {
              if (event.key === "Escape" && expanded) {
                event.stopPropagation();
                setExpanded(false);
              }
            }}
            style={{ transformOrigin: "bottom left" }}
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scaleX: 0.72, scaleY: 0.64, y: 18, borderRadius: 34 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 1, scaleX: 1, scaleY: 1, y: 0, borderRadius: 20 }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0, pointerEvents: "none", transition: { duration: 0.14, ease: "easeOut" } }
                : {
                    opacity: 0,
                    scaleX: 0.76,
                    scaleY: 0.68,
                    y: 14,
                    borderRadius: 32,
                    pointerEvents: "none",
                    transition: { duration: 0.2, ease: EASE_OUT },
                  }
            }
            transition={prefersReducedMotion ? { duration: 0.14, ease: "easeOut" } : DROPLET_SPRING}
            className={`floating-dock-surface pointer-events-auto relative overflow-hidden rounded-[20px] ${
              isAudiblyPlaying
                ? "border-[#C084FC]/32 shadow-[0_18px_42px_-14px_rgba(0,0,0,0.9),0_0_26px_-10px_rgba(139,92,246,0.42)]"
                : ""
            }`}
          >
            {/* Subtle one-shot amethyst liquid sheen pulse on droplet arrival */}
            {!prefersReducedMotion ? (
              <motion.span
                aria-hidden="true"
                initial={{ opacity: 0.65, scale: 0.88 }}
                animate={{ opacity: 0, scale: 1.08 }}
                transition={{ duration: 0.42, ease: EASE_OUT }}
                className="pointer-events-none absolute -inset-2 z-0 rounded-[inherit] bg-[radial-gradient(circle_at_18%_82%,rgba(192,132,252,0.34)_0%,rgba(139,92,246,0.14)_42%,transparent_72%)]"
              />
            ) : null}

            {/* Optional expandable controls tray (active playlist mode only) */}
            <AnimatePresence initial={false}>
              {!isStandby && expanded ? (
                <motion.div
                  key="dock-controls-tray"
                  initial={
                    prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scaleY: 0.88, y: 6 }
                  }
                  animate={
                    prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scaleY: 1, y: 0 }
                  }
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0, transition: { duration: 0.12, ease: "easeOut" } }
                      : {
                          opacity: 0,
                          scaleY: 0.9,
                          y: 4,
                          transition: { duration: 0.15, ease: EASE_OUT },
                        }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0.12, ease: "easeOut" }
                      : { duration: 0.18, ease: EASE_OUT }
                  }
                  style={{ transformOrigin: "bottom center" }}
                  className="relative z-10 flex flex-col gap-2 border-b border-[#C084FC]/[0.12] px-2.5 py-2"
                >
                  {hasMultipleTracks ? (
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={prevTrack}
                        aria-label="Предыдущий трек"
                        title="Предыдущий трек"
                        className="player-icon-btn dock-icon-btn inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#C2B7D9]"
                      >
                        <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>

                      <span className="font-mono-meta text-[11px] tabular-nums text-[#B2A7C8]">
                        {trackIndex + 1}/{trackCount}
                      </span>

                      <button
                        type="button"
                        onClick={nextTrack}
                        aria-label="Следующий трек"
                        title="Следующий трек"
                        className="player-icon-btn dock-icon-btn inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#C2B7D9]"
                      >
                        <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}

                  <div className="flex items-center gap-2">
                    <div className="player-range-wrap relative flex h-11 min-w-0 flex-1 items-center">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none relative h-1 w-full overflow-hidden rounded-full bg-[#C084FC]/16"
                      >
                        <div
                          className="h-full w-full origin-left rounded-full bg-[#C084FC]/85"
                          style={{ transform: `scaleX(${effectiveVolume})` }}
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={effectiveVolume}
                        onChange={(event) => setVolume(Number(event.target.value))}
                        aria-label="Громкость мини-плеера"
                        aria-valuetext={`${Math.round(effectiveVolume * 100)}%`}
                        className="player-range absolute inset-0 h-full w-full"
                      />
                    </div>

                    <span className="font-mono-meta shrink-0 text-[10px] tabular-nums text-[#9B8FB6]">
                      {formatTrackTime(currentTime)} / {formatTrackTime(duration)}
                    </span>
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>

            {/* Primary compact corner row */}
            <div className="relative z-10 flex items-center gap-2 px-2.5 py-2">
              <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-xl border border-[#C084FC]/22 bg-[#090512] shadow-[0_6px_16px_-10px_rgba(0,0,0,0.85)]">
                {currentTrack.resolvedCover ? (
                  <img
                    src={currentTrack.resolvedCover}
                    alt=""
                    aria-hidden="true"
                    width={36}
                    height={36}
                    decoding="async"
                    draggable={false}
                    className={`h-full w-full object-cover transition-opacity duration-200 ease-out ${
                      isStandby ? "opacity-65" : "opacity-90"
                    }`}
                  />
                ) : null}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07040F]/82 via-[#07040F]/28 to-[#07040F]/18"
                />
                {isAudiblyPlaying ? (
                  <span
                    aria-hidden="true"
                    data-testid="floating-music-equalizer"
                    className="pointer-events-none absolute right-0.5 bottom-0.5 flex h-3 items-end gap-[2px] rounded bg-[#07040F]/78 px-1 py-[2px]"
                  >
                    <span className="eq-bar eq-bar-1" />
                    <span className="eq-bar eq-bar-2" />
                    <span className="eq-bar eq-bar-3" />
                  </span>
                ) : null}
              </div>

              <div className="min-w-0 max-w-[116px] flex-1 leading-tight sm:max-w-[144px]">
                <p className="truncate text-xs font-semibold text-[#F4F0FA]">{currentTrack.title}</p>
                <p
                  className={`mt-0.5 truncate text-[10px] ${
                    hasError && !isStandby ? "text-[#E9A8D8]" : "text-[#9B8FB6]"
                  }`}
                >
                  {subtitleText}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={togglePlay}
                  disabled={isStandby}
                  aria-label={playAriaLabel}
                  aria-pressed={isAudiblyPlaying}
                  title={isStandby ? "Трек ещё не добавлен" : isPlaying ? "Пауза" : "Воспроизвести"}
                  className="player-play-btn dock-play-btn inline-flex h-11 w-11 items-center justify-center rounded-xl text-[#F4F0FA] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {isAudiblyPlaying ? (
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5 translate-x-[0.5px]" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={toggleMute}
                  disabled={isStandby}
                  aria-label={muteAriaLabel}
                  aria-pressed={!isStandby && (isMuted || volume === 0)}
                  title={muteAriaLabel}
                  className="player-icon-btn dock-icon-btn inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#C2B7D9] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <VolumeIcon className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                {!isStandby ? (
                  <button
                    type="button"
                    onClick={() => setExpanded((prev) => !prev)}
                    aria-expanded={expanded}
                    aria-label={
                      expanded ? "Свернуть настройки плеера" : "Настройки плеера и громкость"
                    }
                    title={expanded ? "Свернуть" : "Громкость и треки"}
                    className="player-icon-btn dock-icon-btn inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#B2A7C8]"
                  >
                    <ChevronUp
                      className={`h-3.5 w-3.5 transition-transform duration-150 ease-out ${
                        expanded ? "rotate-180" : "rotate-0"
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label="Отключить и скрыть плеер"
                  title="Отключить плеер"
                  className="player-icon-btn dock-icon-btn inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#9B8FB6] hover:text-[#F4F0FA]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </motion.section>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
