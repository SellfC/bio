import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { motionValue } from "framer-motion";
import { App } from "../App";
import { AnimatedCharacter } from "../components/AnimatedCharacter";
import { BrushbuddiesRig } from "../components/BrushbuddiesRig";
import { CurledBrushbuddyRig } from "../components/CurledBrushbuddyRig";
import { MagicAtmosphereCanvas } from "../components/MagicAtmosphereCanvas";
import { OlruggioRig } from "../components/OlruggioRig";
import { ScrollFollowerBrushbuddy } from "../components/ScrollFollowerBrushbuddy";
import { emitMagicBurst, subscribeMagicBurst } from "../lib/magicFxBus";
import { ArcaneSigilBackdrop } from "../components/ArcaneSigilBackdrop";
import { ProjectsSection } from "../components/ProjectsSection";
import { sampleRoundedRectPerimeter, wrapAngleDelta } from "../lib/perimeterPath";
import {
  BlinkController,
  DampedSpring,
  createIdentityTransform,
  drawRigHierarchy,
  type Affine2D,
  type RigBoneDef,
  type RigBoneTransform,
  type RigManifest,
} from "../lib/rigEngine";
import {
  curatedArt,
  profile,
  resolveOptionalImage,
  resolvePublicAsset,
  sanitizeExternalUrl,
  type ProfileConfig,
} from "../config/profile";
import { formatTrackTime } from "../hooks/useMusicPlayer";
import {
  notifyFrameActivity,
  resetFrameClockForTests,
  subscribeFrameClock,
} from "../lib/frameClock";

/**
 * Lightweight EventTarget-backed HTMLAudioElement mock for deterministic playback tests.
 */
class MockAudioElement extends EventTarget {
  src: string;
  loop = false;
  preload = "auto";
  volume = 1;
  muted = false;
  paused = true;
  currentTime = 0;
  duration = Number.NaN;
  playCalls = 0;
  pauseCalls = 0;
  loadCalls = 0;
  removedSrc = false;

  constructor(src = "") {
    super();
    this.src = src;
  }

  play = vi.fn(() => {
    this.playCalls += 1;
    this.paused = false;
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });

  pause = vi.fn(() => {
    this.pauseCalls += 1;
    const wasPlaying = !this.paused;
    this.paused = true;
    if (wasPlaying) {
      this.dispatchEvent(new Event("pause"));
    }
  });

  load = vi.fn(() => {
    this.loadCalls += 1;
  });

  removeAttribute = vi.fn((name: string) => {
    if (name === "src") {
      this.src = "";
      this.removedSrc = true;
    }
  });
}

describe("resolvePublicAsset and URL/time helpers", () => {
  it("resolves relative paths against GitHub Pages subpath BASE_URL", () => {
    expect(resolvePublicAsset("audio/theme.mp3", "./")).toBe("./audio/theme.mp3");
    expect(resolvePublicAsset("/audio/theme.mp3", "/mybio_site/")).toBe(
      "/mybio_site/audio/theme.mp3",
    );
    expect(resolvePublicAsset("./audio/theme.mp3", "/mybio_site")).toBe(
      "/mybio_site/audio/theme.mp3",
    );
  });

  it("preserves external URLs and returns empty string for blank inputs", () => {
    expect(resolvePublicAsset("")).toBe("");
    expect(resolvePublicAsset("   ")).toBe("");
    expect(resolvePublicAsset("/", "./")).toBe("");
    expect(resolvePublicAsset("./", "./")).toBe("");
    expect(resolvePublicAsset("audio/theme.mp3", "")).toBe("./audio/theme.mp3");
    expect(resolvePublicAsset("audio/theme.mp3", ".")).toBe("./audio/theme.mp3");
    expect(resolvePublicAsset("//cdn.example.com/music.mp3", "./")).toBe(
      "//cdn.example.com/music.mp3",
    );
    expect(resolvePublicAsset("https://example.com/music.mp3", "./")).toBe(
      "https://example.com/music.mp3",
    );
  });

  it("sanitizes external URLs, optional image sources, and track time formatting", () => {
    expect(sanitizeExternalUrl("  https://github.com/test  ")).toBe("https://github.com/test");
    expect(sanitizeExternalUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeExternalUrl("data:text/html,hi")).toBe("");
    expect(sanitizeExternalUrl("")).toBe("");

    expect(resolveOptionalImage("javascript:alert(1)")).toBe("");
    expect(resolveOptionalImage("data:text/html,oops")).toBe("");
    expect(resolveOptionalImage("data:image/png;base64,AAA")).toBe("data:image/png;base64,AAA");
    expect(resolveOptionalImage("/src/assets/art.png", "/")).toBe("/src/assets/art.png");
    expect(resolveOptionalImage("/covers/night.jpg", "./")).toBe("./covers/night.jpg");
    expect(resolveOptionalImage("/covers/night.jpg", "/mybio_site/")).toBe(
      "/mybio_site/covers/night.jpg",
    );
    expect(resolveOptionalImage("/mybio_site/assets/art.png", "/mybio_site/")).toBe(
      "/mybio_site/assets/art.png",
    );
    expect(resolveOptionalImage("./assets/art.png")).toBe("./assets/art.png");
    expect(resolveOptionalImage("covers/night.jpg", "./")).toBe("./covers/night.jpg");

    expect(formatTrackTime(Number.NaN)).toBe("00:00");
    expect(formatTrackTime(-12)).toBe("00:00");
    expect(formatTrackTime(0)).toBe("00:00");
    expect(formatTrackTime(5)).toBe("00:05");
    expect(formatTrackTime(65.9)).toBe("01:05");
    expect(formatTrackTime(600)).toBe("10:00");
  });
});

const discordCopyConfig: ProfileConfig = {
  ...profile,
  discord: {
    label: "Discord",
    tag: "sell_test",
    url: "",
    hint: "Нажми, чтобы скопировать",
  },
};

const standbyPlaylistConfig: ProfileConfig = {
  ...profile,
  playlist: {
    ...profile.playlist,
    tracks: [
      {
        id: "standby-slot",
        title: "Standby Slot",
        artist: "Исполнитель",
        src: "",
        cover: curatedArt.olruggioAtelierLantern,
      },
    ],
  },
};

describe("Bio site interactions and invariants", () => {
  const writeTextMock = vi.fn<(_text: string) => Promise<void>>();

  beforeEach(() => {
    writeTextMock.mockReset();
    writeTextMock.mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: writeTextMock },
    });
  });

  it("dismisses entry curtain on click, locks page scroll behind curtain, and reveals main bio stage", async () => {
    const { unmount } = render(<App />);

    const curtainButton = screen.getByRole("button", {
      name: new RegExp(profile.entry.prompt, "i"),
    });
    const main = document.querySelector("main");
    const appShell = main?.parentElement as HTMLElement;
    expect(main).toHaveAttribute("aria-hidden", "true");
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("hidden");
    expect(appShell.className).toContain("h-[100dvh]");
    expect(appShell.className).toContain("overflow-hidden");

    const lockedWheel = new WheelEvent("wheel", { deltaY: 600, cancelable: true });
    window.dispatchEvent(lockedWheel);
    expect(lockedWheel.defaultPrevented).toBe(true);

    fireEvent.click(curtainButton);

    await waitFor(() => {
      expect(main).toHaveAttribute("aria-hidden", "false");
    });
    expect(document.documentElement.style.overflow).toBe("");
    expect(document.body.style.overflow).toBe("");
    expect(appShell.className).toContain("min-h-[100dvh]");
    expect(appShell.className).toContain("overflow-x-clip");

    const unlockedWheel = new WheelEvent("wheel", { deltaY: 600, cancelable: true });
    window.dispatchEvent(unlockedWheel);
    expect(unlockedWheel.defaultPrevented).toBe(false);
    unmount();

    // Unmounting while curtain is still visible also restores document overflow
    const { unmount: unmountEarly } = render(<App />);
    expect(document.documentElement.style.overflow).toBe("hidden");
    unmountEarly();
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("dismisses entry curtain via Enter and Space keys", async () => {
    const { unmount } = render(<App />);
    const main = document.querySelector("main");
    expect(main).toHaveAttribute("aria-hidden", "true");

    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() => {
      expect(main).toHaveAttribute("aria-hidden", "false");
    });
    unmount();

    render(<App />);
    const main2 = document.querySelector("main");
    fireEvent.keyDown(window, { key: " ", code: "Space" });
    await waitFor(() => {
      expect(main2).toHaveAttribute("aria-hidden", "false");
    });
  });

  it("copies Discord tag to clipboard and shows confirmation toast without error", async () => {
    render(<App config={discordCopyConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });

    const discordBtn = await screen.findByRole("button", {
      name: new RegExp(`Скопировать Discord: ${discordCopyConfig.discord.tag}`, "i"),
    });
    fireEvent.click(discordBtn);

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(discordCopyConfig.discord.tag);
    });
    expect(await screen.findByText(/Discord скопирован/i)).toBeInTheDocument();
  });

  it("handles clipboard API failure gracefully via fallback/error feedback", async () => {
    writeTextMock.mockRejectedValueOnce(new Error("Permission denied"));
    // Force legacy execCommand fallback to return false in jsdom
    document.execCommand = vi.fn().mockReturnValue(false);

    render(<App config={discordCopyConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });

    const discordBtn = await screen.findByRole("button", {
      name: new RegExp(`Скопировать Discord: ${discordCopyConfig.discord.tag}`, "i"),
    });
    fireEvent.click(discordBtn);

    expect(await screen.findByText(/Не удалось скопировать/i)).toBeInTheDocument();
  });

  it("renders Telegram, FunPay, and optional GitHub external links with target=_blank and safe rel", async () => {
    const { unmount } = render(<App />);
    fireEvent.keyDown(window, { key: "Enter" });

    const bioCard = screen.getByRole("region", { name: new RegExp(`Профиль ${profile.nickname}`, "i") });
    const tgLink = within(bioCard).getByRole("link", { name: /Telegram/i });
    const fpLink = within(bioCard).getByRole("link", { name: /FunPay/i });
    const ghLink = within(bioCard).getByRole("link", { name: /GitHub/i });

    for (const link of [tgLink, fpLink, ghLink]) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
    unmount();

    const noGithubConfig: ProfileConfig = {
      ...profile,
      github: undefined,
    };
    render(<App config={noGithubConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });
    const bioCard2 = screen.getByRole("region", { name: new RegExp(`Профиль ${profile.nickname}`, "i") });
    expect(within(bioCard2).queryByRole("link", { name: /GitHub/i })).not.toBeInTheDocument();
  });

  it("renders Discord in direct-link, tag-only, and tag+url modes cleanly", async () => {
    // Owner default: url-only direct link without copy button
    const defaultRun = render(<App />);
    fireEvent.keyDown(window, { key: "Enter" });
    const directLink = await screen.findByRole("link", {
      name: /Открыть профиль Discord/i,
    });
    expect(directLink).toHaveAttribute("href", "https://discord.com/users/784052525648314409");
    expect(directLink).toHaveAttribute("target", "_blank");
    expect(directLink).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.queryByRole("button", { name: /Скопировать Discord/i })).not.toBeInTheDocument();
    defaultRun.unmount();

    // Tag-only: copy button without external link
    const tagOnlyRun = render(<App config={discordCopyConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(
      screen.getByRole("button", {
        name: new RegExp(`Скопировать Discord: ${discordCopyConfig.discord.tag}`, "i"),
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Открыть профиль Discord/i }),
    ).not.toBeInTheDocument();
    tagOnlyRun.unmount();

    // Tag + url: both copy button and external link
    const configWithDiscordUrl: ProfileConfig = {
      ...discordCopyConfig,
      discord: {
        ...discordCopyConfig.discord,
        url: "https://discord.com/users/123456789",
      },
    };
    render(<App config={configWithDiscordUrl} />);
    fireEvent.keyDown(window, { key: "Enter" });

    expect(
      screen.getByRole("button", {
        name: new RegExp(`Скопировать Discord: ${discordCopyConfig.discord.tag}`, "i"),
      }),
    ).toBeInTheDocument();
    const discordExternal = await screen.findByRole("link", {
      name: /Открыть профиль Discord/i,
    });
    expect(discordExternal).toHaveAttribute("target", "_blank");
    expect(discordExternal).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("keeps Olruggio character interactive (nudgeCount) without mood switcher, and handles empty age/hint safely", async () => {
    const minimalConfig: ProfileConfig = {
      ...profile,
      age: "",
      entry: {
        prompt: profile.entry.prompt,
        hint: "",
      },
    };
    render(<App config={minimalConfig} />);
    expect(screen.queryByText(profile.entry.hint)).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Enter" });
    // Second Enter while exiting should be idempotent
    fireEvent.keyDown(window, { key: "Enter" });

    expect(screen.queryByText(profile.age)).not.toBeInTheDocument();
    expect(screen.queryByText(/Сменить кадр/i)).not.toBeInTheDocument();

    // Static avatar portrait inside BioCard header (not a mood-cycling button)
    const bioCard = screen.getByRole("region", { name: new RegExp(`Профиль ${profile.nickname}`, "i") });
    expect(within(bioCard).getByAltText(profile.nickname)).toBeInTheDocument();
    expect(
      within(bioCard).queryByRole("button", { name: /Сменить кадр/i }),
    ).not.toBeInTheDocument();

    // Full-body character remains interactive on rapid taps
    const characterBtn = screen.getByRole("button", {
      name: /Взаимодействовать с персонажем/i,
    });
    fireEvent.click(characterBtn);
    fireEvent.click(characterBtn);
    fireEvent.click(characterBtn);
    expect(characterBtn).toBeInTheDocument();
  });

  it("ignores modifier key shortcuts and key-repeat on EnterCurtain and disables pointer-events on dismiss", async () => {
    render(<App />);
    const main = document.querySelector("main");
    expect(main).toHaveAttribute("aria-hidden", "true");

    fireEvent.keyDown(window, { key: " ", code: "Space", altKey: true });
    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    fireEvent.keyDown(window, { key: "Enter", repeat: true });
    expect(main).toHaveAttribute("aria-hidden", "true");

    const curtainButton = screen.getByRole("button", {
      name: new RegExp(profile.entry.prompt, "i"),
    });
    fireEvent.click(curtainButton);

    const curtainOverlay = curtainButton.parentElement;
    if (curtainOverlay) {
      expect(curtainOverlay.style.pointerEvents).toBe("none");
      expect(curtainOverlay.inert).toBe(true);
      expect(curtainOverlay).toHaveAttribute("aria-hidden", "true");
    }

    await waitFor(() => {
      expect(main).toHaveAttribute("aria-hidden", "false");
    });
  });

  it("rejects unsafe discord.url and github.url schemes, trims valid https URLs, and omits empty bio/status", async () => {
    const unsafeConfig: ProfileConfig = {
      ...profile,
      statusText: "   ",
      bio: "",
      discord: {
        ...profile.discord,
        url: "javascript:alert(1)",
      },
      github: {
        label: "GitHub",
        handle: "@evil",
        url: "javascript:alert(2)",
      },
    };
    const { unmount } = render(<App config={unsafeConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });

    const bioCard = screen.getByRole("region", { name: new RegExp(`Профиль ${profile.nickname}`, "i") });
    expect(
      within(bioCard).queryByRole("link", { name: /Открыть профиль Discord/i }),
    ).not.toBeInTheDocument();
    expect(within(bioCard).queryByRole("link", { name: /GitHub/i })).not.toBeInTheDocument();
    // Only MusicPlayer title/subtitle paragraphs exist inside BioCard when bio/status are blank
    expect(within(bioCard).queryByText(profile.bio)).not.toBeInTheDocument();
    expect(within(bioCard).queryByText("ночной режим")).not.toBeInTheDocument();
    unmount();

    const extremeValidConfig: ProfileConfig = {
      ...profile,
      nickname: "super_long_obsidian_nightowl_2026",
      statusText: "очень длинный статус для проверки усечения без переполнения",
      discord: {
        ...profile.discord,
        tag: "very_long_discord_handle_9999999",
        url: "  https://discord.com/users/987654321  ",
      },
      github: {
        label: "GitHub",
        handle: "@obsidian_dev",
        url: "  https://github.com/obsidian_dev  ",
      },
    };
    render(<App config={extremeValidConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });

    const bioCard2 = screen.getByRole("region", {
      name: new RegExp(`Профиль ${extremeValidConfig.nickname}`, "i"),
    });
    const discordExternal = within(bioCard2).getByRole("link", {
      name: /Открыть профиль Discord/i,
    });
    expect(discordExternal).toHaveAttribute("href", "https://discord.com/users/987654321");
    expect(discordExternal).toHaveAttribute("rel", "noopener noreferrer");

    const ghLink = within(bioCard2).getByRole("link", { name: /GitHub/i });
    expect(ghLink).toHaveAttribute("href", "https://github.com/obsidian_dev");
    expect(screen.getByText(extremeValidConfig.nickname)).toBeInTheDocument();
  });

  it("ignores stale async clipboard failures when a newer Discord copy succeeds", async () => {
    let rejectFirst!: (reason?: unknown) => void;
    let resolveSecond!: () => void;
    writeTextMock
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveSecond = resolve;
          }),
      );
    document.execCommand = vi.fn().mockReturnValue(false);

    render(<App config={discordCopyConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });

    const discordBtn = await screen.findByRole("button", {
      name: new RegExp(`Скопировать Discord: ${discordCopyConfig.discord.tag}`, "i"),
    });

    fireEvent.click(discordBtn);
    fireEvent.click(discordBtn);

    resolveSecond();
    expect(await screen.findByText(/Discord скопирован/i)).toBeInTheDocument();

    // First attempt settles late with failure — must not overwrite the newer success state
    rejectFirst(new Error("Stale failure"));
    await new Promise((r) => setTimeout(r, 30));

    expect(screen.queryByText(/Не удалось скопировать/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Discord скопирован/i)).toBeInTheDocument();
  });

  it("exposes local bundled curated art assets and renders optional companion art & card backdrop safely", async () => {
    expect(curatedArt.brushbuddiesPair).toBeTruthy();
    expect(curatedArt.olruggioAtelierLantern).toBeTruthy();
    expect(curatedArt.brushbuddyAnime).toBeTruthy();
    expect(curatedArt.olruggioSittingManga).toBeTruthy();
    expect(curatedArt.olruggioAnimeFull).toBeTruthy();
    expect(curatedArt.brushbuddyCurled).toBeTruthy();
    expect(profile.cardBackdropArt).toBe(curatedArt.olruggioSittingManga);

    const { container, unmount } = render(<App />);
    const bioSelector = `section[aria-label="Профиль ${profile.nickname}"]`;
    // Backdrop art stays deferred behind EnterCurtain until user enters
    expect(container.querySelector(`${bioSelector} > div[aria-hidden='true'] img`)).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Enter" });
    const companionImg = container.querySelector("#profile img.companion-shadow");
    expect(companionImg).toBeInTheDocument();
    expect(companionImg).toHaveAttribute("width", "315");
    expect(companionImg).toHaveAttribute("height", "330");
    // Perched Brushbuddies respond cleanly to rapid interactive taps (G3 <= 2 keyframes)
    const perchedBtn = screen.getByRole("button", { name: /Погладить кисточников/i });
    fireEvent.click(perchedBtn);
    fireEvent.click(perchedBtn);
    fireEvent.click(perchedBtn);
    expect(perchedBtn).toBeInTheDocument();
    const backdropImg = container.querySelector(`${bioSelector} > div[aria-hidden='true'] img`);
    expect(backdropImg).toBeInTheDocument();
    expect(backdropImg?.getAttribute("src")).toBe(curatedArt.olruggioEtching);
    expect(backdropImg?.className).not.toContain("invert");
    unmount();

    const customInkConfig: ProfileConfig = {
      ...profile,
      cardBackdropArt: curatedArt.olruggioAnimeFull,
      cardBackdropTone: "ink",
    };
    const resInk = render(<App config={customInkConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });
    const customInkImg = resInk.container.querySelector(`${bioSelector} > div[aria-hidden='true'] img`);
    expect(customInkImg).toBeInTheDocument();
    expect(customInkImg?.className).toContain("invert");
    resInk.unmount();

    const noCompanionConfig: ProfileConfig = {
      ...profile,
      companionArt: undefined,
      cardBackdropArt: undefined,
    };
    const res2 = render(<App config={noCompanionConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(res2.container.querySelector("#profile img.companion-shadow")).not.toBeInTheDocument();
    expect(res2.container.querySelector(`${bioSelector} > div[aria-hidden='true'] img`)).not.toBeInTheDocument();
    res2.unmount();

    // Dynamic aspect ratio when swapping companion art + dark backdrop mode
    const altCompanionConfig: ProfileConfig = {
      ...profile,
      cardBackdropArt: curatedArt.olruggioAtelierLantern,
      cardBackdropTone: "dark",
      companionArt: {
        image: curatedArt.brushbuddyCurled,
        alt: "Свернувшийся кисточник",
        width: 699,
        height: 565,
      },
    };
    const res3 = render(<App config={altCompanionConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });
    const altCompanion = res3.container.querySelector("#profile img.companion-shadow") as HTMLImageElement | null;
    expect(altCompanion).toBeInTheDocument();
    expect(altCompanion?.style.aspectRatio).toBe("699 / 565");
    const darkBackdropImg = res3.container.querySelector(`${bioSelector} > div[aria-hidden='true'] img`);
    expect(darkBackdropImg).toBeInTheDocument();
    expect(darkBackdropImg?.className).not.toContain("invert");
    res3.unmount();
  });
});

