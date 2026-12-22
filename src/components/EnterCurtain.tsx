import { useCallback, useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useMediaQuery } from "../hooks/useMediaQuery";

interface EnterCurtainProps {
  visible: boolean;
  prompt: string;
  hint: string;
  nickname: string;
  onEnter: () => void;
}

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function EnterCurtain({
  visible,
  prompt,
  hint,
  nickname,
  onEnter,
}: EnterCurtainProps) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const enteredRef = useRef(false);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const triggerEnter = useCallback(() => {
    if (enteredRef.current) return;
    enteredRef.current = true;
    // Drop pointer, keyboard, and AT interception immediately before AnimatePresence freezes the exiting snapshot
    if (overlayRef.current) {
      overlayRef.current.style.pointerEvents = "none";
      overlayRef.current.inert = true;
      overlayRef.current.setAttribute("aria-hidden", "true");
      if (
        overlayRef.current.contains(document.activeElement) &&
        document.activeElement instanceof HTMLElement
      ) {
        document.activeElement.blur();
      }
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
          className="fixed inset-0 z-50 flex min-h-[100dvh] w-full items-center justify-center bg-[#05030A]"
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
                  scale: 1.05,
                  pointerEvents: "none",
                  transition: { duration: 0.46, ease: EASE_OUT, pointerEvents: { duration: 0 } },
                }
          }
        >
          {/* Restrained obsidian-amethyst atmospheric bloom */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(circle at 50% 48%, rgba(139, 92, 246, 0.14) 0%, rgba(12, 7, 22, 0.22) 34%, transparent 66%)",
            }}
          />

          {/* Subtle counter-rotating Witch Hat Atelier glyph ring around entry prompt */}
          <div
            aria-hidden="true"
            data-testid="curtain-glyph-ring"
            className="pointer-events-none absolute h-[272px] w-[272px] sm:h-[324px] sm:w-[324px]"
          >
            <svg
              viewBox="0 0 320 320"
              fill="none"
              className="sigil-spin-cw absolute inset-0 h-full w-full"
            >
              <circle cx="160" cy="160" r="148" stroke="rgba(192,132,252,0.16)" strokeWidth="0.9" />
              <circle
                cx="160"
                cy="160"
                r="134"
                stroke="rgba(251,191,36,0.12)"
                strokeWidth="0.75"
                strokeDasharray="4 9"
              />
              {[0, 90, 180, 270].map((deg) => (
                <line
                  key={deg}
                  x1="160"
                  y1="8"
                  x2="160"
                  y2="24"
                  stroke="rgba(251,191,36,0.22)"
                  strokeWidth="1"
                  transform={`rotate(${deg} 160 160)`}
                />
              ))}
            </svg>
            <svg
              viewBox="0 0 320 320"
              fill="none"
              className="sigil-spin-ccw absolute inset-0 h-full w-full"
            >
              <circle
                cx="160"
                cy="160"
                r="116"
                stroke="rgba(139,92,246,0.14)"
                strokeWidth="0.75"
                strokeDasharray="2 6"
              />
            </svg>
          </div>

          <button
            type="button"
            onClick={triggerEnter}
            aria-label={`${prompt} — ${nickname}`}
            className="group relative flex h-full w-full cursor-pointer flex-col items-center justify-center px-6 text-center focus-visible:outline-none"
          >
            <div className="flex min-w-[min(100%,20.5rem)] flex-col items-center gap-2 rounded-2xl px-8 py-6 transition-transform duration-150 ease-out group-focus-visible:ring-2 group-focus-visible:ring-[#C084FC]/70 motion-safe:group-active:scale-[0.97]">
              <span className="font-display animate-curtain-pulse text-base font-medium tracking-[0.06em] text-[#F4F0FA] sm:text-lg">
                {prompt}
              </span>
              {hint ? (
                <span className="font-mono-meta text-xs tracking-wide text-[#9B8FB6]">
                  {hint}
                </span>
              ) : null}
            </div>
          </button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
