# mybio_site — project state

Personal dark obsidian-amethyst bio & scroll-portfolio site (`Vite + React 19 + TS + Tailwind v4 + Framer Motion + Sonner`), built for GitHub Pages deployment with typed placeholder owner profile, playlist, and project templates in `src/config/profile.ts`.

## Status
| ID | Component | State | Evidence |
|---|---|---|---|
| S1 | Character RGBA cutout & weight map (`scripts/process_character.py`) | ok | 563x889 halo-free RGBA (`100%` interior white, `<148` hair barrier + `ink_solid=14`, `hair_outer_fringe_mean_luma=9.37`) + RGBA weights (`[180..255]`, eyes `R=0`, feet `B=0`) |
| S2 | Profile, playlist & portfolio config (`src/config/profile.ts`) | ok | `tsc --noEmit` + Vitest 27/27 (`resolvePublicAsset`, `sanitizeExternalUrl`, `resolveOptionalImage`, `curatedArt`) |
| S3 | Interactive bio stage (`EnterCurtain`, `OlruggioRig`, `CharacterStage`, `BioCard`, `BrushbuddiesRig`) | ok | Wide Hero (`max-w-6xl`/`1260px`, `md:items-center`, `BioCard` `md:-mt-4 lg:-mt-6`), nav clearance `+20.1/+43.8/+133.8px` (`1280/1440/1920`), `bio-card-3d-stage` `preserve-3d` with `BrushbuddiesRig` (`z: 18`), WebGL2 LBS `OlruggioRig`; live QA PASS (`0` errors) |
| S4 | GitHub Pages build & workflow (`vite.config.ts`, `deploy.yml`) | ok | `tsc` + Vitest 45/45 + `vite build` (`2.85s`) exit 0; strict `/bio/` QA (`28/28` HTTP 200, `0` leaks, `0` 404s) + relative `./assets/...` refs (`<4 KB` blink/awake patches inlined) |
| S5 | Brushbuddies cutout (`scripts/process_brushbuddy.py`) & curated art (`src/assets/art/`) | ok | 315x330 RGBA Brushbuddies + 5 clean local Witch Hat Atelier arts (`olruggio-atelier-lantern.jpg`, `brushbuddy-curled.png`, etc.) |
| S6 | Compact MusicPlayer & playlist hook (`MusicPlayer.tsx`, `useMusicPlayer.ts`) | ok | Standby + active rapid-next + active playback glow elevation in Vitest 39/39; live QA 0 audio/404 errors |
| S7 | Scroll portfolio & hero transition (`ProjectsSection.tsx`, `App.tsx`, `SlidingTabIndicator.tsx`, `CurledBrushbuddyRig.tsx`, `ScrollFollowerBrushbuddy.tsx`) | ok | Wide `max-w-6xl` 12-col bento (`7+5`, `6+6`), `layoutKey`-scoped `SlidingTabIndicator` + scroll-spy lock, live `CurledBrushbuddyRig` (`data-awake` wake-up, `MAE=0.58`, `38.8 KB`), xl+ `ScrollFollowerBrushbuddy` (`MAE=0.04`, `36.0 KB`, scroll velocity physics + bidirectional jump); live QA 5 viewports + `/bio/` PASS |
| S8 | Offline character rigs (`scripts/build_olruggio_skin.py`, `scripts/decompose_rigs_local.py`, `scripts/calibrate_rigs.py`, `src/lib/rigEngine.ts`, `src/assets/rigs/*`) | ok | 4 rigs: Olruggio WebGL2 LBS (`32.3 KB`), Brushbuddies (`MAE=4.44`, `45.3 KB`), Curled (`MAE=0.58`, `38.8 KB`), Follower (`MAE=0.04`, `36.0 KB`); `insetPad` bleed margin + `erode_mask(fg, 4..5)` containment |
| S9 | Witch Hat Atelier atmosphere (`MagicAtmosphereCanvas.tsx`, `ArcaneSigilBackdrop.tsx`, `magicFxBus.ts`) | ok | `entered`-gated 3-depth ink/lantern particles, pointer spark trail + leave reset, click bursts, scroll-follower trail sparks, music boost, stacked-SVG compositor astrolabe sigils faded on `#projects`; live QA `0` console/404 errors, `45/45` Vitest |

## Now
Wave 4 targeted improvements (lifted `BioCard` in Hero with `md:items-center` + `md:-mt-4 lg:-mt-6`, multi-layer `CurledBrushbuddyRig` with hover/click wake-up eyes in `ProjectsSection`, and scroll-linked `ScrollFollowerBrushbuddy` flying along the right margin on `xl+` with velocity tilt, tail inertia, sparks, and bidirectional section jump) are **SHIP** (`21st:check` `0` errors, `tsc --noEmit`, `45/45` Vitest, `vite build` `2.85s`, Pass 3 Python rig QA `PASS` on both new rigs, live QA across `1920/1440/1280/768/375px` + strict `/bio/` `28/28` & root `50/50` HTTP 200 with `0` console errors). Ready to commit and push to `origin main` (`SellfC/bio`).

## Next
| ID | Task | Why / blocked on |
|---|---|---|
| P1 | Replace placeholder nickname, age, bio, Discord, GitHub, Telegram, FunPay, playlist tracks, and projects in `src/config/profile.ts` | Owner data left as typed templates |
| P2 | Optional physical mobile hardware touch & iOS Safari safe-area check + Slow 4G CLS / live `axe-core` pass | Sandbox `webview_browser` lacks `pointer: coarse`, Slow 4G throttling, `emulateMedia`, and `page.evaluate` |

Retired: **P3** (Wave 3 live browser QA completed across `1440`/`768`/`375px` and `/bio/` subpath)

## Knowledge base
Map, invariants, decisions, gotchas, negative knowledge and deep-dive files live in
`C:\Users\Даня\Documents\ProjectBase\mybio_site\` — start at `INDEX.md`. Both sides are maintained by the `roadmap` skill.
