# mybio_site — project state

Personal dark obsidian-amethyst bio & scroll-portfolio site (`Vite + React 19 + TS + Tailwind v4 + Framer Motion + Sonner`), built for GitHub Pages deployment with typed placeholder owner profile, playlist, and project templates in `src/config/profile.ts`.

## Status
| ID | Component | State | Evidence |
|---|---|---|---|
| S1 | Character RGBA cutout & weight map (`scripts/process_character.py`) | ok | 563x889 halo-free RGBA (`100%` interior white, `<148` hair barrier + `ink_solid=14`, `hair_outer_fringe_mean_luma=9.37`) + RGBA weights (`[180..255]`, eyes `R=0`, feet `B=0`) |
| S2 | Profile, playlist & portfolio config (`src/config/profile.ts`) | ok | Owner data live (`Sell`, `18 лет`, `Сон, музыка, дота, учеба.`, direct Discord link, `@SellfC`, `@DanyaDart`, FunPay `3643760`, `Кино — Проснись` active track + extracted cover, `Sell Bio` + 2 slots); `tsc --noEmit` + Vitest `59/59` |
| S3 | Interactive bio stage (`EnterCurtain`, `OlruggioRig`, `CharacterStage`, `BioCard`, `BrushbuddiesRig`) | ok | Wide Hero (`max-w-6xl`/`1260px`, `md:items-center`, `BioCard` `md:-mt-4 lg:-mt-6`), mobile poster (`w-[228..276px]`, `-mb-8..-10`), zero live `backdrop-filter` / `drop-shadow` on active WebGL/Canvas2D (`radial-gradient` halos + layered obsidian glass), `OlruggioRig` `24×36` / `antialias: false` / `powerPreference: "default"` / DPR `<=1.5` / `30/60fps` pacing; live QA PASS (`0` errors) |
| S4 | GitHub Pages build & workflow (`vite.config.ts`, `deploy.yml`) | ok | `tsc` + Vitest `50/50` + `vite build` (`4.61s`) exit 0; strict `/bio/` QA (`31/31` HTTP 200, `0` leaks, `0` 404s) + root `50/50` HTTP 200 |
| S5 | Brushbuddies cutout (`scripts/process_brushbuddy.py`) & curated art (`src/assets/art/`) | ok | 315x330 RGBA Brushbuddies + 6 clean local Witch Hat Atelier arts (incl. `brushbuddy-crawler.png`) |
| S6 | MusicPlayer, FloatingMusicDock & playlist hook (`MusicPlayer.tsx`, `FloatingMusicDock.tsx`, `useMusicPlayer.ts`) | ok | Shared `useMusicPlayer` w/ `pause()`, compositor-only `FloatingMusicDock` (fixed `rounded-[22px]`, uniform `scale`/`y`/`opacity`, `grid-template-rows` tray, `Escape`, IO deadband hysteresis, `375px` readable title flex + `Toaster` `mobileOffset={isDockVisible ? 84 : 16}`), collapsed restore row + top-nav `nav-restore-player`, `sessionStorage`; Vitest `58/58` + live QA 5 viewports + `/bio/` PASS |
| S7 | Scroll portfolio & hero transition (`ProjectsSection.tsx`, `App.tsx`, `SlidingTabIndicator.tsx`, `CurledBrushbuddyRig.tsx`, `ScrollFollowerBrushbuddy.tsx`) | ok | Softened `SCROLL_SPRING`/`EASE_OUT` `[0.22,1,0.36,1]`, `GithubOrbitCompanion` (`wrapAngleDelta` + corner slowdown + `effectiveR`), seam-track `ScrollFollowerBrushbuddy` (`SEAM_SPRING` 62/22/1.05, `>=5px` facing hysteresis, `seam-ink-glow` trail); live QA 4 viewports + `/bio/` PASS |
| S8 | Offline character rigs (`scripts/build_olruggio_skin.py`, `scripts/decompose_rigs_local.py`, `scripts/calibrate_rigs.py`, `src/lib/rigEngine.ts`, `src/assets/rigs/*`) | ok | 5 rigs: Olruggio WebGL2 LBS (`24×36`, `antialias: false`, `powerPreference: "default"`, `30/60fps` pacing, `32.3 KB`), Brushbuddies (`MAE=4.44`), Curled (`MAE=0.58`, `entered`-gated), Follower (`MAE=0.04`), Crawler (`MAE=1.59`, Pass 4 QA `PASS`); DPR `<=1.5`, `isNearViewportOnMount` |
| S9 | Witch Hat Atelier atmosphere (`MagicAtmosphereCanvas.tsx`, `ArcaneSigilBackdrop.tsx`, `magicFxBus.ts`) | ok | `dpr=1` (`1.296 MP` @ `1440×900`, `2.074 MP` @ `1920×1080`), `32×32` pre-rendered glow stamps (`drawImage` + `globalAlpha`), `30/22` motes, `30/60fps` adaptive pacing, `64×64` PNG noise grain (no SVG `feTurbulence`), `ArcaneSigilBackdrop` Hero SVGs `animationPlayState: paused` in `#projects`, aurora paused on `document.hidden`; Vitest `63/63` + live QA `0` errors |

