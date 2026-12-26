import {
  STORAGE_KEYS,
  getChromeStorage,
  hasChromeStorage,
  safeSendMessage,
  type StorageLike
} from "./storage-adapter";
import type {
  ActiveLiveSearchStatus,
  BookmarkFolder,
  BookmarkLiveInfo,
  BookmarkTrade,
  FolderLiveCounts,
  GameVersion,
  LiveSearchState,
  LiveSearchTabEntry,
  LiveSearchTabMap,
  TradeLocation
} from "./types";

function isValidVersion(value: unknown): value is GameVersion {
  return value === "poe1" || value === "poe2";
}

function isValidTradeType(value: unknown): value is "search" | "exchange" {
  return value === "search" || value === "exchange";
}

function isActiveStatus(value: unknown): value is ActiveLiveSearchStatus {
  return value === "connected" || value === "disconnected";
}

export function isValidLiveSearchState(value: unknown): value is LiveSearchState {
  return value === "connected" || value === "disconnected" || value === "none";
}

function normalizeLiveSlug(raw: string): string {
  return raw.trim().replace(/\/live\/?$/i, "").replace(/\/+$/, "").trim();
}

export function sanitizeTradeLocation(raw: unknown): TradeLocation | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (!isValidVersion(rec.version) || !isValidTradeType(rec.type)) return null;
  if (typeof rec.slug !== "string") return null;
  const league = typeof rec.league === "string" ? rec.league : "";
  return {
    version: rec.version,
    type: rec.type,
    league,
    slug: normalizeLiveSlug(rec.slug)
  };
}

export function makeLiveSearchKey(
  loc: Pick<TradeLocation, "version" | "type" | "slug"> | null | undefined
): string {
  if (!loc || typeof loc.slug !== "string") return "";
  const slug = normalizeLiveSlug(loc.slug);
  if (!slug) return "";
  return `${loc.version}:${loc.type}:${slug}`;
}

export function sanitizeLiveSearchTabMap(raw: unknown): LiveSearchTabMap {
  const out: LiveSearchTabMap = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;

  for (const [entryKey, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const rec = value as Record<string, unknown>;

    const tabId = rec.tabId;
    if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 0) continue;
    if (entryKey !== String(tabId)) continue;

    const windowId = rec.windowId;
    if (
      windowId !== null &&
      (typeof windowId !== "number" || !Number.isInteger(windowId))
    ) {
      continue;
    }

    if (!isValidVersion(rec.version) || !isValidTradeType(rec.type)) continue;
    if (typeof rec.slug !== "string" || rec.slug.length === 0) continue;

    const expectedKey = makeLiveSearchKey({
      version: rec.version,
      type: rec.type,
      slug: rec.slug
    });
    if (typeof rec.key !== "string" || rec.key !== expectedKey) continue;

    if (typeof rec.league !== "string") continue;
    if (!isActiveStatus(rec.status)) continue;
    if (typeof rec.updatedAt !== "number" || !Number.isFinite(rec.updatedAt)) continue;

    out[entryKey] = {
      tabId,
      windowId,
      key: expectedKey,
      version: rec.version,
      type: rec.type,
      slug: rec.slug,
      league: rec.league,
      status: rec.status,
      updatedAt: rec.updatedAt
    };
  }

  return out;
}

function compareEntriesByPriority(a: LiveSearchTabEntry, b: LiveSearchTabEntry): number {
  if (a.status !== b.status) {
    return a.status === "connected" ? -1 : 1;
  }
  if (a.updatedAt !== b.updatedAt) {
    return b.updatedAt - a.updatedAt;
  }
  return b.tabId - a.tabId;
}

export class LiveSearchRegistry {
  private readonly store: StorageLike;
  private readonly now: () => number;
  private tail: Promise<unknown> = Promise.resolve();
  private entries = new Map<number, LiveSearchTabEntry>();
  private hydrated = false;

  constructor(options: { store: StorageLike; now?: () => number }) {
    this.store = options.store;
    this.now = options.now ?? (() => Date.now());
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.catch(() => undefined).then(fn);
    this.tail = run;
    return run;
  }

  private async ensureHydrated(): Promise<void> {
    if (this.hydrated) return;
    const raw = await this.store.get(STORAGE_KEYS.liveSearchTabs);
    const sanitized = sanitizeLiveSearchTabMap(raw[STORAGE_KEYS.liveSearchTabs]);
    this.entries.clear();
    for (const entry of Object.values(sanitized)) {
      this.entries.set(entry.tabId, entry);
    }
    this.hydrated = true;
  }

