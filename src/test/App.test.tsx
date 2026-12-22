import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { motionValue } from "framer-motion";
import { App } from "../App";
import { AnimatedCharacter } from "../components/AnimatedCharacter";
import {
  curatedArt,
  profile,
  resolveOptionalImage,
  resolvePublicAsset,
  sanitizeExternalUrl,
  type ProfileConfig,
} from "../config/profile";
import { formatTrackTime } from "../hooks/useMusicPlayer";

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
    expect(main).toHaveAttribute("aria-hidden", "true");
    expect(document.documentElement.style.overflow).toBe("hidden");

    fireEvent.click(curtainButton);

    await waitFor(() => {
      expect(main).toHaveAttribute("aria-hidden", "false");
    });
    expect(document.documentElement.style.overflow).toBe("");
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
    render(<App />);
    fireEvent.keyDown(window, { key: "Enter" });

    const discordBtn = await screen.findByRole("button", {
      name: new RegExp(`Скопировать Discord: ${profile.discord.tag}`, "i"),
    });
    fireEvent.click(discordBtn);

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(profile.discord.tag);
    });
    expect(await screen.findByText(/Discord скопирован/i)).toBeInTheDocument();
  });

  it("handles clipboard API failure gracefully via fallback/error feedback", async () => {
    writeTextMock.mockRejectedValueOnce(new Error("Permission denied"));
    // Force legacy execCommand fallback to return false in jsdom
    document.execCommand = vi.fn().mockReturnValue(false);

    render(<App />);
    fireEvent.keyDown(window, { key: "Enter" });

    const discordBtn = await screen.findByRole("button", {
      name: new RegExp(`Скопировать Discord: ${profile.discord.tag}`, "i"),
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

  it("renders optional Discord profile link only when discord.url is provided", async () => {
    const { unmount } = render(<App />);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(
      screen.queryByRole("link", { name: /Открыть профиль Discord/i }),
    ).not.toBeInTheDocument();
    unmount();

    const configWithDiscordUrl: ProfileConfig = {
      ...profile,
      discord: {
        ...profile.discord,
        url: "https://discord.com/users/123456789",
      },
    };
    render(<App config={configWithDiscordUrl} />);
    fireEvent.keyDown(window, { key: "Enter" });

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
    expect(within(bioCard).queryByText(profile.statusText)).not.toBeInTheDocument();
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

    render(<App />);
    fireEvent.keyDown(window, { key: "Enter" });

    const discordBtn = await screen.findByRole("button", {
      name: new RegExp(`Скопировать Discord: ${profile.discord.tag}`, "i"),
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
    expect(backdropImg?.className).toContain("invert");
    unmount();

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
      render(<App />);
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
    expect(within(projectsSection).getByText("Atelier Relay Bot")).toBeInTheDocument();
    expect(within(projectsSection).queryByText("Obsidian Bio")).not.toBeInTheDocument();

    // Filter back to "Все"
    fireEvent.click(allFilterBtn);
    expect(within(projectsSection).getByText("Obsidian Bio")).toBeInTheDocument();
    expect(within(projectsSection).getByText("Sprite Cutout Pipeline")).toBeInTheDocument();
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