## Now
Wave 9 (GPU/VRAM/frame-pacing optimization) is **SHIP**: removed all live `backdrop-filter: blur(...)` (`6 -> 0` in `#projects`, `2 -> 0` in Hero) and live canvas `filter: drop-shadow(...)` (`4 -> 0`, replaced with static zero-blur `radial-gradient` halos), replaced SVG `<feTurbulence>` with pre-baked `64×64` PNG noise, dropped `MagicAtmosphereCanvas` to `dpr=1` + `32×32` offscreen glow stamps (`drawImage`) + `30/22` motes + `30/60fps` pacing, tuned `OlruggioRig` to `24×36` (`1,728` tris) + `antialias: false` + `powerPreference: "default"` + `dpr<=1.5` + `30/60fps` pacing, added `entered` gating + `dpr<=1.5` + `30/60fps` pacing + `isNearViewportOnMount` to mini-rigs & `GithubOrbitCompanion`, and paused Hero `ArcaneSigilBackdrop` SVGs (`3/3`) in `#projects` + aurora when `document.hidden`. Canvas backing MP @ `DPR=1.25`: **`2.536 -> 1.807 MP`** (`1440×900`, `-28.7%`) and **`3.751 -> 2.584 MP`** (`1920×1080`, `-31.1%`; `2x` HiDPI displays save up to `75%` particle fill-rate). Verified: `tsc --noEmit` exit 0, Vitest `63/63`, `vite build` `3.27s`, live QA `1440/1920/375px` + `/bio/` (`0` errors, `0` 404s, `0px` overflow, HTTP `206` audio). Committed and pushed to `origin main` (`SellfC/bio`).

## Next
| ID | Task | Why / blocked on |
|---|---|---|
| P1 | Replace the 2 placeholder project slots (`project-slot-1`, `project-slot-2`) in `src/config/profile.ts` with real projects when ready | Owner profile, contacts, and first track (`Кино — Проснись`) are populated |
| P2 | Optional physical mobile hardware touch & iOS Safari safe-area check + Slow 4G CLS / live `axe-core` pass | Sandbox `webview_browser` lacks `pointer: coarse`, Slow 4G throttling, `emulateMedia`, and `page.evaluate` |

Retired: **P3** (Wave 3 live browser QA completed across `1440`/`768`/`375px` and `/bio/` subpath)

## Knowledge base
Map, invariants, decisions, gotchas, negative knowledge and deep-dive files live in
`C:\Users\Даня\Documents\ProjectBase\mybio_site\` — start at `INDEX.md`. Both sides are maintained by the `roadmap` skill.
