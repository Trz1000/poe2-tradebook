export interface ReleaseNote {
  version: string;
  date: string;
  headline: string;
  highlights: string[];
}

export const CURRENT_VERSION = "1.2.3";

export const WHATS_NEW: ReleaseNote[] = [
  {
    version: "1.2.3",
    date: "2026-12-25",
    headline: "Real PoE 2 Trade Store Screenshots & Marquee",
    highlights: [
      "Replaced synthetic Chrome Web Store preview graphics with authentic Path of Exile 2 Trade screenshots in docs/store-assets/ (four 1280×800 24-bit RGB screenshots and updated 1400×560 marquee banner), with all seller account handles redacted and no LOST badge shown.",
      "Updated docs/chrome-web-store.md asset inventory to match the final Chrome Web Store submission set."
    ]
  },
  {
    version: "1.2.2",
    date: "2026-12-25",
    headline: "Chrome Web Store Readiness & Store Visuals",
    highlights: [
      "Shortened manifest.description to 125 characters (within Chrome Web Store's 132-character hard limit) and set manifest.short_name to PoETradeBook (12 characters), with automated length guards added to verify:build.",
      "Added Chrome Web Store submission visuals in docs/store-assets/ (440×280 small promo tile, 1400×560 marquee promo tile, and four 1280×800 24-bit RGB screenshots) and updated docs/chrome-web-store.md for v1.2.x."
    ]
  },
  {
    version: "1.2.1",
    date: "2026-12-25",
    headline: "Instant Sidebar Live-Search Sync & Cleaner Tab Titles",
    highlights: [
      "Fixed cross-tab live-search reporting so sidebar bookmark rows and folder counts highlight immediately in sync with the live favicon dot — plain-cloning Svelte 5 reactive locations, re-parsing the active URL on status checks, merging local tab live status without waiting on background round-trips, and eliminating startup and tab-reload storage races.",
      "Removed the redundant ⚡ and ⚠️ emoji prefixes from live-search tab titles (relying on the live emerald/amber-red favicon badge instead) while continuing to preserve PoE 2 Trade (N) woop counts."
    ]
  },
  {
    version: "1.2.0",
    date: "2026-12-25",
    headline: "Cross-Tab Live Search Tracking, Highlights & Favicon Badges",
    highlights: [
      "Cross-tab live search tracking across all open Path of Exile 2 Trade tabs with zero new browser permissions, automatically cleaning up closed, reloaded, navigated, or Memory-Saver-discarded tabs.",
      "Distinct sidebar highlights and pulsing LIVE badges on saved searches currently live-searching in any tab, amber-red LOST warning highlights for disconnected live searches, and live/disconnected count pills on folder headers (including collapsed folders and nested subfolders).",
      "Click any live-highlighted bookmark in the sidebar to switch directly to its open live-search tab (focusing its window and cycling across duplicate live tabs), while Ctrl/Cmd+Click and middle-click still open a new tab.",
      "Live Chrome tab favicon badges overlaying a vibrant emerald dot when connected or amber-red warning badge when disconnected, restoring the original PoE favicon cleanly when live search stops."
    ]
  },
  {
    version: "1.1.4",
    date: "2026-12-25",
    headline: "Keep Stat Filter Toggle Bullets Aligned",
    highlights: [
      "Kept stat filter row alignment and drag-handle gutter spacing intact when toggling individual stat filters on or off by styling rows via :has(> .el-stat-drag-handle) and data-el-stat-* attributes that Vue reactive :class updates cannot strip.",
      "Preserved drag-source dimming and drop-target group outlines across Vue class patches while excluding floating drag ghosts from row padding overrides."
    ]
  },
  {
    version: "1.1.3",
    date: "2026-12-25",
    headline: "Hide Native Import File Input & Sync Tooltips",
    highlights: [
      "Forced [hidden] elements inside the sidebar and the Settings backup file input to stay display: none !important so Path of Exile's host Bootstrap stylesheet no longer reveals a stray native Choose File control below the Import button.",
      "Added hover tooltips to the Sync Now, Export, and Import buttons in Settings explaining Chrome Sync and JSON backup behavior."
    ]
  },
  {
    version: "1.1.2",
    date: "2026-12-25",
    headline: "Equivalent Pricing Reliability & Merchant Buyout Fix",
    highlights: [
      "Self-healed equivalent currency pricing badges when PoE 2 Trade rows hydrate late, Vue re-renders price blocks, or listings update in place.",
      "Scoped price parsing to [data-field=\"price\"] inside .right .price so Merchant/Instant Buyout gold Fee lines, comma-thousands/decimals, and generic image alt text never interfere with conversion.",
      "Normalized +-encoded trade league URLs and mapped Hardcore/SSF league names to poe.ninja exchange endpoints with cache validation and 15-minute live-tab rate refresh."
    ]
  },
  {
    version: "1.1.1",
    date: "2026-12-25",
    headline: "Repository Hygiene & Release Guard Polish",
    highlights: [
      "Separated third-party asset attributions into THIRD_PARTY_NOTICES.md so LICENSE contains standard MIT text for automatic GitHub license detection.",
      "Updated scripts/package-release.cjs to load local-only staging exclusions dynamically from .git/info/exclude alongside built-in .env* protection.",
      "Renamed internal build/bridge identifiers to consistent PoE2 TradeBook (PTB) naming and broadened SECURITY.md supported version coverage to 1.x."
    ]
  },
  {
    version: "1.1.0",
    date: "2026-12-25",
    headline: "Affix Mini Pill, Smart PoeDB Lookup & Folder Undo",
    highlights: [
      "Right-click any item mod for a zero-overlap + Add / − Exclude mini pill, or use Alt+Click / Alt+Shift+Click shortcuts.",
      "Direct PoE2DB modifier-calculator and item-class lookup from result rows based on item rarity, base class, and attribute requirements.",
      "Persistent 10-second inline undo countdown for folder deletions and a snappier 3-second countdown for saved searches and pinned items.",
      "Live-search tab titles now preserve PoE 2 Trade woop counts alongside ⚡ / ⚠️ status badges with improved live-search URL detection.",
      "More reliable MV3 background bookmark sync merges with a clear refresh notice when the extension reloads mid-session."
    ]
  },
  {
    version: "1.0.0",
    date: "2026-12-25",
    headline: "Welcome to PoE2 TradeBook v1.0.0",
    highlights: [
      "Nested bookmark folders (up to 3 levels), drag-and-drop ordering, inline rename, multi-token filtering, and Smart PoE 2 Item Icons with a folder icon picker.",
      "Persistent 5-second undo delete queue for saved searches and pinned items that survives navigation, reloads, and tab closes.",
      "Pinned Items strip with compressed search slugs and scroll-and-glow jump-back to matching trade listings.",
      "Unified 28×28 Lucide result-row action bar with Copy, Filter-by-Stats, Pin, and optional PoeDB lookup.",
      "Unified PoE 2 Copy Item formatter compatible with Path of Building 2 and Craft of Exile.",
      "One-click affix +/− gutter controls and stat-filter drag-and-drop within and between stat groups.",
      "Inline Mageblood Legacy effect descriptions with duplicate-stack scaling, auto-fuzzy (~) input prefixing, optional poe.ninja equivalent pricing, and live-search tab title badges.",
      "Single-source CRDT Chrome Sync oplog plus JSON backup and portable folder share-code export/import."
    ]
  }
];
