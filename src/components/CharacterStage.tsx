import { useCallback, useEffect, useRef, useState } from "react";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
} from "framer-motion";
import { useMediaQuery } from "../hooks/useMediaQuery";

interface CharacterStageProps {
  entered: boolean;
  imageSrc: string;
  alt: string;
  isEngaged: boolean;
  nudgeCount: number;
  pointerX: MotionValue<number>;
  pointerY: MotionValue<number>;
  enableParallax: boolean;
  onInteract: () => void;
}

const SPRING_PARALLAX = { stiffness: 120, damping: 22, mass: 0.65 };
const SPRING_ENGAGE = { stiffness: 260, damping: 24, mass: 0.7 };

export function CharacterStage({
  entered,
  imageSrc,
  alt,
  isEngaged,
  nudgeCount,
  pointerX,
  pointerY,
  enableParallax,
  onInteract,
}: CharacterStageProps) {
  const prefersReducedMotion = useReducedMotion();
  const isDesktopLayout = useMediaQuery("(min-width: 768px)");
  const isHoveredRef = useRef(false);
  const isFocusedRef = useRef(false);
  const [isLocalEngaged, setIsLocalEngaged] = useState(false);

  const syncLocalEngage = useCallback(() => {
    setIsLocalEngaged(isHoveredRef.current || isFocusedRef.current);
  }, []);

  const engaged = isEngaged || isLocalEngaged;

  // Desktop fine-pointer spring parallax (0 React re-renders on pointermove).
  // Rightward travel is slightly restrained (+8px) so the character's leaning face
  // stays cleanly clear of BioCard's left edge even when hovering the card.
  const rawX = useTransform(pointerX, [-1, 1], [-12, 8]);
  const rawY = useTransform(pointerY, [-1, 1], [-7, 7]);
  const rawRotate = useTransform(pointerX, [-1, 1], [-1.5, 1.5]);

  const parallaxX = useSpring(rawX, SPRING_PARALLAX);
  const parallaxY = useSpring(rawY, SPRING_PARALLAX);
  const parallaxRotate = useSpring(rawRotate, SPRING_PARALLAX);

  // Interruptible spring impulse when user taps character or switches mood
  const nudgeY = useMotionValue(0);
  const nudgeRotate = useMotionValue(0);
  const rimPulse = useMotionValue(0);

  useEffect(() => {
    if (nudgeCount <= 0 || prefersReducedMotion) return;

    const tiltDir = nudgeCount % 2 === 0 ? -1.8 : 2.2;
    // Two-keyframe physical spring impulse with initial velocity (Motion v12 requires <=2 keyframes for springs)
    nudgeY.set(nudgeY.get() - 2);
    const stopY = animate(nudgeY, 0, {
      type: "spring",
      stiffness: 240,
      damping: 14,
      mass: 0.75,
      velocity: -210,
    });
    nudgeRotate.set(nudgeRotate.get() + tiltDir * 0.55);
    const stopRotate = animate(nudgeRotate, 0, {
      type: "spring",
      stiffness: 220,
      damping: 14,
      mass: 0.75,
      velocity: tiltDir * 14,
    });
    const stopRim = animate(rimPulse, [0, 0.45, 0], {
      duration: 0.52,
      ease: [0.23, 1, 0.32, 1],
    });

    return () => {
      stopY.stop();
      stopRotate.stop();
      stopRim.stop();
    };
  }, [nudgeCount, prefersReducedMotion, nudgeY, nudgeRotate, rimPulse]);

  const entranceInitial = prefersReducedMotion
    ? { opacity: 0 }
    : isDesktopLayout
      ? {
          opacity: 0,
          x: 56,
          y: 10,
          scale: 0.94,
        }
      : {
          opacity: 0,
          x: 0,
          y: 36,
          scale: 0.94,
        };

  const entranceAnimate = !entered
    ? entranceInitial
    : prefersReducedMotion
      ? { opacity: 1 }
      : {
          opacity: 1,
          x: 0,
          y: 0,
          scale: 1,
        };

  const revealInitial = prefersReducedMotion
    ? undefined
    : {
        clipPath: isDesktopLayout
          ? "inset(-16% -16% 18% -16%)"
          : "inset(-16% -16% 24% -16%)",
      };

  const revealAnimate = prefersReducedMotion
    ? undefined
    : !entered
      ? revealInitial
      : {
          clipPath: "inset(-16% -16% -16% -16%)",
          transitionEnd: { clipPath: "none" },
        };

  return (
    <motion.div
      className="relative z-10 -mb-6 flex w-[148px] shrink-0 select-none justify-center sm:w-[178px] md:z-10 md:mr-1 md:mb-0 md:w-[266px] md:self-end lg:mr-2 lg:w-[298px]"
      initial={entranceInitial}
      animate={entranceAnimate}
      transition={
        prefersReducedMotion
          ? { duration: 0.22, ease: "easeOut" }
          : {
              type: "spring",
              stiffness: 145,
              damping: 20,
              mass: 0.9,
              delay: 0.11,
            }
      }
    >
      {/* Engagement lift layer (delay: 0, instant response to card/character hover & focus) */}
      <motion.div
        className="relative w-full"
        animate={
          prefersReducedMotion
            ? undefined
            : {
                y: engaged ? -4 : 0,
                scale: engaged ? 1.02 : 1,
              }
        }
        transition={SPRING_ENGAGE}
      >
        {/* Parallax layer (desktop fine pointer only) */}
        <motion.div
          className="relative w-full"
          style={
            enableParallax
              ? { x: parallaxX, y: parallaxY, rotate: parallaxRotate }
              : undefined
          }
        >
          {/* Base amethyst rim backlight behind silhouette (compositor-only opacity & scale) */}
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-6 -inset-y-4 -z-10 rounded-full blur-2xl"
            animate={{
              opacity: engaged ? 0.96 : 0.6,
              scale: engaged && !prefersReducedMotion ? 1.05 : 1,
            }}
            transition={{ duration: 0.28, ease: "easeOut" }}
            style={{
              background:
                "radial-gradient(ellipse 62% 66% at 54% 46%, rgba(139, 92, 246, 0.36) 0%, rgba(192, 132, 252, 0.15) 46%, transparent 74%)",
            }}
          />

          {/* Transient amethyst pulse burst on tap / mood switch */}
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-4 -inset-y-2 -z-10 rounded-full blur-xl"
            style={{
              opacity: rimPulse,
              background:
                "radial-gradient(circle at 55% 42%, rgba(192, 132, 252, 0.55) 0%, rgba(139, 92, 246, 0.2) 45%, transparent 72%)",
            }}
          />

          {/* Interruptible tap/mood wake-up nudge layer */}
          <motion.div
            style={prefersReducedMotion ? undefined : { y: nudgeY, rotate: nudgeRotate }}
          >
            <button
              type="button"
              onClick={onInteract}
              onPointerEnter={(event) => {
                if (event.pointerType === "touch") return;
                isHoveredRef.current = true;
                syncLocalEngage();
              }}
              onPointerLeave={(event) => {
                if (event.pointerType === "touch") return;
                isHoveredRef.current = false;
                syncLocalEngage();
              }}
              onFocus={() => {
                isFocusedRef.current = true;
                syncLocalEngage();
              }}
              onBlur={() => {
                isFocusedRef.current = false;
                syncLocalEngage();
              }}
              aria-label="Взаимодействовать с персонажем и сменить настроение"
              className="group relative block w-full cursor-pointer rounded-2xl bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]/70"
            >
              {/* Compositor-only gentle idle breath; clipPath reveal lives inside rim wrapper & clears to none so glows never clip */}
              <div className={entered ? "animate-character-breathe" : undefined}>
                <div className="character-rim-shadow">
                  <motion.div
                    initial={revealInitial}
                    animate={revealAnimate}
                    transition={{ duration: 0.48, ease: [0.23, 1, 0.32, 1], delay: 0.11 }}
                  >
                    <img
                      src={imageSrc}
                      alt={alt}
                      width={567}
                      height={891}
                      draggable={false}
                      decoding="async"
                      className="character-mask-fade block h-auto w-full object-contain"
                    />
                  </motion.div>
                </div>
              </div>
            </button>
          </motion.div>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}
