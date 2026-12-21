# mybio_site — project state

Personal dark obsidian-amethyst bio site (`Vite + React 19 + TS + Tailwind v4 + Framer Motion + Sonner`), built and verified for GitHub Pages deployment with placeholder owner profile values in `src/config/profile.ts`.

## Status
| ID | Component | State | Evidence |
|---|---|---|---|
| S1 | Character RGBA cutout pipeline (`scripts/process_character.py`) | ok | 567x891 RGBA PNG, transparent corners, 100% interior white preserved, visual dark-backdrop check passed |
| S2 | Profile config & asset URL resolver (`src/config/profile.ts`) | ok | `tsc --noEmit` + Vitest subpath resolver tests passed |
| S3 | Interactive bio UI (`EnterCurtain`, `CharacterStage`, `BioCard`) | ok | Vitest 13/13 passed; live headless Chrome subpath QA verified at `1280x820`, `768x900`, `375x812`, `360x640` (zero overlap, zero console/HTTP errors, zero clipped glow box); physical phone touch still unverified |
| S4 | GitHub Pages build & workflow (`vite.config.ts`, `deploy.yml`) | ok | `vite build` exit 0; served under `/mybio_site/` subpath in headless Chrome with 200 on all assets & WAV audio; CI runs typecheck + test + build |

## Now
Implementation and headless Chrome visual/functional QA complete; awaiting owner personalization in `src/config/profile.ts` and optional real-device phone check before pushing to GitHub.

## Next
| ID | Task | Why / blocked on |
|---|---|---|
| P1 | Replace placeholder nickname, age, bio, Discord, Telegram, FunPay, and optional audio in `src/config/profile.ts` | Owner data left blank in initial brief |
| P2 | Optional physical mobile hardware touch & iOS Safari safe-area check | Headless Chromium verified desktop/tablet/mobile layouts, but real phone hardware unavailable |
| P3 | Initialize git repo, push `main`, and enable GitHub Actions Pages in repo settings | Explicit no-push rule until owner approves |

## Knowledge base
Map, invariants, decisions, gotchas, negative knowledge and deep-dive files live in
`C:\Users\Даня\Documents\ProjectBase\mybio_site\` — start at `INDEX.md`. Both sides are maintained by the `roadmap` skill.
