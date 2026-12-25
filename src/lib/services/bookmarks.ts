import type {
  BookmarkFolder,
  BookmarkSnapshot,
  BookmarkTrade,
  GameVersion,
  TradeLocation
} from "./types";
import { BookmarkSyncEngine, generateEntityId } from "./bookmark-sync-engine";
import { canCreateSubfolder, canNestFolder, getDescendantIds } from "./bookmark-folder-tree";
import { sanitizeIconUrl } from "./item-icon-matcher";
import { pushFlash } from "./flash";
import { t } from "../i18n/en";
import {
  STORAGE_KEYS,
  clonePlain,
  getChromeStorage,
  hasChromeStorage,
  isExtensionContextInvalidated,
  safeSendMessage
} from "./storage-adapter";

type SnapshotListener = (snapshot: BookmarkSnapshot) => void;
type SyncTimeListener = (lastSyncAt: number | null) => void;

let engine: BookmarkSyncEngine | null = null;
let snapshot: BookmarkSnapshot = { folders: [], trades: [] };
let lastSyncAt: number | null = null;
let listening = false;
const listeners = new Set<SnapshotListener>();
const syncListeners = new Set<SyncTimeListener>();

function getEngine(): BookmarkSyncEngine {
  if (!engine) {
    engine = new BookmarkSyncEngine({
      local: getChromeStorage("local"),
      sync: getChromeStorage("sync")
    });
  }
  return engine;
}

function emit() {
  const copy: BookmarkSnapshot = {
    folders: clonePlain(snapshot.folders),
    trades: clonePlain(snapshot.trades)
  };
  for (const fn of listeners) fn(copy);
}

function emitSync() {
  for (const fn of syncListeners) fn(lastSyncAt);
}

function ensureListeners() {
  if (listening || !hasChromeStorage() || !chrome.storage.onChanged) return;
  listening = true;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local") {
      if (changes[STORAGE_KEYS.repoJournal]) {
        void getEngine()
          .readLocalSnapshot()
          .then((next) => {
            snapshot = next;
            emit();
          });
      }
      if (changes[STORAGE_KEYS.lastSyncAt]) {
        const val = changes[STORAGE_KEYS.lastSyncAt].newValue;
        lastSyncAt = typeof val === "number" ? val : null;
        emitSync();
      }
    } else if (area === "sync") {
      const hasOplog = Object.keys(changes).some((k) => k.startsWith(STORAGE_KEYS.oplogPrefix));
      if (hasOplog) {
        const eng = getEngine();
        void loadMergedViaBackground(eng).then(async (next) => {
          snapshot = next;
          emit();
          const migrated = await migrateCategoriesViaBackground(eng);
          if (migrated) {
            snapshot = migrated;
            emit();
          }
        });
      }
    }
  });
}

function requestBackgroundSyncFlush() {
  void safeSendMessage({ type: "sync:schedule-flush" });
}

type BookmarkOpInput = {
  entityType: "folder" | "trade";
  entityId: string;
  kind: "upsert" | "delete";
  payload?: BookmarkFolder | BookmarkTrade;
};

function isValidSnapshot(raw: unknown): raw is BookmarkSnapshot {
  return (
    Boolean(raw) &&
    typeof raw === "object" &&
    Array.isArray((raw as BookmarkSnapshot).folders) &&
    Array.isArray((raw as BookmarkSnapshot).trades)
  );
}

async function commitBookmarkOps(ops: BookmarkOpInput[]): Promise<boolean> {
  if (isExtensionContextInvalidated()) {
    pushFlash(t("error.contextInvalidated"), "alert");
    return false;
  }
  if (!hasChromeStorage()) return false;
  const cleanOps = clonePlain(ops);
  const res = await safeSendMessage<{ ok?: boolean; snapshot?: BookmarkSnapshot }>({
    type: "bookmarks:record-ops",
    ops: cleanOps
  });
  if (res?.ok && isValidSnapshot(res.snapshot)) {
    snapshot = res.snapshot;
    emit();
    return true;
  }
  if (isExtensionContextInvalidated()) {
    pushFlash(t("error.contextInvalidated"), "alert");
    return false;
  }
  snapshot = await getEngine().recordOps(cleanOps);
  emit();
  requestBackgroundSyncFlush();
  return true;
}