  private buildMap(): LiveSearchTabMap {
    const map: LiveSearchTabMap = {};
    for (const [tabId, entry] of this.entries.entries()) {
      map[String(tabId)] = { ...entry };
    }
    return map;
  }

  private async persist(): Promise<LiveSearchTabMap> {
    const map = this.buildMap();
    await this.store.set({ [STORAGE_KEYS.liveSearchTabs]: map });
    return map;
  }

  isHydrated(): boolean {
    return this.hydrated;
  }

  hasTabSync(tabId: number): boolean {
    return this.entries.has(tabId);
  }

  getSnapshot(): Promise<LiveSearchTabMap> {
    return this.enqueue(async () => {
      await this.ensureHydrated();
      return this.buildMap();
    });
  }

  reportTab(params: {
    tabId: number;
    windowId: number | null;
    status: LiveSearchState;
    location: TradeLocation | null;
  }): Promise<LiveSearchTabMap> {
    return this.enqueue(async () => {
      await this.ensureHydrated();
      const { tabId, status, location } = params;
      if (!Number.isInteger(tabId) || tabId < 0) {
        return this.buildMap();
      }

      const key = makeLiveSearchKey(location);
      const isValidActive =
        isActiveStatus(status) &&
        location !== null &&
        isValidVersion(location.version) &&
        isValidTradeType(location.type) &&
        key.length > 0;

      if (!isValidActive) {
        if (!this.entries.has(tabId)) {
          return this.buildMap();
        }
        this.entries.delete(tabId);
        return this.persist();
      }

      const windowId =
        typeof params.windowId === "number" && Number.isInteger(params.windowId)
          ? params.windowId
          : null;
      const league = typeof location.league === "string" ? location.league : "";
      const existing = this.entries.get(tabId);
      if (
        existing &&
        existing.windowId === windowId &&
        existing.key === key &&
        existing.league === league &&
        existing.status === status
      ) {
        return this.buildMap();
      }

      this.entries.set(tabId, {
        tabId,
        windowId,
        key,
        version: location.version,
        type: location.type,
        slug: location.slug,
        league,
        status,
        updatedAt: this.now()
      });
      return this.persist();
    });
  }

  removeTab(tabId: number): Promise<boolean> {
    return this.enqueue(async () => {
      await this.ensureHydrated();
      if (!this.entries.has(tabId)) return false;
      this.entries.delete(tabId);
      await this.persist();
      return true;
    });
  }

  removeTabs(tabIds: number[]): Promise<number> {
    return this.enqueue(async () => {
      await this.ensureHydrated();
      let removed = 0;
      for (const tabId of tabIds) {
        if (this.entries.delete(tabId)) {
          removed += 1;
        }
      }
      if (removed > 0) {
        await this.persist();
      }
      return removed;
    });
  }

  clearAll(): Promise<void> {
    return this.enqueue(async () => {
      await this.ensureHydrated();
      this.entries.clear();
      await this.persist();
    });
  }

  getCandidateTabsForKey(key: string, currentTabId: number | null): Promise<LiveSearchTabEntry[]> {
    return this.enqueue(async () => {
      await this.ensureHydrated();
      if (!key) return [];
      const matches: LiveSearchTabEntry[] = [];
      for (const entry of this.entries.values()) {
        if (entry.key === key) matches.push({ ...entry });
      }
      matches.sort((a, b) => {
        const aIsCurrent = currentTabId !== null && a.tabId === currentTabId ? 1 : 0;
        const bIsCurrent = currentTabId !== null && b.tabId === currentTabId ? 1 : 0;
        if (aIsCurrent !== bIsCurrent) return aIsCurrent - bIsCurrent;
        return compareEntriesByPriority(a, b);
      });
      return matches;
    });
  }
}

