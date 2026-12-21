import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolvePublicAsset, type AudioTrackConfig } from "../config/profile";

export interface AmbientAudioState {
  hasAudio: boolean;
  isPlaying: boolean;
  isMuted: boolean;
  title: string;
  startOnEnter: () => void;
  toggleAudio: () => void;
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0.32;
  return Math.min(1, Math.max(0, value));
}

/**
 * Optional ambient audio controller.
 * Stays completely inert (and hides UI controls) when profile.audio.src is empty.
 */
export function useAmbientAudio(config: AudioTrackConfig): AmbientAudioState {
  const resolvedSrc = resolvePublicAsset(config.src);
  const hasAudio = resolvedSrc.length > 0;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const volumeRef = useRef<number>(clampVolume(config.defaultVolume));
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  useEffect(() => {
    const nextVolume = clampVolume(config.defaultVolume);
    volumeRef.current = nextVolume;
    if (audioRef.current) {
      audioRef.current.volume = nextVolume;
    }
  }, [config.defaultVolume]);

  useEffect(() => {
    if (!hasAudio || typeof Audio === "undefined") {
      audioRef.current = null;
      setIsPlaying(false);
      setIsMuted(false);
      return;
    }

    const el = new Audio(resolvedSrc);
    el.loop = true;
    el.preload = "none";
    el.volume = volumeRef.current;
    audioRef.current = el;

    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);
    const handleError = () => setIsPlaying(false);

    el.addEventListener("play", handlePlay);
    el.addEventListener("pause", handlePause);
    el.addEventListener("error", handleError);

    return () => {
      el.removeEventListener("play", handlePlay);
      el.removeEventListener("pause", handlePause);
      el.removeEventListener("error", handleError);
      el.pause();
      el.removeAttribute("src");
      if (typeof el.load === "function") {
        el.load();
      }
      audioRef.current = null;
    };
  }, [hasAudio, resolvedSrc]);

  const startOnEnter = useCallback(() => {
    const el = audioRef.current;
    if (!el || !hasAudio) return;
    el.muted = false;
    setIsMuted(false);
    try {
      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          setIsPlaying(false);
        });
      }
    } catch {
      setIsPlaying(false);
    }
  }, [hasAudio]);

  const toggleAudio = useCallback(() => {
    const el = audioRef.current;
    if (!el || !hasAudio) return;

    if (el.paused) {
      el.muted = false;
      setIsMuted(false);
      try {
        const playPromise = el.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => setIsPlaying(false));
        }
      } catch {
        setIsPlaying(false);
      }
      return;
    }

    const nextMuted = !el.muted;
    el.muted = nextMuted;
    setIsMuted(nextMuted);
  }, [hasAudio]);

  const title = config.title.trim();

  return useMemo(
    () => ({ hasAudio, isPlaying, isMuted, title, startOnEnter, toggleAudio }),
    [hasAudio, isPlaying, isMuted, title, startOnEnter, toggleAudio],
  );
}