async function loadMergedViaBackground(eng: BookmarkSyncEngine): Promise<BookmarkSnapshot> {
  const res = await safeSendMessage<{ ok?: boolean; snapshot?: BookmarkSnapshot }>({
    type: "bookmarks:load-merged"
  });
  if (res?.ok && isValidSnapshot(res.snapshot)) {
    return res.snapshot;
  }
  const merged = await eng.loadMergedSnapshot();
  if (await eng.hasDirtyJournal()) {
    requestBackgroundSyncFlush();
  }
  return merged;
}

async function migrateCategoriesViaBackground(
  eng: BookmarkSyncEngine
): Promise<BookmarkSnapshot | null> {
  const res = await safeSendMessage<{ ok?: boolean; snapshot?: BookmarkSnapshot | null }>({
    type: "bookmarks:migrate-legacy-categories"
  });
  if (res?.ok && "snapshot" in res) {
    return isValidSnapshot(res.snapshot) ? res.snapshot : null;
  }
  const migrated = await eng.migrateLegacyCategories();
  if (migrated) {
    requestBackgroundSyncFlush();
  }
  return migrated;
}

export async function loadBookmarks(): Promise<BookmarkSnapshot> {
  ensureListeners();
  if (!hasChromeStorage()) return snapshot;
  const eng = getEngine();
  lastSyncAt = await eng.getLastSyncAt();
  emitSync();
  // Fast local render first, then merge remote sync
  snapshot = await eng.readLocalSnapshot();
  emit();
  const merged = await loadMergedViaBackground(eng);
  snapshot = merged;
  emit();
  const migrated = await migrateCategoriesViaBackground(eng);
  if (migrated) {
    snapshot = migrated;
    emit();
  }
  return snapshot;
}

export function getBookmarksSnapshot(): BookmarkSnapshot {
  return snapshot;
}

export function subscribeBookmarks(listener: SnapshotListener): () => void {
  ensureListeners();
  listeners.add(listener);
  listener(clonePlain(snapshot));
  return () => listeners.delete(listener);
}

export function subscribeLastSyncAt(listener: SyncTimeListener): () => void {
  ensureListeners();
  syncListeners.add(listener);
  listener(lastSyncAt);
  return () => syncListeners.delete(listener);
}

export async function forceSyncNow(): Promise<number | null> {
  if (!hasChromeStorage()) return null;
  const res = await safeSendMessage<{ ok?: boolean; syncedAt?: number | null }>({
    type: "sync:flush-now"
  });
  if (res && res.ok === false) {
    throw new Error("Chrome Sync flush failed");
  }
  if (res?.ok) {
    if (typeof res.syncedAt === "number") {
      lastSyncAt = res.syncedAt;
      emitSync();
    }
    return lastSyncAt;
  }
  const flushed = await getEngine().flushToSync(undefined, { touchSyncTime: true });
  if (typeof flushed.syncedAt === "number") {
    lastSyncAt = flushed.syncedAt;
    emitSync();
  }
  return lastSyncAt;
}

export async function createFolder(params: {
  title: string;
  version?: GameVersion;
  parentId?: string | null;
  icon?: string | null;
}): Promise<BookmarkFolder | null> {
  const parentId = params.parentId ?? null;
  if (parentId && !canCreateSubfolder(snapshot.folders, parentId)) {
    return null;
  }
  const now = Date.now();
  const siblings = snapshot.folders.filter((f) => (f.parentId ?? null) === parentId);
  const maxOrder = siblings.reduce((m, f) => Math.max(m, f.order), -1);
  const folder: BookmarkFolder = {
    id: generateEntityId("fld"),
    title: params.title.trim() || "New folder",
    version: params.version ?? "poe2",
    icon: sanitizeIconUrl(params.icon),
    parentId,
    order: maxOrder + 1,
    archivedAt: null,
    createdAt: now,
    updatedAt: now
  };
  const committed = await commitBookmarkOps([
    { entityType: "folder", entityId: folder.id, kind: "upsert", payload: folder }
  ]);
  return committed ? folder : null;
}

