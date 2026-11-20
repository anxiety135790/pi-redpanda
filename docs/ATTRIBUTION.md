# Attribution, Licensing & Redistribution

This repository inlines two Pi extensions in source form and adds a Red Panda branding and workflow layer:

- `src/starline/` originates from **pi-starline** (Starship-style status bar, pill interactions, mouse layer), with Hermes-style kawaii faces and thinking verbs in `working-indicator.ts` adapted from **hermes-agent** (`agent/display.py`).
- `src/tidy/` originates from **pi-tidy** (tool folding, rounded message frames, Bash highlighting, clean copy).
- `src/omp/` is ported and adapted from **omp (`v18.22.0`)** features suitable for the Pi `ExtensionAPI` (model roles & fallback chains, budget/duration guardrails, approval guards, motion presets, Git workflows, session stats & anonymization, TTSR steering, Advisor passive review).
- `src/cindy/` is distilled from **Cindy** workflow specifications (two-stage skill catalog, delivery evidence ledger, static theme contrast check, and prompt guidelines).
- `src/branding/`, `src/shared/`, `src/resilience.ts`, `src/model-health.ts`, `src/index.ts`: this pack's own wiring, theming, conflict detection, retry resilience, and model health check code.

## License Status: Verified (MIT)

- The repository root provides [LICENSE](../LICENSE) (MIT License), and `package.json` declares `"license": "MIT"`.
- All upstream projects have been verified to use the **MIT License** with no redistribution conflicts, and full copyright notices and license texts are included in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md):
  - **pi-starline** (`0.12.0`): MIT License (`Copyright (c) 2025-2026 Luka`, `Copyright (c) 2026 Andy`), repository `https://github.com/Andy8647/pi-starline`.
  - **pi-tidy** (`0.9.5`): MIT License (`Copyright (c) 2026 Andy8647`), repository `https://github.com/Andy8647/pi-tidy`.
  - **oh-my-pi** (`@oh-my-pi/pi-coding-agent`, referencing `v18.22.0`): MIT License (Author: Stencil Labs, Inc.), repository `https://github.com/can1357/oh-my-pi`.
  - **hermes-agent**: MIT License (`Copyright (c) 2025 Nous Research`), repository `https://github.com/NousResearch/hermes-agent`; the MIT text is reproduced from the local upstream `LICENSE`.

## Fonts

Nerd Font icons and CJK glyphs are provided by the terminal. This extension does not install fonts, and `/redpanda` status no longer claims that fonts are installed.
