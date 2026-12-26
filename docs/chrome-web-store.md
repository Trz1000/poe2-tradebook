# Chrome Web Store Submission Guide

Ready-to-paste listing copy, permission justifications, privacy answers, and asset requirements for publishing **PoE2 TradeBook** to the Chrome Web Store.

## Store Listing Copy

- **Extension Name:** `PoE2 TradeBook` (`short_name`: `PoETradeBook`)
- **Short Description** (125 / 132 chars):
  > Dark-obsidian companion sidebar for Path of Exile 2 Trade: bookmarks, pinned items, PoB2/CoE copy, affix & live-search tools.
- **Category:** `Tools` (under `Productivity`)
- **Language:** English
- **Homepage URL:** `https://github.com/Trz1000/poe2-tradebook`
- **Support URL:** `https://github.com/Trz1000/poe2-tradebook/issues`
- **Privacy Policy URL:** `https://github.com/Trz1000/poe2-tradebook/blob/main/PRIVACY.md`

### Full Description

```text
PoE2 TradeBook is a refined dark-obsidian and antique-gold companion sidebar for Path of Exile 2 Trade (pathofexile.com/trade2 and pathofexile2.com/trade).

Built to streamline trading without clutter or tracking, PoE2 TradeBook stays strictly inside your Chrome profile with zero telemetry and zero developer servers.

Key Features
• Resizable Companion Sidebar: Dock left or right, collapse to a draggable restore pill, and adjust text scaling.
• Nested Trade Bookmarks: Organize searches across up to 3 folder levels with collapsible categories, drag-and-drop ordering, inline rename, multi-token filtering, Smart PoE 2 Item Icons, grouped PoE 2 folder icons, and archive/restore.
• Persistent Undo Queue: Safely delete bookmarked trades or pinned items (3-second countdown) and folders (10-second countdown) with an inline undo bar that survives navigation, page reloads, and tab closes.
• Pinned Items Strip: Pin listings with compressed H4sI... trade search slugs and scroll-and-glow jump-back.
• Unified 28×28 Result-Row Actions: Restyled native Copy and Filter-by-Stats alongside Pin and optional PoeDB lookup.
• Unified PoE 2 Copy Item: Exports advanced item text compatible with both Path of Building 2 (Item.lua) and Craft of Exile (poe2Item).
• Affix Controls & Drag-and-Drop: Right-click any mod for a floating + Add / − Exclude mini pill (or use Alt+Click / Alt+Shift+Click) to add filters to AND or exclude via NOT stat groups without overlapping item text, and drag to reorder stat filters within and between groups.
• Quality of Life: Inline Mageblood Legacy of X effect descriptions with duplicate-stack scaling, auto-fuzzy (~) multiselect prefixing, optional poe.ninja equivalent currency pricing, and cross-tab live-search tracking (highlighted sidebar rows, collapsed folder live counts, click-to-switch tabs, and live tab favicon badges).
• Chrome Sync & Backups: CRDT oplog Chrome Sync with durable local journaling, JSON backup (schema: 1) export/import, and portable single-folder share codes.

Privacy First
PoE2 TradeBook collects zero analytics, zero telemetry, and never sells or transmits user data to developer servers. All PoE 2 unique, currency, ascendancy, mechanic, tablet, and category icons are bundled locally inside the extension; the only optional external API call is read-only poe.ninja exchange rates (https://poe.ninja/poe2/api/economy/*) when Equivalent Currency Pricing is enabled. Pinned items and pricing badges may display official web.poecdn.com, assets.poe.ninja, or poe.ninja images already shown on PoE 2 Trade.

Disclaimer
PoE2 TradeBook is a free, open-source community tool and is not affiliated with or endorsed by Grinding Gear Games. Path of Exile and Path of Exile 2 are trademarks of Grinding Gear Games.
```

## Single Purpose Statement

> Provides a bookmark sidebar, pinned items strip, PoE 2 item copy formatter, affix controls, and live-search tracking exclusively for Path of Exile 2 Trade pages (`pathofexile.com/trade2` and `pathofexile2.com/trade`).

## Permission Justifications

Paste these directly into the Chrome Web Store Developer Dashboard under **Privacy Practices → Permissions**:

- **`storage`:** Persists bookmarks, folders, pinned items, the pending-delete undo queue, and settings in `chrome.storage.local`, and syncs bookmark folders and saved searches across signed-in Chrome profiles via `chrome.storage.sync`.
- **`alarms`:** Schedules durable background commits for the persistent undo delete queue (3s for saved searches/pinned items, 10s for folders) and Chrome Sync recovery flushes while the MV3 service worker is idle.
- **`host_permissions` (`https://poe.ninja/poe2/api/economy/*`):** Optional read-only fetch of public PoE 2 exchange rates when **Equivalent currency pricing** is enabled. All PoE 2 unique, currency, ascendancy, mechanic, tablet, and category icons are bundled locally inside the extension.
- **Content scripts (`ISOLATED` + `MAIN` world on PoE 2 Trade URLs):** Renders the companion sidebar and reads live PoE 2 Trade Vue filter state to support the right-click affix mini pill (`Alt+Click` / `Alt+Shift+Click`) and stat-filter drag-and-drop; all code is bundled locally with zero remote code execution.

## Privacy Practices Tab Answers

- **Data usage certification:** Declare that PoE2 TradeBook **does not collect or use any user data** (no personally identifiable information, health, financial, authentication, communications, location, web history, user activity, or website content transmitted off-device to developer servers).
- **Third-party transfers & sales:** Check / confirm all three disclosures (zero sale to third parties, zero transfer for unrelated purposes, zero use for creditworthiness or lending).
- **Remote code execution:** Select **No, I am not using remote code.**
- **Privacy Policy URL:** `https://github.com/Trz1000/poe2-tradebook/blob/main/PRIVACY.md`

## Required Store Assets Checklist

- [x] **Store Icon (`128×128` PNG):** `public/icon-128.png` is ready.
- [x] **Screenshots (4 images, `1280×800` 24-bit RGB PNG, no alpha channel):** Ready in `docs/store-assets/` (captured from real Path of Exile 2 Trade sessions with seller handles redacted):
  - `docs/store-assets/screenshot-1-sidebar-live.png` — Real PoE 2 Trade with right-docked sidebar, build folders, active `LIVE` search highlights, `28×28` action bar, and equivalent currency pricing.
  - `docs/store-assets/screenshot-2-affix-controls.png` — Right-click `+ Add` / `− Exclude` affix mini pill on item mods alongside unified row tools, live highlights, and inline undo bar.
  - `docs/store-assets/screenshot-3-stat-filter-dnd.png` — Drag-and-drop stat filter reordering within and across `Weighted Sum` and `AND` stat groups.
  - `docs/store-assets/screenshot-4-folders-icons-undo.png` — Grouped PoE 2 folder icon picker (Currencies & Ascendancies), cross-tab `LIVE` highlights, and persistent 10-second folder undo delete queue.
- [x] **Small Promo Tile (`440×280` 24-bit RGB PNG, no alpha channel):** `docs/store-assets/promo-small-440x280.png` is ready.
- [x] **Marquee Promo Tile (`1400×560` 24-bit RGB PNG, no alpha channel):** `docs/store-assets/promo-marquee-1400x560.png` is ready.

## Developer Registration & First Release

1. Register at the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) (one-time $5 developer registration fee).
2. Enable 2-Step Verification on the publishing Google account, verify your contact email, and set your EU Digital Services Act declaration to **Non-trader** (free, non-commercial open-source tool).
3. Use the latest packaged archive at `releases/poe2-tradebook-v<version>-chrome.zip` (built and verified via `corepack pnpm run ship -- patch` or downloaded from [GitHub Releases](https://github.com/Trz1000/poe2-tradebook/releases)).
4. Upload the zip manually for the initial review to obtain the permanent **Extension ID**.
5. Fill out the Store Listing, Privacy Practices, and Distribution tabs using the copy and assets above, then click **Submit for Review**.

## Post-Approval CI Automation Note

After the first manual upload creates your permanent **Extension ID**, you can automate subsequent store uploads from `.github/workflows/release.yml` using the Chrome Web Store Publish API (with repository secrets for the Extension ID, OAuth client ID, client secret, and refresh token) so every `v*` tag publishes both the GitHub Release archive and the updated Chrome Web Store draft/submission.