export async function updateFolder(
  folderId: string,
  patch: Partial<Pick<BookmarkFolder, "title" | "icon" | "parentId" | "order" | "archivedAt">>
): Promise<BookmarkFolder | null> {
  const existing = snapshot.folders.find((f) => f.id === folderId);
  if (!existing) return null;
  if (patch.parentId !== undefined && patch.parentId !== existing.parentId) {
    if (!canNestFolder(snapshot.folders, folderId, patch.parentId)) return null;
  }
  const now = Date.now();
  const ops: BookmarkOpInput[] = [];

  const cleanPatch = clonePlain(patch);
  if ("icon" in cleanPatch) {
    cleanPatch.icon = sanitizeIconUrl(cleanPatch.icon);
  }
  const updated: BookmarkFolder = {
    ...clonePlain(existing),
    ...cleanPatch,
    updatedAt: now
  };
  ops.push({ entityType: "folder", entityId: updated.id, kind: "upsert", payload: updated });

  // Cascade archive / restore to descendants and their trades
  if (patch.archivedAt !== undefined && patch.archivedAt !== existing.archivedAt) {
    const descIds = getDescendantIds(snapshot.folders, folderId);
    for (const did of descIds) {
      const df = snapshot.folders.find((f) => f.id === did);
      if (!df) continue;
      ops.push({
        entityType: "folder",
        entityId: did,
        kind: "upsert",
        payload: { ...clonePlain(df), archivedAt: patch.archivedAt, updatedAt: now }
      });
    }
    const allIds = new Set([folderId, ...descIds]);
    for (const tr of snapshot.trades) {
      if (!allIds.has(tr.folderId)) continue;
      ops.push({
        entityType: "trade",
        entityId: tr.id,
        kind: "upsert",
        payload: { ...clonePlain(tr), archivedAt: patch.archivedAt, updatedAt: now }
      });
    }
  }

  const committed = await commitBookmarkOps(ops);
  return committed ? updated : null;
}

export async function deleteFolderCascade(folderId: string): Promise<string[]> {
  const descIds = getDescendantIds(snapshot.folders, folderId);
  const allFolderIds = new Set([folderId, ...descIds]);
  const affectedTradeIds = snapshot.trades
    .filter((t) => allFolderIds.has(t.folderId))
    .map((t) => t.id);

  const ops = [
    ...[...allFolderIds].map((id) => ({
      entityType: "folder" as const,
      entityId: id,
      kind: "delete" as const
    })),
    ...affectedTradeIds.map((id) => ({
      entityType: "trade" as const,
      entityId: id,
      kind: "delete" as const
    }))
  ];

  const committed = await commitBookmarkOps(ops);
  return committed ? [...allFolderIds] : [];
}

export async function duplicateFolder(folderId: string): Promise<BookmarkFolder | null> {
  const src = snapshot.folders.find((f) => f.id === folderId);
  if (!src) return null;
  const now = Date.now();
  const siblings = snapshot.folders.filter((f) => (f.parentId ?? null) === (src.parentId ?? null));
  const maxOrder = siblings.reduce((m, f) => Math.max(m, f.order), -1);

  const folderIdMap = new Map<string, string>();
  const ops: BookmarkOpInput[] = [];

  const newRootId = generateEntityId("fld");
  folderIdMap.set(src.id, newRootId);
  const newRoot: BookmarkFolder = {
    ...clonePlain(src),
    id: newRootId,
    title: `${src.title} (Copy)`,
    order: maxOrder + 1,
    createdAt: now,
    updatedAt: now
  };
  ops.push({ entityType: "folder", entityId: newRoot.id, kind: "upsert", payload: newRoot });

  const queue: string[] = [src.id];
  const visited = new Set<string>([src.id]);
  while (queue.length > 0) {
    const oldParentId = queue.shift()!;
    const newParentId = folderIdMap.get(oldParentId)!;
    const children = snapshot.folders
      .filter((f) => f.parentId === oldParentId && f.archivedAt === null)
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      const newChildId = generateEntityId("fld");
      folderIdMap.set(child.id, newChildId);
      const clonedChild: BookmarkFolder = {
        ...clonePlain(child),
        id: newChildId,
        parentId: newParentId,
        createdAt: now,
        updatedAt: now
      };
      ops.push({ entityType: "folder", entityId: clonedChild.id, kind: "upsert", payload: clonedChild });
      queue.push(child.id);
    }
  }

  for (const tr of snapshot.trades) {
    if (tr.archivedAt !== null) continue;
    const targetFolderId = folderIdMap.get(tr.folderId);
    if (!targetFolderId) continue;
    const nt: BookmarkTrade = {
      ...clonePlain(tr),
      id: generateEntityId("trd"),
      folderId: targetFolderId,
      createdAt: now,
      updatedAt: now
    };
    ops.push({ entityType: "trade", entityId: nt.id, kind: "upsert", payload: nt });
  }

  const committed = await commitBookmarkOps(ops);
  return committed ? newRoot : null;
}

