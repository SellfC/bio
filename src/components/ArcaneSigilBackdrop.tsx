import { motion, useSpring, useTransform, type MotionValue } from "framer-motion";
import { useMediaQuery } from "../hooks/useMediaQuery";

interface ArcaneSigilBackdropProps {
  pointerX: MotionValue<number>;
  pointerY: MotionValue<number>;
  enablePointerFx: boolean;
  scrollY: MotionValue<number>;
  scrollOpacity: MotionValue<number>;
  entered: boolean;
}

const SPRING_SIGIL = { stiffness: 90, damping: 24, mass: 0.9 };

const OUTER_TICKS = Array.from({ length: 36 }, (_, i) => i * 10);
const COMPASS_AXES = [0, 45, 90, 135];
const INNER_DOTS = Array.from({ length: 12 }, (_, i) => i * 30);

/**
 * Ultra-restrained Witch Hat Atelier astrolabe / magic circle backdrop.
 * Counter-rotating CSS compositor rings + subtle cursor/scroll parallax (never scales WebGL ancestors).
 */
export function ArcaneSigilBackdrop({
  pointerX,
  pointerY,
  enablePointerFx,
  scrollY,
  scrollOpacity,
  entered,
}: ArcaneSigilBackdropProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  const rawX = useTransform(pointerX, [-1, 1], [-10, 10]);
  const rawY = useTransform(pointerY, [-1, 1], [-8, 8]);
  const parallaxX = useSpring(rawX, SPRING_SIGIL);
  const parallaxY = useSpring(rawY, SPRING_SIGIL);

  return (
    <motion.div
      aria-hidden="true"
      data-testid="arcane-sigil-backdrop"
      style={
        prefersReducedMotion
          ? { y: 0, opacity: 0.85 }
          : { y: scrollY, opacity: scrollOpacity }
      }
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {/* Primary astrolabe centered softly behind Olruggio and left-center Hero */}
      <motion.div
        style={enablePointerFx ? { x: parallaxX, y: parallaxY } : undefined}
        className="absolute top-[46%] left-[50%] -translate-x-1/2 -translate-y-1/2 md:left-[36%] lg:left-[34%] xl:left-[33%]"
      >
        <div className="relative h-[460px] w-[460px] sm:h-[580px] sm:w-[580px] lg:h-[700px] lg:w-[700px] xl:h-[780px] xl:w-[780px]">
          {/* Outer concentric hairlines rotating slowly clockwise on its own compositor layer */}
          <svg
            viewBox="0 0 640 640"
            fill="none"
            className="sigil-spin-cw absolute inset-0 h-full w-full"
            style={entered ? undefined : { animationPlayState: "paused" }}
          >
            <circle cx="320" cy="320" r="298" stroke="rgba(192,132,252,0.11)" strokeWidth="0.9" />
            <circle
              cx="320"
              cy="320"
              r="282"
              stroke="rgba(192,132,252,0.08)"
              strokeWidth="0.75"
              strokeDasharray="6 10"
            />
            <circle cx="320" cy="320" r="256" stroke="rgba(251,191,36,0.08)" strokeWidth="0.7" />
            {OUTER_TICKS.map((deg) => {
              const isMajor = deg % 30 === 0;
              return (
                <line
                  key={deg}
                  x1="320"
                  y1={isMajor ? "22" : "28"}
                  x2="320"
                  y2={isMajor ? "44" : "38"}
                  stroke={isMajor ? "rgba(251,191,36,0.12)" : "rgba(192,132,252,0.09)"}
                  strokeWidth={isMajor ? "1" : "0.7"}
                  transform={`rotate(${deg} 320 320)`}
                />
              );
            })}
          </svg>

          {/* Inner counter-rotating compass axes & glyph geometry on its own compositor layer */}
          <svg
            viewBox="0 0 640 640"
            fill="none"
            className="sigil-spin-ccw absolute inset-0 h-full w-full"
            style={entered ? undefined : { animationPlayState: "paused" }}
          >
            <circle cx="320" cy="320" r="218" stroke="rgba(139,92,246,0.12)" strokeWidth="0.85" />
            <circle
              cx="320"
              cy="320"
              r="164"
              stroke="rgba(192,132,252,0.08)"
              strokeWidth="0.75"
              strokeDasharray="2 7"
            />
            <polygon
              points="320,104 507,428 133,428"
              stroke="rgba(192,132,252,0.065)"
              strokeWidth="0.75"
            />
            <polygon
              points="320,536 133,212 507,212"
              stroke="rgba(251,191,36,0.055)"
              strokeWidth="0.7"
            />
            {COMPASS_AXES.map((deg) => (
              <line
                key={deg}
                x1="320"
                y1="68"
                x2="320"
                y2="572"
                stroke="rgba(192,132,252,0.055)"
                strokeWidth="0.7"
                transform={`rotate(${deg} 320 320)`}
              />
            ))}
            {INNER_DOTS.map((deg) => (
              <circle
                key={deg}
                cx="320"
                cy="102"
                r={deg % 90 === 0 ? 2.6 : 1.5}
                fill={deg % 90 === 0 ? "rgba(251,191,36,0.18)" : "rgba(192,132,252,0.16)"}
                transform={`rotate(${deg} 320 320)`}
              />
            ))}
            <circle cx="320" cy="320" r="88" stroke="rgba(192,132,252,0.075)" strokeWidth="0.75" />
          </svg>
        </div>
      </motion.div>

      {/* Secondary peripheral arc framing wide desktop screens (1280px–1920px+) */}
      <svg
        viewBox="0 0 420 420"
        fill="none"
        className="sigil-spin-cw absolute -right-28 bottom-[-12%] hidden h-[520px] w-[520px] opacity-85 xl:block"
        style={entered ? undefined : { animationPlayState: "paused" }}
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
  );
}
