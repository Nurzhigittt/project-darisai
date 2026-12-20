# DärisAI brand guide

The supplied logo and the existing product screenshots are the source of truth. This guide records how the identity is applied; it does not replace the original artwork.

## Palette

| Name | Hex | Use |
| --- | --- | --- |
| Mint Cream | `#EAF2EF` | Primary page surface, quiet cards, light logo ground |
| Vintage Berry | `#912F56` | Primary actions, mark, editorial emphasis, links |
| Jet Black | `#122C34` | Typography, dark surfaces, deep contrast |
| Yale Blue | `#224870` | Secondary structure, architecture, diagrams |
| Rose Kiss | `#FF70A6` | Warm accent, Ripple highlight |

Do not introduce purple, violet, orange or neon gradients. Status colours for semantic states should be resolved through the existing tokens, not new brand accents.

## The mark

The official mark is the supplied symbol: two mirrored arcs around a round core with a rose-to-berry gradient. The lockup pairs it with the outlined **DärisAI** lettering. The supplied files in [`brand/source`](../../brand/source) are canonical; everything else is derived from them.

- [`brand/logo/daris-mark.svg`](../../brand/logo/daris-mark.svg) — symbol, transparent.
- [`brand/logo/daris-mark.png`](../../brand/logo/daris-mark.png) — transparent raster derivative.
- [`brand/logo/daris-logo-light.svg`](../../brand/logo/daris-logo-light.svg) — symbol + lettering on Mint Cream.
- [`brand/logo/daris-logo-dark.svg`](../../brand/logo/daris-logo-dark.svg) — lockup for dark surfaces: Mint Cream arcs and lettering, the same gradient core.
- [`brand/logo/daris-wordmark.svg`](../../brand/logo/daris-wordmark.svg) — lettering alone.

Do not redraw, recolour outside these two variants, rotate or stretch the mark. Preserve clear space of at least half the core's diameter around it.

## Typography

- **Geologica** — every heading and page title, landing display, wordmark, navigation and brand labels. The full variable font is bundled locally with Cyrillic support; keep `ss01` on and `SHRP 0`, `slnt 0`.
- **IBM Plex Sans** — interface body, long-form reading, controls, tables and technical copy.

The product uses no serif face. Both families are bundled locally. No runtime Google Fonts request is required. Verify Latin, Cyrillic and Cyrillic-extended glyphs when adding new copy.

## Messaging

Primary, student-first:

- **EN:** Didn't understand everything? That's okay.
- **RU:** Не всё понятно? Это нормально.
- **KK:** Түсінбей қалдың ба? Ондай болады.

Positioning:

> Local-first intelligence. Human-centered education.

Tone: calm, human, precise, never patronising. Do not imply that a signal measures learning, that silence means understanding, or that AI is automatically correct.

## Surfaces and motion

- Warm mint backgrounds with subtle mint-to-rose light.
- Berry primary cards and buttons with cream text.
- Deep teal-black typography and generous whitespace.
- Rounded cards, restrained dotted textures, hand-drawn underline accents.
- No cyberpunk, glassmorphism walls, neon or meaningless motion.
- Motion must respect `prefers-reduced-motion`; theme changes are atomic for contrast.

## Asset index

| Asset | Path |
| --- | --- |
| Hero light/dark | [`brand/readme/hero-light.png`](../../brand/readme/hero-light.png), [`hero-dark.png`](../../brand/readme/hero-dark.png) |
| Social preview | [`brand/social/social-preview-light.png`](../../brand/social/social-preview-light.png), [dark](../../brand/social/social-preview-dark.png) |
| Workflow | [`brand/diagrams/workflow.png`](../../brand/diagrams/workflow.png) |
| Signal → Ripple | [`brand/diagrams/signal-ripple.png`](../../brand/diagrams/signal-ripple.png) |
| System architecture | [`brand/diagrams/axiom-architecture.png`](../../brand/diagrams/axiom-architecture.png) |
| Verified evidence | [`brand/diagrams/metrics.png`](../../brand/diagrams/metrics.png) |
| Current product gallery | [`brand/readme/gallery`](../../brand/readme/gallery) |
| PWA / favicon / Apple | [`brand/icons`](../../brand/icons), [`frontend/public/icons`](../../frontend/public/icons) |

## Reproduce

```bash
(cd frontend && node scripts/build-brand-assets.mjs)
# with the development stack and synthetic data running:
cd frontend
node scripts/capture-readme-static.mjs
node scripts/capture-readme-live.mjs   # after starting scripts/loadtest.py
node scripts/capture-readme-post.mjs   # on a transcript-backed seeded lecture
cd ..
python scripts/render_readme_assets.py
cd frontend
node scripts/render-readme-hero.mjs
node scripts/render-readme-diagrams.mjs
```

The screenshot capture scripts use Playwright and the current product build. Raw
captures live in the ignored `brand/readme/raw/` directory; `python
scripts/render_readme_assets.py` frames them into the committed gallery.
The diagrams and hero are rendered from HTML with the bundled Geologica and
IBM Plex fonts, so no runtime Google Fonts request is needed.

## Accessibility

- Body and control text must meet WCAG 2.2 AA contrast in both themes.
- Mint on Berry and cream on Jet Black are the preferred high-contrast pairs.
- Rose Kiss on Mint Cream is an accent, not a body-text colour.
- Do not put white text on Rose Kiss without checking the computed ratio.
- Keep visible focus rings, keyboard-operable dialogs and reduced-motion behaviour.
