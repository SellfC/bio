import { useCallback, useEffect, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

interface EnterCurtainProps {
  visible: boolean;
  prompt: string;
  hint: string;
  nickname: string;
  onEnter: () => void;
}

const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];

export function EnterCurtain({
  visible,
  prompt,
  hint,
  nickname,
  onEnter,
}: EnterCurtainProps) {
  const prefersReducedMotion = useReducedMotion();
  const enteredRef = useRef(false);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const triggerEnter = useCallback(() => {
    if (enteredRef.current) return;
    enteredRef.current = true;
    // Drop pointer interception immediately before AnimatePresence freezes the exiting snapshot
    if (overlayRef.current) {
      overlayRef.current.style.pointerEvents = "none";
    }
    onEnter();
  }, [onEnter]);

  useEffect(() => {
    if (!visible) return;
    enteredRef.current = false;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (event.key === "Enter" || event.key === " " || event.code === "Space") {
        event.preventDefault();
        triggerEnter();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [visible, triggerEnter]);

  return (
    <AnimatePresence>
      {visible ? (
        <motion.div
          ref={overlayRef}
          key="enter-curtain"
          className="fixed inset-0 z-50 flex min-h-[100dvh] w-full items-center justify-center bg-[#05030A]/96 backdrop-blur-md"
          initial={{ opacity: 1 }}
          exit={
            prefersReducedMotion
              ? {
                  opacity: 0,
                  pointerEvents: "none",
                  transition: { duration: 0.18, ease: "easeOut", pointerEvents: { duration: 0 } },
                }
              : {
                  opacity: 0,
                  scale: 1.035,
                  pointerEvents: "none",
                  transition: { duration: 0.42, ease: EASE_OUT, pointerEvents: { duration: 0 } },
                }
          }
        >
          {/* Restrained obsidian-amethyst atmospheric bloom */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(circle at 50% 48%, rgba(139, 92, 246, 0.13) 0%, rgba(12, 7, 22, 0.22) 34%, transparent 68%)",
            }}
          />

          <button
            type="button"
            onClick={triggerEnter}
            aria-label={`${prompt} — ${nickname}`}
            className="group relative flex h-full w-full cursor-pointer flex-col items-center justify-center px-6 text-center focus-visible:outline-none"
          >
            <div className="flex flex-col items-center gap-3 rounded-2xl px-8 py-6 transition-transform duration-150 ease-out group-active:scale-[0.97] group-focus-visible:ring-2 group-focus-visible:ring-[#C084FC]/70">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-[#C084FC]/85 shadow-[0_0_16px_rgba(192,132,252,0.75)]"
              />
              <span className="font-display animate-curtain-pulse text-base font-medium tracking-[0.06em] text-[#F4F0FA] sm:text-lg">
                {prompt}
              </span>
              <span className="font-mono-meta text-xs tracking-wide text-[#83779B]">
                {hint}
              </span>
            </div>
          </button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
