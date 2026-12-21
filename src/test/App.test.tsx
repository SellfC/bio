import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { App } from "../App";
import { profile, resolvePublicAsset, type ProfileConfig } from "../config/profile";

describe("resolvePublicAsset", () => {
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

  it("dismisses entry curtain on click and reveals main bio stage", async () => {
    render(<App />);

    const curtainButton = screen.getByRole("button", {
      name: new RegExp(profile.entry.prompt, "i"),
    });
    const main = document.querySelector("main");
    expect(main).toHaveAttribute("aria-hidden", "true");

    fireEvent.click(curtainButton);

    await waitFor(() => {
      expect(main).toHaveAttribute("aria-hidden", "false");
    });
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

  it("renders Telegram and FunPay external links with target=_blank and safe rel", async () => {
    render(<App />);
    fireEvent.keyDown(window, { key: "Enter" });

    const tgLink = await screen.findByRole("link", { name: /Telegram/i });
    const fpLink = await screen.findByRole("link", { name: /FunPay/i });

    for (const link of [tgLink, fpLink]) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  it("cycles through all 3 character manga/portrait moods on click", async () => {
    render(<App />);
    fireEvent.keyDown(window, { key: "Enter" });

    expect(screen.getByText("Сонный")).toBeInTheDocument();

    const switchBtn = screen.getByRole("button", {
      name: profile.moodActionLabel,
    });
    fireEvent.click(switchBtn);
    expect(await screen.findByText("Дремлю")).toBeInTheDocument();

    fireEvent.click(switchBtn);
    expect(await screen.findByText("Отдыхаю")).toBeInTheDocument();

    // Wraps cleanly back to first mood
    fireEvent.click(switchBtn);
    expect(await screen.findByText("Сонный")).toBeInTheDocument();
  });

  it("hides audio toggle when audio.src is empty and shows it when configured", async () => {
    const { unmount } = render(<App />);
    fireEvent.keyDown(window, { key: "Enter" });

    expect(
      screen.queryByRole("button", { name: /Включить музыку|Выключить звук/i }),
    ).not.toBeInTheDocument();
    unmount();

    const configWithAudio: ProfileConfig = {
      ...profile,
      audio: {
        src: "audio/ambient.mp3",
        title: "Night Theme",
        defaultVolume: 0.3,
      },
    };
    render(<App config={configWithAudio} />);
    fireEvent.keyDown(window, { key: "Enter" });

    expect(
      await screen.findByRole("button", { name: /Включить музыку|Выключить звук/i }),
    ).toBeInTheDocument();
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

  it("handles character click interaction, empty age, and single-mood config safely", async () => {
    const minimalConfig: ProfileConfig = {
      ...profile,
      age: "",
      moods: [profile.moods[0]],
    };
    render(<App config={minimalConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });
    // Second Enter while exiting should be idempotent
    fireEvent.keyDown(window, { key: "Enter" });

    expect(screen.queryByText(profile.age)).not.toBeInTheDocument();

    const characterBtn = screen.getByRole("button", {
      name: /Взаимодействовать с персонажем/i,
    });
    fireEvent.click(characterBtn);
    fireEvent.click(characterBtn);

    expect(screen.getByText("Сонный")).toBeInTheDocument();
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

  it("rejects unsafe discord.url schemes, trims valid https URLs, and omits empty bio/status or dead mood controls", async () => {
    const unsafeConfig: ProfileConfig = {
      ...profile,
      statusText: "   ",
      bio: "",
      moods: [],
      discord: {
        ...profile.discord,
        url: "javascript:alert(1)",
      },
    };
    const { unmount } = render(<App config={unsafeConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });

    expect(
      screen.queryByRole("link", { name: /Открыть профиль Discord/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: profile.moodActionLabel }),
    ).not.toBeInTheDocument();
    expect(document.querySelectorAll("section p").length).toBe(0);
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
      audio: {
        src: "audio/track.mp3",
        title: "Long Ambient Track Title",
        defaultVolume: 0.4,
      },
    };
    render(<App config={extremeValidConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });

    const discordExternal = await screen.findByRole("link", {
      name: /Открыть профиль Discord/i,
    });
    expect(discordExternal).toHaveAttribute("href", "https://discord.com/users/987654321");
    expect(discordExternal).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText(extremeValidConfig.nickname)).toBeInTheDocument();
  });

  it("handles empty moods array safely without crashing and exposes discord hint & audio title", async () => {
    const edgeConfig: ProfileConfig = {
      ...profile,
      moods: [],
      audio: {
        src: "audio/ambient.mp3",
        title: "Midnight Lo-Fi",
        defaultVolume: 0.35,
      },
    };

    render(<App config={edgeConfig} />);
    fireEvent.keyDown(window, { key: "Enter" });

    const discordBtn = await screen.findByRole("button", {
      name: new RegExp(`Скопировать Discord: ${edgeConfig.discord.tag}`, "i"),
    });
    expect(discordBtn).toHaveAttribute("title", edgeConfig.discord.hint);

    const audioBtn = screen.getByRole("button", { name: /Midnight Lo-Fi/i });
    expect(audioBtn).toBeInTheDocument();

    const characterBtn = screen.getByRole("button", {
      name: /Взаимодействовать с персонажем/i,
    });
    fireEvent.click(characterBtn);
    expect(screen.getByText(edgeConfig.nickname)).toBeInTheDocument();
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

  it("handles rapid repeated mood switches and empty entry hint cleanly", async () => {
    const noHintConfig: ProfileConfig = {
      ...profile,
      entry: {
        prompt: profile.entry.prompt,
        hint: "",
      },
    };
    render(<App config={noHintConfig} />);
    expect(screen.queryByText(profile.entry.hint)).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Enter" });
    const switchBtn = await screen.findByRole("button", {
      name: profile.moodActionLabel,
    });

    // 5 rapid clicks on 3 moods: (0 + 5) % 3 === 2 ("Отдыхаю")
    for (let i = 0; i < 5; i++) {
      fireEvent.click(switchBtn);
    }
    expect(await screen.findByText("Отдыхаю")).toBeInTheDocument();
  });
});
