import { useCallback, useEffect, useRef, useState } from "react";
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

const SILK_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const DROPLET_SPRING = { type: "spring" as const, stiffness: 185, damping: 26, mass: 0.92 };
const TRAY_CLOSE_MS = 240;

/**
 * Corner floating mini-player that emerges with GPU-composited droplet glide from the
 * bottom-left edge when the embedded BioCard player scrolls past the top of the viewport.
 * Avoids animating `borderRadius` or anisotropic scale so backdrop-filter glass stays silky at 60fps.
 */
export function FloatingMusicDock({ player, visible, onDismiss }: FloatingMusicDockProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [expanded, setExpanded] = useState(false);
  const [trayMounted, setTrayMounted] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const openRafRef = useRef<number>(0);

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

  const clearTrayTimers = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.cancelAnimationFrame(openRafRef.current);
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
      openRafRef.current = 0;
    } else if (openRafRef.current !== 0) {
      window.cancelAnimationFrame(openRafRef.current);
      openRafRef.current = 0;
    }
  }, []);

  useEffect(() => clearTrayTimers, [clearTrayTimers]);

  useEffect(() => {
    if (!visible || isStandby) {
      clearTrayTimers();
      setExpanded(false);
      setTrayOpen(false);
      setTrayMounted(false);
    }
  }, [visible, isStandby, clearTrayTimers]);

  useEffect(() => {
    clearTrayTimers();
    if (isStandby || !visible) return;

    if (expanded) {
      setTrayMounted(true);
      if (prefersReducedMotion) {
        setTrayOpen(true);
      } else {
        openRafRef.current = window.requestAnimationFrame(() => {
          openRafRef.current = 0;
          setTrayOpen(true);
        });
      }
      return;
    }

    setTrayOpen(false);
    if (!trayMounted) return;
    if (prefersReducedMotion) {
      setTrayMounted(false);
      return;
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setTrayMounted(false);
    }, TRAY_CLOSE_MS);
  }, [expanded, isStandby, visible, prefersReducedMotion, trayMounted, clearTrayTimers]);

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
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9, y: 20 }}
            animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={
              prefersReducedMotion
                ? {
                    opacity: 0,
                    pointerEvents: "none",
                    transition: { duration: 0.14, ease: "easeOut" },
                  }
                : {
                    opacity: 0,
                    scale: 0.92,
                    y: 16,
                    pointerEvents: "none",
                    transition: { duration: 0.28, ease: SILK_EASE },
                  }
            }
            transition={prefersReducedMotion ? { duration: 0.14, ease: "easeOut" } : DROPLET_SPRING}
            className={`floating-dock-surface dock-card-sheen pointer-events-auto relative overflow-hidden rounded-[22px] ${
              isAudiblyPlaying
                ? "border-[#C084FC]/32 shadow-[0_18px_42px_-14px_rgba(0,0,0,0.9),0_0_26px_-10px_rgba(139,92,246,0.42)]"
                : ""
            }`}
          >
            <span aria-hidden="true" className="glass-top-specular" />

            {/* Compositor-only internal droplet bloom & sheen sweep (no backdrop-filter repainting) */}
            {!prefersReducedMotion ? (
              <>
                <motion.span
                  aria-hidden="true"
                  initial={{ opacity: 0.72, scale: 0.78 }}
                  animate={{ opacity: 0, scale: 1.18 }}
                  transition={{ duration: 0.56, ease: SILK_EASE }}
                  style={{ transformOrigin: "bottom left" }}
                  className="pointer-events-none absolute -inset-3 z-0 rounded-[inherit] bg-[radial-gradient(circle_at_16%_84%,rgba(192,132,252,0.34)_0%,rgba(139,92,246,0.14)_44%,transparent_74%)]"
                />
                <motion.span
                  aria-hidden="true"
                  initial={{ opacity: 0.45, x: -18 }}
                  animate={{ opacity: 0, x: 24 }}
                  transition={{ duration: 0.52, ease: SILK_EASE }}
                  className="pointer-events-none absolute inset-y-0 left-0 z-0 w-3/4 bg-[linear-gradient(108deg,transparent_0%,rgba(216,180,254,0.18)_48%,rgba(251,191,36,0.08)_60%,transparent_100%)]"
                />
              </>
            ) : null}

            {/* Smooth CSS grid-template-rows (0fr -> 1fr) expandable tray with zero height jump */}
            {!isStandby && trayMounted ? (
              <div
                data-testid="dock-controls-tray"
                data-tray-open={trayOpen ? "true" : "false"}
                className="dock-tray-grid relative z-10"
              >
                <div className="min-h-0 overflow-hidden">
                  <div className="flex flex-col gap-2 border-b border-[#C084FC]/[0.12] px-2.5 py-2">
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
                  </div>
                </div>
              </div>
            ) : null}

            {/* Primary compact corner row */}
            <div className="relative z-10 flex items-center gap-1.5 px-2 py-1.5 sm:gap-2 sm:px-2.5 sm:py-2">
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

              <div className="min-w-0 flex-1 leading-tight sm:max-w-[164px]">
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
                      className={`h-3.5 w-3.5 transition-transform duration-200 ease-out ${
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
