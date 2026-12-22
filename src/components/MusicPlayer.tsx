import {
  Music,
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

interface MusicPlayerProps {
  player: MusicPlayerState;
  containerRef?: React.RefObject<HTMLElement | null>;
  isDismissed?: boolean;
  onDismiss?: () => void;
  onRestore?: () => void;
}

export function MusicPlayer({
  player,
  containerRef,
  isDismissed = false,
  onDismiss,
  onRestore,
}: MusicPlayerProps) {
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
    seek,
    toggleMute,
    setVolume,
  } = player;

  const isAudiblyPlaying = isPlaying && !isStandby;
  const effectiveVolume = isStandby || isMuted ? 0 : volume;
  const progressRatio =
    !isStandby && duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;

  const playAriaLabel = isStandby
    ? "Воспроизведение недоступно: трек ещё не добавлен"
    : isPlaying
      ? `Пауза: ${currentTrack.title}`
      : `Воспроизвести: ${currentTrack.title}`;

  const playTitle = isStandby
    ? "Трек ещё не добавлен"
    : isPlaying
      ? "Пауза"
      : "Воспроизвести";

  const skipTitle = isStandby
    ? "Трек ещё не добавлен"
    : hasMultipleTracks
      ? undefined
      : "В плейлисте один трек";

  const muteAriaLabel = isStandby
    ? "Управление звуком недоступно: трек ещё не добавлен"
    : isMuted || volume === 0
      ? "Включить звук"
      : "Выключить звук";

  const subtitleText =
    hasError && !isStandby ? "Не удалось загрузить трек" : currentTrack.artist;

  const VolumeIcon =
    isStandby || isMuted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <footer
      ref={containerRef}
      aria-label="Музыкальный плеер"
      data-player-mode={isDismissed ? "dismissed" : isStandby ? "standby" : "active"}
      className="border-t border-[#C084FC]/[0.12] pt-3.5"
    >
      {isDismissed ? (
        <button
          type="button"
          onClick={onRestore}
          aria-label="Включить музыкальный плеер"
          className="interactive-row flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs text-[#9B8FB6] hover:text-[#EAE3F7] sm:min-h-9"
        >
          <span className="inline-flex min-w-0 items-center gap-2">
            <Music className="h-3.5 w-3.5 shrink-0 text-[#C084FC]/80" aria-hidden="true" />
            <span className="truncate">Плеер скрыт</span>
          </span>
          <span className="shrink-0 font-medium text-[#C084FC]">Включить</span>
        </button>
      ) : (
        <div
          className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 rounded-2xl border p-2.5 transition-[border-color,background-color,box-shadow] duration-200 ease-out sm:gap-x-3 sm:p-3 lg:grid-cols-[minmax(0,1fr)_auto_auto] ${
            isAudiblyPlaying
              ? "border-[#C084FC]/28 bg-[#0E081D]/84 shadow-[0_0_24px_-12px_rgba(139,92,246,0.45)]"
              : "border-[#C084FC]/[0.14] bg-[#0B0616]/72"
          }`}
        >
          {/* 1. Track info */}
          <div className="order-1 flex min-w-0 items-center gap-2.5">
            <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-[#C084FC]/22 bg-[#090512] shadow-[0_6px_18px_-10px_rgba(0,0,0,0.85)] sm:h-11 sm:w-11">
              {currentTrack.resolvedCover ? (
                <img
                  src={currentTrack.resolvedCover}
                  alt=""
                  aria-hidden="true"
                  width={44}
                  height={44}
                  decoding="async"
                  draggable={false}
                  className={`h-full w-full object-cover transition-opacity duration-200 ease-out ${
                    isStandby ? "opacity-65" : "opacity-90"
                  }`}
                />
              ) : null}
              {/* Dark contrast scrim keeps bright artwork highlights calm and equalizer readable */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07040F]/82 via-[#07040F]/28 to-[#07040F]/18"
              />
              {isAudiblyPlaying ? (
                <span
                  aria-hidden="true"
                  data-testid="music-equalizer"
                  className="pointer-events-none absolute right-1 bottom-1 flex h-3.5 items-end gap-[2px] rounded bg-[#07040F]/78 px-1 py-[2px]"
                >
                  <span className="eq-bar eq-bar-1" />
                  <span className="eq-bar eq-bar-2" />
                  <span className="eq-bar eq-bar-3" />
                </span>
              ) : null}
            </div>

            <div className="min-w-0 flex-1 leading-snug">
              <div className="flex min-w-0 items-baseline gap-1.5">
                <p className="truncate text-xs font-semibold text-[#F4F0FA]">
                  {currentTrack.title}
                </p>
                {!isStandby && hasMultipleTracks ? (
                  <span className="font-mono-meta shrink-0 text-[10px] tabular-nums text-[#9B8FB6]">
                    {trackIndex + 1}/{trackCount}
                  </span>
                ) : null}
              </div>
              {subtitleText ? (
                <p
                  className={`mt-0.5 truncate text-[11px] ${
                    hasError && !isStandby ? "text-[#E9A8D8]" : "text-[#9B8FB6]"
                  }`}
                >
                  {subtitleText}
                </p>
              ) : null}
            </div>
          </div>

          {/* 2. Dismiss button (always reachable without altering desktop trailing line) */}
          {onDismiss ? (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Отключить и скрыть плеер"
              title="Отключить плеер"
              className="player-icon-btn player-dismiss-btn order-2 inline-flex h-11 w-11 shrink-0 items-center justify-center justify-self-end rounded-lg text-[#9B8FB6] hover:text-[#F4F0FA] lg:order-3"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}

          {/* 3. Seek bar + mm:ss / mm:ss */}
          <div className="order-3 col-span-2 flex min-w-0 items-center gap-2 lg:order-4 lg:col-span-1">
            <div className="player-range-wrap relative flex h-11 min-w-0 flex-1 items-center">
              <div
                aria-hidden="true"
                className="pointer-events-none relative h-1 w-full overflow-hidden rounded-full bg-[#C084FC]/16"
              >
                <div
                  className="h-full w-full origin-left rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#C084FC]"
                  style={{ transform: `scaleX(${progressRatio})` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={duration > 0 ? duration : 100}
                step={1}
                value={isStandby || duration <= 0 ? 0 : Math.min(currentTime, duration)}
                disabled={isStandby || duration <= 0}
                onChange={(event) => seek(Number(event.target.value))}
                aria-label="Позиция воспроизведения"
                aria-valuetext={`${formatTrackTime(currentTime)} из ${formatTrackTime(duration)}`}
                className="player-range absolute inset-0 h-full w-full"
              />
            </div>

            <span className="font-mono-meta shrink-0 text-[11px] tabular-nums text-[#9B8FB6]">
              {formatTrackTime(currentTime)} / {formatTrackTime(duration)}
            </span>
          </div>

          {/* 4. Transport controls */}
          <div className="order-4 flex shrink-0 items-center gap-1 lg:order-2 lg:justify-self-end">
            <button
              type="button"
              onClick={prevTrack}
              disabled={isStandby || !hasMultipleTracks}
              aria-label="Предыдущий трек"
              title={skipTitle ?? "Предыдущий трек"}
              className="player-icon-btn player-transport-btn inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#C2B7D9] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              disabled={isStandby}
              aria-label={playAriaLabel}
              aria-pressed={isAudiblyPlaying}
              title={playTitle}
              className="player-play-btn inline-flex h-11 w-11 items-center justify-center rounded-xl text-[#F4F0FA] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isAudiblyPlaying ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 translate-x-[0.5px]" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={nextTrack}
              disabled={isStandby || !hasMultipleTracks}
              aria-label="Следующий трек"
              title={skipTitle ?? "Следующий трек"}
              className="player-icon-btn player-transport-btn inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#C2B7D9] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* 5. Mute & volume slider */}
          <div className="order-5 flex shrink-0 items-center justify-end gap-1 justify-self-end lg:col-span-2">
            <button
              type="button"
              onClick={toggleMute}
              disabled={isStandby}
              aria-label={muteAriaLabel}
              aria-pressed={!isStandby && (isMuted || volume === 0)}
              title={muteAriaLabel}
              className="player-icon-btn player-mute-btn inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#C2B7D9] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <VolumeIcon className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <div className="player-range-wrap relative flex h-11 w-16 items-center sm:w-14">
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
                disabled={isStandby}
                onChange={(event) => setVolume(Number(event.target.value))}
                aria-label="Громкость"
                aria-valuetext={`${Math.round(effectiveVolume * 100)}%`}
                className="player-range absolute inset-0 h-full w-full"
              />
            </div>
          </div>
        </div>
      )}
    </footer>
  );
}
