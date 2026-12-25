# Contributing to PoE2 TradeBook

Thanks for contributing to **PoE2 TradeBook**! This guide covers local setup, architecture, quality gates, and pull request expectations.

## Prerequisites

- **Node.js 22+**
- **Corepack** (bundled with Node.js) to provide `pnpm`
- **Google Chrome** (or another Chromium-based browser with Manifest V3 support)

## Setup & Live Development

```bash
corepack enable
corepack pnpm install
corepack pnpm dev
```

To test the production bundle in Chrome:

1. Build the Chrome MV3 extension:
   ```bash
   corepack pnpm run build:chrome
   ```
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select `build/chrome-mv3`.
4. After rebuilding, click the reload icon on the PoE2 TradeBook card in `chrome://extensions` and refresh any open PoE 2 Trade tab.

## Required Verification

Run all four checks before opening or updating a pull request:

```bash
corepack pnpm run typecheck
corepack pnpm test
corepack pnpm run build:chrome
corepack pnpm run verify:build
```

These commands are also enforced by CI in `.github/workflows/ci.yml`.

## Architecture Overview

```text
entrypoints/
  background.ts           # MV3 service worker (undo-delete alarms, sync flush, static API proxy)
  popup.html              # Extension toolbar popup shell
  sidebar.content.ts      # ISOLATED-world content script mounting the Svelte sidebar & DOM observers
  trade-bridge.content.ts # MAIN-world bridge interfacing with the live PoE 2 Trade Vue store

src/
  popup-main.ts           # Toolbar popup bootstrap
  components/             # Svelte 5 UI components (App, bookmarks, common, layout, pages, settings)
  lib/
    features/             # Self-contained trade features (affix controls/planner, auto-fuzzy,
                          #   PoE 2 copy formatter, equivalent pricing, Mageblood legacy,
                          #   pinned item queries, result actions, stat-filter drag-and-drop)
    services/             # Persistence, CRDT sync engine, backup export/import, pending deletes,
                          #   bookmark tree/filtering, icon matching, poe.ninja client, types
    trade/                # PoE 2 Trade DOM selectors, DOM helpers, and Vue store bridge
    i18n/                 # Localization strings
    styles/               # Dark-obsidian & antique-gold styles
```

## Bundle Budgets & MV3 Constraints

`scripts/verify-build.cjs` enforces strict limits on `build/chrome-mv3`:

- **Single JS chunk:** `<= 450 KB`
- **Single CSS chunk:** `<= 80 KB`
- **Total JS + CSS:** `<= 900 KB`
- **No duplicate CSS across worlds:** A CSS file may not be injected into both `MAIN` and `ISOLATED` content scripts.
- **No base64-inlined WebP assets** inside JavaScript bundles (serve icons from `public/icons/` via `web_accessible_resources`).
- **Manifest V3 compliance:**
  - All executable code must be bundled locally with zero remote code execution or `eval`.
  - Keep `MAIN`-world code (`trade-bridge.content.ts`) minimal and communicate with the `ISOLATED`-world sidebar via validated messages.
  - Keep permissions and `host_permissions` minimal and strictly justified in [PRIVACY.md](PRIVACY.md) and [docs/chrome-web-store.md](docs/chrome-web-store.md).

## Pull Request Guidelines

- Keep changes focused on a single bug fix or feature; avoid unrelated refactors.
- Add or update unit tests in `tests/` when changing formatters, query builders, sync/backup logic, or DOM parsers.
- Verify no new permissions, trackers, or unnecessary network calls are introduced.
- Include screenshots or short screen recordings for visual or layout changes on PoE 2 Trade.
- Ensure `typecheck`, `test`, `build:chrome`, and `verify:build` pass cleanly.
