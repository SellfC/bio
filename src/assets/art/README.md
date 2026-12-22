# Curated Olruggio & Brushbuddy (Fudemushi) Art Assets

Local, watermark-free artwork from *Witch Hat Atelier* (*Tongari Boushi no Atelier*, Kamome Shirahama) bundled directly via ES imports so GitHub Pages subpath builds (`base: "./"`) never depend on hotlinked third-party URLs.

| File | Dimensions | Format & Source | Intended Role |
|---|---|---|---|
| `olruggio-atelier-lantern.jpg` | `1440x929` | RGB JPEG — Official Kamome Shirahama illustration (Olruggio, Qifrey & Brushbuddy around glowing armillary sphere) | Music player default cover art (`profile.playlist.defaultCover`) |
| `brushbuddy-anime.png` | `860x624` | Transparent RGBA PNG (`45.8%` transparent) — Official anime Brushbuddy profile visual | Alternate full-color Brushbuddy companion / decorative accent |
| `olruggio-sitting-manga.png` | `1272x1239` | RGB PNG (opaque white paper) — Official Vol. 2 sitting ink illustration | Subtle obsidian-glass ink etching backdrop (`profile.cardBackdropArt`, inverted via `cardBackdropTone: "ink"`) |
| `olruggio-anime-full.png` | `1084x1640` | Transparent RGBA PNG (`54.4%` transparent) — Official anime character sheet | Alternate full-color Olruggio portrait / stage visual |
| `brushbuddy-curled.png` | `699x565` | Transparent RGBA PNG (`64.8%` transparent) — Official *Archives 2026* Brushbuddy ink art | Interactive Brushbuddy accent in `ProjectsSection` (`profile.projectsSection.companionArt`) |

Companion cutout generated from the owner's uploaded paper reference (`src/assets/raw/brushbuddies-raw.jpg`):
- `../brushbuddies.png` (`315x330` RGBA) — reproduced via `python scripts/process_brushbuddy.py`.

Main live-animated stage character & weight map (`src/assets/raw/character-full-raw.jpg`):
- `../character-full.png` (`563x889` RGBA) + `../character-weights.png` (`563x889` RGBA) — reproduced via `python scripts/process_character.py`.
