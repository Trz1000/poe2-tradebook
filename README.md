# PoE2 TradeBook

A refined, dark-obsidian and antique-gold Chrome MV3 companion sidebar and result-card toolkit for **Path of Exile 2 Trade** (`pathofexile.com/trade2` and `pathofexile2.com/trade`).

[![CI](https://github.com/Trz1000/poe2-tradebook/actions/workflows/ci.yml/badge.svg)](https://github.com/Trz1000/poe2-tradebook/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-d4af37.svg)](LICENSE)
[![Chrome MV3](https://img.shields.io/badge/Chrome-Manifest%20V3-4c8bf5.svg)](docs/chrome-web-store.md)

## Features

- **Companion Sidebar:** Dark-obsidian and antique-gold Manifest V3 sidebar for `pathofexile.com/trade2` and `pathofexile2.com/trade`, featuring resizable left/right docking, a draggable minimized restore pill, and adjustable text scaling.
- **Nested Trade Bookmarks:** Up to 3 levels of folders, drag-and-drop ordering, inline rename, multi-token filtering, Smart PoE 2 Item Icons, a grouped PoE 2 folder icon picker, and archive/restore.
- **Persistent Undo Delete Queue:** Removing a bookmark trade or pinned item starts a 3-second inline undo countdown (and deleting a folder starts a 10-second countdown) that survives search navigation, page reloads, and tab closes via durable local storage and the background service worker.
- **Pinned Items Strip:** Pin individual trade listings using compressed `H4sI...` trade search slugs with scroll-and-glow jump-back.
- **Unified Result-Row Action Bar:** Clean `28×28` Lucide actions restyling native Copy and Filter-by-Stats alongside Pin and optional PoeDB lookup.
- **Unified PoE 2 Copy Item (PoB 2 & Craft of Exile):** Emits advanced item text compatible with both Path of Building 2 (`Item.lua`) and Craft of Exile (`poe2Item`).
- **Affix Controls & Stat Filter Drag-and-Drop:** Right-click any mod for a floating `+ Add` / `− Exclude` mini pill (or use `Alt+Click` / `Alt+Shift+Click`) to add filters to AND or exclude via NOT stat groups with zero overlap, plus drag-and-drop stat filter reordering within and between stat groups.
- **Quality of Life:** Inline Mageblood `Legacy of X` effect descriptions with duplicate-stack scaling, auto-fuzzy (`~`) multiselect input prefixing, optional lazy `poe.ninja` equivalent currency pricing, and cross-tab live-search tracking (highlighted sidebar rows, collapsed folder live counts, click-to-switch tabs, and live tab favicon badges).
- **Chrome Sync, Backups & Sharing:** Single-source CRDT oplog Chrome Sync with durable local journaling, JSON backup (`schema: 1`) export/import, and portable single-folder share-code export/import.

## Installation

### Chrome Web Store

Coming soon.

### GitHub Releases

1. Download the latest `poe2-tradebook-*-chrome.zip` archive from the [GitHub Releases](https://github.com/Trz1000/poe2-tradebook/releases) page.
2. Unzip the archive to a permanent folder on your computer.
3. Open `chrome://extensions` in Chrome and enable **Developer mode**.
4. Click **Load unpacked** and select the unzipped folder containing `manifest.json`.

### Build from Source

Requires **Node.js 22+** and **Corepack**.

```bash
corepack enable
corepack pnpm install
corepack pnpm run build:chrome
```

Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `build/chrome-mv3`.

## Development & Verification

```bash
corepack pnpm dev               # Start WXT development server with live reload
corepack pnpm run typecheck     # Run TypeScript and Svelte type checks
corepack pnpm test              # Run unit and integration tests
corepack pnpm run build:chrome  # Build production Chrome MV3 bundle to build/chrome-mv3
corepack pnpm run verify:build  # Validate MV3 manifest rules and bundle size budgets
corepack pnpm run release -- patch  # Bump version, verify, build, zip, commit, and tag locally
corepack pnpm run ship -- patch     # Same as release, plus push to GitHub and watch Release CI
```

## Privacy & Permissions

PoE2 TradeBook collects **zero telemetry, analytics, or tracking data** and never sends your saved bookmarks or settings to developer servers. Data is stored locally in your Chrome profile (`chrome.storage.local` and `chrome.storage.sync`). All PoE 2 unique, currency, ascendancy, mechanic, tablet, and category icons are bundled locally inside the extension, and the only optional external API call is read-only `https://poe.ninja/poe2/api/economy/*` when **Equivalent currency pricing** is enabled (pinned items and pricing badges may display official `web.poecdn.com`, `assets.poe.ninja`, or `poe.ninja` images already shown on PoE 2 Trade).

See [PRIVACY.md](PRIVACY.md) for the full Privacy Policy and permissions breakdown.

## Contributing & Security

- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for setup instructions, repository architecture, bundle budgets, and pull request guidelines.
- **Security:** See [SECURITY.md](SECURITY.md) for how to privately report vulnerabilities.

## License & Disclaimer

PoE2 TradeBook's source code is licensed under the [MIT License](LICENSE).

- **Grinding Gear Games:** Path of Exile and Path of Exile 2 game art, item icons (`public/icons/poe2/`), and trademarks remain the property of Grinding Gear Games. PoE2 TradeBook is a free, non-commercial community tool and is not affiliated with or endorsed by Grinding Gear Games.
- **Lucide Icons:** UI icons from `lucide-static` are licensed under the ISC License (with portions derived from Feather under the MIT License). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for full attributions.