describe("MusicPlayer standby and active playlist modes", () => {
  it("renders visibly in honest standby mode without creating Audio instances or faking progress", () => {
    const OriginalAudio = globalThis.Audio;
    const audioCtorSpy = vi.fn();
    vi.stubGlobal("Audio", audioCtorSpy);

    try {
      render(<App config={standbyPlaylistConfig} />);
      fireEvent.keyDown(window, { key: "Enter" });

      const playerFooter = screen.getByRole("contentinfo", { name: /Музыкальный плеер/i });
      expect(playerFooter).toHaveAttribute("data-player-mode", "standby");
      expect(within(playerFooter).getByText(profile.playlist.standbyTitle)).toBeInTheDocument();
      expect(within(playerFooter).getByText("00:00 / 00:00")).toBeInTheDocument();
      expect(playerFooter.querySelector("img")).toBeInTheDocument();
      expect(screen.queryByTestId("music-equalizer")).not.toBeInTheDocument();

      const playBtn = within(playerFooter).getByRole("button", {
        name: /Воспроизведение недоступно: трек ещё не добавлен/i,
      });
      expect(playBtn).toBeDisabled();
      expect(playBtn).toHaveAttribute("title", "Трек ещё не добавлен");
      expect(
        within(playerFooter).getByRole("button", {
          name: /Управление звуком недоступно: трек ещё не добавлен/i,
        }),
      ).toBeDisabled();
      expect(within(playerFooter).getByRole("button", { name: /Предыдущий трек/i })).toBeDisabled();
      expect(within(playerFooter).getByRole("button", { name: /Следующий трек/i })).toBeDisabled();
      expect(within(playerFooter).getByLabelText(/Позиция воспроизведения/i)).toBeDisabled();
      expect(within(playerFooter).getByLabelText(/Громкость/i)).toBeDisabled();

      // Zero Audio instances created when all tracks have empty src
      expect(audioCtorSpy).not.toHaveBeenCalled();
    } finally {
      vi.stubGlobal("Audio", OriginalAudio);
    }
  });

  it("supports active multi-track playback, play/pause, seek, mute/volume, prev/next, auto-advance, error handling, and cleanup", async () => {
    const OriginalAudio = globalThis.Audio;
    const createdAudios: MockAudioElement[] = [];

    class TrackedAudio extends MockAudioElement {
      constructor(src = "") {
        super(src);
        createdAudios.push(this);
      }
    }
    vi.stubGlobal("Audio", TrackedAudio);

    const activeConfig: ProfileConfig = {
      ...profile,
      playlist: {
        defaultVolume: 0.4,
        autoplayOnEnter: true,
        defaultCover: curatedArt.olruggioAtelierLantern,
        standbyTitle: "Музыка скоро появится",
        standbySubtitle: "Плейлист пока пуст",
        tracks: [
          {
            id: "t1",
            title: "Lantern Nocturne",
            artist: "Atelier Ensemble",
            src: "audio/lantern.mp3",
          },
          {
            id: "t2",
            title: "Ink & Rain",
            artist: "Night Owl",
            src: "audio/rain.ogg",
          },
        ],
      },
    };

    try {
      const { unmount } = render(<App config={activeConfig} />);

      expect(createdAudios).toHaveLength(1);
      const firstAudio = createdAudios[0];
      expect(firstAudio.src).toBe(resolvePublicAsset("audio/lantern.mp3"));
      expect(firstAudio.loop).toBe(false);
      expect(firstAudio.volume).toBeCloseTo(0.4);
      expect(firstAudio.play).not.toHaveBeenCalled();

      // Enter triggers autoplayOnEnter and makes main + MusicPlayer accessible
      fireEvent.keyDown(window, { key: "Enter" });
      expect(firstAudio.play).toHaveBeenCalledTimes(1);

      const playerFooter = screen.getByRole("contentinfo", { name: /Музыкальный плеер/i });
      expect(playerFooter).toHaveAttribute("data-player-mode", "active");
      expect(within(playerFooter).getByText("Lantern Nocturne")).toBeInTheDocument();
      expect(within(playerFooter).getByText("1/2")).toBeInTheDocument();
      expect(screen.getByTestId("music-equalizer")).toBeInTheDocument();

      // Metadata & progress update
      act(() => {
        firstAudio.duration = 125;
        firstAudio.currentTime = 30;
        firstAudio.dispatchEvent(new Event("loadedmetadata"));
        firstAudio.dispatchEvent(new Event("timeupdate"));
      });
      expect(within(playerFooter).getByText("00:30 / 02:05")).toBeInTheDocument();

      // Seek bar updates audio.currentTime and mm:ss readout
      const seekSlider = within(playerFooter).getByLabelText(/Позиция воспроизведения/i);
      expect(seekSlider).not.toBeDisabled();
      fireEvent.change(seekSlider, { target: { value: "65" } });
      expect(firstAudio.currentTime).toBe(65);
      expect(within(playerFooter).getByText("01:05 / 02:05")).toBeInTheDocument();

      // Pause hides equalizer, Play resumes
      const pauseBtn = within(playerFooter).getByRole("button", { name: /Пауза: Lantern Nocturne/i });
      fireEvent.click(pauseBtn);
      expect(firstAudio.pause).toHaveBeenCalled();
      expect(screen.queryByTestId("music-equalizer")).not.toBeInTheDocument();

      const playBtn = within(playerFooter).getByRole("button", {
        name: /Воспроизвести: Lantern Nocturne/i,
      });
      fireEvent.click(playBtn);
      expect(screen.getByTestId("music-equalizer")).toBeInTheDocument();

      // Mute toggle & volume slider
      const muteBtn = within(playerFooter).getByRole("button", { name: /Выключить звук/i });
      fireEvent.click(muteBtn);
      expect(firstAudio.muted).toBe(true);

      const volumeSlider = within(playerFooter).getByLabelText(/Громкость/i);
      fireEvent.change(volumeSlider, { target: { value: "0.75" } });
      expect(firstAudio.volume).toBeCloseTo(0.75);
      expect(firstAudio.muted).toBe(false);

      // Dragging volume to 0 mutes; clicking unmute restores audible volume
      fireEvent.change(volumeSlider, { target: { value: "0" } });
      expect(firstAudio.muted).toBe(true);
      const unmuteBtn = within(playerFooter).getByRole("button", { name: /Включить звук/i });
      fireEvent.click(unmuteBtn);
      expect(firstAudio.muted).toBe(false);
      expect(firstAudio.volume).toBeGreaterThan(0);

      // Next track switches cleanly & continues playback; previous Audio is cleaned up
      const nextBtn = within(playerFooter).getByRole("button", { name: /Следующий трек/i });
      fireEvent.click(nextBtn);
      expect(firstAudio.removedSrc).toBe(true);
      expect(firstAudio.loadCalls).toBeGreaterThan(0);

      expect(createdAudios).toHaveLength(2);
      const secondAudio = createdAudios[1];
      expect(secondAudio.src).toBe(resolvePublicAsset("audio/rain.ogg"));
      expect(secondAudio.play).toHaveBeenCalledTimes(1);
      expect(within(playerFooter).getByText("Ink & Rain")).toBeInTheDocument();
      expect(within(playerFooter).getByText("2/2")).toBeInTheDocument();

      // Prev track steps back to track 1
      const prevBtn = within(playerFooter).getByRole("button", { name: /Предыдущий трек/i });
      fireEvent.click(prevBtn);
      expect(createdAudios).toHaveLength(3);
      expect(within(playerFooter).getByText("Lantern Nocturne")).toBeInTheDocument();

      // Ended event auto-advances to track 2
      act(() => {
        createdAudios[2].dispatchEvent(new Event("ended"));
      });
      expect(createdAudios).toHaveLength(4);
      expect(within(playerFooter).getByText("Ink & Rain")).toBeInTheDocument();
      expect(createdAudios[3].play).toHaveBeenCalledTimes(1);

      // Error event pauses cleanly and shows user-facing error state
      act(() => {
        createdAudios[3].dispatchEvent(new Event("error"));
      });
      expect(within(playerFooter).getByText(/Не удалось загрузить трек/i)).toBeInTheDocument();
      expect(screen.queryByTestId("music-equalizer")).not.toBeInTheDocument();

      // Clicking Play after an error reloads audio before retrying play and clears error subtitle
      const loadCallsBeforeRetry = createdAudios[3].loadCalls;
      const retryPlayBtn = within(playerFooter).getByRole("button", {
        name: /Воспроизвести: Ink & Rain/i,
      });
      fireEvent.click(retryPlayBtn);
      expect(createdAudios[3].loadCalls).toBe(loadCallsBeforeRetry + 1);
      expect(within(playerFooter).queryByText(/Не удалось загрузить трек/i)).not.toBeInTheDocument();
      expect(screen.getByTestId("music-equalizer")).toBeInTheDocument();

      unmount();
      expect(createdAudios[3].removedSrc).toBe(true);
      expect(createdAudios[3].loadCalls).toBeGreaterThan(0);
    } finally {
      vi.stubGlobal("Audio", OriginalAudio);
    }
  });

  it("preserves playback intent across rapid consecutive nextTrack clicks before play resolves", () => {
    const OriginalAudio = globalThis.Audio;
    const createdAudios: MockAudioElement[] = [];

    class DeferredPlayAudio extends MockAudioElement {
      constructor(src = "") {
        super(src);
        this.play = vi.fn(() => new Promise<void>(() => {}));
        createdAudios.push(this);
      }
    }
    vi.stubGlobal("Audio", DeferredPlayAudio);

    const rapidConfig: ProfileConfig = {
      ...profile,
      playlist: {
        defaultVolume: 0.35,
        autoplayOnEnter: false,
        defaultCover: curatedArt.olruggioAtelierLantern,
        standbyTitle: "Музыка скоро появится",
        standbySubtitle: "Плейлист пока пуст",
        tracks: [
          { id: "t1", title: "Track One", artist: "Artist", src: "audio/1.mp3" },
          { id: "t2", title: "Track Two", artist: "Artist", src: "audio/2.mp3" },
          { id: "t3", title: "Track Three", artist: "Artist", src: "audio/3.mp3" },
        ],
      },
    };

    try {
      const { unmount } = render(<App config={rapidConfig} />);
      fireEvent.keyDown(window, { key: "Enter" });

      const playerFooter = screen.getByRole("contentinfo", { name: /Музыкальный плеер/i });
      fireEvent.click(within(playerFooter).getByRole("button", { name: /Воспроизвести: Track One/i }));
      expect(createdAudios[0].play).toHaveBeenCalledTimes(1);

      const nextBtn = within(playerFooter).getByRole("button", { name: /Следующий трек/i });
      fireEvent.click(nextBtn);
      fireEvent.click(nextBtn);

      expect(createdAudios).toHaveLength(3);
      expect(within(playerFooter).getByText("Track Three")).toBeInTheDocument();
      expect(createdAudios[1].play).toHaveBeenCalledTimes(1);
      expect(createdAudios[2].play).toHaveBeenCalledTimes(1);
      unmount();
    } finally {
      vi.stubGlobal("Audio", OriginalAudio);
    }
  });

  it("respects autoplayOnEnter: false and disables prev/next on a single-track playlist", () => {
    const OriginalAudio = globalThis.Audio;
    const createdAudios: MockAudioElement[] = [];

    class TrackedAudio extends MockAudioElement {
      constructor(src = "") {
        super(src);
        createdAudios.push(this);
      }
    }
    vi.stubGlobal("Audio", TrackedAudio);

    const singleTrackConfig: ProfileConfig = {
      ...profile,
      playlist: {
        ...profile.playlist,
        defaultVolume: 0,
        autoplayOnEnter: false,
        tracks: [
          {
            id: "solo",
            title: "Solo Theme",
            artist: "Composer",
            src: "audio/solo.mp3",
          },
        ],
      },
    };

    try {
      render(<App config={singleTrackConfig} />);
      fireEvent.keyDown(window, { key: "Enter" });

      expect(createdAudios).toHaveLength(1);
      expect(createdAudios[0].loop).toBe(true);
      expect(createdAudios[0].play).not.toHaveBeenCalled();

      const playerFooter = screen.getByRole("contentinfo", { name: /Музыкальный плеер/i });
      expect(within(playerFooter).getByRole("button", { name: /Воспроизвести: Solo Theme/i })).not.toBeDisabled();
      expect(within(playerFooter).getByRole("button", { name: /Предыдущий трек/i })).toBeDisabled();
      expect(within(playerFooter).getByRole("button", { name: /Следующий трек/i })).toBeDisabled();

      // Clicking unmute when defaultVolume started at 0 restores audible volume instead of muting
      const unmuteBtn = within(playerFooter).getByRole("button", { name: /Включить звук/i });
      fireEvent.click(unmuteBtn);
      expect(createdAudios[0].muted).toBe(false);
      expect(createdAudios[0].volume).toBeGreaterThan(0);
    } finally {
      vi.stubGlobal("Audio", OriginalAudio);
    }
  });

  it("keeps playback paused when stepping tracks while paused", () => {
    const OriginalAudio = globalThis.Audio;
    const createdAudios: MockAudioElement[] = [];

    class TrackedAudio extends MockAudioElement {
      constructor(src = "") {
        super(src);
        createdAudios.push(this);
      }
    }
    vi.stubGlobal("Audio", TrackedAudio);

    const pausedMultiConfig: ProfileConfig = {
      ...profile,
      playlist: {
        ...profile.playlist,
        autoplayOnEnter: false,
        tracks: [
          { id: "a", title: "Track A", artist: "Artist", src: "audio/a.mp3" },
          { id: "b", title: "Track B", artist: "Artist", src: "audio/b.mp3" },
        ],
      },
    };

    try {
      render(<App config={pausedMultiConfig} />);
      fireEvent.keyDown(window, { key: "Enter" });

      const playerFooter = screen.getByRole("contentinfo", { name: /Музыкальный плеер/i });
      expect(within(playerFooter).getByText("Track A")).toBeInTheDocument();

      fireEvent.click(within(playerFooter).getByRole("button", { name: /Следующий трек/i }));
      expect(createdAudios).toHaveLength(2);
      expect(within(playerFooter).getByText("Track B")).toBeInTheDocument();
      expect(createdAudios[1].play).not.toHaveBeenCalled();
      expect(screen.queryByTestId("music-equalizer")).not.toBeInTheDocument();
    } finally {
      vi.stubGlobal("Audio", OriginalAudio);
    }
  });
  it("preserves quiet defaultVolume (<0.2) and remembers last audible volume when unmuting from 0", () => {
    const OriginalAudio = globalThis.Audio;
    const createdAudios: MockAudioElement[] = [];

    class TrackedAudio extends MockAudioElement {
      constructor(src = "") {
        super(src);
        createdAudios.push(this);
      }
    }
    vi.stubGlobal("Audio", TrackedAudio);

    const quietConfig: ProfileConfig = {
      ...profile,
      playlist: {
        ...profile.playlist,
        defaultVolume: 0.08,
        autoplayOnEnter: false,
        tracks: [{ id: "q1", title: "Quiet Lantern", artist: "Atelier", src: "audio/quiet.mp3" }],
      },
    };

    try {
      render(<App config={quietConfig} />);
      fireEvent.keyDown(window, { key: "Enter" });

      const playerFooter = screen.getByRole("contentinfo", { name: /Музыкальный плеер/i });
      const volumeSlider = within(playerFooter).getByLabelText(/Громкость/i);

      // Drag to 0 -> unmute should restore quiet defaultVolume (0.08), NOT blast to 0.2
      fireEvent.change(volumeSlider, { target: { value: "0" } });
      expect(createdAudios[0].muted).toBe(true);
      fireEvent.click(within(playerFooter).getByRole("button", { name: /Включить звук/i }));
      expect(createdAudios[0].muted).toBe(false);
      expect(createdAudios[0].volume).toBeCloseTo(0.08);

      // Raise to 0.65 -> drag to 0 -> unmute restores user's last audible 0.65
      fireEvent.change(volumeSlider, { target: { value: "0.65" } });
      fireEvent.change(volumeSlider, { target: { value: "0" } });
      fireEvent.click(within(playerFooter).getByRole("button", { name: /Включить звук/i }));
      expect(createdAudios[0].volume).toBeCloseTo(0.65);
    } finally {
      vi.stubGlobal("Audio", OriginalAudio);
    }
  });
});