export function indexLiveSearchTabsByKey(
  map: LiveSearchTabMap,
  currentTabId: number | null
): Map<string, BookmarkLiveInfo> {
  const grouped = new Map<string, LiveSearchTabEntry[]>();
  for (const entry of Object.values(map)) {
    if (!entry.key) continue;
    const list = grouped.get(entry.key) ?? [];
    list.push(entry);
    grouped.set(entry.key, list);
  }

  const out = new Map<string, BookmarkLiveInfo>();
  for (const [key, tabs] of grouped.entries()) {
    tabs.sort(compareEntriesByPriority);
    let connectedCount = 0;
    let disconnectedCount = 0;
    let inCurrentTab = false;
    const otherTabIds: number[] = [];

    for (const tab of tabs) {
      if (tab.status === "connected") connectedCount += 1;
      else disconnectedCount += 1;

      if (currentTabId !== null && tab.tabId === currentTabId) {
        inCurrentTab = true;
      } else {
        otherTabIds.push(tab.tabId);
      }
    }

    out.set(key, {
      status: connectedCount > 0 ? "connected" : "disconnected",
      tabCount: tabs.length,
      connectedCount,
      disconnectedCount,
      inCurrentTab,
      otherTabIds,
      tabs
    });
  }

  return out;
}

export function computeFolderLiveCounts(
  folders: BookmarkFolder[],
  trades: BookmarkTrade[],
  liveByKey: Map<string, BookmarkLiveInfo>,
  showArchived: boolean
): Map<string, FolderLiveCounts> {
  const out = new Map<string, FolderLiveCounts>();
  if (liveByKey.size === 0 || folders.length === 0) return out;

  const scopedFolders = folders.filter((f) =>
    showArchived ? f.archivedAt !== null : f.archivedAt === null
  );
  const scopedFolderMap = new Map(scopedFolders.map((f) => [f.id, f]));
  const childrenByParent = new Map<string, string[]>();

  for (const f of scopedFolders) {
    if (!f.parentId || !scopedFolderMap.has(f.parentId)) continue;
    const kids = childrenByParent.get(f.parentId) ?? [];
    kids.push(f.id);
    childrenByParent.set(f.parentId, kids);
  }

  const directCounts = new Map<string, FolderLiveCounts>();
  for (const trade of trades) {
    const folder = scopedFolderMap.get(trade.folderId);
    if (!folder) continue;
    if (showArchived) {
      if (trade.archivedAt === null && folder.archivedAt === null) continue;
    } else if (trade.archivedAt !== null) {
      continue;
    }
    const key = makeLiveSearchKey(trade.location);
    if (!key) continue;
    const info = liveByKey.get(key);
    if (!info) continue;

    const bucket = directCounts.get(folder.id) ?? { connected: 0, disconnected: 0 };
    if (info.status === "connected") bucket.connected += 1;
    else bucket.disconnected += 1;
    directCounts.set(folder.id, bucket);
  }

  const rollUp = (folderId: string, visited: Set<string>): FolderLiveCounts => {
    if (visited.has(folderId)) return { connected: 0, disconnected: 0 };
    visited.add(folderId);

    const direct = directCounts.get(folderId);
    let connected = direct?.connected ?? 0;
    let disconnected = direct?.disconnected ?? 0;

    const kids = childrenByParent.get(folderId);
    if (kids) {
      for (const kidId of kids) {
        const sub = rollUp(kidId, visited);
        connected += sub.connected;
        disconnected += sub.disconnected;
      }
    }

    return { connected, disconnected };
  };

  for (const f of scopedFolders) {
    const total = rollUp(f.id, new Set<string>());
    if (total.connected > 0 || total.disconnected > 0) {
      out.set(f.id, total);
    }
  }

  return out;
}

export function mergeLocalLiveTabState(
  tabs: LiveSearchTabMap,
  currentTabId: number | null,
  status: LiveSearchState,
  location: TradeLocation | null
): { tabs: LiveSearchTabMap; effectiveTabId: number | null } {
  const key = makeLiveSearchKey(location);
  const slotId = currentTabId !== null ? currentTabId : -1;
  const slotKey = String(slotId);

  if (!isActiveStatus(status) || !location || !key) {
    if (currentTabId !== null && slotKey in tabs) {
      const next: LiveSearchTabMap = {};
      for (const [k, v] of Object.entries(tabs)) {
        if (k !== slotKey) next[k] = v;
      }
      return { tabs: next, effectiveTabId: currentTabId };
    }
    return { tabs, effectiveTabId: currentTabId };
  }

  const existing = tabs[slotKey];
  if (
    existing &&
    existing.key === key &&
    existing.status === status &&
    existing.league === location.league
  ) {
    return { tabs, effectiveTabId: slotId };
  }

  const cleanSlug = normalizeLiveSlug(location.slug);
  const next: LiveSearchTabMap = {
    ...tabs,
    [slotKey]: {
      tabId: slotId,
      windowId: existing?.windowId ?? null,
      key,
      version: location.version,
      type: location.type,
      slug: cleanSlug,
      league: location.league,
      status,
      updatedAt: existing?.updatedAt ?? Date.now()
    }
  };
  return { tabs: next, effectiveTabId: slotId };
}

