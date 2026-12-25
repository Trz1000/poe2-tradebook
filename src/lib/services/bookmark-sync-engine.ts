import type { BookmarkFolder, BookmarkSnapshot, BookmarkTrade } from "./types";
import { canCreateSubfolder, getDescendantIds, getFolderDepth } from "./bookmark-folder-tree";
import { STORAGE_KEYS, clonePlain, type StorageLike } from "./storage-adapter";

interface LegacyCategoryRaw {
  id?: unknown;
  title?: unknown;
  order?: unknown;
  collapsed?: unknown;
  updatedAt?: unknown;
}

function stripLegacyFolder(raw: BookmarkFolder): BookmarkFolder {
  const clean = clonePlain(raw) as BookmarkFolder & { categories?: unknown };
  delete clean.categories;
  return clean;
}

function stripLegacyTrade(raw: BookmarkTrade): BookmarkTrade {
  const clean = clonePlain(raw) as BookmarkTrade & { categoryId?: unknown };
  delete clean.categoryId;
  return clean;
}

export type OpEntityType = "folder" | "trade";
export type OpKind = "upsert" | "delete";

export interface SyncOp {
  id: string;
  actorId: string;
  clock: number; // monotonic per-actor HLC-like timestamp
  entityType: OpEntityType;
  entityId: string;
  kind: OpKind;
  payload?: BookmarkFolder | BookmarkTrade;
}

export interface ActorManifest {
  actorId: string;
  chunkCount: number;
  updatedAt: number;
}

export interface LocalJournal {
  actorId: string;
  lastClock: number;
  ops: SyncOp[];
  dirty: boolean;
}

export interface SyncEngineOptions {
  local: StorageLike;
  sync: StorageLike;
  chunkByteLimit?: number;
  tombstoneMaxAgeMs?: number;
  maxTombstones?: number;
  now?: () => number;
}

const DEFAULT_CHUNK_BYTES = 6000; // safely under Chrome's 8192-byte per-item quota
const DEFAULT_TOMBSTONE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const DEFAULT_MAX_TOMBSTONES = 120;

