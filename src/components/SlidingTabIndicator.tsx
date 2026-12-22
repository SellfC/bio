import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion, useMotionValue, useSpring } from "framer-motion";

interface SlidingTabIndicatorProps {
  containerRef: React.RefObject<HTMLElement | null>;
  activeKey: string;
  layoutKey?: string;
  prefersReducedMotion: boolean;
  className?: string;
}

const INDICATOR_SPRING = { stiffness: 380, damping: 32, mass: 0.6 };

/**
 * Deterministic GPU-driven sliding indicator replacing unstable `layoutId` inside
 * fixed/transformed containers (`G15`). Preserves crisp border-radius and 1px border
 * during rapid interrupts, tab resizes, and font swaps.
 */
export function SlidingTabIndicator({
  containerRef,
  activeKey,
  layoutKey,
  prefersReducedMotion,
  className = "",
}: SlidingTabIndicatorProps) {
  const hasMeasuredRef = useRef(false);
  const [measured, setMeasured] = useState(false);

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const rawW = useMotionValue(0);
  const rawH = useMotionValue(0);

  const x = useSpring(rawX, INDICATOR_SPRING);
  const y = useSpring(rawY, INDICATOR_SPRING);
  const width = useSpring(rawW, INDICATOR_SPRING);
  const height = useSpring(rawH, INDICATOR_SPRING);

  const measureAndSync = useRef<(forceJump: boolean) => void>(() => {});
  measureAndSync.current = (forceJump: boolean) => {
    const container = containerRef.current;
    if (!container) return;

    const buttons = container.querySelectorAll<HTMLElement>("[data-tab-key]");
    let activeEl: HTMLElement | null = null;
    for (let i = 0; i < buttons.length; i++) {
      if (buttons[i].dataset.tabKey === activeKey) {
        activeEl = buttons[i];
        break;
      }
    }

    if (!activeEl) {
      hasMeasuredRef.current = false;
      container.dataset.indicatorReady = "false";
      setMeasured(false);
      return;
    }

    const nextX = activeEl.offsetLeft;
    const nextY = activeEl.offsetTop;
    const nextW = activeEl.offsetWidth;
    const nextH = activeEl.offsetHeight;

    if (nextW <= 0 || nextH <= 0) {
      container.dataset.indicatorReady = "false";
      setMeasured(false);
      return;
    }

    const shouldJump = forceJump || prefersReducedMotion || !hasMeasuredRef.current;
    rawX.set(nextX);
    rawY.set(nextY);
    rawW.set(nextW);
    rawH.set(nextH);

    if (shouldJump) {
      x.jump(nextX);
      y.jump(nextY);
      width.jump(nextW);
      height.jump(nextH);
    }

    hasMeasuredRef.current = true;
    if (container.dataset.indicatorReady !== "true") {
      container.dataset.indicatorReady = "true";
    }
    setMeasured((prev) => (prev ? prev : true));
  };

  useLayoutEffect(() => {
    measureAndSync.current(false);
  }, [activeKey, prefersReducedMotion]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let roRafId = 0;
    const scheduleMeasure = () => {
      if (roRafId !== 0) return;
      roRafId = window.requestAnimationFrame(() => {
        roRafId = 0;
        measureAndSync.current(true);
      });
    };

    window.addEventListener("resize", scheduleMeasure);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(scheduleMeasure);
      ro.observe(container);
      const buttons = container.querySelectorAll<HTMLElement>("[data-tab-key]");
      for (let i = 0; i < buttons.length; i++) {
        ro.observe(buttons[i]);
      }
    }

    let cancelled = false;
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) scheduleMeasure();
      });
    }

    return () => {
      cancelled = true;
      if (roRafId !== 0) {
        window.cancelAnimationFrame(roRafId);
        roRafId = 0;
      }
      window.removeEventListener("resize", scheduleMeasure);
      ro?.disconnect();
    };
  }, [containerRef, layoutKey]);

  return (
    <motion.span
      aria-hidden="true"
      data-indicator-measured={measured ? "true" : "false"}
      style={{
        x,
        y,
        width,
        height,
        opacity: measured ? 1 : 0,
      }}
      className={`pointer-events-none absolute top-0 left-0 z-0 ${className}`}
    />
  );
}
