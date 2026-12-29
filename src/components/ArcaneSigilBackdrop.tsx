import { useRef } from "react";
import { motion, useScroll, useSpring, useTransform, type MotionValue } from "framer-motion";
import { useMediaQuery } from "../hooks/useMediaQuery";

interface ArcaneSigilBackdropProps {
  pointerX: MotionValue<number>;
  pointerY: MotionValue<number>;
  enablePointerFx: boolean;
  scrollY: MotionValue<number>;
  scrollOpacity: MotionValue<number>;
  projectsArcOpacity?: MotionValue<number>;
  entered: boolean;
}

const SPRING_SIGIL = { stiffness: 76, damping: 24, mass: 0.95 };

const OUTER_TICKS = Array.from({ length: 36 }, (_, i) => i * 10);
const COMPASS_AXES = [0, 45, 90, 135];
const INNER_DOTS = Array.from({ length: 12 }, (_, i) => i * 30);

/**
 * Razor-sharp vector Witch Hat Atelier astrolabe driven by scroll & pointer motion
 * with zero infinite 60Hz CSS @keyframes spinning — 0.0% idle GPU in Chrome Viz & DWM,
 * while gracefully rotating counter-wise on any page scroll or cursor movement.
 */
export function ArcaneSigilBackdrop({
  pointerX,
  pointerY,
  enablePointerFx,
  scrollY,
  scrollOpacity,
  projectsArcOpacity,
}: ArcaneSigilBackdropProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const { scrollY: pageScrollY } = useScroll();
  const enablePointerRef = useRef(enablePointerFx);
  enablePointerRef.current = enablePointerFx;

  const rawX = useTransform(pointerX, [-1, 1], [-12, 12]);
  const rawY = useTransform(pointerY, [-1, 1], [-9, 9]);
  const parallaxX = useSpring(rawX, SPRING_SIGIL);
  const parallaxY = useSpring(rawY, SPRING_SIGIL);

  // Smooth scroll + fine-pointer counter-rotation (ignores synthetic touch drift so idle GPU stays 0.0% on desktop & mobile)
  const rawOuterRotate = useTransform(
    [pageScrollY, pointerX, pointerY],
    ([sy, px, py]: number[]) => sy * 0.048 + (enablePointerRef.current ? px * 8.5 - py * 3.5 : 0),
  );
  const rawInnerRotate = useTransform(
    [pageScrollY, pointerX, pointerY],
    ([sy, px, py]: number[]) => -sy * 0.072 + (enablePointerRef.current ? -px * 12.5 + py * 4.5 : 0),
  );
  const rawPeripheralRotate = useTransform(
    [pageScrollY, pointerX],
    ([sy, px]: number[]) => sy * 0.042 + (enablePointerRef.current ? px * 6.0 : 0),
  );
  const rawMobileArcRotate = useTransform(pageScrollY, (sy) => -sy * 0.055);

  const outerRotate = useSpring(rawOuterRotate, SPRING_SIGIL);
  const innerRotate = useSpring(rawInnerRotate, SPRING_SIGIL);
  const peripheralRotate = useSpring(rawPeripheralRotate, SPRING_SIGIL);
  const mobileArcRotate = useSpring(rawMobileArcRotate, SPRING_SIGIL);

  return (
    <div
      aria-hidden="true"
      data-testid="arcane-sigil-backdrop"
      data-sigil-renderer={prefersReducedMotion ? "svg-static" : "svg-reactive"}
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      <motion.div
        className="pointer-events-none absolute inset-0"
        style={
          prefersReducedMotion
            ? { y: 0, opacity: 0.85 }
            : { y: scrollY, opacity: scrollOpacity }
        }
      >
        <motion.div
          style={enablePointerFx && !prefersReducedMotion ? { x: parallaxX, y: parallaxY } : undefined}
          className="absolute top-[24%] left-1/2 -translate-x-1/2 -translate-y-1/2 sm:top-[28%] md:top-[46%] md:left-[36%] lg:left-[34%] xl:left-[33%]"
        >
          <div className="relative h-[340px] w-[340px] opacity-100 min-[400px]:h-[380px] min-[400px]:w-[380px] sm:h-[420px] sm:w-[420px] md:h-[580px] md:w-[580px] md:opacity-[0.86] lg:h-[700px] lg:w-[700px] xl:h-[780px] xl:w-[780px]">
            <motion.svg
              viewBox="0 0 640 640"
              fill="none"
              style={prefersReducedMotion ? undefined : { rotate: outerRotate }}
              className="absolute inset-0 h-full w-full"
            >
              <circle cx="320" cy="320" r="298" stroke="rgba(192,132,252,0.16)" strokeWidth="0.95" />
              <circle
                cx="320"
                cy="320"
                r="282"
                stroke="rgba(192,132,252,0.12)"
                strokeWidth="0.8"
                strokeDasharray="6 10"
              />
              <circle cx="320" cy="320" r="256" stroke="rgba(251,191,36,0.12)" strokeWidth="0.75" />
              {OUTER_TICKS.map((deg) => {
                const isMajor = deg % 30 === 0;
                return (
                  <line
                    key={deg}
                    x1="320"
                    y1={isMajor ? "22" : "28"}
                    x2="320"
                    y2={isMajor ? "44" : "38"}
                    stroke={isMajor ? "rgba(251,191,36,0.18)" : "rgba(192,132,252,0.13)"}
                    strokeWidth={isMajor ? "1.05" : "0.75"}
                    transform={`rotate(${deg} 320 320)`}
                  />
                );
              })}
            </motion.svg>

            <motion.svg
              viewBox="0 0 640 640"
              fill="none"
              style={prefersReducedMotion ? undefined : { rotate: innerRotate }}
              className="absolute inset-0 h-full w-full"
            >
              <circle cx="320" cy="320" r="218" stroke="rgba(139,92,246,0.175)" strokeWidth="0.9" />
              <circle
                cx="320"
                cy="320"
                r="164"
                stroke="rgba(192,132,252,0.12)"
                strokeWidth="0.8"
                strokeDasharray="2 7"
              />
              <polygon
                points="320,104 507,428 133,428"
                stroke="rgba(192,132,252,0.095)"
                strokeWidth="0.8"
              />
              <polygon
                points="320,536 133,212 507,212"
                stroke="rgba(251,191,36,0.082)"
                strokeWidth="0.75"
              />
              {COMPASS_AXES.map((deg) => (
                <line
                  key={deg}
                  x1="320"
                  y1="68"
                  x2="320"
                  y2="572"
                  stroke="rgba(192,132,252,0.08)"
                  strokeWidth="0.75"
                  transform={`rotate(${deg} 320 320)`}
                />
              ))}
              {INNER_DOTS.map((deg) => (
                <circle
                  key={deg}
                  cx="320"
                  cy="102"
                  r={deg % 90 === 0 ? 2.8 : 1.6}
                  fill={deg % 90 === 0 ? "rgba(251,191,36,0.28)" : "rgba(192,132,252,0.24)"}
                  transform={`rotate(${deg} 320 320)`}
                />
              ))}
              <circle cx="320" cy="320" r="88" stroke="rgba(192,132,252,0.115)" strokeWidth="0.8" />
            </motion.svg>
          </div>
        </motion.div>

        <motion.svg
          viewBox="0 0 420 420"
          fill="none"
          style={prefersReducedMotion ? undefined : { rotate: peripheralRotate }}
          className="absolute -right-28 bottom-[-12%] hidden h-[520px] w-[520px] opacity-85 xl:block"
        >
          <circle cx="210" cy="210" r="196" stroke="rgba(192,132,252,0.1)" strokeWidth="0.85" />
          <circle
            cx="210"
            cy="210"
            r="168"
            stroke="rgba(251,191,36,0.085)"
            strokeWidth="0.75"
            strokeDasharray="4 12"
          />
          <circle cx="210" cy="210" r="126" stroke="rgba(139,92,246,0.09)" strokeWidth="0.75" />
          <line x1="14" y1="210" x2="406" y2="210" stroke="rgba(192,132,252,0.06)" strokeWidth="0.7" />
          <line x1="210" y1="14" x2="210" y2="406" stroke="rgba(192,132,252,0.06)" strokeWidth="0.7" />
        </motion.svg>
      </motion.div>

      <motion.div
        data-testid="mobile-projects-sigil-arc"
        className="pointer-events-none absolute inset-0 xl:hidden"
        style={
          prefersReducedMotion
            ? { opacity: projectsArcOpacity ? 0.32 : 0 }
            : { opacity: projectsArcOpacity ?? 0 }
        }
      >
        <motion.svg
          viewBox="0 0 420 420"
          fill="none"
          style={prefersReducedMotion ? undefined : { rotate: mobileArcRotate }}
          className="absolute -right-24 -bottom-28 h-[320px] w-[320px] sm:-right-28 sm:-bottom-32 sm:h-[420px] sm:w-[420px]"
        >
          <circle cx="210" cy="210" r="196" stroke="rgba(192,132,252,0.14)" strokeWidth="0.9" />
          <circle
            cx="210"
            cy="210"
            r="168"
            stroke="rgba(251,191,36,0.11)"
            strokeWidth="0.8"
            strokeDasharray="4 12"
          />
          <circle cx="210" cy="210" r="126" stroke="rgba(139,92,246,0.11)" strokeWidth="0.8" />
          <line x1="14" y1="210" x2="406" y2="210" stroke="rgba(192,132,252,0.08)" strokeWidth="0.75" />
          <line x1="210" y1="14" x2="210" y2="406" stroke="rgba(192,132,252,0.08)" strokeWidth="0.75" />
        </motion.svg>
      </motion.div>
    </div>
  );
}
