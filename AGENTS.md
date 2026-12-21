# mybio_site — agent rules

Static personal bio site (`guns.lol`-inspired obsidian/amethyst aesthetic) built with Vite, React 19, TypeScript, Tailwind CSS v4, Framer Motion, and Sonner; ships to GitHub Pages via Actions.

## Commands
| Task | Command | cwd |
|---|---|---|
| dev server | `npm.cmd run dev` | repo root |
| typecheck | `npm.cmd run typecheck` | repo root |
| tests | `npm.cmd test` | repo root |
| build | `npm.cmd run build` | repo root |
| cutout | `python scripts/process_character.py` | repo root |

## Never
- Never use `npm` directly in Windows PowerShell 5.1 (execution policy blocks `npm.ps1`); use `npm.cmd` / `npx.cmd`.
- Never load/save images in Python with `cv2.imread`/`cv2.imwrite` (breaks on Cyrillic Windows user path `Даня`); use `PIL.Image` + NumPy.
- Never use `useState` inside `pointermove`/`mousemove` handlers; use `useMotionValue` + `useSpring` gated to `(hover: hover) and (pointer: fine)`.
- Never use 3+ keyframe arrays with `type: "spring"` in `framer-motion` v12; use two-keyframe velocity impulses.
- Never hardcode root-absolute `/assets/...` paths; keep `base: './'`, ES imports from `src/assets/`, and `resolvePublicAsset()` for `public/` files.
- Never add trackers, backend services, or fake view/online counters.
- Never force-push; normal `git push` to `origin main` is pre-approved after `typecheck`, `test`, and `build` pass.

## Context
`ROADMAP.md` = status and plan; read it once before substantive work. Knowledge base:
`C:\Users\Даня\Documents\ProjectBase\mybio_site\` — `rules.md` (read with the roadmap), `map.md`, `gotchas.md` / `negative.md`
(search first), deep files indexed in `INDEX.md`. Maintained by the `roadmap` skill.
