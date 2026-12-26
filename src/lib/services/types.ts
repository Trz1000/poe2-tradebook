export type GameVersion = "poe1" | "poe2";
export type SidebarSide = "left" | "right";
export type TextSize = "small" | "medium" | "large" | "extraLarge";
export type TradeQuickAction = "complete" | "replace" | "rename" | "copyUrl" | "delete";

export interface AppSettings {
  sidebarSide: SidebarSide;
  sidebarWidth: number;
  sidebarMinimized: boolean;
  restorePillY: number;
  textSize: TextSize;
  visibleTradeActions: TradeQuickAction[];
  showBookmarkItemIcons: boolean;
  showPinnedItems: boolean;
  autoFuzzySearch: boolean;
  showResultActions: boolean;
  showPoe2CopyButton: boolean;
  showMagebloodLegacyDescriptions: boolean;
  showEquivalentPricing: boolean;
  showPoedbButton: boolean;
  lastSeenVersion: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  sidebarSide: "left",
  sidebarWidth: 440,
  sidebarMinimized: false,
  restorePillY: 220,
  textSize: "medium",
  visibleTradeActions: ["replace", "delete"],
  showBookmarkItemIcons: true,
  showPinnedItems: true,
  autoFuzzySearch: true,
  showResultActions: true,
  showPoe2CopyButton: true,
  showMagebloodLegacyDescriptions: true,
  showEquivalentPricing: false,
  showPoedbButton: false,
  lastSeenVersion: "1.0.0"
};

export const TEXT_SCALE_MAP: Record<TextSize, number> = {
  small: 0.9,
  medium: 1,
  large: 1.15,
  extraLarge: 1.3
};

export interface TradeLocation {
  version: GameVersion;
  type: "search" | "exchange";
  league: string;
  slug: string;
}

export interface BookmarkFolder {
  id: string;
  title: string;
  version: GameVersion;
  icon: string | null;
  parentId: string | null;
  order: number;
  archivedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface BookmarkTrade {
  id: string;
  folderId: string;
  title: string;
  location: TradeLocation;
  order: number;
  completedAt: number | null;
  archivedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface BookmarkSnapshot {
  folders: BookmarkFolder[];
  trades: BookmarkTrade[];
}

export type PendingDeleteKind = "bookmark-folder" | "bookmark-trade" | "pinned-item";

export interface PendingDeleteEntry {
  id: string; // deterministic: `${kind}:${scopeId}:${itemId}`
  kind: PendingDeleteKind;
  scopeId: string; // GameVersion ("poe2") for folders/pins, or folderId for trades
  itemId: string; // folderId, tradeId, or pinId
  title: string;
  startedAt: number;
  expiresAt: number;
  durationMs: number;
  status: "pending" | "committing";
}

export interface PinnedItem {
  id: string;
  game: GameVersion;
  listingId: string;
  league: string;
  name: string;
  baseType: string;
  typeLine: string;
  rarity: "normal" | "magic" | "rare" | "unique" | "gem" | "currency";
  foil: boolean;
  ilvl: number | null;
  seller: string;
  priceLabel: string;
  priceIconUrl: string | null;
  iconUrl: string | null;
  searchSlug: string;
  pinnedAt: number;
}

export type StatGroupType = "and" | "not" | "count" | "weight" | "weight2" | "if";

export interface StatFilterEntry {
  id: string;
  value?: { min?: number; max?: number; weight?: number; option?: string | number };
  disabled?: boolean;
}

export interface StatGroup {
  type: StatGroupType;
  filters: StatFilterEntry[];
  disabled?: boolean;
  value?: { min?: number; max?: number };
}

export interface AffixSelection {
  statId: string;
  text: string;
  kind: string;
  hasOption: boolean;
}

export interface ExchangeRates {
  league: string;
  fetchedAt: number;
  divineToExalted: number | null;
  divineToChaos: number | null;
  icons: {
    exalted: string | null;
    chaos: string | null;
    divine: string | null;
  };
}

export type LiveSearchState = "connected" | "disconnected" | "none";
export type ActiveLiveSearchStatus = "connected" | "disconnected";

export interface LiveSearchTabEntry {
  tabId: number;
  windowId: number | null;
  key: string; // `${version}:${type}:${slug}`
  version: GameVersion;
  type: "search" | "exchange";
  slug: string;
  league: string;
  status: ActiveLiveSearchStatus;
  updatedAt: number;
}

export type LiveSearchTabMap = Record<string, LiveSearchTabEntry>;

export interface BookmarkLiveInfo {
  status: ActiveLiveSearchStatus;
  tabCount: number;
  connectedCount: number;
  disconnectedCount: number;
  inCurrentTab: boolean;
  otherTabIds: number[];
  tabs: LiveSearchTabEntry[];
}

export interface FolderLiveCounts {
  connected: number;
  disconnected: number;
}
