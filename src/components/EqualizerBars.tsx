import { useEffect, useRef } from "react";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { isNearViewportOnMount } from "../lib/rigEngine";
import { subscribeFrameClock } from "../lib/frameClock";

export interface EqualizerBarsProps {
  testId: string;
  compact?: boolean;
}

const BAR_SPECS = [
  { freq: 8.5, phase: 0.0, min: 0.28, max: 0.96 },
  { freq: 10.3, phase: 1.4, min: 0.3, max: 0.98 },
  { freq: 7.7, phase: 2.7, min: 0.26, max: 0.92 },
] as const;

/**
 * Tiny 3-bar equalizer driven by the shared phase-locked frame clock (zero CSS 60Hz keyframes),
 * pausing automatically via IntersectionObserver when scrolled off-screen (e.g. Hero player while in #projects).
 */
export function EqualizerBars({ testId, compact = false }: EqualizerBarsProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const bar0Ref = useRef<HTMLSpanElement | null>(null);
  const bar1Ref = useRef<HTMLSpanElement | null>(null);
  const bar2Ref = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    const bars = [bar0Ref.current, bar1Ref.current, bar2Ref.current];
    if (prefersReducedMotion) {
      for (const bar of bars) {
        if (bar) bar.style.transform = "scaleY(0.6)";
      }
      return;
    }

    let isVisible = root ? isNearViewportOnMount(root) : true;
    let simTime = 0;
    let tickMod = 0;
    let unsubscribeClock: (() => void) | null = null;

    const startClock = () => {
      if (unsubscribeClock || !isVisible) return;
      unsubscribeClock = subscribeFrameClock({
        onTick: (_now, dt, isHighRate) => {
          if (!isVisible) return;
          simTime += dt;
          // In calm idle update equalizer every 5th shared tick (~6Hz) so the 16x14px badge
          // pulses musically while minimizing root-pass damage-rect expansion across BioCard.
          if (!isHighRate && tickMod++ % 5 !== 0) {
            return;
          }
          for (let i = 0; i < BAR_SPECS.length; i++) {
            const el = bars[i];
            if (!el) continue;
            const spec = BAR_SPECS[i];
            const wave = 0.5 + 0.5 * Math.sin(simTime * spec.freq + spec.phase);
            const sy = spec.min + wave * (spec.max - spec.min);
            el.style.transform = `scaleY(${sy.toFixed(3)})`;
          }
        },
      });
    };

    const stopClock = () => {
      if (unsubscribeClock) {
        unsubscribeClock();
        unsubscribeClock = null;
      }
    };

    let io: IntersectionObserver | null = null;
    if (root && typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          const latest = entries[entries.length - 1];
          isVisible = latest ? latest.isIntersecting : true;
          if (isVisible) startClock();
          else stopClock();
        },
        { threshold: 0.01 },
      );
      io.observe(root);
    }

    startClock();

    return () => {
      io?.disconnect();
      stopClock();
    };
  }, [prefersReducedMotion]);

  return (
    <span
      ref={rootRef}
      aria-hidden="true"
      data-testid={testId}
      style={{ willChange: "transform", contain: "strict" }}
      className={`pointer-events-none absolute flex items-end gap-[2px] rounded bg-[#07040F]/78 px-1 py-[2px] ${
        compact ? "right-0.5 bottom-0.5 h-3 w-4" : "right-1 bottom-1 h-3.5 w-4"
      }`}
    >
      <span ref={bar0Ref} className="eq-bar" />
      <span ref={bar1Ref} className="eq-bar" />
      <span ref={bar2Ref} className="eq-bar" />
    </span>
  );
}