export function generateActorId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().slice(0, 12);
  }
  return `a${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

export function generateEntityId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function compareOps(a: SyncOp, b: SyncOp): number {
  if (a.clock !== b.clock) return a.clock - b.clock;
  if (a.actorId !== b.actorId) return a.actorId.localeCompare(b.actorId);
  return a.id.localeCompare(b.id);
}

export function opsEqual(a: SyncOp[], b: SyncOp[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const oa = a[i];
    const ob = b[i];
    if (
      oa.id !== ob.id ||
      oa.actorId !== ob.actorId ||
      oa.clock !== ob.clock ||
      oa.entityType !== ob.entityType ||
      oa.entityId !== ob.entityId ||
      oa.kind !== ob.kind
    ) {
      return false;
    }
  }
  return true;
}

/** Compact per-entity ops keeping only the latest winner per (entityType, entityId). */
export function compactOps(
  ops: SyncOp[],
  options?: { nowMs?: number; tombstoneMaxAgeMs?: number; maxTombstones?: number; pruneTombstones?: boolean }
): SyncOp[] {
  const latest = new Map<string, SyncOp>();
  for (const op of ops) {
    const key = `${op.entityType}:${op.entityId}`;
    const prev = latest.get(key);
    if (!prev || compareOps(op, prev) > 0) {
      latest.set(key, op);
    }
  }
  let compacted = Array.from(latest.values()).sort(compareOps);
  if (options?.pruneTombstones) {
    const nowMs = options.nowMs ?? Date.now();
    const maxAge = options.tombstoneMaxAgeMs ?? DEFAULT_TOMBSTONE_MAX_AGE_MS;
    const maxCount = options.maxTombstones ?? DEFAULT_MAX_TOMBSTONES;
    const upserts = compacted.filter((o) => o.kind !== "delete");
    const deletes = compacted
      .filter((o) => o.kind === "delete" && nowMs - o.clock <= maxAge)
      .sort((a, b) => b.clock - a.clock)
      .slice(0, maxCount);
    compacted = [...upserts, ...deletes].sort(compareOps);
  }
  return compacted;
}

/** Resolve full CRDT state from all ops. */
export function materializeSnapshot(ops: SyncOp[]): BookmarkSnapshot {
  const compacted = compactOps(ops, { pruneTombstones: false });
  const folders: BookmarkFolder[] = [];
  const trades: BookmarkTrade[] = [];

  for (const op of compacted) {
    if (op.kind === "delete" || !op.payload) continue;
    if (op.entityType === "folder") {
      folders.push(stripLegacyFolder(op.payload as BookmarkFolder));
    } else if (op.entityType === "trade") {
      trades.push(stripLegacyTrade(op.payload as BookmarkTrade));
    }
  }

  const folderIdSet = new Set(folders.map((f) => f.id));
  const cleanTrades = trades.filter((t) => folderIdSet.has(t.folderId));

  folders.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  cleanTrades.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);

  return { folders, trades: cleanTrades };
}

function manifestKey(actorId: string): string {
  return `${STORAGE_KEYS.oplogPrefix}${actorId}:manifest`;
}

function chunkKey(actorId: string, index: number): string {
  return `${STORAGE_KEYS.oplogPrefix}${actorId}:${index}`;
}

export function chunkOpsByByteSize(ops: SyncOp[], maxBytes = DEFAULT_CHUNK_BYTES): SyncOp[][] {
  if (ops.length === 0) return [];
  const chunks: SyncOp[][] = [];
  let current: SyncOp[] = [];
  let currentBytes = 2; // "[]"
  for (const op of ops) {
    const encoded = JSON.stringify(op);
    const addBytes = encoded.length + (current.length > 0 ? 1 : 0);
    if (current.length > 0 && currentBytes + addBytes > maxBytes) {
      chunks.push(current);
      current = [op];
      currentBytes = 2 + encoded.length;
    } else {
      current.push(op);
      currentBytes += addBytes;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

export class BookmarkSyncEngine {
  private readonly local: StorageLike;
  private readonly sync: StorageLike;
  private readonly chunkByteLimit: number;
  private readonly tombstoneMaxAgeMs: number;
  private readonly maxTombstones: number;
  private readonly now: () => number;
  private serialTail: Promise<void> = Promise.resolve();

  constructor(options: SyncEngineOptions) {
    this.local = options.local;
    this.sync = options.sync;
    this.chunkByteLimit = options.chunkByteLimit ?? DEFAULT_CHUNK_BYTES;
    this.tombstoneMaxAgeMs = options.tombstoneMaxAgeMs ?? DEFAULT_TOMBSTONE_MAX_AGE_MS;
    this.maxTombstones = options.maxTombstones ?? DEFAULT_MAX_TOMBSTONES;
    this.now = options.now ?? (() => Date.now());
  }

  /** Serial queue that never stays permanently poisoned after a transient failure. */
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.serialTail.then(work);
    this.serialTail = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  async getOrCreateActorId(): Promise<string> {
    const data = await this.local.get(STORAGE_KEYS.repoActorId);
    const existing = data[STORAGE_KEYS.repoActorId];
    if (typeof existing === "string" && existing.length > 0) return existing;
    const created = generateActorId();
    await this.local.set({ [STORAGE_KEYS.repoActorId]: created });
    return created;
  }

  private async readJournal(): Promise<LocalJournal> {
    const actorId = await this.getOrCreateActorId();
    const res = await this.local.get(STORAGE_KEYS.repoJournal);
    const raw = res[STORAGE_KEYS.repoJournal] as Partial<LocalJournal> | undefined;
    if (raw && Array.isArray(raw.ops)) {
      return {
        actorId: typeof raw.actorId === "string" && raw.actorId ? raw.actorId : actorId,
        lastClock: typeof raw.lastClock === "number" ? raw.lastClock : 0,
        ops: raw.ops,
        dirty: Boolean(raw.dirty)
      };
    }
    return { actorId, lastClock: 0, ops: [], dirty: false };
  }

  private readRemoteOpsFromSnapshot(allSync: Record<string, unknown>): {
    ops: SyncOp[];
    manifests: Map<string, ActorManifest>;
  } {
    const ops: SyncOp[] = [];
    const manifests = new Map<string, ActorManifest>();
    for (const [k, v] of Object.entries(allSync)) {
      if (!k.startsWith(STORAGE_KEYS.oplogPrefix)) continue;
      if (k.endsWith(":manifest") && v && typeof v === "object") {
        const m = v as Partial<ActorManifest>;
        if (typeof m.actorId === "string" && typeof m.chunkCount === "number") {
          manifests.set(m.actorId, {
            actorId: m.actorId,
            chunkCount: m.chunkCount,
            updatedAt: typeof m.updatedAt === "number" ? m.updatedAt : 0
          });
        }
      } else if (Array.isArray(v)) {
        for (const item of v) {
          if (item && typeof item === "object" && "entityId" in item && "clock" in item) {
            ops.push(item as SyncOp);
          }
        }
      }
    }
    return { ops, manifests };
  }

  /** Record new local operations into the durable journal without hitting Chrome Sync yet. */
  recordOps(
    inputs: Array<{
      entityType: OpEntityType;
      entityId: string;
      kind: OpKind;
      payload?: BookmarkFolder | BookmarkTrade;
    }>
  ): Promise<BookmarkSnapshot> {
    return this.enqueue(async () => {
      const journal = await this.readJournal();
      let clock = Math.max(journal.lastClock, this.now());
      const newOps: SyncOp[] = inputs.map((inp) => {
        clock += 1;
        return {
          id: `${journal.actorId}:${clock}`,
          actorId: journal.actorId,
          clock,
          entityType: inp.entityType,
          entityId: inp.entityId,
          kind: inp.kind,
          payload: inp.payload ? clonePlain(inp.payload) : undefined
        };
      });
      const mergedOps = compactOps([...journal.ops, ...newOps], { pruneTombstones: false });
      const nextJournal: LocalJournal = {
        actorId: journal.actorId,
        lastClock: clock,
        ops: mergedOps,
        dirty: true
      };
      await this.local.set({ [STORAGE_KEYS.repoJournal]: nextJournal });
      return materializeSnapshot(mergedOps);
    });
  }

  /** Atomically delete a folder, all nested subfolders, and all trades inside them. */
  deleteFolderCascade(
    folderId: string
  ): Promise<{ snapshot: BookmarkSnapshot; removedFolderIds: string[] }> {
    return this.enqueue(async () => {
      const journal = await this.readJournal();
      const current = materializeSnapshot(journal.ops);
      const exists = current.folders.some((f) => f.id === folderId);
      const descIds = getDescendantIds(current.folders, folderId);
      const allFolderIds = new Set<string>(exists ? [folderId, ...descIds] : descIds);
      const affectedTradeIds = current.trades
        .filter((t) => allFolderIds.has(t.folderId))
        .map((t) => t.id);

      if (allFolderIds.size === 0 && affectedTradeIds.length === 0) {
        return { snapshot: current, removedFolderIds: [] };
      }

      let clock = Math.max(journal.lastClock, this.now());
      const newOps: SyncOp[] = [];
      for (const id of allFolderIds) {
        clock += 1;
        newOps.push({
          id: `${journal.actorId}:${clock}`,
          actorId: journal.actorId,
          clock,
          entityType: "folder",
          entityId: id,
          kind: "delete"
        });
      }
      for (const id of affectedTradeIds) {
        clock += 1;
        newOps.push({
          id: `${journal.actorId}:${clock}`,
          actorId: journal.actorId,
          clock,
          entityType: "trade",
          entityId: id,
          kind: "delete"
        });
      }

      const mergedOps = compactOps([...journal.ops, ...newOps], { pruneTombstones: false });
      const nextJournal: LocalJournal = {
        actorId: journal.actorId,
        lastClock: clock,
        ops: mergedOps,
        dirty: true
      };
      await this.local.set({ [STORAGE_KEYS.repoJournal]: nextJournal });
      return { snapshot: materializeSnapshot(mergedOps), removedFolderIds: [...allFolderIds] };
    });
  }

  /** Load merged snapshot using at most ONE sync.get(null) call. */
  loadMergedSnapshot(existingSyncSnapshot?: Record<string, unknown>): Promise<BookmarkSnapshot> {
    return this.enqueue(async () => {
      const journal = await this.readJournal();
      const allSync = existingSyncSnapshot ?? (await this.sync.get(null));
      const { ops: remoteOps } = this.readRemoteOpsFromSnapshot(allSync);
      const merged = compactOps([...remoteOps, ...journal.ops], { pruneTombstones: false });
      const maxClock = merged.reduce((acc, o) => Math.max(acc, o.clock), journal.lastClock);
      if (remoteOps.length > 0 && !opsEqual(journal.ops, merged)) {
        const nextJournal: LocalJournal = {
          actorId: journal.actorId,
          lastClock: maxClock,
          ops: merged,
          dirty: journal.dirty
        };
        await this.local.set({ [STORAGE_KEYS.repoJournal]: nextJournal });
      }
      return materializeSnapshot(merged);
    });
  }

  /**
   * Flush pending local journal ops to Chrome Sync using the single-source per-actor
   * oplog layout. Issues at most ONE sync.get(null).
   */
  flushToSync(
    existingSyncSnapshot?: Record<string, unknown>,
    options?: { touchSyncTime?: boolean }
  ): Promise<{
    flushed: boolean;
    syncedAt: number | null;
    opCount: number;
    chunkCount: number;
    hasPendingDirty?: boolean;
  }> {
    return this.enqueue(async () => {
      const journal = await this.readJournal();
      const allSync = existingSyncSnapshot ?? (await this.sync.get(null));
      const { ops: remoteOps, manifests } = this.readRemoteOpsFromSnapshot(allSync);

      const isSingleActor =
        manifests.size === 0 || (manifests.size === 1 && manifests.has(journal.actorId));

      const merged = compactOps([...remoteOps, ...journal.ops], {
        pruneTombstones: isSingleActor,
        nowMs: this.now(),
        tombstoneMaxAgeMs: this.tombstoneMaxAgeMs,
        maxTombstones: this.maxTombstones
      });

      const myOps = isSingleActor
        ? merged
        : compactOps(
            journal.ops.filter((o) => o.actorId === journal.actorId),
            {
              pruneTombstones: false,
              nowMs: this.now()
            }
          );

      if (!journal.dirty && manifests.has(journal.actorId)) {
        const mergedChanged = !opsEqual(journal.ops, merged);
        const touch = Boolean(options?.touchSyncTime);
        const syncedAt = touch ? this.now() : null;
        if (mergedChanged || touch) {
          const localWrites: Record<string, unknown> = {};
          if (mergedChanged) {
            localWrites[STORAGE_KEYS.repoJournal] = {
              actorId: journal.actorId,
              lastClock: Math.max(
                journal.lastClock,
                merged.reduce((acc, o) => Math.max(acc, o.clock), 0)
              ),
              ops: merged,
              dirty: false
            } satisfies LocalJournal;
          }
          if (touch && syncedAt !== null) {
            localWrites[STORAGE_KEYS.lastSyncAt] = syncedAt;
          }
          if (Object.keys(localWrites).length > 0) {
            await this.local.set(localWrites);
          }
        }
        return {
          flushed: false,
          syncedAt,
          opCount: merged.length,
          chunkCount: manifests.get(journal.actorId)?.chunkCount ?? 0,
          hasPendingDirty: false
        };
      }

      const chunks = chunkOpsByByteSize(myOps, this.chunkByteLimit);
      const prevManifest = manifests.get(journal.actorId);
      const prevCount = prevManifest?.chunkCount ?? 0;

      const syncedAt = this.now();
      const writes: Record<string, unknown> = {
        [manifestKey(journal.actorId)]: {
          actorId: journal.actorId,
          chunkCount: chunks.length,
          updatedAt: syncedAt
        } satisfies ActorManifest
      };
      for (let i = 0; i < chunks.length; i += 1) {
        writes[chunkKey(journal.actorId, i)] = chunks[i];
      }

      // Single write batch for this actor's oplog
      await this.sync.set(writes);

      // Remove stale chunks left over after compaction
      const removals: string[] = [];
      for (let i = chunks.length; i < prevCount; i += 1) {
        removals.push(chunkKey(journal.actorId, i));
      }
      if (removals.length > 0) {
        await this.sync.remove(removals);
      }

      const latestJournal = await this.readJournal();
      const hadConcurrentOps =
        !opsEqual(journal.ops, latestJournal.ops) || latestJournal.lastClock > journal.lastClock;
      const finalOps = hadConcurrentOps
        ? compactOps([...merged, ...latestJournal.ops], { pruneTombstones: false })
        : merged;
      const finalLastClock = Math.max(
        journal.lastClock,
        latestJournal.lastClock,
        finalOps.reduce((acc, o) => Math.max(acc, o.clock), 0)
      );

      await this.local.set({
        [STORAGE_KEYS.repoJournal]: {
          actorId: journal.actorId,
          lastClock: finalLastClock,
          ops: finalOps,
          dirty: hadConcurrentOps
        } satisfies LocalJournal,
        [STORAGE_KEYS.lastSyncAt]: syncedAt
      });

      return {
        flushed: true,
        syncedAt,
        opCount: myOps.length,
        chunkCount: chunks.length,
        hasPendingDirty: hadConcurrentOps
      };
    });
  }

  async hasDirtyJournal(): Promise<boolean> {
    const journal = await this.readJournal();
    return journal.dirty;
  }

  async getLastSyncAt(): Promise<number | null> {
    const res = await this.local.get(STORAGE_KEYS.lastSyncAt);
    const val = res[STORAGE_KEYS.lastSyncAt];
    return typeof val === "number" && Number.isFinite(val) ? val : null;
  }

  /** Direct fast local read (avoids Chrome Sync call during UI mount when journal exists). */
  async readLocalSnapshot(): Promise<BookmarkSnapshot> {
    const journal = await this.readJournal();
    return materializeSnapshot(journal.ops);
  }

  /**
   * Deterministically migrate any legacy folder categories and trade categoryId fields
   * into child subfolders. Returns null without dirtying the journal if already clean.
   */
  migrateLegacyCategories(): Promise<BookmarkSnapshot | null> {
    return this.enqueue(async () => {
      const journal = await this.readJournal();
      const compacted = compactOps(journal.ops, { pruneTombstones: false });

      let needsMigration = false;
      const tombstonedFolderIds = new Set<string>();
      const liveFolderMap = new Map<string, BookmarkFolder>();
      const legacyFolderCats = new Map<string, LegacyCategoryRaw[]>();
      const liveTrades: Array<{ raw: Record<string, unknown>; clean: BookmarkTrade }> = [];

      for (const op of compacted) {
        if (op.entityType === "folder") {
          if (op.kind === "delete") {
            tombstonedFolderIds.add(op.entityId);
            continue;
          }
          if (!op.payload) continue;
          const raw = op.payload as unknown as Record<string, unknown>;
          const clean = stripLegacyFolder(op.payload as BookmarkFolder);
          liveFolderMap.set(clean.id, clean);
          if (Array.isArray(raw.categories) && raw.categories.length > 0) {
            needsMigration = true;
            legacyFolderCats.set(clean.id, raw.categories as LegacyCategoryRaw[]);
          }
        } else if (op.entityType === "trade") {
          if (op.kind === "delete" || !op.payload) continue;
          const raw = op.payload as unknown as Record<string, unknown>;
          const clean = stripLegacyTrade(op.payload as BookmarkTrade);
          liveTrades.push({ raw, clean });
          if (typeof raw.categoryId === "string" && raw.categoryId.length > 0) {
            needsMigration = true;
          }
        }
      }

      if (!needsMigration) return null;

      const nowMs = this.now();
      const currentFolders: BookmarkFolder[] = Array.from(liveFolderMap.values());
      const foldersToMigrate = currentFolders
        .filter((f) => legacyFolderCats.has(f.id))
        .sort((a, b) => {
          const da = getFolderDepth(currentFolders, a.id);
          const db = getFolderDepth(currentFolders, b.id);
          return da - db || a.order - b.order || a.createdAt - b.createdAt;
        });

      const catToSubfolder = new Map<string, string>();
      const migrationInputs: Array<{
        entityType: OpEntityType;
        entityId: string;
        kind: "upsert";
        payload: BookmarkFolder | BookmarkTrade;
      }> = [];

      for (const folder of foldersToMigrate) {
        const rawCats = legacyFolderCats.get(folder.id) ?? [];
        const sortedCats = [...rawCats].sort((a, b) => {
          const oa = typeof a?.order === "number" ? a.order : 0;
          const ob = typeof b?.order === "number" ? b.order : 0;
          return oa - ob;
        });

        let nextChildOrder =
          currentFolders
            .filter((f) => (f.parentId ?? null) === folder.id)
            .reduce((m, f) => Math.max(m, f.order), -1) + 1;

        sortedCats.forEach((cat, idx) => {
          const rawCatId =
            typeof cat?.id === "string" && cat.id.trim() ? cat.id.trim() : `${folder.id}_${idx}`;
          const subId = `fld_cat_${rawCatId}`;

          if (tombstonedFolderIds.has(subId)) {
            return;
          }

          if (liveFolderMap.has(subId)) {
            if (typeof cat?.id === "string" && cat.id) {
              catToSubfolder.set(`${folder.id}:${cat.id}`, subId);
            }
            return;
          }

          if (!canCreateSubfolder(currentFolders, folder.id)) {
            return;
          }

          const newSub: BookmarkFolder = {
            id: subId,
            title: (typeof cat?.title === "string" && cat.title.trim()) || "Subfolder",
            version: folder.version,
            icon: null,
            parentId: folder.id,
            order: nextChildOrder++,
            archivedAt: folder.archivedAt,
            createdAt: typeof cat?.updatedAt === "number" ? cat.updatedAt : folder.createdAt,
            updatedAt: nowMs
          };
          currentFolders.push(newSub);
          liveFolderMap.set(subId, newSub);
          migrationInputs.push({
            entityType: "folder",
            entityId: subId,
            kind: "upsert",
            payload: newSub
          });
          if (typeof cat?.id === "string" && cat.id) {
            catToSubfolder.set(`${folder.id}:${cat.id}`, subId);
          }
        });

        migrationInputs.push({
          entityType: "folder",
          entityId: folder.id,
          kind: "upsert",
          payload: { ...folder, updatedAt: nowMs }
        });
      }

      for (const { raw, clean } of liveTrades) {
        if (typeof raw.categoryId !== "string") continue;
        const rawCategoryId = raw.categoryId;
        const mappedSubId = rawCategoryId
          ? catToSubfolder.get(`${clean.folderId}:${rawCategoryId}`)
          : undefined;
        migrationInputs.push({
          entityType: "trade",
          entityId: clean.id,
          kind: "upsert",
          payload: {
            ...clean,
            folderId: mappedSubId ?? clean.folderId,
            updatedAt: nowMs
          }
        });
      }

      if (migrationInputs.length === 0) return null;

      let clock = Math.max(journal.lastClock, nowMs);
      const newOps: SyncOp[] = migrationInputs.map((inp) => {
        clock += 1;
        return {
          id: `${journal.actorId}:${clock}`,
          actorId: journal.actorId,
          clock,
          entityType: inp.entityType,
          entityId: inp.entityId,
          kind: inp.kind,
          payload: clonePlain(inp.payload)
        };
      });

      const mergedOps = compactOps([...journal.ops, ...newOps], { pruneTombstones: false });
      const nextJournal: LocalJournal = {
        actorId: journal.actorId,
        lastClock: clock,
        ops: mergedOps,
        dirty: true
      };
      await this.local.set({ [STORAGE_KEYS.repoJournal]: nextJournal });
      return materializeSnapshot(mergedOps);
    });
  }
}
