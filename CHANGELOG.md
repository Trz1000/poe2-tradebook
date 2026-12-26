# Changelog

All notable changes to **PoE2 TradeBook** are documented in this file.

## [1.2.3] - 2026-12-25

### Changed
- Replaced synthetic Chrome Web Store preview graphics with authentic Path of Exile 2 Trade screenshots in docs/store-assets/ (four 1280×800 24-bit RGB screenshots and updated 1400×560 marquee banner), with all seller account handles redacted and no LOST badge shown.
- Updated docs/chrome-web-store.md asset inventory to match the final Chrome Web Store submission set.

## [1.2.2] - 2026-12-25

### Changed
- Shortened manifest.description to 125 characters (within Chrome Web Store's 132-character hard limit) and set manifest.short_name to PoETradeBook (12 characters), with automated length guards added to verify:build.
- Added Chrome Web Store submission visuals in docs/store-assets/ (440×280 small promo tile, 1400×560 marquee promo tile, and four 1280×800 24-bit RGB screenshots) and updated docs/chrome-web-store.md for v1.2.x.

## [1.2.1] - 2026-12-25

### Fixed
- Fixed cross-tab live-search reporting so sidebar bookmark rows and folder counts highlight immediately in sync with the live favicon dot — plain-cloning Svelte 5 reactive locations, re-parsing the active URL on status checks, merging local tab live status without waiting on background round-trips, and eliminating startup and tab-reload storage races.
- Removed the redundant ⚡ and ⚠️ emoji prefixes from live-search tab titles (relying on the live emerald/amber-red favicon badge instead) while continuing to preserve PoE 2 Trade (N) woop counts.

## [1.2.0] - 2026-12-25

### Added
- Cross-tab live search tracking across all open Path of Exile 2 Trade tabs with zero new browser permissions, automatically cleaning up closed, reloaded, navigated, or Memory-Saver-discarded tabs.
- Distinct sidebar highlights and pulsing LIVE badges on saved searches currently live-searching in any tab, amber-red LOST warning highlights for disconnected live searches, and live/disconnected count pills on folder headers (including collapsed folders and nested subfolders).
- Click any live-highlighted bookmark in the sidebar to switch directly to its open live-search tab (focusing its window and cycling across duplicate live tabs), while Ctrl/Cmd+Click and middle-click still open a new tab.
- Live Chrome tab favicon badges overlaying a vibrant emerald dot when connected or amber-red warning badge when disconnected, restoring the original PoE favicon cleanly when live search stops.

## [1.1.4] - 2026-12-25

### Fixed
- Kept stat filter row alignment and drag-handle gutter spacing intact when toggling individual stat filters on or off by styling rows via :has(> .el-stat-drag-handle) and data-el-stat-* attributes that Vue reactive :class updates cannot strip.
- Preserved drag-source dimming and drop-target group outlines across Vue class patches while excluding floating drag ghosts from row padding overrides.

## [1.1.3] - 2026-12-25

### Fixed
- Forced [hidden] elements inside the sidebar and the Settings backup file input to stay display: none !important so Path of Exile's host Bootstrap stylesheet no longer reveals a stray native Choose File control below the Import button.
- Added hover tooltips to the Sync Now, Export, and Import buttons in Settings explaining Chrome Sync and JSON backup behavior.

## [1.1.2] - 2026-12-25

### Fixed
- Self-healed equivalent currency pricing badges when PoE 2 Trade rows hydrate late, Vue re-renders price blocks, or listings update in place.
- Scoped price parsing to [data-field="price"] inside .right .price so Merchant/Instant Buyout gold Fee lines, comma-thousands/decimals, and generic image alt text never interfere with conversion.
- Normalized +-encoded trade league URLs and mapped Hardcore/SSF league names to poe.ninja exchange endpoints with cache validation and 15-minute live-tab rate refresh.

## [1.1.1] - 2026-12-25

### Changed
- Separated third-party asset attributions into THIRD_PARTY_NOTICES.md so LICENSE contains standard MIT text for automatic GitHub license detection.
- Updated scripts/package-release.cjs to load local-only staging exclusions dynamically from .git/info/exclude alongside built-in .env* protection.
- Renamed internal build/bridge identifiers to consistent PoE2 TradeBook (PTB) naming and broadened SECURITY.md supported version coverage to 1.x.

## [1.1.0] - 2026-12-25

### Added
- Direct PoE2DB item-class and modifier-calculator lookup (`poe2db.tw/us`) from result rows based on item rarity, base class, and attribute requirements.
- Persistent 10-second inline undo countdown for folder deletions (replacing the confirmation modal), alongside a snappier 3-second undo countdown for saved searches and pinned items.
- Automated release and ship pipeline (`pnpm run release` / `pnpm run ship`) with semver bumping, version consistency checks, POSIX-path Chrome `.zip` packaging, and changelog-backed GitHub Releases.

### Changed
- Replaced inline affix gutter buttons with a zero-overlap right-click `+ Add` / `− Exclude` mini pill and `Alt+Click` / `Alt+Shift+Click` shortcuts on item mods.
- Preserved PoE 2 Trade live-search woop counts (`(N)`) alongside live-search status badges (`⚡` / `⚠️`) with improved live-search URL and tab title detection.

### Fixed
- Routed bookmark sync merges and mutations reliably through the MV3 background service worker, with an inline warning to refresh if the extension reloads mid-session.

## [1.0.0] - 2026-12-25

### Added
- Dark-obsidian and antique-gold Chrome MV3 companion sidebar for Path of Exile 2 Trade (`pathofexile.com/trade2` and `pathofexile2.com/trade`), with resizable docking (left/right), draggable minimized restore pill, and text scaling.
- Nested bookmark folders (up to 3 levels), collapsible categories, drag-and-drop ordering, inline rename, multi-token filtering, Smart PoE 2 Item Icons, grouped PoE 2 folder icon picker, and archive/restore.
- Persistent 5-second undo delete queue for bookmark trades and pinned items that survives search navigation, page reloads, and tab closes.
- Pinned Items strip with compressed `H4sI...` trade search slug generation and scroll-and-glow jump-back.
- Unified `28×28` Lucide result-row action bar restyling native Copy and Filter-by-Stats alongside Pin and optional PoeDB lookup.
- Unified PoE 2 Copy Item formatter emitting advanced item text compatible with both Path of Building 2 (`Item.lua`) and Craft of Exile (`poe2Item`).
- One-click PoE 2 affix `+`/`−` gutter controls (add to AND / exclude via NOT stat groups) plus drag-and-drop stat filter reordering within and between stat groups.
- Quality of life enhancements: inline Mageblood `Legacy of X` effect descriptions with duplicate-stack scaling, auto-fuzzy (`~`) multiselect input prefixing, optional lazy `poe.ninja` equivalent currency pricing, and live-search tab title badges (`⚡` / `⚠️`).
- Single-source CRDT oplog Chrome Sync with durable local journaling, JSON backup (`schema: 1`) export/import, and portable single-folder share-code export/import.
