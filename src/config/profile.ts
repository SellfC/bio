import characterFullArt from "../assets/character-full.png";
import avatarYawn from "../assets/raw/avatar-yawn.jpg";
import moodDoze from "../assets/raw/mood-doze.jpg";
import moodRest from "../assets/raw/mood-rest.jpg";

export interface CharacterMood {
  id: string;
  label: string;
  caption: string;
  image: string;
  tone: "color" | "manga";
}

export interface DiscordContact {
  label: string;
  /** Ник для копирования в буфер обмена */
  tag: string;
  /** Опциональная ссылка на профиль или сервер Discord (оставьте пустой, если не нужна) */
  url?: string;
  hint: string;
}

export interface ExternalContact {
  id: "telegram" | "funpay";
  label: string;
  handle: string;
  url: string;
}

export interface AudioTrackConfig {
  /**
   * Путь к файлу внутри public/ (например, "audio/track.mp3") или полная HTTPS-ссылка.
   * Оставьте пустым "", чтобы скрыть кнопку управления звуком.
   */
  src: string;
  title: string;
  defaultVolume: number;
}

export interface ProfileConfig {
  pageTitle: string;
  /** Ник / имя владельца — замените на своё */
  nickname: string;
  /** Возраст (оставьте пустым "", чтобы скрыть) */
  age: string;
  /** Короткий статичный статус рядом с аватаром */
  statusText: string;
  /** 1–2 строки о себе */
  bio: string;
  entry: {
    prompt: string;
    hint: string;
  };
  moodActionLabel: string;
  characterAlt: string;
  characterFull: string;
  moods: readonly CharacterMood[];
  discord: DiscordContact;
  links: readonly ExternalContact[];
  audio: AudioTrackConfig;
  repoName: string;
}

/**
 * Единый конфиг профиля.
 * Меняйте ник, возраст, описание, ссылки и музыку только здесь —
 * компоненты обновятся автоматически.
 */
export const profile: ProfileConfig = {
  pageTitle: "nightowl — bio",
  nickname: "nightowl", // [ЗАМЕНИ] ваш ник
  age: "19 лет", // [ЗАМЕНИ] ваш возраст или ""
  statusText: "ночной режим",
  bio: "Тихий профиль в сети. Игры по вечерам, редкие сделки и немного магии.",
  entry: {
    prompt: "Нажми, чтобы войти",
    hint: "клик или Enter",
  },
  moodActionLabel: "Сменить кадр",
  characterAlt: "Персонаж профиля в плаще",
  characterFull: characterFullArt,
  moods: [
    {
      id: "yawn",
      label: "Сонный",
      caption: "только проснулся",
      image: avatarYawn,
      tone: "color",
    },
    {
      id: "doze",
      label: "Дремлю",
      caption: "ещё пять минут",
      image: moodDoze,
      tone: "manga",
    },
    {
      id: "rest",
      label: "Отдыхаю",
      caption: "не беспокоить",
      image: moodRest,
      tone: "manga",
    },
  ],
  discord: {
    label: "Discord",
    tag: "your_discord", // [ЗАМЕНИ] ваш Discord-ник для копирования
    url: "", // [ОПЦИОНАЛЬНО] ссылка вида "https://discord.com/users/..."
    hint: "Нажми, чтобы скопировать",
  },
  links: [
    {
      id: "telegram",
      label: "Telegram",
      handle: "@your_telegram", // [ЗАМЕНИ] ваш @username
      url: "https://t.me/your_telegram", // [ЗАМЕНИ] ссылка на Telegram
    },
    {
      id: "funpay",
      label: "FunPay",
      handle: "Профиль и отзывы",
      url: "https://funpay.com/users/000000/", // [ЗАМЕНИ] ссылка на ваш FunPay
    },
  ],
  audio: {
    // Положите mp3 в public/audio/track.mp3 и укажите "audio/track.mp3"
    src: "",
    title: "",
    defaultVolume: 0.32,
  },
  repoName: "mybio_site",
};

/**
 * Корректно собирает URL для ассетов из public/ с учётом BASE_URL (GitHub Pages subpath).
 */
export function resolvePublicAsset(src: string, baseUrl: string = import.meta.env.BASE_URL): string {
  const trimmed = src.trim();
  if (!trimmed) return "";
  if (/^(https?:\/\/|\/\/|data:|blob:)/i.test(trimmed)) {
    return trimmed;
  }
  const cleanRelative = trimmed.replace(/^(\.\/|\/)+/, "");
  if (!cleanRelative) return "";
  const trimmedBase = baseUrl.trim();
  const normalizedBase =
    !trimmedBase || trimmedBase === "."
      ? "./"
      : trimmedBase.endsWith("/")
        ? trimmedBase
        : `${trimmedBase}/`;
  return `${normalizedBase}${cleanRelative}`;
}