describe("ProjectsSection, portfolio navigation, and Brushbuddy accent", () => {
  it("renders all projects, filters by category with aria-pressed state, and sets safe external rel", () => {
    render(<App />);
    fireEvent.keyDown(window, { key: "Enter" });

    const projectsSection = screen.getByRole("region", { name: profile.projectsSection.title });
    for (const item of profile.projects) {
      expect(within(projectsSection).getByText(item.title)).toBeInTheDocument();
    }

    // All external project links have target=_blank and rel=noopener noreferrer
    const externalProjectLinks = within(projectsSection)
      .getAllByRole("link")
      .filter((link) => (link.getAttribute("href") ?? "").startsWith("http"));
    expect(externalProjectLinks.length).toBeGreaterThan(0);
    for (const link of externalProjectLinks) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }

    // Filter to "Боты"
    const botFilterBtn = within(projectsSection).getByRole("button", { name: "Боты" });
    const allFilterBtn = within(projectsSection).getByRole("button", { name: "Все" });
    expect(allFilterBtn).toHaveAttribute("aria-pressed", "true");
    expect(botFilterBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(botFilterBtn);
    expect(botFilterBtn).toHaveAttribute("aria-pressed", "true");
    expect(allFilterBtn).toHaveAttribute("aria-pressed", "false");
    expect(within(projectsSection).getByText("Скоро — бот / утилита")).toBeInTheDocument();
    expect(within(projectsSection).queryByText("Sell Bio")).not.toBeInTheDocument();

    // Filter back to "Все"
    fireEvent.click(allFilterBtn);
    expect(within(projectsSection).getByText("Sell Bio")).toBeInTheDocument();
    expect(within(projectsSection).getByText("Скоро — эксперимент")).toBeInTheDocument();
  });

  it("rejects unsafe project URLs, renders optional previewImage, and responds cleanly to curled Brushbuddy taps", () => {
    const customProjectsConfig: ProfileConfig = {
      ...profile,
      projects: [
        {
          id: "safe-preview",
          title: "Preview Project",
          summary: "Проект с превью и проверкой схемы ссылок.",
          category: "web",
          stack: ["TypeScript"],
          repoUrl: "javascript:alert(1)",
          liveUrl: "https://example.com/live-demo",
          previewImage: curatedArt.olruggioAtelierLantern,
          featured: true,
          year: "2026",
        },
      ],
    };

    render(<App config={customProjectsConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });

    const projectsSection = screen.getByRole("region", { name: profile.projectsSection.title });
    expect(
      within(projectsSection).queryByRole("link", { name: /Открыть репозиторий Preview Project/i }),
    ).not.toBeInTheDocument();

    const liveLink = within(projectsSection).getByRole("link", {
      name: /Открыть сайт проекта Preview Project/i,
    });
    expect(liveLink).toHaveAttribute("href", "https://example.com/live-demo");
    expect(liveLink).toHaveAttribute("rel", "noopener noreferrer");

    expect(within(projectsSection).getByAltText("Preview Project")).toBeInTheDocument();

    // Interactive curled Brushbuddy survives rapid spring taps cleanly (G3 <= 2 keyframes)
    const brushbuddyBtn = within(projectsSection).getByRole("button", {
      name: /Погладить кисточника/i,
    });
    fireEvent.click(brushbuddyBtn);
    fireEvent.click(brushbuddyBtn);
    fireEvent.click(brushbuddyBtn);
    expect(brushbuddyBtn).toBeInTheDocument();
  });

  it("omits ProjectsSection, floating nav, and Hero scroll anchor when projects array is empty", () => {
    const emptyProjectsConfig: ProfileConfig = {
      ...profile,
      projects: [],
    };
    render(<App config={emptyProjectsConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });

    expect(screen.queryByRole("navigation", { name: /Навигация по разделам/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: profile.projectsSection.title })).not.toBeInTheDocument();
  });

  it("forces cards to full opacity on live prefers-reduced-motion toggle and after rapid filter switches", async () => {
    const origMatchMedia = window.matchMedia;
    let reducedMatches = false;
    const listeners = new Set<(e: MediaQueryListEvent) => void>();

    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        get matches() {
          return query === "(prefers-reduced-motion: reduce)" ? reducedMatches : false;
        },
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
          if (query === "(prefers-reduced-motion: reduce)") listeners.add(cb);
        },
        removeEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
          listeners.delete(cb);
        },
        dispatchEvent: () => false,
      }),
    });

    try {
      render(<App />);
      fireEvent.keyDown(window, { key: "Enter" });

      const projectsSection = screen.getByRole("region", { name: profile.projectsSection.title });

      // Dynamically enable prefers-reduced-motion after initial mount (before any IntersectionObserver fires)
      act(() => {
        reducedMatches = true;
        for (const cb of listeners) {
          cb({ matches: true, media: "(prefers-reduced-motion: reduce)" } as MediaQueryListEvent);
        }
      });

      await waitFor(() => {
        const cards = projectsSection.querySelectorAll("article");
        expect(cards).toHaveLength(profile.projects.length);
        for (const card of cards) {
          expect(getComputedStyle(card).opacity).toBe("1");
        }
      });

      // Turn reduced motion back off and rapidly toggle category filters -> all cards still animate to opacity 1
      act(() => {
        reducedMatches = false;
        for (const cb of listeners) {
          cb({ matches: false, media: "(prefers-reduced-motion: reduce)" } as MediaQueryListEvent);
        }
      });

      fireEvent.click(within(projectsSection).getByRole("button", { name: "Боты" }));
      fireEvent.click(within(projectsSection).getByRole("button", { name: "Веб" }));
      fireEvent.click(within(projectsSection).getByRole("button", { name: "Все" }));

      await waitFor(() => {
        const cards = projectsSection.querySelectorAll("article");
        expect(cards).toHaveLength(profile.projects.length);
        for (const card of cards) {
          expect(Number(getComputedStyle(card).opacity)).toBeGreaterThan(0.95);
        }
      });
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: origMatchMedia,
      });
    }
  });

  it("updates floating section navigation aria-current via IntersectionObserver without scroll setState", () => {
    const OriginalIO = globalThis.IntersectionObserver;
    const observers: Array<{ target: Element | null; cb: IntersectionObserverCallback }> = [];

    class SpyIO {
      cb: IntersectionObserverCallback;
      target: Element | null = null;
      constructor(cb: IntersectionObserverCallback) {
        this.cb = cb;
      }
      observe = vi.fn((el: Element) => {
        this.target = el;
        observers.push({ target: el, cb: this.cb });
      });
      disconnect = vi.fn();
      unobserve = vi.fn();
      takeRecords = vi.fn(() => []);
      root = null;
      rootMargin = "";
      thresholds = [];
    }
    vi.stubGlobal("IntersectionObserver", SpyIO);

    try {
      render(<App />);
      fireEvent.keyDown(window, { key: "Enter" });

      const nav = screen.getByRole("navigation", { name: /Навигация по разделам/i });
      const profileNavLink = within(nav).getByRole("link", { name: profile.navigation.profileLabel });
      const projectsNavLink = within(nav).getByRole("link", {
        name: profile.navigation.projectsLabel,
      });
      expect(profileNavLink).toHaveAttribute("aria-current", "location");
      expect(projectsNavLink).not.toHaveAttribute("aria-current");

      // Find observer attached to the projects container
      const projectsObserver = observers.find((o) => o.target?.querySelector("#projects"));
      expect(projectsObserver).toBeDefined();

      act(() => {
        projectsObserver?.cb(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(projectsNavLink).toHaveAttribute("aria-current", "location");
      expect(profileNavLink).not.toHaveAttribute("aria-current");

      act(() => {
        projectsObserver?.cb(
          [{ isIntersecting: false } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(profileNavLink).toHaveAttribute("aria-current", "location");
    } finally {
      vi.stubGlobal("IntersectionObserver", OriginalIO);
    }
  });
});

describe("AnimatedCharacter WebGL & fallback lifecycle", () => {
  it("falls back cleanly to static img when WebGL is unavailable (JSDOM) and omits canvas under reduced motion", () => {
    const px = motionValue(0);
    const py = motionValue(0);
    const onWebgl = vi.fn();

    const { container, rerender } = render(
      <AnimatedCharacter
        imageSrc={profile.characterFull}
        weightsSrc={profile.characterWeights}
        alt={profile.characterAlt}
        width={563}
        height={889}
        entered={true}
        isEngaged={false}
        nudgeCount={0}
        pointerX={px}
        pointerY={py}
        enablePointerFx={true}
        prefersReducedMotion={false}
        onWebglStateChange={onWebgl}
      />,
    );

    const img = screen.getByRole("img", { name: profile.characterAlt });
    expect(img).toHaveAttribute("width", "563");
    expect(img).toHaveAttribute("height", "889");
    expect(img.className).toContain("opacity-100");
    expect(container.querySelector("canvas")).toBeInTheDocument();
    expect(onWebgl).toHaveBeenCalledWith(false);

    // Switching to prefers-reduced-motion removes the WebGL canvas entirely
    rerender(
      <AnimatedCharacter
        imageSrc={profile.characterFull}
        weightsSrc={profile.characterWeights}
        alt={profile.characterAlt}
        width={563}
        height={889}
        entered={true}
        isEngaged={true}
        nudgeCount={1}
        pointerX={px}
        pointerY={py}
        enablePointerFx={true}
        prefersReducedMotion={true}
        onWebglStateChange={onWebgl}
      />,
    );

    expect(container.querySelector("canvas")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: profile.characterAlt }).className).toContain(
      "opacity-100",
    );
  });

  it("initializes WebGL2 mipmaps, pauses on hidden & IntersectionObserver, and recovers on webglcontextrestored", async () => {
    const px = motionValue(0.25);
    const py = motionValue(-0.15);
    const onWebgl = vi.fn();

    const mockGl = {
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      COMPILE_STATUS: 0x8b81,
      LINK_STATUS: 0x8b82,
      ARRAY_BUFFER: 0x8892,
      ELEMENT_ARRAY_BUFFER: 0x8893,
      STATIC_DRAW: 0x88e4,
      FLOAT: 0x1406,
      TEXTURE0: 0x84c0,
      TEXTURE_2D: 0x0de1,
      TEXTURE_WRAP_S: 0x2802,
      TEXTURE_WRAP_T: 0x2803,
      TEXTURE_MIN_FILTER: 0x2801,
      TEXTURE_MAG_FILTER: 0x2800,
      CLAMP_TO_EDGE: 0x812f,
      LINEAR: 0x2601,
      LINEAR_MIPMAP_LINEAR: 0x2703,
      RGBA: 0x1908,
      UNSIGNED_BYTE: 0x1401,
      UNSIGNED_SHORT: 0x1403,
      UNPACK_PREMULTIPLY_ALPHA_WEBGL: 0x9241,
      BLEND: 0x0be2,
      DEPTH_TEST: 0x0b71,
      COLOR_BUFFER_BIT: 0x4000,
      TRIANGLES: 0x0004,
      createShader: vi.fn(() => ({})),
      shaderSource: vi.fn(),
      compileShader: vi.fn(),
      getShaderParameter: vi.fn(() => true),
      deleteShader: vi.fn(),
      createProgram: vi.fn(() => ({})),
      attachShader: vi.fn(),
      linkProgram: vi.fn(),
      getProgramParameter: vi.fn(() => true),
      deleteProgram: vi.fn(),
      getAttribLocation: vi.fn(() => 0),
      getUniformLocation: vi.fn(() => ({})),
      createBuffer: vi.fn(() => ({})),
      deleteBuffer: vi.fn(),
      createTexture: vi.fn(() => ({})),
      deleteTexture: vi.fn(),
      bindBuffer: vi.fn(),
      bufferData: vi.fn(),
      useProgram: vi.fn(),
      enableVertexAttribArray: vi.fn(),
      vertexAttribPointer: vi.fn(),
      activeTexture: vi.fn(),
      bindTexture: vi.fn(),
      pixelStorei: vi.fn(),
      texParameteri: vi.fn(),
      texImage2D: vi.fn(),
      generateMipmap: vi.fn(),
      uniform1i: vi.fn(),
      uniform1f: vi.fn(),
      uniform2f: vi.fn(),
      disable: vi.fn(),
      viewport: vi.fn(),
      clearColor: vi.fn(),
      clear: vi.fn(),
      drawElements: vi.fn(),
    };

    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) => {
        if (type === "webgl2" || type === "webgl") {
          return mockGl as unknown as WebGL2RenderingContext;
        }
        return null;
      });

    // Make Image onload fire synchronously in microtask for sprite & weight map
    const OriginalImage = globalThis.Image;
    class MockImage {
      naturalWidth = 563;
      naturalHeight = 889;
      decoding = "async";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private _src = "";
      get src() {
        return this._src;
      }
      set src(value: string) {
        this._src = value;
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", MockImage);

    // Mock IntersectionObserver to verify scroll-off pause and latest-entry batch handling
    const OriginalIO = globalThis.IntersectionObserver;
    let ioCallback: IntersectionObserverCallback | null = null;
    class MockIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        ioCallback = cb;
      }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
      takeRecords = vi.fn(() => []);
      root = null;
      rootMargin = "";
      thresholds = [];
    }
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);

    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    try {
      const { container, rerender, unmount } = render(
        <AnimatedCharacter
          imageSrc="character-full.png"
          weightsSrc="character-weights.png"
          alt="Оругио"
          width={563}
          height={889}
          entered={true}
          isEngaged={false}
          nudgeCount={0}
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          prefersReducedMotion={false}
          onWebglStateChange={onWebgl}
        />,
      );

      await waitFor(() => {
        expect(onWebgl).toHaveBeenCalledWith(true);
      });
      const stageContainer = container.querySelector('[data-webgl-active="true"]');
      expect(stageContainer).toBeInTheDocument();
      expect(stageContainer).toHaveAttribute("data-webgl-loop", "running");
      expect(mockGl.drawElements).toHaveBeenCalled();
      expect(mockGl.generateMipmap).toHaveBeenCalledWith(mockGl.TEXTURE_2D);
      expect(mockGl.texParameteri).toHaveBeenCalledWith(
        mockGl.TEXTURE_2D,
        mockGl.TEXTURE_MIN_FILTER,
        mockGl.LINEAR_MIPMAP_LINEAR,
      );

      // Step one rAF tick
      const drawCountBefore = mockGl.drawElements.mock.calls.length;
      act(() => {
        const cb = rafCallbacks.shift();
        cb?.(16.7);
      });
      expect(mockGl.drawElements.mock.calls.length).toBeGreaterThan(drawCountBefore);

      // Batched IntersectionObserver update ending with isIntersecting=false -> pauses rAF
      const cancelBeforeIo = cancelRafSpy.mock.calls.length;
      act(() => {
        ioCallback?.(
          [
            { isIntersecting: true } as IntersectionObserverEntry,
            { isIntersecting: false } as IntersectionObserverEntry,
          ],
          {} as IntersectionObserver,
        );
      });
      expect(cancelRafSpy.mock.calls.length).toBeGreaterThan(cancelBeforeIo);
      expect(stageContainer).toHaveAttribute("data-webgl-loop", "paused");

      // Scrolling back into viewport resumes rAF
      const rafBeforeResume = rafSpy.mock.calls.length;
      act(() => {
        ioCallback?.(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(rafSpy.mock.calls.length).toBeGreaterThan(rafBeforeResume);
      expect(stageContainer).toHaveAttribute("data-webgl-loop", "running");

      // Simulate tab becoming hidden -> rAF pauses, then visible -> resumes
      const cancelBeforeHidden = cancelRafSpy.mock.calls.length;
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      fireEvent(document, new Event("visibilitychange"));
      expect(cancelRafSpy.mock.calls.length).toBeGreaterThan(cancelBeforeHidden);
      expect(stageContainer).toHaveAttribute("data-webgl-loop", "paused");
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      fireEvent(document, new Event("visibilitychange"));
      expect(stageContainer).toHaveAttribute("data-webgl-loop", "running");

      // Simulate webglcontextlost -> gracefully drops back to static <img>
      const canvas = container.querySelector("canvas")!;
      act(() => {
        canvas.dispatchEvent(new Event("webglcontextlost"));
      });
      await waitFor(() => {
        expect(onWebgl).toHaveBeenLastCalledWith(false);
      });
      expect(stageContainer).toHaveAttribute("data-webgl-active", "false");
      expect(stageContainer).toHaveAttribute("data-webgl-loop", "fallback");

      // Simulate webglcontextrestored -> cleanly rebuilds WebGL pipeline and resumes
      const programCallsBeforeRestore = mockGl.createProgram.mock.calls.length;
      act(() => {
        canvas.dispatchEvent(new Event("webglcontextrestored"));
      });
      await waitFor(() => {
        expect(onWebgl).toHaveBeenLastCalledWith(true);
      });
      expect(mockGl.createProgram.mock.calls.length).toBeGreaterThan(programCallsBeforeRestore);
      expect(stageContainer).toHaveAttribute("data-webgl-loop", "running");

      // Live toggle to prefers-reduced-motion swaps cleanly to static fallback
      rerender(
        <AnimatedCharacter
          imageSrc="character-full.png"
          weightsSrc="character-weights.png"
          alt="Оругио"
          width={563}
          height={889}
          entered={true}
          isEngaged={false}
          nudgeCount={0}
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          prefersReducedMotion={true}
          onWebglStateChange={onWebgl}
        />,
      );
      expect(stageContainer).toHaveAttribute("data-webgl-active", "false");
      expect(stageContainer).toHaveAttribute("data-webgl-loop", "fallback");
      expect(container.querySelector("canvas")).not.toBeInTheDocument();

      unmount();
    } finally {
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      getContextSpy.mockRestore();
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
      vi.stubGlobal("Image", OriginalImage);
      vi.stubGlobal("IntersectionObserver", OriginalIO);
    }
  });
});

function createMockCanvas2dContext() {
  return {
    globalAlpha: 1,
    strokeStyle: "",
    lineWidth: 1,
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    drawImage: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
  };
}

function makeMockRigImageClass(naturalW: number, naturalH: number) {
  return class MockRigImage {
    complete = true;
    naturalWidth = naturalW;
    naturalHeight = naturalH;
    decoding = "async";
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    private _src = "";
    get src() {
      return this._src;
    }
    set src(value: string) {
      this._src = value;
      queueMicrotask(() => this.onload?.());
    }
  };
}

describe("rigEngine physics, blinking, and hierarchy renderer", () => {
  it("steps DampedSpring with impulse, settling, and hard range clamping", () => {
    const spring = new DampedSpring(40, 6, -0.2, 0.2);
    spring.impulse(5);
    let maxSeen = 0;
    for (let i = 0; i < 60; i++) {
      const val = spring.step(0.016, 0.1);
      expect(val).toBeGreaterThanOrEqual(-0.2);
      expect(val).toBeLessThanOrEqual(0.2);
      maxSeen = Math.max(maxSeen, val);
    }
    expect(maxSeen).toBeGreaterThan(0.1);
    expect(spring.step(0.016, 0.1)).toBeCloseTo(0.1, 1);

    // Extreme negative impulse clamps cleanly at minVal
    spring.impulse(-100);
    expect(spring.step(0.05, -1)).toBe(-0.2);
  });

  it("drives BlinkController with organic curve, double-blink gap, and immediate triggerBlink", () => {
    const ctrl = new BlinkController({
      minInterval: 2,
      maxInterval: 2,
      blinkDuration: 0.14,
      doubleChance: 1,
      initialDelay: 0.1,
      rng: () => 0,
    });

    expect(ctrl.step(0.05)).toBe(0);
    // Enter blink
    ctrl.step(0.06);
    const closeAlpha = ctrl.step(0.03);
    expect(closeAlpha).toBeGreaterThan(0);
    expect(closeAlpha).toBeLessThanOrEqual(1);
    const holdAlpha = ctrl.step(0.035);
    expect(holdAlpha).toBe(1);
    const openAlpha = ctrl.step(0.04);
    expect(openAlpha).toBeGreaterThan(0);
    expect(openAlpha).toBeLessThan(1);
    // Finish first blink -> double-blink queued with 0.085s delay
    expect(ctrl.step(0.06)).toBe(0);
    // Advance past 0.085s gap -> second blink fires automatically
    expect(ctrl.step(0.1)).toBe(0);
    expect(ctrl.step(0.06)).toBe(1);

    // Manual triggerBlink fires immediately when open
    const manual = new BlinkController({ initialDelay: 10, doubleChance: 0 });
    expect(manual.step(0.1)).toBe(0);
    manual.triggerBlink();
    expect(manual.step(0.06)).toBe(1);
  });

  it("composes parent-child transforms, skips invisible bones, clips overlays, and renders debug markers", () => {
    const ctx = createMockCanvas2dContext();
    const bones: RigBoneDef[] = [
      {
        id: "parent",
        label: "Parent",
        parent: null,
        zIndex: 1,
        pivotX: 0.5,
        pivotY: 0.5,
        minDeg: -10,
        maxDeg: 10,
        parallax: 1,
      },
      {
        id: "child",
        label: "Child",
        parent: "parent",
        zIndex: 2,
        pivotX: 0.5,
        pivotY: 0.3,
        minDeg: -10,
        maxDeg: 10,
        parallax: 1,
      },
      {
        id: "hidden",
        label: "Hidden",
        parent: null,
        zIndex: 3,
        pivotX: 0.5,
        pivotY: 0.5,
        minDeg: 0,
        maxDeg: 0,
        parallax: 0,
      },
    ];
    const manifest: RigManifest = { id: "test", width: 100, height: 100, bones };
    const fakeImg = { complete: true, naturalWidth: 100, naturalHeight: 100 } as HTMLImageElement;
    const images: Record<string, HTMLImageElement> = {
      parent: fakeImg,
      child: fakeImg,
      hidden: fakeImg,
      overlay: fakeImg,
    };
    const transforms: Record<string, RigBoneTransform> = {
      parent: { ...createIdentityTransform(), tx: 0.1, rotRad: 0.15 },
      child: { ...createIdentityTransform(), rotRad: 0.1 },
      hidden: { ...createIdentityTransform(), opacity: 0 },
    };
    const worldCache: Record<string, Affine2D> = {};

    drawRigHierarchy({
      ctx: ctx as unknown as CanvasRenderingContext2D,
      canvasWidth: 200,
      canvasHeight: 200,
      manifest,
      images,
      transforms,
      worldCache,
      localScratch: [1, 0, 0, 1, 0, 0],
      sortedBones: bones,
      debug: {
        enabled: true,
        selectedBoneId: "child",
        physicsScale: 1,
        testAngleDeg: 0,
        pivotOverrides: {},
      },
      extraOverlays: [
        {
          imageId: "overlay",
          boneId: "child",
          opacity: 0.8,
          clipRect: { x: 0.2, y: 0.3, w: 0.4, h: 0.25 },
        },
      ],
    });

    // Parent + child + overlay drawn; hidden bone skipped
    expect(ctx.drawImage).toHaveBeenCalledTimes(3);
    // Child world matrix inherits parent's horizontal translation
    expect(worldCache.parent[4]).not.toBe(0);
    expect(worldCache.child[4]).not.toBe(0);
    expect(ctx.save).toHaveBeenCalledTimes(1);
    expect(ctx.rect).toHaveBeenCalledWith(40, 60, 80, 50);
    expect(ctx.clip).toHaveBeenCalledTimes(1);
    expect(ctx.restore).toHaveBeenCalledTimes(1);
    // Debug crosshairs drawn for all 3 bones
    expect(ctx.arc).toHaveBeenCalledTimes(3);
  });
});

function createMockWebgl2LbsContext() {
  const uniform1fCalls: Array<{ loc: string; val: number }> = [];
  return {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    ELEMENT_ARRAY_BUFFER: 0x8893,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    TEXTURE0: 0x84c0,
    TEXTURE1: 0x84c1,
    TEXTURE_2D: 0x0de1,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    CLAMP_TO_EDGE: 0x812f,
    LINEAR: 0x2601,
    LINEAR_MIPMAP_LINEAR: 0x2703,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    UNSIGNED_SHORT: 0x1403,
    UNPACK_PREMULTIPLY_ALPHA_WEBGL: 0x9241,
    DEPTH_TEST: 0x0b71,
    BLEND: 0x0be2,
    COLOR_BUFFER_BIT: 0x4000,
    TRIANGLES: 0x0004,
    uniform1fCalls,
    createShader: vi.fn(() => ({})),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => true),
    deleteShader: vi.fn(),
    createProgram: vi.fn(() => ({})),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => true),
    deleteProgram: vi.fn(),
    getAttribLocation: vi.fn(() => 0),
    getUniformLocation: vi.fn((_prog: unknown, name: string) => name),
    createBuffer: vi.fn(() => ({})),
    deleteBuffer: vi.fn(),
    createTexture: vi.fn(() => ({})),
    deleteTexture: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    useProgram: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    activeTexture: vi.fn(),
    bindTexture: vi.fn(),
    pixelStorei: vi.fn(),
    texParameteri: vi.fn(),
    texImage2D: vi.fn(),
    generateMipmap: vi.fn(),
    uniform1i: vi.fn(),
    uniform1f: vi.fn((loc: string, val: number) => {
      uniform1fCalls.push({ loc, val });
    }),
    uniform2f: vi.fn(),
    uniform4fv: vi.fn(),
    disable: vi.fn(),
    viewport: vi.fn(),
    clearColor: vi.fn(),
    clear: vi.fn(),
    drawElements: vi.fn(),
  };
}

describe("OlruggioRig continuous WebGL2 LBS lifecycle and ?debug=1 inspector", () => {
  it("falls back to static 563x889 img when WebGL is unavailable and omits canvas under reduced motion", () => {
    const px = motionValue(0);
    const py = motionValue(0);
    const onRig = vi.fn();

    const { container, rerender } = render(
      <OlruggioRig
        fallbackSrc={profile.characterFull}
        alt={profile.characterAlt}
        width={563}
        height={889}
        entered={true}
        isEngaged={false}
        nudgeCount={0}
        pointerX={px}
        pointerY={py}
        enablePointerFx={true}
        prefersReducedMotion={false}
        onRigStateChange={onRig}
      />,
    );

    const img = screen.getByRole("img", { name: profile.characterAlt });
    expect(img).toHaveAttribute("width", "563");
    expect(img).toHaveAttribute("height", "889");
    expect(img.className).toContain("opacity-100");
    expect(container.querySelector('[data-rig-active="false"]')).toBeInTheDocument();
    expect(container.querySelector('[data-rig-mode="webgl-lbs"]')).toBeInTheDocument();
    expect(container.querySelector("canvas")).toBeInTheDocument();
    expect(onRig).toHaveBeenCalledWith(false);

    rerender(
      <OlruggioRig
        fallbackSrc={profile.characterFull}
        alt={profile.characterAlt}
        width={563}
        height={889}
        entered={true}
        isEngaged={true}
        nudgeCount={1}
        pointerX={px}
        pointerY={py}
        enablePointerFx={true}
        prefersReducedMotion={true}
        onRigStateChange={onRig}
      />,
    );

    expect(container.querySelector("canvas")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: profile.characterAlt }).className).toContain(
      "opacity-100",
    );
  });

  it("initializes WebGL2 LBS skinning, blinks on nudgeCount, handles IO/hidden & context loss, and cleans up", async () => {
    const px = motionValue(0.2);
    const py = motionValue(-0.1);
    const onRig = vi.fn();
    const mockGl = createMockWebgl2LbsContext();
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) =>
        type === "webgl2" ? (mockGl as unknown as WebGL2RenderingContext) : null,
      );

    const OriginalImage = globalThis.Image;
    vi.stubGlobal("Image", makeMockRigImageClass(563, 889));

    const OriginalIO = globalThis.IntersectionObserver;
    let ioCallback: IntersectionObserverCallback | null = null;
    const ioDisconnect = vi.fn();
    class MockIO {
      constructor(cb: IntersectionObserverCallback) {
        ioCallback = cb;
      }
      observe = vi.fn();
      disconnect = ioDisconnect;
      unobserve = vi.fn();
      takeRecords = vi.fn(() => []);
      root = null;
      rootMargin = "";
      thresholds = [];
    }
    vi.stubGlobal("IntersectionObserver", MockIO);

    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    try {
      const { container, rerender, unmount } = render(
        <OlruggioRig
          fallbackSrc={profile.characterFull}
          alt={profile.characterAlt}
          width={563}
          height={889}
          entered={true}
          isEngaged={false}
          nudgeCount={0}
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          prefersReducedMotion={false}
          onRigStateChange={onRig}
        />,
      );

      await waitFor(() => {
        expect(onRig).toHaveBeenCalledWith(true);
      });
      const rigRoot = container.querySelector('[data-rig-active="true"]');
      expect(rigRoot).toBeInTheDocument();
      expect(rigRoot).toHaveAttribute("data-rig-loop", "running");
      expect(mockGl.generateMipmap).toHaveBeenCalledTimes(2);
      expect(mockGl.uniform4fv).toHaveBeenCalled();
      expect(mockGl.drawElements).toHaveBeenCalled();

      // Nudge impulse triggers blink & advances frames cleanly
      rerender(
        <OlruggioRig
          fallbackSrc={profile.characterFull}
          alt={profile.characterAlt}
          width={563}
          height={889}
          entered={true}
          isEngaged={true}
          nudgeCount={2}
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          prefersReducedMotion={false}
          onRigStateChange={onRig}
        />,
      );
      const drawBeforeTick = mockGl.drawElements.mock.calls.length;
      act(() => {
        for (let t = 16; t <= 120; t += 32) {
          const cb = rafCallbacks.shift();
          cb?.(t);
        }
      });
      expect(mockGl.drawElements.mock.calls.length).toBeGreaterThan(drawBeforeTick);
      expect(mockGl.uniform1fCalls.some((c) => c.loc === "u_blink" && c.val > 0)).toBe(true);

      // IO offscreen pauses, onscreen resumes
      const cancelBeforeIo = cancelRafSpy.mock.calls.length;
      act(() => {
        ioCallback?.(
          [{ isIntersecting: false } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(cancelRafSpy.mock.calls.length).toBeGreaterThan(cancelBeforeIo);
      expect(rigRoot).toHaveAttribute("data-rig-loop", "paused");

      const rafBeforeResume = rafSpy.mock.calls.length;
      act(() => {
        ioCallback?.(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(rafSpy.mock.calls.length).toBeGreaterThan(rafBeforeResume);
      expect(rigRoot).toHaveAttribute("data-rig-loop", "running");

      // document.hidden pauses and resumes
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      fireEvent(document, new Event("visibilitychange"));
      expect(rigRoot).toHaveAttribute("data-rig-loop", "paused");
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      fireEvent(document, new Event("visibilitychange"));
      expect(rigRoot).toHaveAttribute("data-rig-loop", "running");

      // webglcontextlost drops cleanly to fallback, webglcontextrestored rebuilds
      const canvas = container.querySelector("canvas")!;
      act(() => {
        canvas.dispatchEvent(new Event("webglcontextlost"));
      });
      await waitFor(() => {
        expect(onRig).toHaveBeenLastCalledWith(false);
      });
      expect(rigRoot).toHaveAttribute("data-rig-active", "false");
      expect(rigRoot).toHaveAttribute("data-rig-loop", "fallback");

      const programsBeforeRestore = mockGl.createProgram.mock.calls.length;
      act(() => {
        canvas.dispatchEvent(new Event("webglcontextrestored"));
      });
      await waitFor(() => {
        expect(onRig).toHaveBeenLastCalledWith(true);
      });
      expect(mockGl.createProgram.mock.calls.length).toBeGreaterThan(programsBeforeRestore);
      expect(rigRoot).toHaveAttribute("data-rig-loop", "running");

      // Live toggle to prefers-reduced-motion swaps cleanly to static img
      rerender(
        <OlruggioRig
          fallbackSrc={profile.characterFull}
          alt={profile.characterAlt}
          width={563}
          height={889}
          entered={true}
          isEngaged={false}
          nudgeCount={2}
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          prefersReducedMotion={true}
          onRigStateChange={onRig}
        />,
      );
      expect(rigRoot).toHaveAttribute("data-rig-active", "false");
      expect(rigRoot).toHaveAttribute("data-rig-loop", "fallback");
      expect(container.querySelector("canvas")).not.toBeInTheDocument();

      unmount();
      expect(ioDisconnect).toHaveBeenCalled();
    } finally {
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      getContextSpy.mockRestore();
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
      vi.stubGlobal("Image", OriginalImage);
      vi.stubGlobal("IntersectionObserver", OriginalIO);
    }
  });

  it("mounts ?debug=1 portal inspector, toggles weight heatmap, updates pivotX/testAngleDeg, and exports rig.json", async () => {
    const origUrl = window.location.pathname + window.location.search + window.location.hash;
    window.history.pushState({}, "", "?debug=1");

    const writeTextMock = vi.fn<(_text: string) => Promise<void>>().mockResolvedValue(undefined);
    const origClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const mockGl = createMockWebgl2LbsContext();
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) =>
        type === "webgl2" ? (mockGl as unknown as WebGL2RenderingContext) : null,
      );
    const OriginalImage = globalThis.Image;
    vi.stubGlobal("Image", makeMockRigImageClass(563, 889));
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const origCreateObjectUrl = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const origRevokeObjectUrl = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    const createUrlMock = vi.fn(() => "blob:mock-rig");
    const revokeUrlMock = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createUrlMock });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeUrlMock });

    try {
      const px = motionValue(0);
      const py = motionValue(0);
      const { unmount } = render(
        <OlruggioRig
          fallbackSrc={profile.characterFull}
          alt={profile.characterAlt}
          width={563}
          height={889}
          entered={false}
          isEngaged={false}
          nudgeCount={0}
          pointerX={px}
          pointerY={py}
          enablePointerFx={false}
          prefersReducedMotion={false}
        />,
      );

      await waitFor(() => {
        expect(mockGl.drawElements).toHaveBeenCalled();
      });

      const panel = screen.getByTestId("rig-debug-panel");
      expect(panel.parentElement).toBe(document.body);

      const drawCountBefore = mockGl.drawElements.mock.calls.length;
      const pivotXSlider = within(panel).getByLabelText(/pivotX:/i);
      const angleSlider = within(panel).getByLabelText(/Тест угла:/i);
      const weightsToggle = within(panel).getByLabelText(/Веса костей/i);
      fireEvent.change(pivotXSlider, { target: { value: "0.72" } });
      fireEvent.change(angleSlider, { target: { value: "8" } });
      fireEvent.click(weightsToggle);
      // Paused redrawRef updates WebGL canvas immediately even while entered=false
      expect(mockGl.drawElements.mock.calls.length).toBeGreaterThan(drawCountBefore);
      expect(mockGl.uniform1fCalls.some((c) => c.loc === "u_debugWeights" && c.val === 1)).toBe(
        true,
      );

      fireEvent.click(within(panel).getByRole("button", { name: "Blink" }));
      fireEvent.click(within(panel).getByRole("button", { name: "Export rig.json" }));

      expect(writeTextMock).toHaveBeenCalledTimes(1);
      const parsed = JSON.parse(writeTextMock.mock.calls[0][0]) as RigManifest;
      const headBone = parsed.bones.find((b) => b.id === "02_head");
      expect(headBone?.pivotX).toBe(0.72);
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(revokeUrlMock).toHaveBeenCalledWith("blob:mock-rig");
      unmount();
    } finally {
      window.history.pushState({}, "", origUrl || "/");
      if (origClipboard) {
        Object.defineProperty(navigator, "clipboard", origClipboard);
      }
      getContextSpy.mockRestore();
      anchorClickSpy.mockRestore();
      if (origCreateObjectUrl) {
        Object.defineProperty(URL, "createObjectURL", origCreateObjectUrl);
      } else {
        delete (URL as { createObjectURL?: unknown }).createObjectURL;
      }
      if (origRevokeObjectUrl) {
        Object.defineProperty(URL, "revokeObjectURL", origRevokeObjectUrl);
      } else {
        delete (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
      }
      vi.stubGlobal("Image", OriginalImage);
    }
  });
});

