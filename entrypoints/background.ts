import { defineBackground } from "wxt/utils/define-background";
import { STORAGE_KEYS, getChromeStorage } from "@/lib/services/storage-adapter";
import { sanitizeSettings } from "@/lib/services/settings";
import { BookmarkSyncEngine } from "@/lib/services/bookmark-sync-engine";
import {
  PendingDeleteQueue,
  readPendingDeletes
} from "@/lib/services/pending-deletes";
import { removePinnedItemFromStorage } from "@/lib/services/pinned-items";
import {
  buildNinjaLeagueCandidates,
  isValidExchangeRates,
  NINJA_CACHE_TTL_MS,
  parseNinjaExchangeOverview
} from "@/lib/services/poe-ninja";
import { OPEN_ALL_STAGGER_MS, openUrlsStaggered } from "@/lib/services/trade-location";
import type {
  AppSettings,
  BookmarkFolder,
  BookmarkTrade,
  ExchangeRates,
  PendingDeleteEntry
} from "@/lib/services/types";

const ALARM_SYNC_FLUSH = "ptb:alarm:sync-flush";
const ALARM_PENDING_DELETES = "ptb:alarm:pending-deletes";
const SYNC_QUIET_MS = 500;
const MAX_OPEN_BATCH_DELAY_MS = 2000;

const ALLOWED_EXTERNAL_HOSTS = new Set([
  "www.pathofexile.com",
  "pathofexile.com",
  "www.pathofexile2.com",
  "pathofexile2.com",
  "poe2db.tw",
  "poe.ninja",
  "github.com"
]);

function isSafeHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" && ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export default defineBackground(() => {
  const local = getChromeStorage("local");
  const sync = getChromeStorage("sync");

  // Lazy engine instance — NEVER calls chrome.storage.sync.get(null) on module import.
  let syncEngine: BookmarkSyncEngine | null = null;
  let syncTimer: ReturnType<typeof setTimeout> | null = null;
  let settingsTail: Promise<AppSettings> = Promise.resolve(sanitizeSettings(null));

  const getSyncEngine = () => {
    if (!syncEngine) {
      syncEngine = new BookmarkSyncEngine({ local, sync });
    }
    return syncEngine;
  };

  // Single serialized writer for settings updates across tabs
  const writeSettingsPatch = (patch: Partial<AppSettings>): Promise<AppSettings> => {
    const run = settingsTail
      .catch(() => sanitizeSettings(null))
      .then(async () => {
        const res = await local.get(STORAGE_KEYS.settings);
        const existing =
          res[STORAGE_KEYS.settings] && typeof res[STORAGE_KEYS.settings] === "object"
            ? (res[STORAGE_KEYS.settings] as Partial<AppSettings>)
            : {};
        const merged = sanitizeSettings({ ...existing, ...patch });
        await local.set({ [STORAGE_KEYS.settings]: merged });
        return merged;
      });
    settingsTail = run;
    return run;
  };

  // Schedule Chrome Sync oplog flush with quiet window + recovery alarm cleared on success
  const scheduleSyncFlush = () => {
    if (syncTimer !== null) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      void runSyncFlush();
    }, SYNC_QUIET_MS);
    try {
      void chrome.alarms.create(ALARM_SYNC_FLUSH, { delayInMinutes: 1 });
    } catch {
      // ignore if alarms unavailable
    }
  };

  const runSyncFlush = async (options?: {
    touchSyncTime?: boolean;
    rethrow?: boolean;
  }): Promise<number | null> => {
    try {
      const result = await getSyncEngine().flushToSync(undefined, options);
      if (result.hasPendingDirty) {
        scheduleSyncFlush();
      } else {
        // Clear recovery alarm once flush leaves no pending dirty ops
        await chrome.alarms.clear(ALARM_SYNC_FLUSH).catch(() => undefined);
      }
      return result.syncedAt;
    } catch (err) {
      console.warn("[PoE2 TradeBook] Chrome Sync flush failed; recovery alarm retained:", err);
      if (options?.rethrow) throw err;
      return null;
    }
  };

  // Durable pending-delete queue committed by background worker even if tab navigates/closes
  const deleteQueue = new PendingDeleteQueue({
    store: local,
    commit: async (entry: PendingDeleteEntry) => {
      if (entry.kind === "bookmark-folder") {
        const { removedFolderIds } = await getSyncEngine().deleteFolderCascade(entry.itemId);
        if (removedFolderIds.length > 0) {
          scheduleSyncFlush();
        }
        return { removedFolderIds };
      }
      if (entry.kind === "bookmark-trade") {
        await getSyncEngine().recordOps([
          { entityType: "trade", entityId: entry.itemId, kind: "delete" }
        ]);
        scheduleSyncFlush();
      } else if (entry.kind === "pinned-item") {
        await removePinnedItemFromStorage(local, entry.itemId);
      }
    },
    onSettled: (remaining) => {
      if (remaining.length === 0) {
        void chrome.alarms.clear(ALARM_PENDING_DELETES).catch(() => undefined);
      }
    }
  });

  const syncPendingDeleteAlarm = async () => {
    try {
      const entries = await readPendingDeletes(local);
      if (entries.length === 0) {
        await chrome.alarms.clear(ALARM_PENDING_DELETES);
      } else {
        await chrome.alarms.create(ALARM_PENDING_DELETES, { delayInMinutes: 1 });
      }
      deleteQueue.armNextTimer(entries);
    } catch {
      // ignore
    }
  };

  // In-memory exchange rate cache
  const ninjaMemory = new Map<string, ExchangeRates>();

  const fetchNinjaRates = async (league: string): Promise<ExchangeRates | null> => {
    const normalized = league.replace(/\+/g, " ").replace(/\s+/g, " ").trim();
    if (!normalized) return null;
    const key = normalized.toLowerCase();
    const mem = ninjaMemory.get(key);
    if (mem && Date.now() - mem.fetchedAt < NINJA_CACHE_TTL_MS) return mem;

    const storageKey = `${STORAGE_KEYS.ninjaRatesPrefix}${key}`;
    const stored = await local.get(storageKey);
    const hit = stored[storageKey];
    if (isValidExchangeRates(hit) && Date.now() - hit.fetchedAt < NINJA_CACHE_TTL_MS) {
      ninjaMemory.set(key, hit);
      return hit;
    }

    const candidates = buildNinjaLeagueCandidates(normalized);
    for (const candidate of candidates) {
      const url = `https://poe.ninja/poe2/api/economy/exchange/current/overview?league=${encodeURIComponent(candidate)}&type=Currency`;
      const resp = await fetch(url, { headers: { Accept: "application/json" } });
      if (!resp.ok) continue;
      let json: unknown;
      try {
        json = await resp.json();
      } catch {
        continue;
      }
      const parsed = parseNinjaExchangeOverview(normalized, json);
      if (!parsed) continue;
      ninjaMemory.set(key, parsed);
      await local.set({ [storageKey]: parsed });
      return parsed;
    }

    return null;
  };

  // Alarms listener
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_PENDING_DELETES) {
      void deleteQueue.sweepDue().then(() => syncPendingDeleteAlarm());
    } else if (alarm.name === ALARM_SYNC_FLUSH) {
      void runSyncFlush();
    }
  });

  // Clean up per-tab scroll state when tabs close
  chrome.tabs.onRemoved.addListener((tabId) => {
    void local.remove(`${STORAGE_KEYS.tabScrollPrefix}${tabId}`);
  });

  // Wake any pending deletes on service worker startup (local storage only — no eager sync.get)
  chrome.runtime.onStartup?.addListener(() => {
    void deleteQueue.sweepDue().then(() => syncPendingDeleteAlarm());
  });
  void deleteQueue.sweepDue().then(() => syncPendingDeleteAlarm());

  // Unified message router
  chrome.runtime.onMessage.addListener((message: Record<string, unknown>, sender, sendResponse) => {
    const type = typeof message?.type === "string" ? message.type : "";

    if (type === "settings:update") {
      const patch =
        message.patch && typeof message.patch === "object"
          ? (message.patch as Partial<AppSettings>)
          : {};
      void writeSettingsPatch(patch)
        .then((settings) => sendResponse({ ok: true, settings }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (type === "bookmarks:record-ops") {
      const rawOps = Array.isArray(message.ops) ? message.ops : null;
      if (!rawOps) {
        sendResponse({ ok: false });
        return false;
      }
      const ops = rawOps.filter(
        (
          item
        ): item is {
          entityType: "folder" | "trade";
          entityId: string;
          kind: "upsert" | "delete";
          payload?: BookmarkFolder | BookmarkTrade;
        } =>
          Boolean(item) &&
          typeof item === "object" &&
          ((item as Record<string, unknown>).entityType === "folder" ||
            (item as Record<string, unknown>).entityType === "trade") &&
          typeof (item as Record<string, unknown>).entityId === "string" &&
          ((item as Record<string, unknown>).entityId as string).length > 0 &&
          ((item as Record<string, unknown>).kind === "upsert" ||
            (item as Record<string, unknown>).kind === "delete")
      );
      if (ops.length !== rawOps.length) {
        sendResponse({ ok: false });
        return false;
      }
      void getSyncEngine()
        .recordOps(ops)
        .then((snapshot) => {
          scheduleSyncFlush();
          sendResponse({ ok: true, snapshot });
        })
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (type === "bookmarks:load-merged") {
      void (async () => {
        const eng = getSyncEngine();
        const snapshot = await eng.loadMergedSnapshot();
        if (await eng.hasDirtyJournal()) {
          scheduleSyncFlush();
        }
        sendResponse({ ok: true, snapshot });
      })().catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (type === "bookmarks:migrate-legacy-categories") {
      void getSyncEngine()
        .migrateLegacyCategories()
        .then((snapshot) => {
          if (snapshot) {
            scheduleSyncFlush();
          }
          sendResponse({ ok: true, snapshot });
        })
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (type === "sync:schedule-flush") {
      scheduleSyncFlush();
      sendResponse({ ok: true });
      return false;
    }

    if (type === "sync:flush-now") {
      if (syncTimer !== null) {
        clearTimeout(syncTimer);
        syncTimer = null;
      }
      void runSyncFlush({ touchSyncTime: true, rethrow: true })
        .then((syncedAt) => sendResponse({ ok: true, syncedAt }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (type === "pending-deletes:schedule") {
      void deleteQueue
        .sweepDue()
        .then(() => syncPendingDeleteAlarm())
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (type === "pending-deletes:cancel") {
      const id = typeof message.id === "string" ? message.id : "";
      void deleteQueue
        .cancel(id)
        .then(async (cancelled) => {
          await syncPendingDeleteAlarm();
          sendResponse({ ok: true, cancelled });
        })
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (type === "pending-deletes:cancel-scopes") {
      const rawKind = message.kind;
      if (
        rawKind !== "bookmark-folder" &&
        rawKind !== "bookmark-trade" &&
        rawKind !== "pinned-item"
      ) {
        sendResponse({ ok: false });
        return false;
      }
      const scopeIds = Array.isArray(message.scopeIds)
        ? message.scopeIds.filter((s): s is string => typeof s === "string")
        : [];
      void deleteQueue
        .cancelByScopes(rawKind, scopeIds)
        .then(async (removed) => {
          await syncPendingDeleteAlarm();
          sendResponse({ ok: true, removed });
        })
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (type === "ninja:get-rates") {
      const league = typeof message.league === "string" ? message.league : "Standard";
      void fetchNinjaRates(league)
        .then((rates) => sendResponse({ ok: true, rates }))
        .catch(() => sendResponse({ ok: false, rates: null }));
      return true;
    }

    if (type === "tab:open-batch") {
      const rawUrls = Array.isArray(message.urls) ? message.urls : [];
      const validUrls = rawUrls.filter(isSafeHttpsUrl);
      if (validUrls.length === 0) {
        sendResponse({ ok: true, opened: 0 });
        return false;
      }
      const active = Boolean(message.active ?? false);
      const rawDelay =
        typeof message.delayMs === "number" && Number.isFinite(message.delayMs)
          ? message.delayMs
          : OPEN_ALL_STAGGER_MS;
      const delayMs = Math.max(0, Math.min(MAX_OPEN_BATCH_DELAY_MS, Math.round(rawDelay)));
      void openUrlsStaggered(
        validUrls,
        async (url) => {
          await chrome.tabs.create({ url, active }).catch(() => undefined);
        },
        delayMs
      )
        .then(() => sendResponse({ ok: true, opened: validUrls.length }))
        .catch(() => sendResponse({ ok: false, opened: 0 }));
      return true;
    }

    if (type === "tab:open") {
      if (!isSafeHttpsUrl(message.url)) {
        sendResponse({ ok: false, error: "disallowed-url" });
        return false;
      }
      const active = Boolean(message.active ?? true);
      void chrome.tabs
        .create({ url: message.url, active })
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (type === "tab:navigate") {
      if (!isSafeHttpsUrl(message.url)) {
        sendResponse({ ok: false, error: "disallowed-url" });
        return false;
      }
      const tabId = sender.tab?.id;
      if (typeof tabId === "number") {
        void chrome.tabs
          .update(tabId, { url: message.url })
          .then(() => sendResponse({ ok: true }))
          .catch(() => sendResponse({ ok: false }));
        return true;
      }
      void chrome.tabs
        .create({ url: message.url, active: true })
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (type === "tab:get-scroll") {
      const tabId = sender.tab?.id;
      if (typeof tabId !== "number") {
        sendResponse({ ok: true, scrollTop: 0 });
        return false;
      }
      void local
        .get(`${STORAGE_KEYS.tabScrollPrefix}${tabId}`)
        .then((res) => {
          const val = res[`${STORAGE_KEYS.tabScrollPrefix}${tabId}`];
          sendResponse({ ok: true, scrollTop: typeof val === "number" ? val : 0 });
        })
        .catch(() => sendResponse({ ok: true, scrollTop: 0 }));
      return true;
    }

    if (type === "tab:set-scroll") {
      const tabId = sender.tab?.id;
      const scrollTop = typeof message.scrollTop === "number" ? Math.max(0, Math.round(message.scrollTop)) : 0;
      if (typeof tabId === "number") {
        void local.set({ [`${STORAGE_KEYS.tabScrollPrefix}${tabId}`]: scrollTop });
      }
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
});
