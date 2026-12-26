export type StorageAreaName = "local" | "sync";

export interface StorageLike {
  get(keys?: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  getBytesInUse?(keys?: string | string[] | null): Promise<number>;
}

export function getChromeStorage(area: StorageAreaName): StorageLike {
  const store = area === "sync" ? chrome.storage.sync : chrome.storage.local;
  return {
    get: (keys) => store.get(keys ?? null),
    set: (items) => store.set(items),
    remove: (keys) => store.remove(keys),
    getBytesInUse: store.getBytesInUse ? (keys) => store.getBytesInUse(keys ?? null) : undefined
  };
}

export function hasChromeRuntime(): boolean {
  return typeof chrome !== "undefined" && Boolean(chrome.runtime?.id);
}

export function hasChromeStorage(): boolean {
  return typeof chrome !== "undefined" && Boolean(chrome.runtime?.id) && Boolean(chrome.storage?.local);
}

export function isExtensionContextInvalidated(): boolean {
  return typeof chrome !== "undefined" && Boolean(chrome.storage?.local) && !chrome.runtime?.id;
}

export function clonePlain<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

export function safeSendMessage<T = unknown>(message: Record<string, unknown>): Promise<T | null> {
  if (!hasChromeRuntime()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (response: T) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response ?? null);
      });
    } catch {
      resolve(null);
    }
  });
}

export function createMemoryStorage(): {
  area: StorageLike;
  data: Map<string, unknown>;
} {
  const data = new Map<string, unknown>();
  const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));
  const area: StorageLike = {
    async get(keys) {
      const out: Record<string, unknown> = {};
      if (keys == null) {
        for (const [k, v] of data.entries()) out[k] = clone(v);
        return out;
      }
      if (typeof keys === "string") {
        if (data.has(keys)) out[keys] = clone(data.get(keys));
        return out;
      }
      if (Array.isArray(keys)) {
        for (const k of keys) {
          if (data.has(k)) out[k] = clone(data.get(k));
        }
        return out;
      }
      for (const [k, def] of Object.entries(keys)) {
        out[k] = data.has(k) ? clone(data.get(k)) : clone(def);
      }
      return out;
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) {
        data.set(k, clone(v));
      }
    },
    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) data.delete(k);
    },
    async getBytesInUse(keys) {
      const target = await area.get(keys ?? null);
      return JSON.stringify(target).length;
    }
  };
  return { area, data };
}

// NEVER rename existing `ptb:*` keys without adding a migration.
export const STORAGE_KEYS = {
  settings: "ptb:settings",
  pendingDeletes: "ptb:pending-deletes",
  pinnedItemsPoe2: "ptb:pinned-items:poe2",
  pinnedCollapsed: "ptb:pinned-collapsed",
  repoJournal: "ptb:repo-journal",
  repoActorId: "ptb:actor-id",
  lastSyncAt: "ptb:last-sync-at",
  folderExpanded: "ptb:folder-expanded",
  ninjaRatesPrefix: "ptb:ninja-rates:",
  tabScrollPrefix: "ptb:tab-scroll:",
  oplogPrefix: "ptb:oplog:",
  liveSearchTabs: "ptb:live-search-tabs"
} as const;