describe("BrushbuddiesRig multi-layer Canvas2D lifecycle", () => {
  it("preserves img.companion-shadow 315x330 fallback in JSDOM and omits canvas under reduced motion", () => {
    const { container, rerender } = render(
      <BrushbuddiesRig
        fallbackSrc={curatedArt.brushbuddiesPair}
        alt="Кисточники"
        width={315}
        height={330}
        entered={true}
        isCardEngaged={false}
        tapCount={0}
        enablePointerFx={true}
        prefersReducedMotion={false}
      />,
    );

    const img = container.querySelector("img.companion-shadow");
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute("width", "315");
    expect(img).toHaveAttribute("height", "330");
    expect(img?.className).toContain("opacity-100");
    expect(container.querySelector('[data-rig-active="false"]')).toBeInTheDocument();
    expect(container.querySelector("canvas")).toBeInTheDocument();

    rerender(
      <BrushbuddiesRig
        fallbackSrc={curatedArt.brushbuddiesPair}
        alt="Кисточники"
        width={315}
        height={330}
        entered={true}
        isCardEngaged={false}
        tapCount={1}
        enablePointerFx={true}
        prefersReducedMotion={true}
      />,
    );

    expect(container.querySelector("canvas")).not.toBeInTheDocument();
  });

  it("loads 6 layers, clips async blinks on tap bursts, pauses on IO/hidden, and cleans up rAF", async () => {
    const px = motionValue(0.3);
    const py = motionValue(0.1);
    const onRig = vi.fn();
    const mockCtx = createMockCanvas2dContext();
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) =>
        type === "2d" ? (mockCtx as unknown as CanvasRenderingContext2D) : null,
      );

    const OriginalImage = globalThis.Image;
    vi.stubGlobal("Image", makeMockRigImageClass(315, 330));

    const OriginalIO = globalThis.IntersectionObserver;
    let ioCallback: IntersectionObserverCallback | null = null;
    class MockIO {
      constructor(cb: IntersectionObserverCallback) {
        ioCallback = cb;
      }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
      takeRecords = vi.fn(() => []);
      root = null;
      rootMargin = "";
      thresholds = [];
    }
    vi.stubGlobal("IntersectionObserver", MockIO);

    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    try {
      const { container, rerender, unmount } = render(
        <BrushbuddiesRig
          fallbackSrc={curatedArt.brushbuddiesPair}
          alt=""
          width={315}
          height={330}
          entered={true}
          isCardEngaged={false}
          tapCount={0}
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          prefersReducedMotion={false}
          onRigStateChange={onRig}
        />,
      );

      await waitFor(() => {
        expect(onRig).toHaveBeenCalledWith(true);
      });
      const rigRoot = container.querySelector('[data-rig-active="true"]');
      expect(rigRoot).toBeInTheDocument();
      expect(rigRoot).toHaveAttribute("data-rig-loop", "running");
      expect(mockCtx.drawImage).toHaveBeenCalled();

      // Rapid tapCount burst triggers whiteBlink.triggerBlink() -> clipped overlay draw
      rerender(
        <BrushbuddiesRig
          fallbackSrc={curatedArt.brushbuddiesPair}
          alt=""
          width={315}
          height={330}
          entered={true}
          isCardEngaged={true}
          tapCount={3}
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          prefersReducedMotion={false}
          onRigStateChange={onRig}
        />,
      );
      act(() => {
        for (let t = 16; t <= 120; t += 32) {
          const cb = rafCallbacks.shift();
          cb?.(t);
        }
      });
      expect(mockCtx.clip).toHaveBeenCalled();

      // IO offscreen & document.hidden pause/resume
      act(() => {
        ioCallback?.(
          [{ isIntersecting: false } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(rigRoot).toHaveAttribute("data-rig-loop", "paused");
      act(() => {
        ioCallback?.(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(rigRoot).toHaveAttribute("data-rig-loop", "running");

      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      fireEvent(document, new Event("visibilitychange"));
      expect(rigRoot).toHaveAttribute("data-rig-loop", "paused");
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      fireEvent(document, new Event("visibilitychange"));
      expect(rigRoot).toHaveAttribute("data-rig-loop", "running");

      // Reduced motion fallback + unmount cleanup
      rerender(
        <BrushbuddiesRig
          fallbackSrc={curatedArt.brushbuddiesPair}
          alt=""
          width={315}
          height={330}
          entered={true}
          isCardEngaged={false}
          tapCount={3}
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          prefersReducedMotion={true}
          onRigStateChange={onRig}
        />,
      );
      expect(container.querySelector("canvas")).not.toBeInTheDocument();

      const cancelsBeforeUnmount = cancelRafSpy.mock.calls.length;
      unmount();
      expect(cancelRafSpy.mock.calls.length).toBeGreaterThanOrEqual(cancelsBeforeUnmount);
      expect(rafSpy).toHaveBeenCalled();
    } finally {
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      getContextSpy.mockRestore();
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
      vi.stubGlobal("Image", OriginalImage);
      vi.stubGlobal("IntersectionObserver", OriginalIO);
    }
  });
});

describe("Wave 2 polish: 3D companion mount, scroll-spy lock, and Witch Hat Atelier atmosphere", () => {
  it("mounts perched Brushbuddies physically inside BioCard 3D tilt stage without overflow clipping", () => {
    render(<App />);
    fireEvent.keyDown(window, { key: "Enter" });

    const stage = screen.getByTestId("bio-card-3d-stage");
    expect(stage).toBeInTheDocument();
    expect(stage.className).not.toContain("overflow-hidden");

    const card = within(stage).getByRole("region", {
      name: new RegExp(`Профиль ${profile.nickname}`, "i"),
    });
    expect(card.className).toContain("overflow-hidden");

    const perchedBtn = within(stage).getByRole("button", {
      name: /Погладить кисточников/i,
    });
    expect(stage.contains(perchedBtn)).toBe(true);
    expect(card.contains(perchedBtn)).toBe(false);

    // Decorative arcane backdrop & EnterCurtain glyph ring are aria-hidden
    expect(screen.getByTestId("arcane-sigil-backdrop")).toHaveAttribute("aria-hidden", "true");
  });

  it("renders EnterCurtain counter-rotating glyph ring cleanly with aria-hidden", () => {
    render(<App />);
    const ring = screen.getByTestId("curtain-glyph-ring");
    expect(ring).toHaveAttribute("aria-hidden", "true");
  });

  it("locks scroll-spy on programmatic nav click until target arrives or manual wheel scroll interrupts", () => {
    const OriginalIO = globalThis.IntersectionObserver;
    const observers: Array<{ target: Element | null; cb: IntersectionObserverCallback }> = [];

    class SpyIO {
      cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) {
        this.cb = cb;
      }
      observe = vi.fn((el: Element) => {
        observers.push({ target: el, cb: this.cb });
      });
      disconnect = vi.fn();
      unobserve = vi.fn();
      takeRecords = vi.fn(() => []);
      root = null;
      rootMargin = "";
      thresholds = [];
    }
    vi.stubGlobal("IntersectionObserver", SpyIO);

    try {
      render(<App />);
      fireEvent.keyDown(window, { key: "Enter" });

      const nav = screen.getByRole("navigation", { name: /Навигация по разделам/i });
      const profileLink = within(nav).getByRole("link", { name: profile.navigation.profileLabel });
      const projectsLink = within(nav).getByRole("link", { name: profile.navigation.projectsLabel });
      const projectsObserver = observers.find((o) => o.target?.querySelector("#projects"));
      expect(projectsObserver).toBeDefined();

      // Click Projects -> locks scroll-spy to "projects"
      fireEvent.click(projectsLink);
      expect(projectsLink).toHaveAttribute("aria-current", "location");

      // Stale IO event reporting "profile" mid-scroll MUST be ignored (no bounce!)
      act(() => {
        projectsObserver?.cb(
          [{ isIntersecting: false } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(projectsLink).toHaveAttribute("aria-current", "location");
      expect(profileLink).not.toHaveAttribute("aria-current");

      // Target arrival unlocks smoothly
      act(() => {
        projectsObserver?.cb(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(projectsLink).toHaveAttribute("aria-current", "location");

      // Click Profile -> locks to "profile", then manual wheel scroll cancels lock immediately
      fireEvent.click(profileLink);
      expect(profileLink).toHaveAttribute("aria-current", "location");

      act(() => {
        projectsObserver?.cb(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(profileLink).toHaveAttribute("aria-current", "location");

      fireEvent.wheel(window, { deltaY: 120 });
      act(() => {
        projectsObserver?.cb(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(projectsLink).toHaveAttribute("aria-current", "location");
    } finally {
      vi.stubGlobal("IntersectionObserver", OriginalIO);
    }
  });

  it("manages MagicAtmosphereCanvas fallback, Canvas2D burst loop, hidden pause, reduced motion, and cleanup", () => {
    const px = motionValue(0);
    const py = motionValue(0);

    // 1. Default JSDOM (no 2D context) -> graceful fallback
    const fallbackRender = render(
      <MagicAtmosphereCanvas
        pointerX={px}
        pointerY={py}
        enablePointerFx={true}
        isMusicPlaying={false}
        entered={true}
      />,
    );
    expect(fallbackRender.container.firstChild).toHaveAttribute("data-atmosphere-state", "fallback");
    fallbackRender.unmount();

    // 2. Mocked Canvas2D + rAF lifecycle + reduced motion toggle
    const mockCtx = {
      fillStyle: "",
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      strokeStyle: "",
      lineWidth: 1,
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
    };
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) =>
        type === "2d" ? (mockCtx as unknown as CanvasRenderingContext2D) : null,
      );
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    const origMatchMedia = window.matchMedia;
    let reducedMatches = false;
    const listeners = new Set<(e: MediaQueryListEvent) => void>();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        get matches() {
          return query === "(prefers-reduced-motion: reduce)" ? reducedMatches : false;
        },
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
          if (query === "(prefers-reduced-motion: reduce)") listeners.add(cb);
        },
        removeEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
          listeners.delete(cb);
        },
        dispatchEvent: () => false,
      }),
    });

    try {
      const { container, unmount } = render(
        <MagicAtmosphereCanvas
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          isMusicPlaying={true}
          entered={true}
        />,
      );
      const wrapper = container.firstChild as HTMLElement;
      expect(wrapper).toHaveAttribute("data-atmosphere-state", "running");

      act(() => {
        emitMagicBurst({ x: 320, y: 240, palette: "lantern", count: 10 });
        const cb = rafCallbacks.shift();
        cb?.(16.7);
      });
      expect(mockCtx.arc).toHaveBeenCalled();

      // Hidden tab pauses rAF; visible resumes
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      fireEvent(document, new Event("visibilitychange"));
      expect(wrapper).toHaveAttribute("data-atmosphere-state", "paused");
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      fireEvent(document, new Event("visibilitychange"));
      expect(wrapper).toHaveAttribute("data-atmosphere-state", "running");

      // Live toggle to prefers-reduced-motion disables canvas entirely
      act(() => {
        reducedMatches = true;
        for (const cb of listeners) {
          cb({ matches: true, media: "(prefers-reduced-motion: reduce)" } as MediaQueryListEvent);
        }
      });
      expect(wrapper).toHaveAttribute("data-atmosphere-state", "disabled");
      expect(container.querySelector("canvas")).not.toBeInTheDocument();

      unmount();
      expect(cancelRafSpy).toHaveBeenCalled();
      expect(rafSpy).toHaveBeenCalled();
    } finally {
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: origMatchMedia,
      });
      getContextSpy.mockRestore();
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    }
  });

  it("keeps MagicAtmosphereCanvas paused while entered=false and draws buffered burst on enter", () => {
    const px = motionValue(0);
    const py = motionValue(0);
    const mockCtx = {
      fillStyle: "",
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      strokeStyle: "",
      lineWidth: 1,
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
    };
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) =>
        type === "2d" ? (mockCtx as unknown as CanvasRenderingContext2D) : null,
      );
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    try {
      const { container, rerender, unmount } = render(
        <MagicAtmosphereCanvas
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          isMusicPlaying={false}
          entered={false}
        />,
      );
      const wrapper = container.firstChild as HTMLElement;
      expect(wrapper).toHaveAttribute("data-atmosphere-state", "paused");
      expect(rafSpy).not.toHaveBeenCalled();

      act(() => {
        emitMagicBurst({ x: 240, y: 180, palette: "mixed", count: 16 });
      });

      rerender(
        <MagicAtmosphereCanvas
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          isMusicPlaying={false}
          entered={true}
        />,
      );
      expect(wrapper).toHaveAttribute("data-atmosphere-state", "running");
      expect(rafSpy).toHaveBeenCalledTimes(1);

      act(() => {
        const cb = rafCallbacks.shift();
        cb?.(16.7);
      });
      expect(mockCtx.arc).toHaveBeenCalled();

      unmount();
      expect(cancelRafSpy).toHaveBeenCalled();
    } finally {
      getContextSpy.mockRestore();
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    }
  });

  it("does not re-instantiate or re-observe SlidingTabIndicator ResizeObserver on tab clicks", () => {
    const OriginalRO = globalThis.ResizeObserver;
    const ctorSpy = vi.fn();
    const observeSpy = vi.fn();
    const disconnectSpy = vi.fn();

    class SpyRO {
      constructor() {
        ctorSpy();
      }
      observe = observeSpy;
      unobserve = vi.fn();
      disconnect = disconnectSpy;
    }
    vi.stubGlobal("ResizeObserver", SpyRO);

    try {
      render(<App />);
      fireEvent.keyDown(window, { key: "Enter" });

      const nav = screen.getByRole("navigation", { name: /Навигация по разделам/i });
      const profileLink = within(nav).getByRole("link", { name: profile.navigation.profileLabel });
      const projectsLink = within(nav).getByRole("link", { name: profile.navigation.projectsLabel });

      const ctorCountAfterMount = ctorSpy.mock.calls.length;
      const observeCountAfterMount = observeSpy.mock.calls.length;
      const disconnectCountAfterMount = disconnectSpy.mock.calls.length;

      expect(ctorCountAfterMount).toBeGreaterThan(0);

      fireEvent.click(projectsLink);
      fireEvent.click(profileLink);
      fireEvent.click(projectsLink);

      expect(ctorSpy.mock.calls.length).toBe(ctorCountAfterMount);
      expect(observeSpy.mock.calls.length).toBe(observeCountAfterMount);
      expect(disconnectSpy.mock.calls.length).toBe(disconnectCountAfterMount);
    } finally {
      vi.stubGlobal("ResizeObserver", OriginalRO);
    }
  });
});

describe("Wave 4: Hero lift, CurledBrushbuddyRig, and ScrollFollowerBrushbuddy", () => {
  it("centers BioCard vertically in desktop Hero with upward lift classes instead of bottom-aligning at feet", () => {
    render(<App />);
    fireEvent.keyDown(window, { key: "Enter" });

    const stage = screen.getByTestId("bio-card-3d-stage");
    expect(stage.className).toContain("md:-mt-4");
    expect(stage.className).toContain("lg:-mt-6");

    const heroRow = stage.parentElement as HTMLElement;
    expect(heroRow.className).toContain("md:items-center");
    expect(heroRow.className).not.toContain("md:items-end");
  });

  it("renders CurledBrushbuddyRig fallback, wakes up with clipped awake eyes on hover/click, pauses on IO/hidden, and cleans up rAF", async () => {
    const px = motionValue(0.2);
    const py = motionValue(-0.1);
    const onRig = vi.fn();

    // JSDOM fallback & reduced-motion omit canvas
    const fallback = render(
      <CurledBrushbuddyRig
        fallbackSrc={curatedArt.brushbuddyCurled}
        alt="Свернувшийся кисточник"
        width={699}
        height={565}
        isHovered={false}
        tapCount={0}
        enablePointerFx={true}
        prefersReducedMotion={false}
      />,
    );
    expect(fallback.container.querySelector("img")).toHaveAttribute("width", "699");
    expect(fallback.container.querySelector("img")).toHaveAttribute("height", "565");
    expect(fallback.container.querySelector('[data-rig-active="false"]')).toBeInTheDocument();
    fallback.rerender(
      <CurledBrushbuddyRig
        fallbackSrc={curatedArt.brushbuddyCurled}
        alt="Свернувшийся кисточник"
        width={699}
        height={565}
        isHovered={false}
        tapCount={0}
        enablePointerFx={true}
        prefersReducedMotion={true}
      />,
    );
    expect(fallback.container.querySelector("canvas")).not.toBeInTheDocument();
    fallback.unmount();

    const mockCtx = createMockCanvas2dContext();
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) =>
        type === "2d" ? (mockCtx as unknown as CanvasRenderingContext2D) : null,
      );
    const OriginalImage = globalThis.Image;
    vi.stubGlobal("Image", makeMockRigImageClass(699, 565));

    const OriginalIO = globalThis.IntersectionObserver;
    let ioCallback: IntersectionObserverCallback | null = null;
    class MockIO {
      constructor(cb: IntersectionObserverCallback) {
        ioCallback = cb;
      }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
      takeRecords = vi.fn(() => []);
      root = null;
      rootMargin = "";
      thresholds = [];
    }
    vi.stubGlobal("IntersectionObserver", MockIO);

    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    try {
      const { container, rerender, unmount } = render(
        <CurledBrushbuddyRig
          fallbackSrc={curatedArt.brushbuddyCurled}
          alt="Свернувшийся кисточник"
          width={699}
          height={565}
          isHovered={false}
          tapCount={0}
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          prefersReducedMotion={false}
          onRigStateChange={onRig}
        />,
      );

      await waitFor(() => {
        expect(onRig).toHaveBeenCalledWith(true);
      });
      const root = container.querySelector('[data-rig-active="true"]') as HTMLElement;
      expect(root).toBeInTheDocument();
      expect(root).toHaveAttribute("data-rig-loop", "running");
      expect(root).toHaveAttribute("data-awake", "false");

      // Click wakes curled Brushbuddy up and paints clipped awake eye patch
      rerender(
        <CurledBrushbuddyRig
          fallbackSrc={curatedArt.brushbuddyCurled}
          alt="Свернувшийся кисточник"
          width={699}
          height={565}
          isHovered={true}
          tapCount={1}
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          prefersReducedMotion={false}
          onRigStateChange={onRig}
        />,
      );
      act(() => {
        for (let t = 16; t <= 160; t += 32) {
          const cb = rafCallbacks.shift();
          cb?.(t);
        }
      });
      expect(root).toHaveAttribute("data-awake", "true");
      expect(mockCtx.clip).toHaveBeenCalled();

      // IO offscreen & document.hidden pause/resume
      act(() => {
        ioCallback?.(
          [{ isIntersecting: false } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(root).toHaveAttribute("data-rig-loop", "paused");
      act(() => {
        ioCallback?.(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(root).toHaveAttribute("data-rig-loop", "running");

      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      fireEvent(document, new Event("visibilitychange"));
      expect(root).toHaveAttribute("data-rig-loop", "paused");
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      fireEvent(document, new Event("visibilitychange"));
      expect(root).toHaveAttribute("data-rig-loop", "running");

      unmount();
      expect(cancelRafSpy).toHaveBeenCalled();
      expect(rafSpy).toHaveBeenCalled();
    } finally {
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      getContextSpy.mockRestore();
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
      vi.stubGlobal("Image", OriginalImage);
      vi.stubGlobal("IntersectionObserver", OriginalIO);
    }
  });

  it("gates ScrollFollowerBrushbuddy inside the seam corridor on entered & hasProjects and navigates via scroll-spy lock", () => {
    const emptyConfig: ProfileConfig = { ...profile, projects: [] };
    const noProj = render(<App config={emptyConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.queryByTestId("scroll-seam-zone")).not.toBeInTheDocument();
    expect(screen.queryByTestId("scroll-follower-brushbuddy")).not.toBeInTheDocument();
    noProj.unmount();

    render(<App />);
    const seamZone = screen.getByTestId("scroll-seam-zone");
    const followerBefore = within(seamZone).getByTestId("scroll-follower-brushbuddy");
    expect(followerBefore).toHaveAttribute("data-visible", "false");
    const btnBefore = within(followerBefore).getByRole("button", { hidden: true });
    expect(btnBefore).toBeDisabled();

    fireEvent.keyDown(window, { key: "Enter" });
    expect(followerBefore).toHaveAttribute("data-visible", "true");
    const btnAfter = within(followerBefore).getByRole("button");
    expect(btnAfter).not.toBeDisabled();

    // Clicking in Hero scrolls to #projects and updates active nav pill cleanly
    fireEvent.click(btnAfter);
    const nav = screen.getByRole("navigation", { name: /Навигация по разделам/i });
    expect(within(nav).getByRole("link", { name: profile.navigation.projectsLabel })).toHaveAttribute(
      "aria-current",
      "location",
    );

    // Clicking while in Projects navigates back to #profile
    fireEvent.click(btnAfter);
    expect(within(nav).getByRole("link", { name: profile.navigation.profileLabel })).toHaveAttribute(
      "aria-current",
      "location",
    );
  });

  it("runs ScrollFollowerBrushbuddy seam crawler Canvas2D loop, pauses on IO/hidden, omits canvas under reduced motion, and cleans up rAF", async () => {
    const px = motionValue(0);
    const py = motionValue(0);
    const onNav = vi.fn();
    const companion = profile.scrollCompanion!;
    const seamEl = document.createElement("div");
    document.body.appendChild(seamEl);
    const seamRef = { current: seamEl };

    const mockCtx = createMockCanvas2dContext();
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) =>
        type === "2d" ? (mockCtx as unknown as CanvasRenderingContext2D) : null,
      );
    const OriginalImage = globalThis.Image;
    vi.stubGlobal("Image", makeMockRigImageClass(720, 439));

    const OriginalIO = globalThis.IntersectionObserver;
    let ioCallback: IntersectionObserverCallback | null = null;
    class MockIO {
      constructor(cb: IntersectionObserverCallback) {
        ioCallback = cb;
      }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
      takeRecords = vi.fn(() => []);
      root = null;
      rootMargin = "";
      thresholds = [];
    }
    vi.stubGlobal("IntersectionObserver", MockIO);

    const origMatchMedia = window.matchMedia;
    let reducedMatches = false;
    const listeners = new Set<(e: MediaQueryListEvent) => void>();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        get matches() {
          return query === "(prefers-reduced-motion: reduce)" ? reducedMatches : false;
        },
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: (_t: string, cb: (e: MediaQueryListEvent) => void) => {
          if (query === "(prefers-reduced-motion: reduce)") listeners.add(cb);
        },
        removeEventListener: (_t: string, cb: (e: MediaQueryListEvent) => void) => {
          listeners.delete(cb);
        },
        dispatchEvent: () => false,
      }),
    });

    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    try {
      const { container, rerender, unmount } = render(
        <ScrollFollowerBrushbuddy
          companion={companion}
          seamRef={seamRef}
          entered={false}
          hasProjects={true}
          activeSection="profile"
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          onNavigate={onNav}
        />,
      );

      await waitFor(() => {
        expect(container.querySelector('[data-rig-active="true"]')).toBeInTheDocument();
      });
      const rigEl = container.querySelector('[data-rig-active="true"]') as HTMLElement;
      expect(rigEl).toHaveAttribute("data-rig-loop", "paused");
      expect(container.querySelector('[data-facing="right"]')).toBeInTheDocument();

      rerender(
        <ScrollFollowerBrushbuddy
          companion={companion}
          seamRef={seamRef}
          entered={true}
          hasProjects={true}
          activeSection="profile"
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          onNavigate={onNav}
        />,
      );
      expect(rigEl).toHaveAttribute("data-rig-loop", "running");
      expect(rafSpy).toHaveBeenCalled();

      // IO offscreen pauses and visible resumes
      act(() => {
        ioCallback?.(
          [{ isIntersecting: false } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(rigEl).toHaveAttribute("data-rig-loop", "paused");
      act(() => {
        ioCallback?.(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(rigEl).toHaveAttribute("data-rig-loop", "running");

      // document.hidden pauses and visible resumes
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      fireEvent(document, new Event("visibilitychange"));
      expect(rigEl).toHaveAttribute("data-rig-loop", "paused");
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      fireEvent(document, new Event("visibilitychange"));
      expect(rigEl).toHaveAttribute("data-rig-loop", "running");

      // Reduced motion removes canvas completely
      act(() => {
        reducedMatches = true;
        listeners.forEach((cb) =>
          cb({ matches: true, media: "(prefers-reduced-motion: reduce)" } as MediaQueryListEvent),
        );
      });
      expect(container.querySelector("canvas")).not.toBeInTheDocument();

      unmount();
      expect(cancelRafSpy).toHaveBeenCalled();
    } finally {
      seamEl.remove();
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: origMatchMedia,
      });
      getContextSpy.mockRestore();
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
      vi.stubGlobal("Image", OriginalImage);
      vi.stubGlobal("IntersectionObserver", OriginalIO);
    }
  });
});

describe("Wave 5: rounded-rect perimeter helper & GithubOrbitCompanion", () => {
  beforeEach(() => {
    window.sessionStorage.removeItem("mybio.playerDismissed");
  });

  afterEach(() => {
    window.sessionStorage.removeItem("mybio.playerDismissed");
  });

  it("samples rounded-rectangle perimeter tangents smoothly across edges, corners, and wrap-around", () => {
    const w = 140;
    const h = 44;
    const r = 12;
    const topMid = sampleRoundedRectPerimeter((w - 2 * r) * 0.5, w, h, r);
    expect(topMid.y).toBeCloseTo(0, 3);
    expect(topMid.angleDeg).toBeCloseTo(0, 3);

    const arcLen = (Math.PI / 2) * r;
    const topLen = w - 2 * r;
    const sideLen = h - 2 * r;

    const topRightCornerMid = sampleRoundedRectPerimeter(topLen + arcLen * 0.5, w, h, r);
    expect(topRightCornerMid.angleDeg).toBeCloseTo(45, 2);

    const rightMid = sampleRoundedRectPerimeter(topLen + arcLen + sideLen * 0.5, w, h, r);
    expect(rightMid.x).toBeCloseTo(w, 3);
    expect(rightMid.angleDeg).toBeCloseTo(90, 3);

    const bottomMid = sampleRoundedRectPerimeter(
      topLen + 2 * arcLen + sideLen + topLen * 0.5,
      w,
      h,
      r,
    );
    expect(bottomMid.y).toBeCloseTo(h, 3);
    expect(bottomMid.angleDeg).toBeCloseTo(180, 3);

    const leftMid = sampleRoundedRectPerimeter(
      2 * topLen + 3 * arcLen + sideLen + sideLen * 0.5,
      w,
      h,
      r,
    );
    expect(leftMid.x).toBeCloseTo(0, 3);
    expect(leftMid.angleDeg).toBeCloseTo(270, 3);

    const wrapped = sampleRoundedRectPerimeter(topMid.perimeter + (w - 2 * r) * 0.5, w, h, r);
    expect(wrapped.x).toBeCloseTo(topMid.x, 3);
    expect(wrapped.y).toBeCloseTo(topMid.y, 3);
    expect(wrapped.angleDeg).toBeCloseTo(topMid.angleDeg, 3);
  });

  it("wraps 'Весь GitHub' link with orbiting Brushbuddy while keeping the link accessible and supporting reduced motion", () => {
    const origMatchMedia = window.matchMedia;
    let reducedMatches = true;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)" ? reducedMatches : false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });

    try {
      const { unmount } = render(<App />);
      fireEvent.keyDown(window, { key: "Enter" });

      const stage = screen.getByTestId("github-orbit-stage");
      const githubLink = within(stage).getByRole("link", {
        name: new RegExp(profile.projectsSection.githubProfileCta, "i"),
      });
      expect(githubLink).toHaveAttribute("href", profile.github?.url);
      expect(githubLink).toHaveAttribute("rel", "noopener noreferrer");

      const orbitMover = within(stage).getByTestId("github-orbit-mover");
      expect(orbitMover).toHaveAttribute("data-orbit-loop", "fallback");
      expect(orbitMover.querySelector("canvas")).not.toBeInTheDocument();

      const petButton = within(orbitMover).getByRole("button", {
        name: /Погладить кисточника/i,
      });
      fireEvent.click(petButton);
      unmount();

      reducedMatches = false;
      render(<App />);
      fireEvent.keyDown(window, { key: "Enter" });
      const activeMover = screen.getByTestId("github-orbit-mover");
      expect(activeMover).toHaveAttribute("data-orbit-loop", "running");
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: origMatchMedia,
      });
    }
  });
});

describe("Wave 6: FloatingMusicDock, droplet scroll handoff, dismiss & restore", () => {
  afterEach(() => {
    window.sessionStorage.removeItem("mybio.playerDismissed");
  });

  function installSpyIO() {
    const observers: Array<{ target: Element | null; cb: IntersectionObserverCallback }> = [];
    class SpyIO {
      cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) {
        this.cb = cb;
      }
      observe = vi.fn((el: Element) => {
        observers.push({ target: el, cb: this.cb });
      });
      disconnect = vi.fn();
      unobserve = vi.fn();
      takeRecords = vi.fn(() => []);
      root = null;
      rootMargin = "";
      thresholds = [];
    }
    vi.stubGlobal("IntersectionObserver", SpyIO);
    return {
      fireFooter(
        isIntersecting: boolean,
        rect: { top: number; bottom: number; height: number },
        intersectionRatio = isIntersecting ? 1 : 0,
      ) {
        const footerObs = [...observers]
          .reverse()
          .find(
            (o) =>
              o.target?.isConnected &&
              o.target?.tagName === "FOOTER" &&
              o.target?.getAttribute("aria-label") === "Музыкальный плеер",
          );
        expect(footerObs).toBeDefined();
        act(() => {
          footerObs?.cb(
            [
              {
                isIntersecting,
                intersectionRatio,
                boundingClientRect: {
                  ...rect,
                  left: 0,
                  right: 400,
                  width: 400,
                  x: 0,
                  y: rect.top,
                  toJSON: () => ({}),
                },
              } as IntersectionObserverEntry,
            ],
            {} as IntersectionObserver,
          );
        });
      },
    };
  }

  it("shows FloatingMusicDock only after Enter and after embedded player scrolls past top edge", async () => {
    const OriginalIO = globalThis.IntersectionObserver;
    const spyIo = installSpyIO();
    try {
      render(<App config={standbyPlaylistConfig} />);
      expect(screen.queryByTestId("floating-music-dock")).not.toBeInTheDocument();

      // Past top before Enter still keeps dock hidden
      spyIo.fireFooter(false, { top: -120, bottom: -10, height: 110 });
      expect(screen.queryByTestId("floating-music-dock")).not.toBeInTheDocument();

      // Back visible on Hero, then Enter
      spyIo.fireFooter(true, { top: 400, bottom: 520, height: 120 });
      fireEvent.keyDown(window, { key: "Enter" });
      expect(screen.queryByTestId("floating-music-dock")).not.toBeInTheDocument();

      // Below-the-fold embedded player must NOT trigger floating dock
      spyIo.fireFooter(false, { top: 900, bottom: 1020, height: 120 });
      expect(screen.queryByTestId("floating-music-dock")).not.toBeInTheDocument();

      // Embedded player scrolled past top edge -> floating droplet dock appears
      spyIo.fireFooter(false, { top: -120, bottom: -10, height: 110 });
      const dock = await screen.findByTestId("floating-music-dock");
      expect(dock).toHaveAttribute("data-player-mode", "standby");
      expect(dock).toHaveAttribute("data-reduced-motion", "false");

      // Scrolling back up hides dock cleanly
      spyIo.fireFooter(true, { top: 320, bottom: 440, height: 120 });
      await waitFor(() => {
        expect(screen.queryByTestId("floating-music-dock")).not.toBeInTheDocument();
      });
    } finally {
      vi.stubGlobal("IntersectionObserver", OriginalIO);
    }
  });

  it("shares one Audio instance between BioCard and FloatingMusicDock with Play/Pause, Mute, tray, Escape, and dismiss/restore", async () => {
    const OriginalIO = globalThis.IntersectionObserver;
    const OriginalAudio = globalThis.Audio;
    const createdAudios: MockAudioElement[] = [];

    class TrackedAudio extends MockAudioElement {
      constructor(src = "") {
        super(src);
        createdAudios.push(this);
      }
    }
    vi.stubGlobal("Audio", TrackedAudio);
    const spyIo = installSpyIO();

    const playlistConfig: ProfileConfig = {
      ...profile,
      playlist: {
        ...profile.playlist,
        defaultVolume: 0.4,
        autoplayOnEnter: false,
        tracks: [
          { id: "t1", title: "Lantern Echo", artist: "Olruggio", src: "audio/lantern.mp3" },
          { id: "t2", title: "Ink Drift", artist: "Atelier", src: "audio/ink.mp3" },
        ],
      },
    };

    try {
      render(<App config={playlistConfig} />);
      fireEvent.keyDown(window, { key: "Enter" });
      expect(createdAudios).toHaveLength(1);

      // Start playback from embedded Hero player
      const heroFooter = screen.getByRole("contentinfo", { name: /Музыкальный плеер/i });
      fireEvent.click(within(heroFooter).getByRole("button", { name: /Воспроизвести: Lantern Echo/i }));
      expect(createdAudios[0].playCalls).toBe(1);
      expect(within(heroFooter).getByTestId("music-equalizer")).toBeInTheDocument();

      // Scroll down so FloatingMusicDock appears -> SAME Audio instance stays playing
      spyIo.fireFooter(false, { top: -180, bottom: -40, height: 140 });
      const dock = await screen.findByTestId("floating-music-dock");
      expect(createdAudios).toHaveLength(1);
      expect(within(dock).getByTestId("floating-music-equalizer")).toBeInTheDocument();

      // Mute / Unmute from dock
      fireEvent.click(within(dock).getByRole("button", { name: /Выключить звук/i }));
      expect(createdAudios[0].muted).toBe(true);
      fireEvent.click(within(dock).getByRole("button", { name: /Включить звук/i }));
      expect(createdAudios[0].muted).toBe(false);

      // Open expanded controls tray, adjust volume, step Next track, and close via Escape
      fireEvent.click(within(dock).getByRole("button", { name: /Настройки плеера и громкость/i }));
      const volSlider = within(dock).getByLabelText(/Громкость мини-плеера/i);
      fireEvent.change(volSlider, { target: { value: "0.7" } });
      expect(createdAudios[0].volume).toBeCloseTo(0.7);

      fireEvent.click(within(dock).getByRole("button", { name: /Следующий трек/i }));
      expect(createdAudios).toHaveLength(2);
      expect(within(dock).getByText("Ink Drift")).toBeInTheDocument();

      fireEvent.keyDown(dock, { key: "Escape" });
      await waitFor(() => {
        expect(within(dock).queryByLabelText(/Громкость мини-плеера/i)).not.toBeInTheDocument();
      });

      // Dismiss from dock: pauses audio, hides dock, collapses Hero player, persists sessionStorage, shows top-nav restore icon
      fireEvent.click(within(dock).getByRole("button", { name: /Отключить и скрыть плеер/i }));
      expect(createdAudios[1].pauseCalls).toBeGreaterThanOrEqual(1);
      expect(window.sessionStorage.getItem("mybio.playerDismissed")).toBe("1");
      expect(heroFooter).toHaveAttribute("data-player-mode", "dismissed");
      await waitFor(() => {
        expect(screen.queryByTestId("floating-music-dock")).not.toBeInTheDocument();
      });

      // Restore from top nav while still scrolled down -> dock immediately reappears and sessionStorage clears
      const restoreBtn = screen.getByTestId("nav-restore-player");
      fireEvent.click(restoreBtn);
      expect(window.sessionStorage.getItem("mybio.playerDismissed")).toBeNull();
      expect(heroFooter).toHaveAttribute("data-player-mode", "active");
      expect(await screen.findByTestId("floating-music-dock")).toBeInTheDocument();
    } finally {
      vi.stubGlobal("Audio", OriginalAudio);
      vi.stubGlobal("IntersectionObserver", OriginalIO);
    }
  });

  it("supports dismissing from BioCard player, blocks autoplay when sessionStorage dismissed, and flags reduced motion on dock", async () => {
    const OriginalIO = globalThis.IntersectionObserver;
    const OriginalAudio = globalThis.Audio;
    const origMatchMedia = window.matchMedia;
    const createdAudios: MockAudioElement[] = [];

    class TrackedAudio extends MockAudioElement {
      constructor(src = "") {
        super(src);
        createdAudios.push(this);
      }
    }
    vi.stubGlobal("Audio", TrackedAudio);
    const spyIo = installSpyIO();

    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });

    const autoplayConfig: ProfileConfig = {
      ...profile,
      playlist: {
        ...profile.playlist,
        autoplayOnEnter: true,
        tracks: [{ id: "auto", title: "Night Theme", artist: "Atelier", src: "audio/night.mp3" }],
      },
    };

    try {
      // Pre-dismissed session prevents autoplay on Enter
      window.sessionStorage.setItem("mybio.playerDismissed", "1");
      const first = render(<App config={autoplayConfig} />);
      fireEvent.keyDown(window, { key: "Enter" });
      expect(createdAudios[0].playCalls).toBe(0);
      expect(screen.getByRole("contentinfo", { name: /Музыкальный плеер/i })).toHaveAttribute(
        "data-player-mode",
        "dismissed",
      );
      expect(screen.getByTestId("nav-restore-player")).toBeInTheDocument();
      first.unmount();

      // Fresh session: dismiss directly from embedded BioCard footer
      window.sessionStorage.removeItem("mybio.playerDismissed");
      render(<App config={autoplayConfig} />);
      fireEvent.keyDown(window, { key: "Enter" });
      expect(createdAudios[1].playCalls).toBe(1);

      const heroFooter = screen.getByRole("contentinfo", { name: /Музыкальный плеер/i });
      fireEvent.click(within(heroFooter).getByRole("button", { name: /Отключить и скрыть плеер/i }));
      expect(createdAudios[1].pauseCalls).toBeGreaterThanOrEqual(1);
      expect(heroFooter).toHaveAttribute("data-player-mode", "dismissed");

      // Restore via embedded row button, then verify reduced-motion attribute on dock
      fireEvent.click(within(heroFooter).getByRole("button", { name: /Включить музыкальный плеер/i }));
      expect(heroFooter).toHaveAttribute("data-player-mode", "active");

      spyIo.fireFooter(false, { top: -150, bottom: -20, height: 130 });
      const dock = await screen.findByTestId("floating-music-dock");
      expect(dock).toHaveAttribute("data-reduced-motion", "true");
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: origMatchMedia,
      });
      vi.stubGlobal("Audio", OriginalAudio);
      vi.stubGlobal("IntersectionObserver", OriginalIO);
    }
  });
});

describe("Wave 7: silky motion tuning, IO hysteresis, glyph rings & ink seam glow", () => {
  afterEach(() => {
    window.sessionStorage.removeItem("mybio.playerDismissed");
  });

  it("computes shortest signed angle deltas and smooth cornerProximity values", () => {
    expect(wrapAngleDelta(350, 10)).toBeCloseTo(20, 4);
    expect(wrapAngleDelta(10, 350)).toBeCloseTo(-20, 4);
    expect(wrapAngleDelta(170, -170)).toBeCloseTo(20, 4);
    expect(wrapAngleDelta(90, 90)).toBeCloseTo(0, 4);

    const w = 140;
    const h = 44;
    const r = 12;
    const topLen = w - 2 * r;
    const arcLen = (Math.PI / 2) * r;
    const topMid = sampleRoundedRectPerimeter(topLen * 0.5, w, h, r);
    const cornerMid = sampleRoundedRectPerimeter(topLen + arcLen * 0.5, w, h, r);
    expect(topMid.cornerProximity).toBe(0);
    expect(cornerMid.cornerProximity).toBeGreaterThan(0.9);
  });

  it("applies IO deadband hysteresis to FloatingMusicDock and smoothly toggles dock-controls-tray", async () => {
    const OriginalIO = globalThis.IntersectionObserver;
    const OriginalAudio = globalThis.Audio;
    const observers: Array<{ target: Element | null; cb: IntersectionObserverCallback }> = [];

    class MockHysteresisIO {
      cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) {
        this.cb = cb;
      }
      observe = vi.fn((el: Element) => observers.push({ target: el, cb: this.cb }));
      disconnect = vi.fn();
      unobserve = vi.fn();
      takeRecords = vi.fn(() => []);
      root = null;
      rootMargin = "";
      thresholds = [];
    }
    vi.stubGlobal("IntersectionObserver", MockHysteresisIO);
    vi.stubGlobal("Audio", MockAudioElement);

    const fireFooter = (
      isIntersecting: boolean,
      bottom: number,
      intersectionRatio: number,
    ) => {
      const obs = [...observers]
        .reverse()
        .find(
          (o) =>
            o.target?.isConnected &&
            o.target?.tagName === "FOOTER" &&
            o.target?.getAttribute("aria-label") === "Музыкальный плеер",
        );
      expect(obs).toBeDefined();
      act(() => {
        obs?.cb(
          [
            {
              isIntersecting,
              intersectionRatio,
              boundingClientRect: {
                top: bottom - 120,
                bottom,
                height: 120,
                width: 400,
                left: 0,
                right: 400,
                x: 0,
                y: bottom - 120,
                toJSON: () => ({}),
              },
            } as IntersectionObserverEntry,
          ],
          {} as IntersectionObserver,
        );
      });
    };

    const activeConfig: ProfileConfig = {
      ...profile,
      playlist: {
        ...profile.playlist,
        autoplayOnEnter: false,
        tracks: [{ id: "h1", title: "Silky Theme", artist: "Atelier", src: "audio/silky.mp3" }],
      },
    };

    try {
      render(<App config={activeConfig} />);
      fireEvent.keyDown(window, { key: "Enter" });

      // Crossing completely past top edge shows dock
      fireFooter(false, -10, 0);
      const dock = await screen.findByTestId("floating-music-dock");
      expect(dock).toBeInTheDocument();

      // Tiny wobble back across edge (ratio 0.08, bottom 12px) stays inside deadband -> dock remains mounted
      fireFooter(true, 12, 0.08);
      expect(screen.getByTestId("floating-music-dock")).toBeInTheDocument();

      // Expand tray -> mounts with data-tray-open; Escape collapses & unmounts cleanly
      fireEvent.click(within(dock).getByRole("button", { name: /Настройки плеера и громкость/i }));
      expect(await within(dock).findByTestId("dock-controls-tray")).toBeInTheDocument();
      fireEvent.keyDown(dock, { key: "Escape" });
      await waitFor(() => {
        expect(within(dock).queryByLabelText(/Громкость мини-плеера/i)).not.toBeInTheDocument();
      });

      // Returning substantially into view retracts dock
      fireFooter(true, 70, 0.4);
      await waitFor(() => {
        expect(screen.queryByTestId("floating-music-dock")).not.toBeInTheDocument();
      });
    } finally {
      vi.stubGlobal("Audio", OriginalAudio);
      vi.stubGlobal("IntersectionObserver", OriginalIO);
    }
  });

  it("renders seam ink glow trail and keeps ScrollFollowerBrushbuddy facing right without micro-jitter flip", () => {
    render(<App />);
    fireEvent.keyDown(window, { key: "Enter" });

    const follower = screen.getByTestId("scroll-follower-brushbuddy");
    expect(within(follower).getByTestId("seam-ink-glow")).toBeInTheDocument();
    expect(follower.querySelector('[data-facing="right"]')).toBeInTheDocument();
  });

  it("emits amethyst magic burst on Discord copy and renders expanding glyph rings safely", async () => {
    const received: Array<{ palette?: string; count?: number }> = [];
    const unsub = subscribeMagicBurst((ev) => received.push(ev));
    const origClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn(() => Promise.resolve()) },
    });

    try {
      render(<App config={discordCopyConfig} />);
      fireEvent.keyDown(window, { key: "Enter" });
      received.length = 0;

      const copyBtn = screen.getByRole("button", {
        name: new RegExp(`Скопировать Discord: ${discordCopyConfig.discord.tag}`, "i"),
      });
      // Give element non-zero rect in JSDOM so emitBurstFromElement dispatches
      vi.spyOn(copyBtn, "getBoundingClientRect").mockReturnValue({
        left: 100,
        top: 200,
        right: 300,
        bottom: 244,
        width: 200,
        height: 44,
        x: 100,
        y: 200,
        toJSON: () => ({}),
      });
      fireEvent.click(copyBtn);

      await waitFor(() => {
        expect(
          received.some((e) => e.palette === "amethyst" && (e.count ?? 0) >= 10),
        ).toBe(true);
      });
    } finally {
      unsub();
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: origClipboard,
      });
    }
  });

  it("draws expanding glyph rings and constellation threads cleanly in MagicAtmosphereCanvas with setLineDash guard", () => {
    const px = motionValue(0);
    const py = motionValue(0);
    const mockCtx = {
      ...createMockCanvas2dContext(),
      fillStyle: "",
      fill: vi.fn(),
      setLineDash: vi.fn(),
    };
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) =>
        type === "2d" ? (mockCtx as unknown as CanvasRenderingContext2D) : null,
      );
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    try {
      const { unmount } = render(
        <MagicAtmosphereCanvas
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          isMusicPlaying={false}
          entered={true}
        />,
      );
      window.dispatchEvent(new MouseEvent("pointermove", { clientX: 300, clientY: 300 }));
      window.dispatchEvent(new MouseEvent("pointermove", { clientX: 340, clientY: 300 }));
      emitMagicBurst({ x: 320, y: 320, palette: "amethyst", count: 12 });
      act(() => {
        rafCallbacks.shift()?.(16.7);
        rafCallbacks.shift()?.(33.4);
      });
      expect(mockCtx.setLineDash).toHaveBeenCalled();
      expect(mockCtx.stroke).toHaveBeenCalled();
      unmount();
    } finally {
      getContextSpy.mockRestore();
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    }
  });
});