export async function loadLiveSearchState(): Promise<{
  tabs: LiveSearchTabMap;
  currentTabId: number | null;
}> {
  const res = await safeSendMessage<{
    ok?: boolean;
    tabs?: unknown;
    currentTabId?: unknown;
  }>({ type: "livesearch:get-state" });

  if (res?.ok) {
    return {
      tabs: sanitizeLiveSearchTabMap(res.tabs),
      currentTabId:
        typeof res.currentTabId === "number" && Number.isInteger(res.currentTabId)
          ? res.currentTabId
          : null
    };
  }

  if (hasChromeStorage()) {
    try {
      const raw = await getChromeStorage("local").get(STORAGE_KEYS.liveSearchTabs);
      return {
        tabs: sanitizeLiveSearchTabMap(raw[STORAGE_KEYS.liveSearchTabs]),
        currentTabId: null
      };
    } catch {
      return { tabs: {}, currentTabId: null };
    }
  }

  return { tabs: {}, currentTabId: null };
}

export function subscribeLiveSearchState(
  listener: (state: { tabs: LiveSearchTabMap; currentTabId: number | null }) => void
): () => void {
  let disposed = false;
  let lastCurrentTabId: number | null = null;
  let receivedStorageEvent = false;
  let latestStorageTabs: LiveSearchTabMap = {};

  const onChange = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: string
  ) => {
    if (disposed || area !== "local" || !(STORAGE_KEYS.liveSearchTabs in changes)) return;
    receivedStorageEvent = true;
    latestStorageTabs = sanitizeLiveSearchTabMap(changes[STORAGE_KEYS.liveSearchTabs].newValue);
    listener({
      tabs: latestStorageTabs,
      currentTabId: lastCurrentTabId
    });
  };

  const hasStorageEvents = hasChromeStorage() && Boolean(chrome.storage?.onChanged);
  if (hasStorageEvents) {
    chrome.storage.onChanged.addListener(onChange);
  }

  void loadLiveSearchState().then((state) => {
    if (disposed) return;
    if (state.currentTabId !== null) {
      lastCurrentTabId = state.currentTabId;
    }
    if (receivedStorageEvent) {
      if (state.currentTabId !== null) {
        listener({ tabs: latestStorageTabs, currentTabId: lastCurrentTabId });
      }
      return;
    }
    listener(state);
  });

  return () => {
    disposed = true;
    if (hasStorageEvents) {
      chrome.storage.onChanged.removeListener(onChange);
    }
  };
}

export async function reportCurrentTabLiveSearch(
  status: LiveSearchState,
  location: TradeLocation | null
): Promise<{ ok: boolean; currentTabId: number | null; tabs: LiveSearchTabMap } | null> {
  const plainLocation: TradeLocation | null = location
    ? {
        version: location.version,
        type: location.type,
        league: typeof location.league === "string" ? location.league : "",
        slug: typeof location.slug === "string" ? normalizeLiveSlug(location.slug) : ""
      }
    : null;
  const res = await safeSendMessage<{
    ok?: boolean;
    currentTabId?: unknown;
    tabs?: unknown;
  }>({
    type: "livesearch:report",
    status,
    location: plainLocation
  });
  if (!res?.ok) return null;
  return {
    ok: true,
    currentTabId:
      typeof res.currentTabId === "number" && Number.isInteger(res.currentTabId)
        ? res.currentTabId
        : null,
    tabs: sanitizeLiveSearchTabMap(res.tabs)
  };
}

export async function focusLiveSearchTab(
  key: string
): Promise<{ ok: boolean; alreadyFocused?: boolean; fallback?: boolean }> {
  const res = await safeSendMessage<{
    ok?: boolean;
    alreadyFocused?: boolean;
    fallback?: boolean;
  }>({ type: "tab:focus-live", key });
  if (!res) return { ok: false, fallback: true };
  return {
    ok: Boolean(res.ok),
    alreadyFocused: res.alreadyFocused,
    fallback: res.fallback
  };
}
