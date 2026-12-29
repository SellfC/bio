import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  resolveOptionalImage,
  resolvePublicAsset,
  type PlaylistConfig,
  type PlaylistTrack,
} from "../config/profile";

export interface ResolvedMusicTrack extends PlaylistTrack {
  resolvedSrc: string;
  resolvedCover: string;
}

export interface MusicPlayerState {
  isStandby: boolean;
  hasMultipleTracks: boolean;
  trackIndex: number;
  trackCount: number;
  currentTrack: ResolvedMusicTrack;
  isPlaying: boolean;
  isMuted: boolean;
  volume: number;
  currentTime: number;
  duration: number;
  hasError: boolean;
  startOnEnter: () => void;
  togglePlay: () => void;
  pause: () => void;
  prevTrack: () => void;
  nextTrack: () => void;
  seek: (seconds: number) => void;
  toggleMute: () => void;
  setVolume: (volume: number) => void;
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0.32;
  return Math.min(1, Math.max(0, value));
}

export function formatTrackTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "00:00";
  }
  const totalSeconds = Math.floor(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/**
 * Playlist-aware audio player hook with honest standby mode.
 * When no track has a non-empty `src`, never allocates `new Audio("")` and emits zero 404s.
 */
export function useMusicPlayer(config: PlaylistConfig): MusicPlayerState {
  const defaultCover = resolveOptionalImage(config.defaultCover);
  const initialDefaultVolume = clampVolume(config.defaultVolume);

  const playableTracks = useMemo<ResolvedMusicTrack[]>(() => {
    const resolved: ResolvedMusicTrack[] = [];
    for (const track of config.tracks) {
      const resolvedSrc = resolvePublicAsset(track.src);
      if (!resolvedSrc) continue;
      resolved.push({
        ...track,
        title: track.title.trim() || "Без названия",
        artist: track.artist.trim(),
        resolvedSrc,
        resolvedCover: resolveOptionalImage(track.cover) || defaultCover,
      });
    }
    return resolved;
  }, [config.tracks, defaultCover]);

  const isStandby = playableTracks.length === 0;
  const trackCount = playableTracks.length;
  const hasMultipleTracks = trackCount > 1;

  const [trackIndex, setTrackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolumeState] = useState(initialDefaultVolume);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [hasError, setHasError] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const volumeRef = useRef(initialDefaultVolume);
  const lastAudibleVolumeRef = useRef(initialDefaultVolume > 0 ? initialDefaultVolume : 0.32);
  const isMutedRef = useRef(false);
  const isPlayingRef = useRef(false);
  const hasErrorRef = useRef(false);
  const shouldAutoPlayOnLoadRef = useRef(false);
  const wantsPlaybackRef = useRef(false);

  const safeTrackIndex = trackCount > 0 ? ((trackIndex % trackCount) + trackCount) % trackCount : 0;

  const currentTrack = useMemo<ResolvedMusicTrack>(() => {
    if (!isStandby) {
      return playableTracks[safeTrackIndex];
    }
    return {
      id: "standby",
      title: config.standbyTitle.trim() || "Музыка скоро появится",
      artist: config.standbySubtitle.trim(),
      src: "",
      resolvedSrc: "",
      resolvedCover: defaultCover,
    };
  }, [
    isStandby,
    playableTracks,
    safeTrackIndex,
    config.standbyTitle,
    config.standbySubtitle,
    defaultCover,
  ]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    const nextVolume = clampVolume(config.defaultVolume);
    volumeRef.current = nextVolume;
    if (nextVolume > 0) {
      lastAudibleVolumeRef.current = nextVolume;
    }
    setVolumeState(nextVolume);
    if (audioRef.current) {
      audioRef.current.volume = nextVolume;
    }
  }, [config.defaultVolume]);

  useEffect(() => {
    if (trackCount === 0) {
      setTrackIndex(0);
    } else if (trackIndex >= trackCount) {
      setTrackIndex(0);
    }
  }, [trackCount, trackIndex]);

  const activeSrc = currentTrack.resolvedSrc;

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    hasErrorRef.current = false;
    setHasError(false);

    if (isStandby || !activeSrc || typeof Audio === "undefined") {
      audioRef.current = null;
      shouldAutoPlayOnLoadRef.current = false;
      wantsPlaybackRef.current = false;
      return;
    }

    const el = new Audio(activeSrc);
    el.loop = !hasMultipleTracks;
    el.preload = "none";
    el.volume = volumeRef.current;
    el.muted = isMutedRef.current;
    audioRef.current = el;

    const syncDuration = () => {
      if (Number.isFinite(el.duration) && el.duration >= 0) {
        setDuration(el.duration);
      }
    };

    const handlePlay = () => {
      setIsPlaying(true);
      hasErrorRef.current = false;
      setHasError(false);
    };
    const handlePause = () => {
      setIsPlaying(false);
    };
    const handleTimeUpdate = () => {
      if (Number.isFinite(el.currentTime) && el.currentTime >= 0) {
        // Quantize to whole seconds so the 1-second mm:ss readout & seek bar don't trigger 4x/sec React renders
        const wholeSec = Math.floor(el.currentTime);
        setCurrentTime((prev) => (Math.floor(prev) === wholeSec ? prev : wholeSec));
      }
      syncDuration();
    };
    const handleEnded = () => {
      if (hasMultipleTracks) {
        wantsPlaybackRef.current = true;
        shouldAutoPlayOnLoadRef.current = true;
        setTrackIndex((prev) => (prev + 1) % trackCount);
      } else {
        wantsPlaybackRef.current = false;
        setIsPlaying(false);
      }
    };
    const handleError = () => {
      wantsPlaybackRef.current = false;
      setIsPlaying(false);
      hasErrorRef.current = true;
      setHasError(true);
    };

    el.addEventListener("play", handlePlay);
    el.addEventListener("pause", handlePause);
    el.addEventListener("loadedmetadata", syncDuration);
    el.addEventListener("durationchange", syncDuration);
    el.addEventListener("timeupdate", handleTimeUpdate);
    el.addEventListener("ended", handleEnded);
    el.addEventListener("error", handleError);

    if (shouldAutoPlayOnLoadRef.current) {
      shouldAutoPlayOnLoadRef.current = false;
      try {
        const playPromise = el.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => {
            if (audioRef.current !== el) return;
            wantsPlaybackRef.current = false;
            setIsPlaying(false);
          });
        }
      } catch {
        wantsPlaybackRef.current = false;
        setIsPlaying(false);
      }
    }

    return () => {
      el.removeEventListener("play", handlePlay);
      el.removeEventListener("pause", handlePause);
      el.removeEventListener("loadedmetadata", syncDuration);
      el.removeEventListener("durationchange", syncDuration);
      el.removeEventListener("timeupdate", handleTimeUpdate);
      el.removeEventListener("ended", handleEnded);
      el.removeEventListener("error", handleError);
      el.pause();
      el.removeAttribute("src");
      if (typeof el.load === "function") {
        el.load();
      }
      audioRef.current = null;
    };
  }, [isStandby, activeSrc, safeTrackIndex, hasMultipleTracks, trackCount]);

  const startOnEnter = useCallback(() => {
    const el = audioRef.current;
    if (!el || isStandby || !config.autoplayOnEnter) return;
    isMutedRef.current = false;
    el.muted = false;
    setIsMuted(false);
    wantsPlaybackRef.current = true;
    try {
      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          if (audioRef.current !== el) return;
          wantsPlaybackRef.current = false;
          setIsPlaying(false);
        });
      }
    } catch {
      wantsPlaybackRef.current = false;
      setIsPlaying(false);
    }
  }, [isStandby, config.autoplayOnEnter]);

  const togglePlay = useCallback(() => {
    const el = audioRef.current;
    if (!el || isStandby) return;

    if (el.paused || hasErrorRef.current || !isPlayingRef.current) {
      wantsPlaybackRef.current = true;
      try {
        if (hasErrorRef.current) {
          hasErrorRef.current = false;
          setHasError(false);
          if (typeof el.load === "function") {
            el.load();
          }
        }
        const playPromise = el.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => {
            if (audioRef.current !== el) return;
            wantsPlaybackRef.current = false;
            setIsPlaying(false);
          });
        }
      } catch {
        wantsPlaybackRef.current = false;
        setIsPlaying(false);
      }
      return;
    }

    wantsPlaybackRef.current = false;
    el.pause();
  }, [isStandby]);

  const pause = useCallback(() => {
    wantsPlaybackRef.current = false;
    shouldAutoPlayOnLoadRef.current = false;
    const el = audioRef.current;
    if (el && !el.paused) {
      el.pause();
    }
    setIsPlaying(false);
  }, []);

  const nextTrack = useCallback(() => {
    if (!hasMultipleTracks) return;
    const el = audioRef.current;
    shouldAutoPlayOnLoadRef.current = Boolean(
      wantsPlaybackRef.current || isPlayingRef.current || (el && !el.paused),
    );
    setTrackIndex((prev) => (prev + 1) % trackCount);
  }, [hasMultipleTracks, trackCount]);

  const prevTrack = useCallback(() => {
    if (!hasMultipleTracks) return;
    const el = audioRef.current;
    shouldAutoPlayOnLoadRef.current = Boolean(
      wantsPlaybackRef.current || isPlayingRef.current || (el && !el.paused),
    );
    setTrackIndex((prev) => (prev - 1 + trackCount) % trackCount);
  }, [hasMultipleTracks, trackCount]);

  const seek = useCallback(
    (seconds: number) => {
      const el = audioRef.current;
      if (!el || isStandby || !Number.isFinite(seconds)) return;
      const maxDuration =
        Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
      const clamped = maxDuration > 0 ? Math.min(maxDuration, Math.max(0, seconds)) : Math.max(0, seconds);
      el.currentTime = clamped;
      setCurrentTime(clamped);
    },
    [isStandby, duration],
  );

  const toggleMute = useCallback(() => {
    const el = audioRef.current;
    if (!el || isStandby) return;
    const isEffectivelyMuted = isMutedRef.current || volumeRef.current <= 0;
    const nextMuted = !isEffectivelyMuted;
    if (!nextMuted && volumeRef.current <= 0) {
      const configuredVol = clampVolume(config.defaultVolume);
      const fallbackVol = configuredVol > 0 ? configuredVol : 0.32;
      const restored = lastAudibleVolumeRef.current > 0 ? lastAudibleVolumeRef.current : fallbackVol;
      volumeRef.current = restored;
      el.volume = restored;
      setVolumeState(restored);
    }
    isMutedRef.current = nextMuted;
    el.muted = nextMuted;
    setIsMuted(nextMuted);
  }, [isStandby, config.defaultVolume]);

  const setVolume = useCallback(
    (nextVal: number) => {
      const el = audioRef.current;
      if (!el || isStandby) return;
      const clamped = clampVolume(nextVal);
      volumeRef.current = clamped;
      if (clamped > 0) {
        lastAudibleVolumeRef.current = clamped;
      }
      el.volume = clamped;
      setVolumeState(clamped);

      const nextMuted = clamped === 0;
      if (nextMuted !== isMutedRef.current) {
        isMutedRef.current = nextMuted;
        el.muted = nextMuted;
        setIsMuted(nextMuted);
      }
    },
    [isStandby],
  );

  return useMemo(
    () => ({
      isStandby,
      hasMultipleTracks,
      trackIndex: safeTrackIndex,
      trackCount,
      currentTrack,
      isPlaying,
      isMuted,
      volume,
      currentTime,
      duration,
      hasError,
      startOnEnter,
      togglePlay,
      pause,
      prevTrack,
      nextTrack,
      seek,
      toggleMute,
      setVolume,
    }),
    [
      isStandby,
      hasMultipleTracks,
      safeTrackIndex,
      trackCount,
      currentTrack,
      isPlaying,
      isMuted,
      volume,
      currentTime,
      duration,
      hasError,
      startOnEnter,
      togglePlay,
      pause,
      prevTrack,
      nextTrack,
      seek,
      toggleMute,
      setVolume,
    ],
  );
}