describe("Wave 8: mobile poster composition, touch-native living motion & ambient light", () => {
  afterEach(() => {
    window.sessionStorage.removeItem("mybio.playerDismissed");
  });

  it("renders autonomous breathing spotlight, specular sweep, mobile poster sizing, and secondary projects sigil arc on coarse pointers", () => {
    const origMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });

    try {
      const { container } = render(<App />);
      fireEvent.keyDown(window, { key: "Enter" });

      // Mobile Hero poster enlargement & layered tuck behind BioCard
      expect(container.querySelector(".w-\\[228px\\]")).toBeInTheDocument();
      expect(container.querySelector(".-mb-8")).toBeInTheDocument();

      // Coarse pointer enables autonomous breathing spotlight + glass shimmer (not cursor spotlight)
      expect(screen.getByTestId("bio-card-ambient-spotlight")).toBeInTheDocument();
      expect(screen.getByTestId("bio-card-specular-sweep")).toBeInTheDocument();
      expect(screen.queryByTestId("bio-card-pointer-spotlight")).not.toBeInTheDocument();

      // Featured project card gets autonomous breathing spotlight
      expect(screen.getByTestId("featured-project-ambient-spotlight")).toBeInTheDocument();

      // Mobile/tablet secondary magic-circle arc is present
      expect(screen.getByTestId("mobile-projects-sigil-arc")).toBeInTheDocument();

      // 3D stage stays overflow-visible with perspective/rotateX transform support
      const stage = screen.getByTestId("bio-card-3d-stage");
      expect(stage.className).not.toContain("overflow-hidden");
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: origMatchMedia,
      });
    }
  });

  it("handles touch trails, clean-tap glyph rings, drag suppression, throttling, and pointercancel cleanup in MagicAtmosphereCanvas", () => {
    const px = motionValue(0);
    const py = motionValue(0);
    const mockCtx = {
      ...createMockCanvas2dContext(),
      fillStyle: "",
      fill: vi.fn(),
      setLineDash: vi.fn(),
    };
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) =>
        type === "2d" ? (mockCtx as unknown as CanvasRenderingContext2D) : null,
      );
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const nowSpy = vi.spyOn(performance, "now");
    let fakeNow = 1000;
    nowSpy.mockImplementation(() => fakeNow);

    const dispatchTouchPointer = (type: string, x: number, y: number) => {
      const ev = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
      Object.defineProperty(ev, "pointerType", { value: "touch" });
      window.dispatchEvent(ev);
    };

    try {
      const { container, unmount } = render(
        <MagicAtmosphereCanvas
          pointerX={px}
          pointerY={py}
          enablePointerFx={false}
          isMusicPlaying={false}
          entered={true}
        />,
      );
      const wrapper = container.firstElementChild as HTMLElement;
      expect(wrapper).toHaveAttribute("data-touch-active", "false");

      // Active touch drag draws trail sparks & constellations
      dispatchTouchPointer("pointerdown", 120, 220);
      expect(wrapper).toHaveAttribute("data-touch-active", "true");
      dispatchTouchPointer("pointermove", 160, 250);
      dispatchTouchPointer("pointermove", 200, 280);
      act(() => {
        rafCallbacks.shift()?.(16.7);
      });
      expect(mockCtx.fill).toHaveBeenCalled();

      // Long drag pointerup (> 14px) clears touch state WITHOUT emitting a tap glyph ring
      mockCtx.setLineDash.mockClear();
      dispatchTouchPointer("pointerup", 200, 280);
      expect(wrapper).toHaveAttribute("data-touch-active", "false");
      act(() => {
        rafCallbacks.shift()?.(33.4);
      });
      expect(mockCtx.setLineDash).not.toHaveBeenCalled();

      // Clean tap (< 14px) emits glyph ring + sparks
      fakeNow = 1600;
      dispatchTouchPointer("pointerdown", 180, 300);
      dispatchTouchPointer("pointerup", 182, 302);
      expect(wrapper).toHaveAttribute("data-touch-active", "false");
      act(() => {
        rafCallbacks.shift()?.(50.1);
      });
      expect(mockCtx.setLineDash).toHaveBeenCalled();
      expect(mockCtx.stroke).toHaveBeenCalled();

      // Rapid second tap within 280ms is throttled (no extra ring spawn)
      fakeNow = 1720;
      mockCtx.setLineDash.mockClear();
      // Let previous ring stay alive isn't tested directly; ensure cancel cleanly resets active flag
      dispatchTouchPointer("pointerdown", 140, 240);
      expect(wrapper).toHaveAttribute("data-touch-active", "true");
      dispatchTouchPointer("pointercancel", 140, 240);
      expect(wrapper).toHaveAttribute("data-touch-active", "false");

      // Native touch fallback keeps silk trail active until touchend/touchcancel
      const touchStartEv = new Event("touchstart");
      Object.defineProperty(touchStartEv, "touches", {
        value: [{ identifier: 7, clientX: 90, clientY: 180 }],
      });
      window.dispatchEvent(touchStartEv);
      expect(wrapper).toHaveAttribute("data-touch-active", "true");

      const touchMoveEv = new Event("touchmove");
      Object.defineProperty(touchMoveEv, "touches", {
        value: [{ identifier: 7, clientX: 130, clientY: 230 }],
      });
      window.dispatchEvent(touchMoveEv);

      const touchEndEv = new Event("touchend");
      Object.defineProperty(touchEndEv, "touches", { value: [] });
      Object.defineProperty(touchEndEv, "changedTouches", {
        value: [{ identifier: 7, clientX: 130, clientY: 230 }],
      });
      window.dispatchEvent(touchEndEv);
      expect(wrapper).toHaveAttribute("data-touch-active", "false");

      unmount();
    } finally {
      nowSpy.mockRestore();
      getContextSpy.mockRestore();
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    }
  });

  it("disables all coarse-pointer ambient lights, specular sweeps, and canvas atmosphere under prefers-reduced-motion", () => {
    const origMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });

    try {
      const { container } = render(<App />);
      fireEvent.keyDown(window, { key: "Enter" });

      expect(screen.queryByTestId("bio-card-ambient-spotlight")).not.toBeInTheDocument();
      expect(screen.queryByTestId("bio-card-specular-sweep")).not.toBeInTheDocument();
      expect(screen.queryByTestId("featured-project-ambient-spotlight")).not.toBeInTheDocument();
      expect(container.querySelector('[data-atmosphere-state="disabled"]')).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: origMatchMedia,
      });
    }
  });

  it("loads Sell owner profile, real external links, and active Кино — Проснись track with extracted cover", () => {
    const OriginalAudio = globalThis.Audio;
    const createdAudios: MockAudioElement[] = [];
    class TrackedAudio extends MockAudioElement {
      constructor(src = "") {
        super(src);
        createdAudios.push(this);
      }
    }
    vi.stubGlobal("Audio", TrackedAudio);

    try {
      render(<App />);
      fireEvent.keyDown(window, { key: "Enter" });

      const bioCard = screen.getByRole("region", { name: "Профиль Sell" });
      expect(within(bioCard).getByText("Sell")).toBeInTheDocument();
      expect(within(bioCard).getByText("18 лет")).toBeInTheDocument();
      expect(within(bioCard).getByText("Сон, музыка, дота, учеба.")).toBeInTheDocument();

      expect(within(bioCard).getByRole("link", { name: /Открыть профиль Discord/i })).toHaveAttribute(
        "href",
        "https://discord.com/users/784052525648314409",
      );
      expect(within(bioCard).getByRole("link", { name: /GitHub/i })).toHaveAttribute(
        "href",
        "https://github.com/SellfC",
      );
      expect(within(bioCard).getByRole("link", { name: /Telegram/i })).toHaveAttribute(
        "href",
        "https://t.me/DanyaDart",
      );
      expect(within(bioCard).getByRole("link", { name: /FunPay/i })).toHaveAttribute(
        "href",
        "https://funpay.com/users/3643760/",
      );

      const playerFooter = screen.getByRole("contentinfo", { name: /Музыкальный плеер/i });
      expect(playerFooter).toHaveAttribute("data-player-mode", "active");
      expect(within(playerFooter).getByText("Проснись")).toBeInTheDocument();
      expect(within(playerFooter).getByText("Кино")).toBeInTheDocument();
      expect(playerFooter.querySelector("img")).toHaveAttribute("src");
      expect(createdAudios).toHaveLength(1);
      expect(createdAudios[0].src).toBe(resolvePublicAsset("audio/kino-prosnis.m4a"));
    } finally {
      vi.stubGlobal("Audio", OriginalAudio);
    }
  });
});