export async function createTrade(params: {
  folderId: string;
  title: string;
  location: TradeLocation;
}): Promise<BookmarkTrade | null> {
  const now = Date.now();
  const siblings = snapshot.trades.filter((t) => t.folderId === params.folderId);
  const maxOrder = siblings.reduce((m, t) => Math.max(m, t.order), -1);
  const trade: BookmarkTrade = {
    id: generateEntityId("trd"),
    folderId: params.folderId,
    title: params.title.trim() || "Saved search",
    location: clonePlain(params.location),
    order: maxOrder + 1,
    completedAt: null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now
  };
  const committed = await commitBookmarkOps([
    { entityType: "trade", entityId: trade.id, kind: "upsert", payload: trade }
  ]);
  return committed ? trade : null;
}

export async function updateTrade(
  tradeId: string,
  patch: Partial<Pick<BookmarkTrade, "title" | "folderId" | "location" | "order" | "completedAt" | "archivedAt">>
): Promise<BookmarkTrade | null> {
  const existing = snapshot.trades.find((t) => t.id === tradeId);
  if (!existing) return null;
  const updated: BookmarkTrade = {
    ...clonePlain(existing),
    ...clonePlain(patch),
    updatedAt: Date.now()
  };
  const committed = await commitBookmarkOps([
    { entityType: "trade", entityId: updated.id, kind: "upsert", payload: updated }
  ]);
  return committed ? updated : null;
}

export async function duplicateTrade(tradeId: string): Promise<BookmarkTrade | null> {
  const existing = snapshot.trades.find((t) => t.id === tradeId);
  if (!existing) return null;
  return createTrade({
    folderId: existing.folderId,
    title: `${existing.title} (Copy)`,
    location: existing.location
  });
}

export async function deleteTradeImmediate(tradeId: string): Promise<void> {
  await commitBookmarkOps([{ entityType: "trade", entityId: tradeId, kind: "delete" }]);
}

export async function reorderFolders(orderedIds: string[], parentId: string | null): Promise<void> {
  const now = Date.now();
  const ops = orderedIds
    .map((id, idx) => {
      const f = snapshot.folders.find((item) => item.id === id);
      if (!f) return null;
      return {
        entityType: "folder" as const,
        entityId: id,
        kind: "upsert" as const,
        payload: { ...clonePlain(f), parentId, order: idx, updatedAt: now }
      };
    })
    .filter((op): op is NonNullable<typeof op> => op !== null);
  if (ops.length === 0) return;
  await commitBookmarkOps(ops);
}

export async function reorderTrades(orderedIds: string[], folderId: string): Promise<void> {
  const now = Date.now();
  const ops = orderedIds
    .map((id, idx) => {
      const t = snapshot.trades.find((item) => item.id === id);
      if (!t) return null;
      return {
        entityType: "trade" as const,
        entityId: id,
        kind: "upsert" as const,
        payload: { ...clonePlain(t), folderId, order: idx, updatedAt: now }
      };
    })
    .filter((op): op is NonNullable<typeof op> => op !== null);
  if (ops.length === 0) return;
  await commitBookmarkOps(ops);
}

export async function bulkUpsertImported(
  folders: BookmarkFolder[],
  trades: BookmarkTrade[]
): Promise<void> {
  const ops = [
    ...folders.map((f) => {
      const clean = clonePlain(f);
      clean.icon = sanitizeIconUrl(clean.icon);
      return {
        entityType: "folder" as const,
        entityId: clean.id,
        kind: "upsert" as const,
        payload: clean
      };
    }),
    ...trades.map((t) => ({
      entityType: "trade" as const,
      entityId: t.id,
      kind: "upsert" as const,
      payload: clonePlain(t)
    }))
  ];
  if (ops.length === 0) return;
  await commitBookmarkOps(ops);
}
