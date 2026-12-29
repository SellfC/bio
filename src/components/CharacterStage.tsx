import { useCallback, useEffect, useRef, useState } from "react";
import {
  animate,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  type MotionValue,
} from "framer-motion";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { emitBurstFromElement } from "../lib/magicFxBus";
import { OlruggioRig } from "./OlruggioRig";

interface CharacterStageProps {
  entered: boolean;
  imageSrc: string;
  weightsSrc?: string;
  alt: string;
  isEngaged: boolean;
  nudgeCount: number;
  pointerX: MotionValue<number>;
  pointerY: MotionValue<number>;
  enableParallax: boolean;
  boostOnPointerMove?: boolean;
  swipeWind?: MotionValue<number>;
  onInteract: () => void;
}

const SPRING_PARALLAX = { stiffness: 92, damping: 24, mass: 0.82 };
const SPRING_ENGAGE = { stiffness: 190, damping: 26, mass: 0.78 };

export function CharacterStage({
  entered,
  imageSrc,
  alt,
  isEngaged,
  nudgeCount,
  pointerX,
  pointerY,
  enableParallax,
  boostOnPointerMove,
  swipeWind,
  onInteract,
}: CharacterStageProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const isDesktopLayout = useMediaQuery("(min-width: 768px)");
  const isHoveredRef = useRef(false);
  const isFocusedRef = useRef(false);
  const [isLocalEngaged, setIsLocalEngaged] = useState(false);
  const [rigActive, setRigActive] = useState(false);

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

  // Interruptible spring impulse when user taps character
  const nudgeY = useMotionValue(0);
  const nudgeRotate = useMotionValue(0);
  const rimPulse = useMotionValue(0);

  useEffect(() => {
    if (prefersReducedMotion) {
      nudgeY.set(0);
      nudgeRotate.set(0);
      rimPulse.set(0);
      return;
    }
    if (nudgeCount <= 0) return;

    const tiltDir = nudgeCount % 2 === 0 ? -1.8 : 2.2;
    // Interruptible two-keyframe spring impulse from current live position (Motion v12 requires <=2 keyframes for springs)
    const currentY = nudgeY.get();
    if (Math.abs(currentY) < 0.25) {
      nudgeY.set(-0.5);
    }
    const stopY = animate(nudgeY, 0, {
      type: "spring",
      stiffness: 240,
      damping: 15,
      mass: 0.75,
      velocity: currentY < -8 ? -95 : -195,
    });

    const currentRot = nudgeRotate.get();
    if (Math.abs(currentRot) < 0.15) {
      nudgeRotate.set(tiltDir * 0.2);
    }
    const stopRotate = animate(nudgeRotate, 0, {
      type: "spring",
      stiffness: 220,
      damping: 15,
      mass: 0.75,
      velocity: tiltDir * 13,
    });

    // Pulse continuously from current opacity (never snap back to 0 on rapid clicks)
    const stopRim = animate(rimPulse, [rimPulse.get(), 0.44, 0], {
      duration: 0.48,
      times: [0, 0.26, 1],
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

  return (
    <motion.div
      className="relative z-10 -mb-8 flex w-[228px] min-[400px]:w-[248px] shrink-0 select-none justify-center sm:-mb-10 sm:w-[276px] md:z-10 md:mb-0 md:w-[300px] lg:w-[390px] xl:w-[440px]"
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
        {/* Parallax layer (desktop fine pointer or touch-native ambient drift) */}
        <motion.div
          className="relative w-full"
          style={
            enableParallax
              ? { x: parallaxX, y: parallaxY, rotate: parallaxRotate }
              : undefined
          }
        >
          {/* Multi-stop velvet amethyst backlight behind silhouette (clean aura without outline artifacts) */}
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-12 -inset-y-10 -z-10 rounded-full"
            animate={{
              opacity: engaged ? 0.98 : 0.76,
              scale: engaged && !prefersReducedMotion ? 1.035 : 1,
            }}
            transition={{ duration: 0.24, ease: "easeOut" }}
            style={{
              background:
                "radial-gradient(ellipse 56% 62% at 54% 44%, rgba(139, 92, 246, 0.28) 0%, rgba(192, 132, 252, 0.14) 28%, rgba(91, 33, 182, 0.065) 52%, transparent 76%)",
            }}
          />

          {/* Transient amethyst pulse burst on tap */}
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-8 -inset-y-6 -z-10 rounded-full"
            style={{
              opacity: prefersReducedMotion ? 0 : rimPulse,
              background:
                "radial-gradient(circle at 55% 42%, rgba(192, 132, 252, 0.42) 0%, rgba(139, 92, 246, 0.14) 44%, transparent 70%)",
            }}
          />

          {/* Interruptible tap wake-up nudge layer */}
          <motion.div
            style={prefersReducedMotion ? undefined : { y: nudgeY, rotate: nudgeRotate }}
          >
            <button
              type="button"
              onClick={(event) => {
                if (!prefersReducedMotion) {
                  emitBurstFromElement(event.currentTarget, "mixed", 16);
                }
                onInteract();
              }}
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
              aria-label="Взаимодействовать с персонажем"
              className="group relative block w-full cursor-pointer rounded-2xl bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]/70"
            >
              {/* Live WebGL2 rig uses static radial backlight (0 live drop-shadow filters); static img fallback keeps character-rim-shadow */}
              <div className={entered && !rigActive ? "animate-character-breathe" : undefined}>
                <div className={rigActive ? undefined : "character-rim-shadow"}>
                  <div
                    className={`aspect-[563/889] w-full ${
                      entered ? "character-reveal-enter" : "character-reveal-hidden"
                    }`}
                  >
                    <OlruggioRig
                      fallbackSrc={imageSrc}
                      alt={alt}
                      width={563}
                      height={889}
                      entered={entered}
                      isEngaged={engaged}
                      nudgeCount={nudgeCount}
                      pointerX={pointerX}
                      pointerY={pointerY}
                      enablePointerFx={enableParallax}
                      boostOnPointerMove={boostOnPointerMove ?? enableParallax}
                      swipeWind={swipeWind}
                      prefersReducedMotion={prefersReducedMotion}
                      onRigStateChange={setRigActive}
                    />
                  </div>
                </div>
              </div>
            </button>
          </motion.div>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}
