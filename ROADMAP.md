# mybio_site — project state

Personal dark obsidian-amethyst bio & scroll-portfolio site (`Vite + React 19 + TS + Tailwind v4 + Framer Motion + Sonner`), built for GitHub Pages deployment with typed placeholder owner profile, playlist, and project templates in `src/config/profile.ts`.

## Status
| ID | Component | State | Evidence |
|---|---|---|---|
| S1 | Character RGBA cutout & weight map (`scripts/process_character.py`) | ok | 563x889 halo-free RGBA (`100%` interior white, `<148` hair barrier + `ink_solid=14`, `hair_outer_fringe_mean_luma=9.37`) + RGBA weights (`[180..255]`, eyes `R=0`, feet `B=0`) |
| S2 | Profile, playlist & portfolio config (`src/config/profile.ts`) | ok | `tsc --noEmit` + Vitest 27/27 (`resolvePublicAsset`, `sanitizeExternalUrl`, `resolveOptionalImage`, `curatedArt`) |
| S3 | Interactive bio stage (`EnterCurtain`, `OlruggioRig`, `CharacterStage`, `BioCard`, `BrushbuddiesRig`) | ok | Wide Hero (`max-w-6xl`/`1260px`), stacked-SVG glyph-ring curtain, `bio-card-3d-stage` `preserve-3d` with physically attached `BrushbuddiesRig` (`z: 18` + tilt inertia), continuous WebGL2 LBS `OlruggioRig`; Wave 3 live QA `/bio/` + `1920`/`1440`/`768`/`375px` PASS (`0` errors) |
| S4 | GitHub Pages build & workflow (`vite.config.ts`, `deploy.yml`) | ok | `tsc` + Vitest 41/41 + `vite build` exit 0; strict `/bio/` subpath QA (`44/44` HTTP 200, `0` leaks, `0` 404s) + relative `./assets/...` refs (`73.6 KB` rig assets, `<4 KB` blink patches inlined) |
| S5 | Brushbuddies cutout (`scripts/process_brushbuddy.py`) & curated art (`src/assets/art/`) | ok | 315x330 RGBA Brushbuddies + 5 clean local Witch Hat Atelier arts (`olruggio-atelier-lantern.jpg`, `brushbuddy-curled.png`, etc.) |
| S6 | Compact MusicPlayer & playlist hook (`MusicPlayer.tsx`, `useMusicPlayer.ts`) | ok | Standby + active rapid-next + active playback glow elevation in Vitest 39/39; live QA 0 audio/404 errors |
| S7 | Scroll portfolio & hero transition (`ProjectsSection.tsx`, `App.tsx`, `SlidingTabIndicator.tsx`) | ok | Wide `max-w-6xl` 12-col bento (`7+5`, `6+6`), `layoutKey`-scoped `SlidingTabIndicator` + scroll-spy lock (`0` bounce/jump), snoozing curled Brushbuddy; live QA `1920`/`1440`/`768`/`375px` PASS |
| S8 | Offline character rigs (`scripts/build_olruggio_skin.py`, `scripts/decompose_rigs_local.py`, `scripts/calibrate_rigs.py`, `src/lib/rigEngine.ts`, `src/assets/rigs/*`) | ok | Olruggio WebGL2 LBS (`max_err=1e-6`, `skin-bones-a/b.png` `32.3 KB` + `08_eyes_closed.webp`, LBS sheet `PASS` + live QA `PASS`); Brushbuddies Canvas2D QA `PASS` (`MAE=4.44`, `45.3 KB` + `05a`/`05b`); `?debug=1` portal inspector + weight heatmap |
| S9 | Witch Hat Atelier atmosphere (`MagicAtmosphereCanvas.tsx`, `ArcaneSigilBackdrop.tsx`, `magicFxBus.ts`) | ok | `entered`-gated 3-depth ink/lantern particles, pointer spark trail + leave reset, click bursts, music boost, stacked-SVG compositor astrolabe sigils faded on `#projects`; live QA `0` console/404 errors, `41/41` Vitest |

## Now
Wave 3 final polish, GPU/animation audit, and live production QA (`1920`/`1440`/`768`/`375px` + strict `/bio/` subpath) are **SHIP** (`21st:check` `0` errors, `tsc --noEmit`, `41/41` Vitest, `vite build`, `0` console errors, `0` failed requests across `/bio/` `44/44` and root `50/50`). Key fixes: `SlidingTabIndicator` `layoutKey` effect scoping (eliminates frame-1 spring jump), `PerchedCompanion` `z: 18` motion composition, `MagicAtmosphereCanvas` & `ArcaneSigilBackdrop` `entered` gating + `sigilScrollOpacity` fade on `#projects`, stacked `<svg>` compositor promotion, aligned `gap-3` contact columns, and updated `README.md` (`https://sellfc.github.io/bio/`). Ready to commit and push to `origin main` (`SellfC/bio`).

## Next
| ID | Task | Why / blocked on |
|---|---|---|
| P1 | Replace placeholder nickname, age, bio, Discord, GitHub, Telegram, FunPay, playlist tracks, and projects in `src/config/profile.ts` | Owner data left as typed templates |
| P2 | Optional physical mobile hardware touch & iOS Safari safe-area check + Slow 4G CLS / live `axe-core` pass | Sandbox `webview_browser` lacks `pointer: coarse`, Slow 4G throttling, `emulateMedia`, and `page.evaluate` |

Retired: **P3** (Wave 3 live browser QA completed across `1440`/`768`/`375px` and `/bio/` subpath)

## Knowledge base
Map, invariants, decisions, gotchas, negative knowledge and deep-dive files live in
`C:\Users\Даня\Documents\ProjectBase\mybio_site\` — start at `INDEX.md`. Both sides are maintained by the `roadmap` skill.
