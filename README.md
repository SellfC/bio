# mybio_site

Персональный bio-сайт в тёмной обсидианово-фиолетовой эстетике (`guns.lol`), готовый к деплою на GitHub Pages.

## Быстрая настройка профиля

Все данные вынесены в один файл — [`src/config/profile.ts`](src/config/profile.ts):
- `nickname`, `age`, `statusText`, `bio` — ник, возраст, статус и короткое описание;
- `discord.tag` (и опционально `discord.url`) — ник для копирования в буфер обмена;
- `links` — ссылки на **Telegram** и **FunPay**;
- `audio.src` — опциональный трек из `public/` (например, положите файл в `public/audio/track.mp3` и укажите `"audio/track.mp3"`). Пока поле пустое, кнопка звука скрыта.

## Локальный запуск

```bash
npm install
npm run dev
```

Проверка типов, тестов и сборки:

```bash
npm run typecheck
npm test
npm run build
```

Повторная вырезка полноростового арта (`src/assets/character-full.png` из `src/assets/raw/character-full-raw.jpg`):

```bash
python scripts/process_character.py
```

## Деплой на GitHub Pages (4 шага)

1. Создайте пустой репозиторий на GitHub (например, `mybio_site`).
2. Инициализируйте git и запушьте ветку `main`:

```bash
git init -b main
git add .
git commit -m "feat: initial bio site"
git remote add origin https://github.com/<ВАШ_НИК>/mybio_site.git
git push -u origin main
```

3. Откройте в репозитории **Settings → Pages → Build and deployment → Source** и выберите **GitHub Actions**.
4. Workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) автоматически соберёт и опубликует сайт на `https://<ВАШ_НИК>.github.io/mybio_site/`.