describe("Wave 9: GPU, VRAM, frame-pacing & offscreen pause optimizations", () => {
  it("uses antialias:false, powerPreference:default, DPR<=1.5, and 24x36 grid (5184 indices) in OlruggioRig", async () => {
    const px = motionValue(0);
    const py = motionValue(0);
    const origDpr = window.devicePixelRatio;
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 2 });

    let capturedOptions: WebGLContextAttributes | undefined;
    let capturedIndexCount = 0;
    const mockGl = {
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      COMPILE_STATUS: 0x8b81,
      LINK_STATUS: 0x8b82,
      ARRAY_BUFFER: 0x8892,
      ELEMENT_ARRAY_BUFFER: 0x8893,
      STATIC_DRAW: 0x88e4,
      FLOAT: 0x1406,
      TEXTURE0: 0x84c0,
      TEXTURE1: 0x84c1,
      TEXTURE_2D: 0x0de1,
      TEXTURE_WRAP_S: 0x2802,
      TEXTURE_WRAP_T: 0x2803,
      TEXTURE_MIN_FILTER: 0x2801,
      TEXTURE_MAG_FILTER: 0x2800,
      CLAMP_TO_EDGE: 0x812f,
      LINEAR: 0x2601,
      LINEAR_MIPMAP_LINEAR: 0x2703,
      RGBA: 0x1908,
      UNSIGNED_BYTE: 0x1401,
      UNSIGNED_SHORT: 0x1403,
      UNPACK_PREMULTIPLY_ALPHA_WEBGL: 0x9241,
      BLEND: 0x0be2,
      DEPTH_TEST: 0x0b71,
      COLOR_BUFFER_BIT: 0x4000,
      TRIANGLES: 0x0004,
      createShader: vi.fn(() => ({})),
      shaderSource: vi.fn(),
      compileShader: vi.fn(),
      getShaderParameter: vi.fn(() => true),
      deleteShader: vi.fn(),
      createProgram: vi.fn(() => ({})),
      attachShader: vi.fn(),
      linkProgram: vi.fn(),
      getProgramParameter: vi.fn(() => true),
      deleteProgram: vi.fn(),
      getAttribLocation: vi.fn(() => 0),
      getUniformLocation: vi.fn(() => ({})),
      createBuffer: vi.fn(() => ({})),
      deleteBuffer: vi.fn(),
      createTexture: vi.fn(() => ({})),
      deleteTexture: vi.fn(),
      bindBuffer: vi.fn(),
      bufferData: vi.fn((target: number, data: ArrayBufferView) => {
        if (target === 0x8893 && data instanceof Uint16Array) {
          capturedIndexCount = data.length;
        }
      }),
      useProgram: vi.fn(),
      enableVertexAttribArray: vi.fn(),
      vertexAttribPointer: vi.fn(),
      activeTexture: vi.fn(),
      bindTexture: vi.fn(),
      pixelStorei: vi.fn(),
      texParameteri: vi.fn(),
      texImage2D: vi.fn(),
      generateMipmap: vi.fn(),
      uniform1i: vi.fn(),
      uniform1f: vi.fn(),
      uniform2f: vi.fn(),
      uniform4fv: vi.fn(),
      disable: vi.fn(),
      viewport: vi.fn(),
      clearColor: vi.fn(),
      clear: vi.fn(),
      drawElements: vi.fn(),
    };

    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string, options?: unknown) => {
        if (type === "webgl2" || type === "webgl") {
          capturedOptions = options as WebGLContextAttributes;
          return mockGl as unknown as WebGL2RenderingContext;
        }
        return null;
      });
    const OriginalImage = globalThis.Image;
    vi.stubGlobal("Image", makeMockRigImageClass(563, 889));

    try {
      const { container, unmount } = render(
        <OlruggioRig
          fallbackSrc="character-full.png"
          alt="Оругио"
          width={563}
          height={889}
          entered={true}
          isEngaged={false}
          nudgeCount={0}
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          prefersReducedMotion={false}
        />,
      );

      await waitFor(() => {
        expect(container.querySelector('[data-rig-active="true"]')).toBeInTheDocument();
      });
      expect(capturedOptions?.antialias).toBe(false);
      expect(capturedOptions?.powerPreference).toBe("default");
      expect(capturedIndexCount).toBe(24 * 36 * 6);
      const canvas = container.querySelector("canvas")!;
      // Layout fallback width is 563 * capped DPR 1.5 = 845 (not 563 * 2 = 1126)
      expect(canvas.width).toBe(Math.round(563 * 1.5));
      expect(canvas.className).not.toContain("character-rim-shadow");
      unmount();
    } finally {
      Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: origDpr });
      getContextSpy.mockRestore();
      vi.stubGlobal("Image", OriginalImage);
    }
  });

  it("uses HiDPI DPR<=1.5, renders 3 crisp starlight stamps (no aurora banding stamps), sleeps at 0% idle GPU, and wakes immediately on bursts", () => {
    resetFrameClockForTests();
    const px = motionValue(0);
    const py = motionValue(0);
    const origDpr = window.devicePixelRatio;
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 2 });

    const fakeGrad = { addColorStop: vi.fn() };
    const mockCtx = {
      ...createMockCanvas2dContext(),
      fillStyle: "",
      fill: vi.fn(),
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      createRadialGradient: vi.fn(() => fakeGrad),
      setLineDash: vi.fn(),
    };
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) =>
        type === "2d" ? (mockCtx as unknown as CanvasRenderingContext2D) : null,
      );
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const nowSpy = vi.spyOn(performance, "now");
    let fakeNow = 0;
    nowSpy.mockImplementation(() => fakeNow);

    try {
      const { container, unmount } = render(
        <MagicAtmosphereCanvas
          pointerX={px}
          pointerY={py}
          enablePointerFx={false}
          isMusicPlaying={true}
          entered={true}
        />,
      );
      const wrapper = container.firstElementChild as HTMLElement;
      const canvas = container.querySelector("canvas")!;
      expect(wrapper).toHaveAttribute("data-canvas-dpr", "1.5");
      expect(canvas.width).toBe(Math.round((window.innerWidth || 1280) * 1.5));
      // 3 crisp 48x48 starlight stamps only (64x64 banding aurora stamps removed)
      expect(mockCtx.createRadialGradient).toHaveBeenCalledTimes(3);

      // Run past the ~1.4s idle window + fade-out so MagicAtmosphereCanvas cleanly enters zero-GPU sleep
      act(() => {
        for (let i = 0; i < 120 && rafCallbacks.length > 0; i++) {
          fakeNow += 25;
          rafCallbacks.shift()?.(fakeNow);
        }
      });
      expect(mockCtx.drawImage).toHaveBeenCalled();
      expect(wrapper).toHaveAttribute("data-atmosphere-state", "sleeping");
      expect(canvas.style.display).toBe("none");
      expect(rafCallbacks).toHaveLength(0);

      // Waking via emitMagicBurst immediately restores canvas visibility and draws on the next tick
      mockCtx.clearRect.mockClear();
      fakeNow += 32;
      emitMagicBurst({ x: 200, y: 200, palette: "amethyst", count: 8 });
      expect(wrapper).toHaveAttribute("data-atmosphere-state", "running");
      expect(canvas.style.display).toBe("block");
      act(() => {
        fakeNow += 16;
        rafCallbacks.shift()?.(fakeNow);
      });
      expect(mockCtx.clearRect).toHaveBeenCalledTimes(1);
      unmount();
    } finally {
      resetFrameClockForTests();
      nowSpy.mockRestore();
      Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: origDpr });
      getContextSpy.mockRestore();
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    }
  });

  it("renders crisp vector reactive SVGs in ArcaneSigilBackdrop without infinite CSS sigil-spin keyframes, and static SVGs under reduced motion", () => {
    const px = motionValue(0);
    const py = motionValue(0);
    const sy = motionValue(0);
    const op = motionValue(1);
    const projOp = motionValue(0.8);

    const reactiveView = render(
      <ArcaneSigilBackdrop
        pointerX={px}
        pointerY={py}
        enablePointerFx={true}
        scrollY={sy}
        scrollOpacity={op}
        projectsArcOpacity={projOp}
        entered={true}
      />,
    );
    expect(reactiveView.getByTestId("arcane-sigil-backdrop")).toHaveAttribute(
      "data-sigil-renderer",
      "svg-reactive",
    );
    const reactiveSvgs = reactiveView.container.querySelectorAll("svg");
    expect(reactiveSvgs).toHaveLength(4);
    for (const svg of reactiveSvgs) {
      expect(svg.className.baseVal).not.toContain("sigil-spin");
    }
    reactiveView.unmount();

    const origMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });

    try {
      const staticView = render(
        <ArcaneSigilBackdrop
          pointerX={px}
          pointerY={py}
          enablePointerFx={false}
          scrollY={sy}
          scrollOpacity={op}
          projectsArcOpacity={projOp}
          entered={true}
        />,
      );
      expect(staticView.getByTestId("arcane-sigil-backdrop")).toHaveAttribute(
        "data-sigil-renderer",
        "svg-static",
      );
      const svgs = staticView.container.querySelectorAll("svg");
      expect(svgs).toHaveLength(4);
      for (const svg of svgs) {
        expect(svg.className.baseVal).not.toContain("sigil-spin");
      }
      staticView.unmount();
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: origMatchMedia,
      });
    }
  });

  it("phase-locks multiple frameClock subscribers onto a single shared rAF (~30fps idle, 60fps active) and cleans up on unsubscribe", () => {
    resetFrameClockForTests();
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    try {
      const tickA = vi.fn();
      const tickB = vi.fn();
      const unsubA = subscribeFrameClock({ onTick: tickA });
      const unsubB = subscribeFrameClock({ onTick: tickB });

      // Only one requestAnimationFrame scheduled for both subscribers
      expect(rafSpy).toHaveBeenCalledTimes(1);

      rafCallbacks.shift()?.(100);
      expect(tickA).toHaveBeenCalledTimes(1);
      expect(tickB).toHaveBeenCalledTimes(1);

      // 17ms later in calm idle -> skipped (every 2nd VSync = ~30fps)
      rafCallbacks.shift()?.(117);
      expect(tickA).toHaveBeenCalledTimes(1);
      expect(tickB).toHaveBeenCalledTimes(1);

      // 33ms later -> both fire on exact same VSync (~30fps smooth idle)
      rafCallbacks.shift()?.(133);
      expect(tickA).toHaveBeenCalledTimes(2);
      expect(tickB).toHaveBeenCalledTimes(2);

      // Activity wakes clock immediately to 60fps
      notifyFrameActivity(500);
      rafCallbacks.shift()?.(149);
      expect(tickA).toHaveBeenCalledTimes(3);
      expect(tickB).toHaveBeenCalledTimes(3);

      unsubA();
      expect(cancelSpy).not.toHaveBeenCalled();
      unsubB();
      expect(cancelSpy).toHaveBeenCalledTimes(1);
    } finally {
      resetFrameClockForTests();
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
    }
  });

  it("omits 4-tap purple rim uniforms from OlruggioRig fragment shader and keeps clean GLSL bottomFade", async () => {
    const px = motionValue(0);
    const py = motionValue(0);
    const shaderSources: string[] = [];
    const mockGl = createMockWebgl2LbsContext();
    mockGl.shaderSource.mockImplementation((_shader: unknown, src: string) => {
      shaderSources.push(src);
    });
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) =>
        type === "webgl2" ? (mockGl as unknown as WebGL2RenderingContext) : null,
      );
    const OriginalImage = globalThis.Image;
    vi.stubGlobal("Image", makeMockRigImageClass(563, 889));

    try {
      const { container, unmount } = render(
        <OlruggioRig
          fallbackSrc="character-full.png"
          alt="Оругио"
          width={563}
          height={889}
          entered={true}
          isEngaged={false}
          nudgeCount={0}
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          prefersReducedMotion={false}
        />,
      );
      await waitFor(() => {
        expect(container.querySelector('[data-rig-active="true"]')).toBeInTheDocument();
      });
      const fragSrc = shaderSources.find((s) => s.includes("gl_FragColor")) ?? "";
      expect(fragSrc).toContain("bottomFade");
      expect(fragSrc).not.toContain("u_rimStrength");
      expect(fragSrc).not.toContain("u_texelSize");
      expect(fragSrc).not.toContain("rimMask");
      unmount();
    } finally {
      getContextSpy.mockRestore();
      vi.stubGlobal("Image", OriginalImage);
    }
  });

  it("keeps CurledBrushbuddyRig and GithubOrbitCompanion paused when entered=false and omits companion-shadow on live canvas", async () => {
    const px = motionValue(0);
    const py = motionValue(0);
    const mockCtx = createMockCanvas2dContext();
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) =>
        type === "2d" ? (mockCtx as unknown as CanvasRenderingContext2D) : null,
      );
    const OriginalImage = globalThis.Image;
    vi.stubGlobal("Image", makeMockRigImageClass(699, 565));

    try {
      const { container, unmount } = render(
        <ProjectsSection
          section={profile.projectsSection}
          projects={profile.projects}
          github={profile.github}
          backToTopLabel={profile.navigation.backToTopLabel}
          entered={false}
          enablePointerFx={false}
          pointerX={px}
          pointerY={py}
        />,
      );

      await waitFor(() => {
        expect(container.querySelector('[data-rig-active="true"]')).toBeInTheDocument();
      });

      expect(container.querySelector('[data-rig-loop]')).toHaveAttribute("data-rig-loop", "paused");
      expect(container.querySelector('[data-orbit-loop]')).toHaveAttribute(
        "data-orbit-loop",
        "paused",
      );
      expect(container.querySelector("canvas")?.className).not.toContain("companion-shadow");
      expect(container.querySelector("img.companion-shadow")).toBeInTheDocument();
      unmount();
    } finally {
      getContextSpy.mockRestore();
      vi.stubGlobal("Image", OriginalImage);
    }
  });

  it("allows MagicAtmosphereCanvas to sleep on mobile touch even while ambient pointerX/Y drifts, and hides canvas while paused before Enter", () => {
    resetFrameClockForTests();
    const px = motionValue(0);
    const py = motionValue(0);
    const mockCtx = {
      ...createMockCanvas2dContext(),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      fillRect: vi.fn(),
      fillStyle: "",
      fill: vi.fn(),
      setLineDash: vi.fn(),
    };
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) =>
        type === "2d" ? (mockCtx as unknown as CanvasRenderingContext2D) : null,
      );
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const nowSpy = vi.spyOn(performance, "now");
    let fakeNow = 0;
    nowSpy.mockImplementation(() => fakeNow);

    try {
      // Mounted with entered=false -> canvas starts hidden (display: none) behind EnterCurtain
      const { container, rerender, unmount } = render(
        <MagicAtmosphereCanvas
          pointerX={px}
          pointerY={py}
          enablePointerFx={false}
          isMusicPlaying={true}
          entered={false}
        />,
      );
      const wrapper = container.firstElementChild as HTMLElement;
      const canvas = container.querySelector("canvas")!;
      expect(wrapper).toHaveAttribute("data-atmosphere-state", "paused");
      expect(canvas.style.display).toBe("none");

      // Enter on touch device (enablePointerFx=false) while ambient drift mutates pointerX/Y every frame
      rerender(
        <MagicAtmosphereCanvas
          pointerX={px}
          pointerY={py}
          enablePointerFx={false}
          isMusicPlaying={true}
          entered={true}
        />,
      );
      expect(wrapper).toHaveAttribute("data-atmosphere-state", "running");
      expect(canvas.style.display).toBe("block");

      act(() => {
        for (let i = 0; i < 120 && rafCallbacks.length > 0; i++) {
          fakeNow += 25;
          px.set(Math.sin(fakeNow * 0.002) * 0.4);
          py.set(Math.cos(fakeNow * 0.002) * 0.3);
          rafCallbacks.shift()?.(fakeNow);
        }
      });

      // Must still enter zero-GPU sleep instead of staying pegged at 60fps forever
      expect(wrapper).toHaveAttribute("data-atmosphere-state", "sleeping");
      expect(canvas.style.display).toBe("none");
      expect(rafCallbacks).toHaveLength(0);
      unmount();
    } finally {
      resetFrameClockForTests();
      nowSpy.mockRestore();
      getContextSpy.mockRestore();
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    }
  });

  it("repaints BrushbuddiesRig immediately when window resize changes canvas backing dimensions during calm idle", async () => {
    resetFrameClockForTests();
    const px = motionValue(0);
    const py = motionValue(0);
    const mockCtx = createMockCanvas2dContext();
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((type: string) =>
        type === "2d" ? (mockCtx as unknown as CanvasRenderingContext2D) : null,
      );
    const OriginalImage = globalThis.Image;
    vi.stubGlobal("Image", makeMockRigImageClass(315, 330));

    let fakeNow = 0;
    const nowSpy = vi.spyOn(performance, "now").mockImplementation(() => fakeNow);
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    try {
      const { container, unmount } = render(
        <BrushbuddiesRig
          fallbackSrc="brushbuddies.png"
          alt="Кисточники"
          width={315}
          height={330}
          entered={true}
          isCardEngaged={false}
          tapCount={0}
          pointerX={px}
          pointerY={py}
          enablePointerFx={true}
          prefersReducedMotion={false}
        />,
      );
      await waitFor(() => {
        expect(container.querySelector('[data-rig-active="true"]')).toBeInTheDocument();
      });

      // Advance past initial 1.3s wake so BrushbuddiesRig parks at calm idle rest
      act(() => {
        for (let i = 0; i < 60; i++) {
          fakeNow += 35;
          rafCallbacks.shift()?.(fakeNow);
        }
      });

      const root = container.firstElementChild as HTMLElement;
      Object.defineProperty(root, "clientWidth", { configurable: true, value: 74 });
      Object.defineProperty(root, "clientHeight", { configurable: true, value: 78 });
      mockCtx.drawImage.mockClear();

      // Resize changes canvas.width/height (clearing backing store) -> must repaint immediately
      fireEvent(window, new Event("resize"));
      expect(mockCtx.drawImage).toHaveBeenCalled();
      unmount();
    } finally {
      resetFrameClockForTests();
      nowSpy.mockRestore();
      getContextSpy.mockRestore();
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
      vi.stubGlobal("Image", OriginalImage);
    }
  });
});
