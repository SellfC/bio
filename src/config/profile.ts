import characterFullArt from "../assets/character-full.png";
import characterWeightsMap from "../assets/character-weights.png";
import brushbuddiesArt from "../assets/brushbuddies.png";
import olruggioAtelierLanternArt from "../assets/art/olruggio-atelier-lantern.jpg";
import brushbuddyAnimeArt from "../assets/art/brushbuddy-anime.png";
import olruggioSittingArt from "../assets/art/olruggio-sitting-manga.png";
import olruggioAnimeArt from "../assets/art/olruggio-anime-full.png";
import brushbuddyCurledArt from "../assets/art/brushbuddy-curled.png";
import brushbuddyCrawlerArt from "../assets/art/brushbuddy-crawler.png";
import avatarYawn from "../assets/raw/avatar-yawn.jpg";

/**
 * Локальная коллекция чистых артов Оругио и кисточников (Witch Hat Atelier).
 * Все файлы импортируются через Vite ES imports (без внешнего хотлинкинга).
 */
export const curatedArt = {
  /** Чёрный и белый кисточники с бумажного референса (RGBA cutout) — компаньон на карточке */
  brushbuddiesPair: brushbuddiesArt,
  /** Оругио, Кифри и кисточник у сияющего фонаря-армиллярной сферы (официальная иллюстрация Камомэ Сирахамы) — обложка музыкального плеера */
  olruggioAtelierLantern: olruggioAtelierLanternArt,
  /** Официальный цветной аниме-арт кисточника (RGBA) — альтернативный компаньон */
  brushbuddyAnime: brushbuddyAnimeArt,
  /** Сидящий Оругио (официальная иллюстрация тома 2) — тонкая ч/б гравировка в стеклянном фоне карточки */
  olruggioSittingManga: olruggioSittingArt,
  /** Официальный цветной аниме-арт Оругио (RGBA) — альтернативный полноростовой арт */
  olruggioAnimeFull: olruggioAnimeArt,
  /** Свернувшийся кисточник (Archives 2026, RGBA) — орбитальный компаньон у кнопки GitHub */
  brushbuddyCurled: brushbuddyCurledArt,
  /** Ползущий боком кисточник (RGBA) — переползает по линии-разделителю Hero ↔ Проекты */
  brushbuddyCrawler: brushbuddyCrawlerArt,
} as const;

export interface DiscordContact {
  label: string;
  /** Ник для копирования в буфер обмена */
  tag: string;
  /** Опциональная ссылка на профиль или сервер Discord (оставьте пустой, если не нужна) */
  url?: string;
  hint: string;
}

export interface GithubContact {
  label: string;
  /** Ваш GitHub @handle (например, "@your_github") */
  handle: string;
  /** Ссылка на профиль GitHub (оставьте пустой "", чтобы скрыть строку) */
  url: string;
}

export interface ExternalContact {
  id: "telegram" | "funpay";
  label: string;
  handle: string;
  url: string;
}

export interface PlaylistTrack {
  id: string;
  title: string;
  artist: string;
  /**
   * Путь к аудиофайлу внутри public/ (например, "audio/track.mp3") или полная HTTPS-ссылка.
   * Оставьте пустым "", пока треки не добавлены — плеер останется в режиме ожидания без 404.
   */
  src: string;
  /** Опциональная обложка трека (по умолчанию используется playlist.defaultCover) */
  cover?: string;
}

export interface PlaylistConfig {
  /** Громкость по умолчанию (0..1) */
  defaultVolume: number;
  /** Автозапуск первого готового трека после снятия экрана входа */
  autoplayOnEnter: boolean;
  /** Обложка по умолчанию для режима ожидания и треков без своей обложки */
  defaultCover?: string;
  /** Заголовок плеера в режиме ожидания, пока ни у одного трека не задан src */
  standbyTitle: string;
  /** Подзаголовок плеера в режиме ожидания */
  standbySubtitle: string;
  /** Список треков (треки с пустым src автоматически пропускаются до заполнения) */
  tracks: readonly PlaylistTrack[];
}

export type ProjectCategory = "github" | "web" | "bot" | "tool";

export interface ProjectItem {
  id: string;
  title: string;
  summary: string;
  category: ProjectCategory;
  stack: readonly string[];
  repoUrl?: string;
  liveUrl?: string;
  featured?: boolean;
  year?: string;
  previewImage?: string;
}

export interface CompanionArtConfig {
  image: string;
  alt: string;
  width: number;
  height: number;
}

export interface ScrollCompanionConfig extends CompanionArtConfig {
  toProjectsLabel: string;
  toProfileLabel: string;
  hintToProjects: string;
  hintToProfile: string;
}

