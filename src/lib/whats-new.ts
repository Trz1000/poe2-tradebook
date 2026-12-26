export interface ReleaseNote {
  version: string;
  date: string;
  headline: string;
  highlights: string[];
}

export const CURRENT_VERSION = "1.1.1";

export const WHATS_NEW: ReleaseNote[] = [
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
