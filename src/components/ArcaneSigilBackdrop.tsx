import { motion, useSpring, useTransform, type MotionValue } from "framer-motion";
import { useMediaQuery } from "../hooks/useMediaQuery";

interface ArcaneSigilBackdropProps {
  pointerX: MotionValue<number>;
  pointerY: MotionValue<number>;
  enablePointerFx: boolean;
  scrollY: MotionValue<number>;
  scrollOpacity: MotionValue<number>;
  projectsArcOpacity?: MotionValue<number>;
  entered: boolean;
  heroActive?: boolean;
  projectsArcActive?: boolean;
  /** When true (default outside reduced-motion), rotating rings are drawn in MagicAtmosphereCanvas with zero animated SVGs. */
  canvasDriven?: boolean;
}

const SPRING_SIGIL = { stiffness: 90, damping: 24, mass: 0.9 };

const OUTER_TICKS = Array.from({ length: 36 }, (_, i) => i * 10);
const COMPASS_AXES = [0, 45, 90, 135];
const INNER_DOTS = Array.from({ length: 12 }, (_, i) => i * 30);

/**
 * Witch Hat Atelier astrolabe anchor / reduced-motion static SVG fallback.
 * During normal motion, MagicAtmosphereCanvas renders pre-baked rotating ring bitmaps on the
 * shared phase-locked frame clock (saving ~30% real Intel UHD GPU vs 60Hz spinning DOM SVGs).
 */
export function ArcaneSigilBackdrop({
  pointerX,
  pointerY,
  enablePointerFx,
  scrollY,
  scrollOpacity,
  projectsArcOpacity,
  canvasDriven,
}: ArcaneSigilBackdropProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const useCanvas = canvasDriven ?? !prefersReducedMotion;

  const rawX = useTransform(pointerX, [-1, 1], [-10, 10]);
  const rawY = useTransform(pointerY, [-1, 1], [-8, 8]);
  const parallaxX = useSpring(rawX, SPRING_SIGIL);
  const parallaxY = useSpring(rawY, SPRING_SIGIL);

  if (useCanvas) {
    return (
      <div
        aria-hidden="true"
        data-testid="arcane-sigil-backdrop"
        data-sigil-renderer="canvas"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div
          data-testid="mobile-projects-sigil-arc"
          className="pointer-events-none absolute inset-0 xl:hidden"
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      data-testid="arcane-sigil-backdrop"
      data-sigil-renderer="svg-static"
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
          style={enablePointerFx ? { x: parallaxX, y: parallaxY } : undefined}
          className="absolute top-[24%] left-1/2 -translate-x-1/2 -translate-y-1/2 sm:top-[28%] md:top-[46%] md:left-[36%] lg:left-[34%] xl:left-[33%]"
        >
          <div className="relative h-[340px] w-[340px] opacity-100 min-[400px]:h-[380px] min-[400px]:w-[380px] sm:h-[420px] sm:w-[420px] md:h-[580px] md:w-[580px] md:opacity-[0.82] lg:h-[700px] lg:w-[700px] xl:h-[780px] xl:w-[780px]">
            <svg viewBox="0 0 640 640" fill="none" className="absolute inset-0 h-full w-full">
              <circle cx="320" cy="320" r="298" stroke="rgba(192,132,252,0.14)" strokeWidth="0.95" />
              <circle
                cx="320"
                cy="320"
                r="282"
                stroke="rgba(192,132,252,0.105)"
                strokeWidth="0.8"
                strokeDasharray="6 10"
              />
              <circle cx="320" cy="320" r="256" stroke="rgba(251,191,36,0.105)" strokeWidth="0.75" />
              {OUTER_TICKS.map((deg) => {
                const isMajor = deg % 30 === 0;
                return (
                  <line
                    key={deg}
                    x1="320"
                    y1={isMajor ? "22" : "28"}
                    x2="320"
                    y2={isMajor ? "44" : "38"}
                    stroke={isMajor ? "rgba(251,191,36,0.155)" : "rgba(192,132,252,0.115)"}
                    strokeWidth={isMajor ? "1.05" : "0.75"}
                    transform={`rotate(${deg} 320 320)`}
                  />
                );
              })}
            </svg>

            <svg viewBox="0 0 640 640" fill="none" className="absolute inset-0 h-full w-full">
              <circle cx="320" cy="320" r="218" stroke="rgba(139,92,246,0.155)" strokeWidth="0.9" />
              <circle
                cx="320"
                cy="320"
                r="164"
                stroke="rgba(192,132,252,0.105)"
                strokeWidth="0.8"
                strokeDasharray="2 7"
              />
              <polygon
                points="320,104 507,428 133,428"
                stroke="rgba(192,132,252,0.085)"
                strokeWidth="0.8"
              />
              <polygon
                points="320,536 133,212 507,212"
                stroke="rgba(251,191,36,0.072)"
                strokeWidth="0.75"
              />
              {COMPASS_AXES.map((deg) => (
                <line
                  key={deg}
                  x1="320"
                  y1="68"
                  x2="320"
                  y2="572"
                  stroke="rgba(192,132,252,0.072)"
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
                  fill={deg % 90 === 0 ? "rgba(251,191,36,0.24)" : "rgba(192,132,252,0.21)"}
                  transform={`rotate(${deg} 320 320)`}
                />
              ))}
              <circle cx="320" cy="320" r="88" stroke="rgba(192,132,252,0.1)" strokeWidth="0.8" />
            </svg>
          </div>
        </motion.div>

        <svg
          viewBox="0 0 420 420"
          fill="none"
          className="absolute -right-28 bottom-[-12%] hidden h-[520px] w-[520px] opacity-85 xl:block"
        >
          <circle cx="210" cy="210" r="196" stroke="rgba(192,132,252,0.08)" strokeWidth="0.85" />
          <circle
            cx="210"
            cy="210"
            r="168"
            stroke="rgba(251,191,36,0.07)"
            strokeWidth="0.7"
            strokeDasharray="4 12"
          />
          <circle cx="210" cy="210" r="126" stroke="rgba(139,92,246,0.07)" strokeWidth="0.75" />
          <line x1="14" y1="210" x2="406" y2="210" stroke="rgba(192,132,252,0.05)" strokeWidth="0.7" />
          <line x1="210" y1="14" x2="210" y2="406" stroke="rgba(192,132,252,0.05)" strokeWidth="0.7" />
        </svg>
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
        <svg
          viewBox="0 0 420 420"
          fill="none"
          className="absolute -right-24 -bottom-28 h-[320px] w-[320px] sm:-right-28 sm:-bottom-32 sm:h-[420px] sm:w-[420px]"
        >
          <circle cx="210" cy="210" r="196" stroke="rgba(192,132,252,0.13)" strokeWidth="0.9" />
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
        </svg>
      </motion.div>
    </div>
  );
}