export interface NavigationConfig {
  profileLabel: string;
  projectsLabel: string;
  heroScrollLabel: string;
  backToTopLabel: string;
}

export interface ProjectsSectionConfig {
  title: string;
  subtitle: string;
  allCategoryLabel: string;
  categoryLabels: Readonly<Record<ProjectCategory, string>>;
  featuredLabel: string;
  repoLinkLabel: string;
  liveLinkLabel: string;
  githubProfileCta: string;
  emptyCategoryLabel: string;
  /** Декоративный интерактивный кисточник рядом с заголовком секции проектов */
  companionArt?: CompanionArtConfig;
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
  /** Статичный портрет-аватар в шапке карточки */
  avatar: string;
  entry: {
    prompt: string;
    hint: string;
  };
  navigation: NavigationConfig;
  characterAlt: string;
  characterFull: string;
  /** Выровненная RGBA-карта весов деформации (R=волосы, G=рукава/кисточки, B=плащ, A=дыхание) */
  characterWeights?: string;
  /** Декоративный компаньон-стикер (кисточники) на верхней грани карточки */
  companionArt?: CompanionArtConfig;
  /** Плавающий scroll-linked кисточник-спутник, летящий вдоль правого поля при скролле */
  scrollCompanion?: ScrollCompanionConfig;
  /** Тонкий атмосферный арт-акцент в стеклянном фоне карточки */
  cardBackdropArt?: string;
  /** Режим наложения фона карточки: "ink" инвертирует белый бумажный лист в тонкую гравировку, "dark" для тёмных сцен */
  cardBackdropTone?: "ink" | "dark";
  discord: DiscordContact;
  /** Опциональная строка со ссылкой на GitHub-профиль */
  github?: GithubContact;
  links: readonly ExternalContact[];
  playlist: PlaylistConfig;
  projectsSection: ProjectsSectionConfig;
  projects: readonly ProjectItem[];
  repoName: string;
}

/**
 * Единый конфиг профиля, музыки и портфолио.
 * Меняйте ник, описание, ссылки, треки и проекты только здесь —
 * компоненты обновятся автоматически.
 */
