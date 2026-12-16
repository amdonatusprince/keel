# Brand: Melo

_Status: active. Source of truth for colour, type and voice in `web/`._

**Quality, in one line:** reads like a ship's ledger that a treasury committee
would trust, and shows every claim with a number it can check.

The site follows the Unvibe guide (Koladele Olaitan, @publikphigor) house rules (no
eyebrow labels, no middot pills, no gradients, no decorative numbering, cool
WCAG-checked palette). The logo's brass is the one warm colour, kept because it
is the brand, and used only where the "proof" idea is.

## Logo

The mark (hull, mast and brass keel fin) is kept from the original logo;
`web/public/melo-icon.png` is its raster. The MELO letters are drawn with the
same straight cuts and stroke weight as the mark. Vectors live in
`web/src/components/Logo.tsx` (theme-aware) and `assets/logo.svg` (fixed colours).
The brass keel fin never changes colour.

## Colour tokens (named by job, `web/src/index.css`)

| Token | Light | Dark | Job |
|---|---|---|---|
| `--bg` | `#F3F5F8` | `#0A1220` | Page |
| `--surface` | `#FFFFFF` | `#0F1A2A` | Cards |
| `--surface-2` | `#F7F9FB` | `#142238` | Insets |
| `--text` | `#0F1E30` | `#E8EDF4` | Text, primary button |
| `--text-2` | `#34435A` | `#C2CCDA` | Body copy |
| `--muted` | `#56637A` | `#93A1B6` | Captions, metadata |
| `--line` | `#DCE2EA` | `#1E2D44` | Table rules, tracks |
| `--line-strong` | `#8996A8` | `#5A6E8C` | Input borders |
| `--accent` (brass) | `#94671A` | `#D4A24C` | Melo fin, the seal mark, the risk limit |
| `--ok` / `--bad` | `#16764A` / `#B3362B` | `#4CC38A` / `#F2857A` | Approved / refused |

Contrast, calculated (WCAG 2.2):

| Pair | Light | Dark |
|---|---|---|
| text on surface / bg | 16.8 / 15.4 | 14.9 / 15.9 |
| text-2 on surface | 10.0 | 10.8 |
| muted on surface / bg | 6.1 / 5.6 | 6.7 / 7.2 |
| ok / bad on surface | 5.6 / 6.0 | 7.9 / 7.0 |
| ok / bad on their soft backgrounds | 4.9 / 5.1 | 6.9 / 6.4 |
| input border on surface (UI) | 3.0 | 3.4 |
| brass limit mark on risk track (UI) | 3.8 | 6.0 |
| focus ring (text colour) on bg | 15.4 | 15.9 |

## Type

IBM Plex Sans (variable) for everything, IBM Plex Mono for amounts, hashes and
the seal. Plex was drawn for engineering and finance work; its cut joints echo
the logo's angles, and the Mono sibling makes numbers read like a ledger.
Self-hosted via Fontsource. Body 16 to 18px, metadata never below 13px.

## The one highlight idea: the seal

A proof is a seal. A highlighted phrase is set in Plex Mono and underscored by
the keel's brass line, like a signature (`.seal`). Used in the hero ("A proof")
and the 404 page only.

## Shape and motion

Radii: 8px (controls), 12px (cards), full (status chips). No shadows; cards are
separated by a 1px border and background change. Motion: 150ms colour/press
feedback, one 250ms rise for new agent proposals, nothing looping. Reduced
motion removes the rise.

## Voice

Plain and specific. Say what the vault does, with the number. No hype words, no
"seamless", no exclamation marks. Buttons name the result: "Run the treasurer",
"Generate proof", "Submit to Stellar", "Set limit".
