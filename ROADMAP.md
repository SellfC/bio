# mybio_site — project state

Personal dark obsidian-amethyst bio site (`Vite + React 19 + TS + Tailwind v4 + Framer Motion + Sonner`), built and verified for GitHub Pages deployment with placeholder owner profile values in `src/config/profile.ts`.

## Status
| ID | Component | State | Evidence |
|---|---|---|---|
| S1 | Character RGBA cutout pipeline (`scripts/process_character.py`) | ok | 567x891 RGBA PNG, transparent corners, 100% interior white preserved, visual dark-backdrop check passed |
| S2 | Profile config & asset URL resolver (`src/config/profile.ts`) | ok | `tsc --noEmit` + Vitest subpath resolver tests passed |
| S3 | Interactive bio UI (`EnterCurtain`, `CharacterStage`, `BioCard`) | ok | Vitest 16/16; prod headless Chrome QA (`vite preview`) at `375x812`, `768x1024`, `812x375`, `1440x900` (Slow 4G CLS<=0.00016, LCP<=2.4s, 0 axe 4.10.2 AA violations, >=44px touch targets on phone+tablet, 0px copy shift, permanent `clip-path: none` post-reveal, live reactive reduced-motion); real phone unverified |
| S4 | GitHub Pages build & workflow (`vite.config.ts`, `deploy.yml`) | ok | `tsc`+Vitest 16/16+`vite build` exit 0; verified under `/bio/` subpath in Chrome (8/8 200 OK, 0 console/404 errors); `deploy.yml` validated |

## Now
UI polish, CLS/interruption/performance fixes, and production headless Chrome QA (`375/768/1440` + `/bio/` subpath) complete; polish changes and `README.md` remote update are pushed to `SellfC/bio` (`main`) and ready for owner personalization in `src/config/profile.ts`.

## Next
| ID | Task | Why / blocked on |
|---|---|---|
| P1 | Replace placeholder nickname, age, bio, Discord, Telegram, FunPay, and optional audio in `src/config/profile.ts` | Owner data left blank in initial brief |
| P2 | Optional physical mobile hardware touch & iOS Safari safe-area check | Headless Chromium verified desktop/tablet/mobile layouts, but real phone hardware unavailable |

## Knowledge base
Map, invariants, decisions, gotchas, negative knowledge and deep-dive files live in
`C:\Users\Даня\Documents\ProjectBase\mybio_site\` — start at `INDEX.md`. Both sides are maintained by the `roadmap` skill.
