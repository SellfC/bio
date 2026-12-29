import { useEffect, useRef } from "react";
import { useMediaQuery } from "../hooks/useMediaQuery";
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
 * so Chrome Viz & Windows DWM stay asleep 2 of every 3 VSyncs while music plays.
 */
export function EqualizerBars({ testId, compact = false }: EqualizerBarsProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const bar0Ref = useRef<HTMLSpanElement | null>(null);
  const bar1Ref = useRef<HTMLSpanElement | null>(null);
  const bar2Ref = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const bars = [bar0Ref.current, bar1Ref.current, bar2Ref.current];
    if (prefersReducedMotion) {
      for (const bar of bars) {
        if (bar) bar.style.transform = "scaleY(0.6)";
      }
      return;
    }

    let simTime = 0;
    let tickMod = 0;
    return subscribeFrameClock({
      onTick: (_now, dt, isHighRate) => {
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
  }, [prefersReducedMotion]);

  return (
    <span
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
