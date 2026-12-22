# mybio_site — project state

Personal dark obsidian-amethyst bio & scroll-portfolio site (`Vite + React 19 + TS + Tailwind v4 + Framer Motion + Sonner`), built for GitHub Pages deployment with typed placeholder owner profile, playlist, and project templates in `src/config/profile.ts`.

## Status
| ID | Component | State | Evidence |
|---|---|---|---|
| S1 | Character RGBA cutout & weight map (`scripts/process_character.py`) | ok | 563x889 halo-free RGBA (`100%` interior white, `<148` hair barrier + `ink_solid=14`, `hair_outer_fringe_mean_luma=9.37`) + RGBA weights (`[180..255]`, eyes `R=0`, feet `B=0`) |
| S2 | Profile, playlist & portfolio config (`src/config/profile.ts`) | ok | `tsc --noEmit` + Vitest 27/27 (`resolvePublicAsset`, `sanitizeExternalUrl`, `resolveOptionalImage`, `curatedArt`) |
| S3 | Interactive bio stage (`EnterCurtain`, `AnimatedCharacter`, `CharacterStage`, `BioCard`) | ok | Live QA `1440`/`768`/`375px` + `/bio/` PASS (solid curtain, WebGL2 IO pause/resume, perched companion, 0 errors) |
| S4 | GitHub Pages build & workflow (`vite.config.ts`, `deploy.yml`) | ok | `tsc` + Vitest 27/27 + `vite build` exit 0; `/bio/` strict subpath QA 50/50 HTTP 200, 0 root leaks |
| S5 | Brushbuddies cutout (`scripts/process_brushbuddy.py`) & curated art (`src/assets/art/`) | ok | 315x330 RGBA Brushbuddies + 5 clean local Witch Hat Atelier arts (`olruggio-atelier-lantern.jpg`, `brushbuddy-curled.png`, etc.) |
| S6 | Compact MusicPlayer & playlist hook (`MusicPlayer.tsx`, `useMusicPlayer.ts`) | ok | Standby + active rapid-next (`wantsPlaybackRef` + stale-catch guard) in Vitest 27/27; live QA 0 audio/404 errors |
| S7 | Scroll portfolio & hero transition (`ProjectsSection.tsx`, `App.tsx`) | ok | Live QA `1440`/`768`/`375px` + `/bio/` PASS (0 overflow, IO nav, filters, 10 safe links, curled Brushbuddy) |

## Now
Wave 3 polish, WebGL/scroll/CLS audit, and live production browser QA (`1440`/`768`/`375px` + strict `/bio/` subpath) complete and verified `SHIP` (0 console errors, 0 4xx/5xx, `27/27` Vitest). Ready to commit and push Waves 1–3 to `origin main` (`SellfC/bio`).

## Next
| ID | Task | Why / blocked on |
|---|---|---|
| P1 | Replace placeholder nickname, age, bio, Discord, GitHub, Telegram, FunPay, playlist tracks, and projects in `src/config/profile.ts` | Owner data left as typed templates |
| P2 | Optional physical mobile hardware touch & iOS Safari safe-area check + Slow 4G CLS / live `axe-core` pass | Sandbox `webview_browser` lacks `pointer: coarse`, Slow 4G throttling, `emulateMedia`, and `page.evaluate` |

Retired: **P3** (Wave 3 live browser QA completed across `1440`/`768`/`375px` and `/bio/` subpath)

## Knowledge base
Map, invariants, decisions, gotchas, negative knowledge and deep-dive files live in
`C:\Users\Даня\Documents\ProjectBase\mybio_site\` — start at `INDEX.md`. Both sides are maintained by the `roadmap` skill.
