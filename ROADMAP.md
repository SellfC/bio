# mybio_site — project state

Personal dark obsidian-amethyst bio & scroll-portfolio site (`Vite + React 19 + TS + Tailwind v4 + Framer Motion + Sonner`), built for GitHub Pages deployment with typed placeholder owner profile, playlist, and project templates in `src/config/profile.ts`.

## Status
| ID | Component | State | Evidence |
|---|---|---|---|
| S1 | Character RGBA cutout & weight map (`scripts/process_character.py`) | ok | 563x889 halo-free RGBA (`100%` interior white, `<148` hair barrier + `ink_solid=14`, `hair_outer_fringe_mean_luma=9.37`) + RGBA weights (`[180..255]`, eyes `R=0`, feet `B=0`) |
| S2 | Profile, playlist & portfolio config (`src/config/profile.ts`) | ok | `tsc --noEmit` + Vitest 27/27 (`resolvePublicAsset`, `sanitizeExternalUrl`, `resolveOptionalImage`, `curatedArt`) |
| S3 | Interactive bio stage (`EnterCurtain`, `OlruggioRig`, `CharacterStage`, `BioCard`, `BrushbuddiesRig`) | ok | Wide Hero (`max-w-6xl`/`1260px`, `md:items-center`, `BioCard` `md:-mt-4 lg:-mt-6`), nav clearance `+20.2/+133.8px` (`1440/1920`), height-clamped `h-[100dvh] overflow-hidden` + temp `wheel`/`touchmove` guard locking scroll behind `EnterCurtain` (`html.y=0`, `body.y=0` after 2x wheel on root & `/bio/`), WebGL2 LBS `OlruggioRig`; live QA PASS (`0` errors) |
| S4 | GitHub Pages build & workflow (`vite.config.ts`, `deploy.yml`) | ok | `tsc` + Vitest `50/50` + `vite build` (`4.61s`) exit 0; strict `/bio/` QA (`31/31` HTTP 200, `0` leaks, `0` 404s) + root `50/50` HTTP 200 |
| S5 | Brushbuddies cutout (`scripts/process_brushbuddy.py`) & curated art (`src/assets/art/`) | ok | 315x330 RGBA Brushbuddies + 6 clean local Witch Hat Atelier arts (incl. `brushbuddy-crawler.png`) |
| S6 | MusicPlayer, FloatingMusicDock & playlist hook (`MusicPlayer.tsx`, `FloatingMusicDock.tsx`, `useMusicPlayer.ts`) | ok | Shared `useMusicPlayer` w/ `pause()`, compositor-only `FloatingMusicDock` (fixed `rounded-[22px]`, uniform `scale`/`y`/`opacity`, `grid-template-rows` tray, `Escape`, IO deadband hysteresis `[1,1,1,1,1]`), collapsed restore row + top-nav `nav-restore-player`, `sessionStorage`; Vitest `55/55` + live QA 4 viewports + `/bio/` PASS |
| S7 | Scroll portfolio & hero transition (`ProjectsSection.tsx`, `App.tsx`, `SlidingTabIndicator.tsx`, `CurledBrushbuddyRig.tsx`, `ScrollFollowerBrushbuddy.tsx`) | ok | Softened `SCROLL_SPRING`/`EASE_OUT` `[0.22,1,0.36,1]`, `GithubOrbitCompanion` (`wrapAngleDelta` + corner slowdown + `effectiveR`), seam-track `ScrollFollowerBrushbuddy` (`SEAM_SPRING` 62/22/1.05, `>=5px` facing hysteresis, `seam-ink-glow` trail); live QA 4 viewports + `/bio/` PASS |
| S8 | Offline character rigs (`scripts/build_olruggio_skin.py`, `scripts/decompose_rigs_local.py`, `scripts/calibrate_rigs.py`, `src/lib/rigEngine.ts`, `src/assets/rigs/*`) | ok | 5 rigs: Olruggio WebGL2 LBS (`32.3 KB`), Brushbuddies (`MAE=4.44`, `45.3 KB`), Curled (`MAE=0.58`, `38.8 KB`), Follower (`MAE=0.04`, `36.0 KB`), Crawler (`MAE=1.59`, `40.7 KB`, Pass 4 QA `PASS`, 0 seam cracks, 0 magenta tears) |
| S9 | Witch Hat Atelier atmosphere (`MagicAtmosphereCanvas.tsx`, `ArcaneSigilBackdrop.tsx`, `magicFxBus.ts`) | ok | `entered`-gated 3-depth ink/lantern particles, pointer spark trail + zero-alloc nearest-3 constellation threads, expanding dashed glyph rings (`ring?: boolean`, incl. Discord copy), drifting aurora washes (`.aurora-drift-a/b`), `.glass-top-specular` on `BioCard`/`featured`/`FloatingMusicDock`; live QA `0` errors, `55/55` Vitest |

## Now
Wave 7 (silky Apple / Emil Kowalski motion tuning + balanced Witch Hat Atelier effects) is **SHIP**: compositor-only `FloatingMusicDock` (fixed `rounded-[22px]`, `grid-template-rows` tray, IO deadband hysteresis), silky `ScrollFollowerBrushbuddy` (`SEAM_SPRING` 62/22/1.05, `>=5px` facing hysteresis, `seam-ink-glow`), smooth corner-rounding `GithubOrbitCompanion` (`wrapAngleDelta` + corner slowdown), unified `EASE_OUT` `[0.22,1,0.36,1]` & softened springs across `App`/`BioCard`/`CharacterStage`/`EnterCurtain`/`ProjectsSection`, drifting aurora washes, zero-alloc constellation threads, expanding glyph rings (incl. Discord copy), and `.glass-top-specular`. Verified: `21st:check` `0` errors, `tsc --noEmit` exit 0, Vitest `55/55`, `vite build` `4.17s`, live QA across `1920/1440/768/375px` + strict `/bio/` (`0` console/404/overflow errors). Committed and pushed to `origin main` (`SellfC/bio`).

## Next
| ID | Task | Why / blocked on |
|---|---|---|
| P1 | Replace placeholder nickname, age, bio, Discord, GitHub, Telegram, FunPay, playlist tracks, and projects in `src/config/profile.ts` | Owner data left as typed templates |
| P2 | Optional physical mobile hardware touch & iOS Safari safe-area check + Slow 4G CLS / live `axe-core` pass | Sandbox `webview_browser` lacks `pointer: coarse`, Slow 4G throttling, `emulateMedia`, and `page.evaluate` |

Retired: **P3** (Wave 3 live browser QA completed across `1440`/`768`/`375px` and `/bio/` subpath)

## Knowledge base
Map, invariants, decisions, gotchas, negative knowledge and deep-dive files live in
`C:\Users\Даня\Documents\ProjectBase\mybio_site\` — start at `INDEX.md`. Both sides are maintained by the `roadmap` skill.