export const profile: ProfileConfig = {
  pageTitle: "nightowl — bio & projects",
  nickname: "nightowl", // [ЗАМЕНИ] ваш ник
  age: "19 лет", // [ЗАМЕНИ] ваш возраст или ""
  statusText: "ночной режим",
  bio: "Тихий профиль в сети. Код по ночам, веб-инструменты, игры и немного магии.",
  avatar: avatarYawn,
  entry: {
    prompt: "Нажми, чтобы войти",
    hint: "клик или Enter",
  },
  navigation: {
    profileLabel: "Профиль",
    projectsLabel: "Проекты",
    heroScrollLabel: "Проекты",
    backToTopLabel: "Наверх",
  },
  characterAlt: "Оругио в тёмном плаще мага",
  characterFull: characterFullArt,
  characterWeights: characterWeightsMap,
  companionArt: {
    image: curatedArt.brushbuddiesPair,
    alt: "Белый и чёрный кисточники",
    width: 315,
    height: 330,
  },
  scrollCompanion: {
    image: curatedArt.brushbuddyCrawler,
    alt: "Ползущий кисточник",
    width: 720,
    height: 439,
    toProjectsLabel: "Перелететь к проектам с кисточником",
    toProfileLabel: "Вернуться к профилю с кисточником",
    hintToProjects: "К проектам",
    hintToProfile: "Наверх",
  },
  cardBackdropArt: curatedArt.olruggioSittingManga,
  cardBackdropTone: "ink",
  discord: {
    label: "Discord",
    tag: "your_discord", // [ЗАМЕНИ] ваш Discord-ник для копирования
    url: "", // [ОПЦИОНАЛЬНО] ссылка вида "https://discord.com/users/..."
    hint: "Нажми, чтобы скопировать",
  },
  github: {
    label: "GitHub",
    handle: "@your_github", // [ЗАМЕНИ] ваш GitHub @handle
    url: "https://github.com/your_github", // [ЗАМЕНИ] ссылка на профиль GitHub или "" чтобы скрыть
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
  playlist: {
    defaultVolume: 0.32,
    autoplayOnEnter: true,
    defaultCover: curatedArt.olruggioAtelierLantern,
    standbyTitle: "Музыка скоро появится",
    standbySubtitle: "Плейлист пока пуст",
    tracks: [
      {
        id: "night-atelier",
        title: "Night Atelier", // [ЗАМЕНИ] название трека
        artist: "Исполнитель", // [ЗАМЕНИ] автор трека
        // Положите .mp3/.ogg в public/audio/track.mp3 и укажите "audio/track.mp3"
        src: "",
        cover: curatedArt.olruggioAtelierLantern,
      },
    ],
  },
  projectsSection: {
    title: "Проекты",
    subtitle: "Веб-приложения, боты, утилиты и открытые репозитории.",
    allCategoryLabel: "Все",
    categoryLabels: {
      web: "Веб",
      github: "GitHub",
      bot: "Боты",
      tool: "Утилиты",
    },
    featuredLabel: "Избранный",
    repoLinkLabel: "GitHub",
    liveLinkLabel: "Сайт",
    githubProfileCta: "Весь GitHub",
    emptyCategoryLabel: "В этой категории пока нет проектов.",
    companionArt: {
      image: curatedArt.brushbuddyCurled,
      alt: "Свернувшийся кисточник",
      width: 699,
      height: 565,
    },
  },
  projects: [
    {
      id: "obsidian-bio",
      title: "Obsidian Bio", // [ЗАМЕНИ] название вашего проекта
      summary:
        "Персональная страница-визитка и портфолио с WebGL2-деформацией персонажа, стеклянной карточкой и встроенным аудиоплеером.",
      category: "web",
      stack: ["React 19", "TypeScript", "WebGL2", "Tailwind v4", "Framer Motion"],
      repoUrl: "https://github.com/your_github/mybio_site", // [ЗАМЕНИ]
      liveUrl: "https://your_github.github.io/mybio_site/", // [ЗАМЕНИ]
      featured: true,
      year: "2026",
    },
    {
      id: "atelier-relay-bot",
      title: "Atelier Relay Bot", // [ЗАМЕНИ]
      summary:
        "Асинхронный бот для Discord и Telegram с уведомлениями о сделках, статусами серверов и гибкими правами по ролям.",
      category: "bot",
      stack: ["Python", "aiogram", "discord.py", "SQLite"],
      repoUrl: "https://github.com/your_github/atelier-relay-bot", // [ЗАМЕНИ]
      year: "2025",
    },
    {
      id: "sprite-cutout-pipeline",
      title: "Sprite Cutout Pipeline", // [ЗАМЕНИ]
      summary:
        "Инструмент для вырезки персонажей со сканов без белого ореола и автоматической генерации RGBA-карт весов для 2D-анимации.",
      category: "tool",
      stack: ["Python", "Pillow", "NumPy", "SciPy"],
      repoUrl: "https://github.com/your_github/sprite-cutout-pipeline", // [ЗАМЕНИ]
      year: "2026",
    },
    {
      id: "nightshift-dotfiles",
      title: "Nightshift Dotfiles", // [ЗАМЕНИ]
      summary:
        "Конфигурации терминала, редактора и скриптов автоматизации в единой тёмной палитре для быстрой настройки рабочего окружения.",
      category: "github",
      stack: ["Lua", "PowerShell", "Shell", "GitHub Actions"],
      repoUrl: "https://github.com/your_github/nightshift-dotfiles", // [ЗАМЕНИ]
      liveUrl: "https://your_github.github.io/nightshift-dotfiles/", // [ЗАМЕНИ]
      year: "2025",
    },
  ],
  repoName: "mybio_site",
};

/**
 * Пропускает только безопасные внешние HTTP(S)-ссылки и очищает пробелы по краям.
 */
export function sanitizeExternalUrl(url?: string): string {
  const trimmed = url?.trim() ?? "";
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : "";
}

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

/**
 * Безопасно нормализует путь к опциональному изображению (ES-импорт, HTTPS или путь в public/).
 * Сохраняет совместимость с GitHub Pages subpath (`base: "./"` или `"/<repo>/"`).
 */
export function resolveOptionalImage(
  src?: string,
  baseUrl: string = import.meta.env.BASE_URL,
): string {
  const trimmed = src?.trim() ?? "";
  if (!trimmed) return "";
  if (/^(https?:\/\/|\/\/|data:image\/|blob:)/i.test(trimmed)) {
    return trimmed;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    return "";
  }
  if (trimmed.startsWith("./")) {
    return trimmed;
  }
  if (trimmed.startsWith("/")) {
    const trimmedBase = baseUrl.trim();
    if (trimmedBase && trimmedBase !== "/" && trimmedBase !== "." && trimmedBase !== "./") {
      const normalizedBase = trimmedBase.endsWith("/") ? trimmedBase : `${trimmedBase}/`;
      if (trimmed.startsWith(normalizedBase)) {
        return trimmed;
      }
    }
    return resolvePublicAsset(trimmed, baseUrl);
  }
  return resolvePublicAsset(trimmed, baseUrl);
}
