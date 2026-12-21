import { useCallback, useEffect, useState } from "react";
import { MotionConfig, useMotionValue } from "framer-motion";
import { Toaster } from "sonner";
import { BioCard } from "./components/BioCard";
import { CharacterStage } from "./components/CharacterStage";
import { EnterCurtain } from "./components/EnterCurtain";
import { profile as defaultProfile, type ProfileConfig } from "./config/profile";
import { useAmbientAudio } from "./hooks/useAmbientAudio";
import { useFinePointer } from "./hooks/useFinePointer";
import { useMediaQuery } from "./hooks/useMediaQuery";

interface AppProps {
  config?: ProfileConfig;
}

export function App({ config = defaultProfile }: AppProps) {
  const [entered, setEntered] = useState(false);
  const [moodIndex, setMoodIndex] = useState(0);
  const [nudgeCount, setNudgeCount] = useState(0);
  const [isEngaged, setIsEngaged] = useState(false);

  const isFinePointer = useFinePointer();
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const enablePointerFx = isFinePointer && !prefersReducedMotion;

  const audio = useAmbientAudio(config.audio);
  const { startOnEnter } = audio;

  // Normalized [-1, 1] viewport pointer coordinates updated without React state
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);

  useEffect(() => {
    document.title = config.pageTitle;
  }, [config.pageTitle]);

  useEffect(() => {
    if (!enablePointerFx || !entered) {
      pointerX.set(0);
      pointerY.set(0);
      return;
    }

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      pointerX.set((event.clientX / w) * 2 - 1);
      pointerY.set((event.clientY / h) * 2 - 1);
    };

    const handlePointerLeave = () => {
      pointerX.set(0);
      pointerY.set(0);
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("pointerleave", handlePointerLeave);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerleave", handlePointerLeave);
    };
  }, [enablePointerFx, entered, pointerX, pointerY]);

  const handleEnter = useCallback(() => {
    setEntered(true);
    startOnEnter();
  }, [startOnEnter]);

  const handleCycleMood = useCallback(() => {
    if (config.moods.length > 0) {
      setMoodIndex((prev) => (prev + 1) % config.moods.length);
    }
    setNudgeCount((prev) => prev + 1);
  }, [config.moods.length]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative flex min-h-[100dvh] w-full flex-col items-center justify-center overflow-x-clip bg-[#05030A]">
        {/* Atmospheric obsidian-amethyst background layers */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0"
          style={{
            background:
              "radial-gradient(620px 520px at 28% 42%, rgba(139, 92, 246, 0.13) 0%, rgba(12, 7, 22, 0.25) 45%, transparent 72%), radial-gradient(540px 440px at 78% 68%, rgba(192, 132, 252, 0.08) 0%, transparent 70%)",
          }}
        />
        <div
          aria-hidden="true"
          className="grain-overlay pointer-events-none fixed inset-0 z-0"
        />

        {/* Click-to-enter curtain */}
        <EnterCurtain
          visible={!entered}
          prompt={config.entry.prompt}
          hint={config.entry.hint}
          nickname={config.nickname}
          onEnter={handleEnter}
        />

        {/* Main interactive stage */}
        <main
          aria-hidden={!entered}
          inert={!entered}
          className="relative z-10 flex w-full max-w-4xl flex-1 items-center justify-center px-4 sm:px-6"
          style={{
            paddingTop: "max(1.75rem, env(safe-area-inset-top, 0px))",
            paddingBottom: "max(2rem, env(safe-area-inset-bottom, 0px))",
          }}
        >
          <div className="flex w-full flex-col items-center justify-center md:flex-row md:items-end">
            <CharacterStage
              entered={entered}
              imageSrc={config.characterFull}
              alt={config.characterAlt}
              isEngaged={isEngaged}
              nudgeCount={nudgeCount}
              pointerX={pointerX}
              pointerY={pointerY}
              enableParallax={enablePointerFx}
              onInteract={handleCycleMood}
            />

            <BioCard
              profile={config}
              entered={entered}
              moodIndex={moodIndex}
              enablePointerFx={enablePointerFx}
              audio={audio}
              onCycleMood={handleCycleMood}
              onEngageChange={setIsEngaged}
            />
          </div>
        </main>

        {/* Single root Sonner toaster */}
        <Toaster
          theme="dark"
          position="bottom-center"
          offset={20}
          mobileOffset={16}
          toastOptions={{
            style: {
              background: "rgba(14, 9, 26, 0.94)",
              border: "1px solid rgba(192, 132, 252, 0.24)",
              color: "#F4F0FA",
              backdropFilter: "blur(14px)",
              boxShadow: "0 14px 36px -12px rgba(0, 0, 0, 0.8)",
            },
          }}
        />
      </div>
    </MotionConfig>
  );
}

export default App;
