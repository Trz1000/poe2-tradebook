import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "@/lib/services/storage-adapter";
import {
  BookmarkSyncEngine,
  compactOps,
  materializeSnapshot,
  type SyncOp
} from "@/lib/services/bookmark-sync-engine";
import {
  canCreateSubfolder,
  canNestFolder
} from "@/lib/services/bookmark-folder-tree";
import { STORAGE_KEYS } from "@/lib/services/storage-adapter";
import type { BookmarkFolder, BookmarkTrade } from "@/lib/services/types";

function makeFolder(id: string, title: string, parentId: string | null = null, order = 0): BookmarkFolder {
  return {
    id,
    title,
    version: "poe2",
    icon: null,
    parentId,
    order,
    archivedAt: null,
    createdAt: 1000,
    updatedAt: 1000
  };
}

describe("Bookmark Sync Engine (Single-Source CRDT Oplog)", () => {
  it("merges concurrent ops from two devices and compacts tombstones without duplicate mirrors", async () => {
    const syncMem = createMemoryStorage();
    const localA = createMemoryStorage();
    const localB = createMemoryStorage();

    let clockA = 1000;
    let clockB = 2000;
    const devA = new BookmarkSyncEngine({ local: localA.area, sync: syncMem.area, now: () => clockA++ });
    const devB = new BookmarkSyncEngine({ local: localB.area, sync: syncMem.area, now: () => clockB++ });

    await devA.recordOps([
      { entityType: "folder", entityId: "f1", kind: "upsert", payload: makeFolder("f1", "Rings") }
    ]);
    const flushA = await devA.flushToSync();
    assert.equal(flushA.flushed, true);

    await devB.recordOps([
      { entityType: "folder", entityId: "f2", kind: "upsert", payload: makeFolder("f2", "Belts") },
      { entityType: "folder", entityId: "f1", kind: "upsert", payload: makeFolder("f1", "Rings Updated") }
    ]);
    await devB.flushToSync();

    // Ensure sync storage contains only single-source oplog keys
    const syncKeys = Array.from(syncMem.data.keys());
    assert.ok(syncKeys.every((k) => k.startsWith("ptb:oplog:")), `Unexpected sync keys: ${syncKeys.join(",")}`);

    const mergedA = await devA.loadMergedSnapshot();
    assert.equal(mergedA.folders.length, 2);
    assert.equal(mergedA.folders.find((f) => f.id === "f1")?.title, "Rings Updated");

    // Tombstone compaction prunes old deletes cleanly
    const compacted = compactOps(
      [
        { id: "a:1", actorId: "a", clock: 100, entityType: "trade", entityId: "t_old", kind: "delete" },
        { id: "a:2", actorId: "a", clock: 9000, entityType: "trade", entityId: "t_new", kind: "delete" }
      ],
      { pruneTombstones: true, nowMs: 100_000_000_000, tombstoneMaxAgeMs: 1000 }
    );
    assert.equal(compacted.length, 0);
  });

  it("recovers serial queue cleanly after a transient sync write error", async () => {
    const local = createMemoryStorage();
    const sync = createMemoryStorage();
    let failOnce = true;
    const wrappedSync = {
      ...sync.area,
      async set(items: Record<string, unknown>) {
        if (failOnce) {
          failOnce = false;
          throw new Error("QUOTA_BYTES_PER_ITEM transient");
        }
        return sync.area.set(items);
      }
    };

    const eng = new BookmarkSyncEngine({ local: local.area, sync: wrappedSync, now: () => 5000 });
    await eng.recordOps([
      { entityType: "folder", entityId: "f1", kind: "upsert", payload: makeFolder("f1", "Jewels") }
    ]);
    await assert.rejects(() => eng.flushToSync());

    // Subsequent flush must succeed (queue not poisoned!)
    const retry = await eng.flushToSync();
    assert.equal(retry.flushed, true);
    assert.equal(await eng.hasDirtyJournal(), false);
  });

  it("enforces max nesting depth (3 levels) and prevents cycles", () => {
    const folders = [
      makeFolder("r", "Root", null),
      makeFolder("c", "Child", "r"),
      makeFolder("g", "Grandchild", "c")
    ];
    assert.equal(canCreateSubfolder(folders, "r"), true);
    assert.equal(canCreateSubfolder(folders, "c"), true);
    assert.equal(canCreateSubfolder(folders, "g"), false);

    assert.equal(canNestFolder(folders, "r", "r"), false);
    assert.equal(canNestFolder(folders, "r", "c"), false);
    assert.equal(canNestFolder(folders, "r", "g"), false);
    assert.equal(canNestFolder(folders, "g", null), true);
  });

  it("returns null without dirtying journal when no legacy categories exist and strips empty fields on materialize", async () => {
    const local = createMemoryStorage();
    const sync = createMemoryStorage();
    const eng = new BookmarkSyncEngine({ local: local.area, sync: sync.area, now: () => 5000 });

    const ops: SyncOp[] = [
      {
        id: "a:1",
        actorId: "a",
        clock: 100,
        entityType: "folder",
        entityId: "f1",
        kind: "upsert",
        payload: { ...makeFolder("f1", "Clean"), categories: [] } as unknown as BookmarkFolder
      },
      {
        id: "a:2",
        actorId: "a",
        clock: 101,
        entityType: "trade",
        entityId: "t1",
        kind: "upsert",
        payload: {
          id: "t1",
          folderId: "f1",
          categoryId: null,
          title: "Ring",
          location: { version: "poe2", type: "search", league: "Standard", slug: "s1" },
          order: 0,
          completedAt: null,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000
        } as unknown as BookmarkTrade
      }
    ];
    await local.area.set({
      [STORAGE_KEYS.repoActorId]: "a",
      [STORAGE_KEYS.repoJournal]: { actorId: "a", lastClock: 101, ops, dirty: false }
    });

    const materialized = materializeSnapshot(ops);
    assert.equal("categories" in materialized.folders[0], false);
    assert.equal("categoryId" in materialized.trades[0], false);

    const res = await eng.migrateLegacyCategories();
    assert.equal(res, null);
    assert.equal(await eng.hasDirtyJournal(), false);
  });

  it("migrates legacy categories deterministically, flattens at max depth, and respects tombstones", async () => {
    const local = createMemoryStorage();
    const sync = createMemoryStorage();
    let now = 5000;
    const eng = new BookmarkSyncEngine({ local: local.area, sync: sync.area, now: () => now++ });

    const legacyOps: SyncOp[] = [
      {
        id: "dev1:1",
        actorId: "dev1",
        clock: 100,
        entityType: "folder",
        entityId: "f_root",
        kind: "upsert",
        payload: {
          ...makeFolder("f_root", "Root", null, 0),
          categories: [
            { id: "c_live", title: "Rings", order: 1, updatedAt: 10 },
            { id: "c_reused", title: "Reused Old Title", order: 0, updatedAt: 11 },
            { id: "c_deleted", title: "Deleted Cat", order: 2, updatedAt: 12 }
          ]
        } as unknown as BookmarkFolder
      },
      // Existing live subfolder matching c_reused must be reused rather than overwritten
      {
        id: "dev1:2",
        actorId: "dev1",
        clock: 101,
        entityType: "folder",
        entityId: "fld_cat_c_reused",
        kind: "upsert",
        payload: makeFolder("fld_cat_c_reused", "Reused Renamed", "f_root", 0)
      },
      // Tombstone for c_deleted must prevent resurrection
      {
        id: "dev1:3",
        actorId: "dev1",
        clock: 102,
        entityType: "folder",
        entityId: "fld_cat_c_deleted",
        kind: "delete"
      },
      // Child folder at depth 1 can still migrate into depth 2
      {
        id: "dev1:4",
        actorId: "dev1",
        clock: 103,
        entityType: "folder",
        entityId: "f_child",
        kind: "upsert",
        payload: {
          ...makeFolder("f_child", "Child", "f_root", 1),
          categories: [{ id: "c_child", title: "Grandchild Cat", order: 0, updatedAt: 20 }]
        } as unknown as BookmarkFolder
      },
      // Grandchild at depth 2 must flatten its categories
      {
        id: "dev1:5",
        actorId: "dev1",
        clock: 104,
        entityType: "folder",
        entityId: "f_grand",
        kind: "upsert",
        payload: {
          ...makeFolder("f_grand", "Grand", "f_child", 0),
          categories: [{ id: "c_too_deep", title: "Too Deep", order: 0, updatedAt: 30 }]
        } as unknown as BookmarkFolder
      },
      {
        id: "dev1:6",
        actorId: "dev1",
        clock: 105,
        entityType: "trade",
        entityId: "t_live",
        kind: "upsert",
        payload: {
          id: "t_live",
          folderId: "f_root",
          categoryId: "c_live",
          title: "Live Ring",
          location: { version: "poe2", type: "search", league: "Standard", slug: "s1" },
          order: 0,
          completedAt: null,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000
        } as unknown as BookmarkTrade
      },
      {
        id: "dev1:7",
        actorId: "dev1",
        clock: 106,
        entityType: "trade",
        entityId: "t_reused",
        kind: "upsert",
        payload: {
          id: "t_reused",
          folderId: "f_root",
          categoryId: "c_reused",
          title: "Reused Trade",
          location: { version: "poe2", type: "search", league: "Standard", slug: "s2" },
          order: 1,
          completedAt: null,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000
        } as unknown as BookmarkTrade
      },
      {
        id: "dev1:8",
        actorId: "dev1",
        clock: 107,
        entityType: "trade",
        entityId: "t_deleted_cat",
        kind: "upsert",
        payload: {
          id: "t_deleted_cat",
          folderId: "f_root",
          categoryId: "c_deleted",
          title: "Flattened After Delete",
          location: { version: "poe2", type: "search", league: "Standard", slug: "s3" },
          order: 2,
          completedAt: null,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000
        } as unknown as BookmarkTrade
      },
      {
        id: "dev1:9",
        actorId: "dev1",
        clock: 108,
        entityType: "trade",
        entityId: "t_child",
        kind: "upsert",
        payload: {
          id: "t_child",
          folderId: "f_child",
          categoryId: "c_child",
          title: "Child Trade",
          location: { version: "poe2", type: "search", league: "Standard", slug: "s4" },
          order: 0,
          completedAt: null,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000
        } as unknown as BookmarkTrade
      },
      {
        id: "dev1:10",
        actorId: "dev1",
        clock: 109,
        entityType: "trade",
        entityId: "t_deep",
        kind: "upsert",
        payload: {
          id: "t_deep",
          folderId: "f_grand",
          categoryId: "c_too_deep",
          title: "Deep Trade",
          location: { version: "poe2", type: "search", league: "Standard", slug: "s5" },
          order: 0,
          completedAt: null,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000
        } as unknown as BookmarkTrade
      }
    ];

    await local.area.set({
      [STORAGE_KEYS.repoActorId]: "dev1",
      [STORAGE_KEYS.repoJournal]: { actorId: "dev1", lastClock: 109, ops: legacyOps, dirty: false }
    });

    const migrated = await eng.migrateLegacyCategories();
    assert.ok(migrated);
    assert.equal(await eng.hasDirtyJournal(), true);

    const byFolderId = new Map(migrated.folders.map((f) => [f.id, f]));
    assert.equal(byFolderId.get("fld_cat_c_live")?.parentId, "f_root");
    assert.equal(byFolderId.get("fld_cat_c_live")?.title, "Rings");
    assert.equal(byFolderId.get("fld_cat_c_reused")?.title, "Reused Renamed");
    assert.equal(byFolderId.get("fld_cat_c_deleted"), undefined);
    assert.equal(byFolderId.get("fld_cat_c_child")?.parentId, "f_child");
    assert.equal(byFolderId.get("fld_cat_c_too_deep"), undefined);

    for (const f of migrated.folders) {
      assert.equal("categories" in f, false);
    }

    const byTradeId = new Map(migrated.trades.map((t) => [t.id, t]));
    assert.equal(byTradeId.get("t_live")?.folderId, "fld_cat_c_live");
    assert.equal(byTradeId.get("t_reused")?.folderId, "fld_cat_c_reused");
    assert.equal(byTradeId.get("t_deleted_cat")?.folderId, "f_root");
    assert.equal(byTradeId.get("t_child")?.folderId, "fld_cat_c_child");
    assert.equal(byTradeId.get("t_deep")?.folderId, "f_grand");
    for (const tr of migrated.trades) {
      assert.equal("categoryId" in tr, false);
    }

    // Running migration a second time is a no-op
    const second = await eng.migrateLegacyCategories();
    assert.equal(second, null);
  });

  it("clears orphan trade categoryId even when its parent folder has no legacy categories", async () => {
    const local = createMemoryStorage();
    const sync = createMemoryStorage();
    const eng = new BookmarkSyncEngine({ local: local.area, sync: sync.area, now: () => 9000 });

    const ops: SyncOp[] = [
      {
        id: "a:1",
        actorId: "a",
        clock: 100,
        entityType: "folder",
        entityId: "f1",
        kind: "upsert",
        payload: makeFolder("f1", "Folder")
      },
      {
        id: "a:2",
        actorId: "a",
        clock: 101,
        entityType: "trade",
        entityId: "t1",
        kind: "upsert",
        payload: {
          id: "t1",
          folderId: "f1",
          categoryId: "c_missing",
          title: "Orphan Cat Trade",
          location: { version: "poe2", type: "search", league: "Standard", slug: "s1" },
          order: 0,
          completedAt: null,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000
        } as unknown as BookmarkTrade
      }
    ];
    await local.area.set({
      [STORAGE_KEYS.repoActorId]: "a",
      [STORAGE_KEYS.repoJournal]: { actorId: "a", lastClock: 101, ops, dirty: false }
    });

    const migrated = await eng.migrateLegacyCategories();
    assert.ok(migrated);
    assert.equal(migrated.trades[0].folderId, "f1");
    assert.equal("categoryId" in migrated.trades[0], false);
    assert.equal(await eng.migrateLegacyCategories(), null);
  });

  it("persists remote updates, renames, and deletes when merged length equals journal length", async () => {
    const local = createMemoryStorage();
    const sync = createMemoryStorage();
    const eng = new BookmarkSyncEngine({ local: local.area, sync: sync.area, now: () => 5000 });

    const initialOps: SyncOp[] = [
      {
        id: "devA:1",
        actorId: "devA",
        clock: 100,
        entityType: "folder",
        entityId: "f1",
        kind: "upsert",
        payload: makeFolder("f1", "Old Name")
      },
      {
        id: "devA:2",
        actorId: "devA",
        clock: 101,
        entityType: "folder",
        entityId: "f2",
        kind: "upsert",
        payload: makeFolder("f2", "To Delete")
      }
    ];
    await local.area.set({
      [STORAGE_KEYS.repoActorId]: "devA",
      [STORAGE_KEYS.repoJournal]: { actorId: "devA", lastClock: 101, ops: initialOps, dirty: false }
    });

    // Same count (2 entities), one renamed and one deleted remotely
    const remoteOps: SyncOp[] = [
      {
        id: "devB:1",
        actorId: "devB",
        clock: 200,
        entityType: "folder",
        entityId: "f1",
        kind: "upsert",
        payload: makeFolder("f1", "Renamed Remotely")
      },
      {
        id: "devB:2",
        actorId: "devB",
        clock: 201,
        entityType: "folder",
        entityId: "f2",
        kind: "delete"
      }
    ];
    await sync.area.set({
      "ptb:oplog:devB:manifest": { actorId: "devB", chunkCount: 1, updatedAt: 201 },
      "ptb:oplog:devB:0": remoteOps
    });

    const merged = await eng.loadMergedSnapshot();
    assert.equal(merged.folders.length, 1);
    assert.equal(merged.folders[0].title, "Renamed Remotely");

    // Must be durably persisted to local even though ops.length stayed 2
    const persisted = await eng.readLocalSnapshot();
    assert.equal(persisted.folders.length, 1);
    assert.equal(persisted.folders[0].title, "Renamed Remotely");
  });

  it("preserves concurrent local recordOps arriving mid-flight during flushToSync", async () => {
    const local = createMemoryStorage();
    const sync = createMemoryStorage();

    let clock = 1000;
    const writer = new BookmarkSyncEngine({ local: local.area, sync: sync.area, now: () => clock++ });

    let injectedConcurrent = false;
    const racingSync = {
      ...sync.area,
      async set(items: Record<string, unknown>) {
        if (!injectedConcurrent) {
          injectedConcurrent = true;
          // Simulate another tab/context writing to local storage while sync.set is in flight
          await writer.recordOps([
            {
              entityType: "folder",
              entityId: "f_concurrent",
              kind: "upsert",
              payload: makeFolder("f_concurrent", "Concurrent Folder")
            }
          ]);
        }
        return sync.area.set(items);
      }
    };

    const flusher = new BookmarkSyncEngine({ local: local.area, sync: racingSync, now: () => clock++ });
    await flusher.recordOps([
      { entityType: "folder", entityId: "f_initial", kind: "upsert", payload: makeFolder("f_initial", "Initial") }
    ]);

    const firstFlush = await flusher.flushToSync();
    assert.equal(firstFlush.flushed, true);
    assert.equal(firstFlush.hasPendingDirty, true);
    assert.equal(await flusher.hasDirtyJournal(), true);

    const localSnap = await flusher.readLocalSnapshot();
    assert.deepEqual(
      localSnap.folders.map((f) => f.id).sort(),
      ["f_concurrent", "f_initial"]
    );

    const secondFlush = await flusher.flushToSync();
    assert.equal(secondFlush.flushed, true);
    assert.equal(secondFlush.hasPendingDirty, false);
    assert.equal(await flusher.hasDirtyJournal(), false);

    // Verify a fresh device sees both folders from Chrome Sync
    const freshLocal = createMemoryStorage();
    const devB = new BookmarkSyncEngine({ local: freshLocal.area, sync: sync.area, now: () => 9000 });
    const syncedSnap = await devB.loadMergedSnapshot();
    assert.deepEqual(
      syncedSnap.folders.map((f) => f.id).sort(),
      ["f_concurrent", "f_initial"]
    );
  });

  it("atomically cascades folder deletion across descendants and trades, and no-ops when missing", async () => {
    const local = createMemoryStorage();
    const sync = createMemoryStorage();
    let clock = 2000;
    const eng = new BookmarkSyncEngine({ local: local.area, sync: sync.area, now: () => clock++ });

    const makeTrade = (id: string, folderId: string, title: string): BookmarkTrade => ({
      id,
      folderId,
      title,
      location: { version: "poe2", type: "search", league: "Standard", slug: `slug_${id}` },
      order: 0,
      completedAt: null,
      archivedAt: null,
      createdAt: 1000,
      updatedAt: 1000
    });

    await eng.recordOps([
      { entityType: "folder", entityId: "f_root", kind: "upsert", payload: makeFolder("f_root", "Root", null, 0) },
      { entityType: "folder", entityId: "f_child", kind: "upsert", payload: makeFolder("f_child", "Child", "f_root", 0) },
      { entityType: "folder", entityId: "f_grand", kind: "upsert", payload: makeFolder("f_grand", "Grand", "f_child", 0) },
      { entityType: "folder", entityId: "f_sibling", kind: "upsert", payload: makeFolder("f_sibling", "Sibling", null, 1) },
      { entityType: "trade", entityId: "t_root", kind: "upsert", payload: makeTrade("t_root", "f_root", "Root Trade") },
      { entityType: "trade", entityId: "t_child", kind: "upsert", payload: makeTrade("t_child", "f_child", "Child Trade") },
      { entityType: "trade", entityId: "t_grand", kind: "upsert", payload: makeTrade("t_grand", "f_grand", "Grand Trade") },
      { entityType: "trade", entityId: "t_sibling", kind: "upsert", payload: makeTrade("t_sibling", "f_sibling", "Sibling Trade") }
    ]);
    await eng.flushToSync();
    assert.equal(await eng.hasDirtyJournal(), false);

    const cascade = await eng.deleteFolderCascade("f_root");
    assert.deepEqual(cascade.removedFolderIds.sort(), ["f_child", "f_grand", "f_root"]);
    assert.deepEqual(cascade.snapshot.folders.map((f) => f.id), ["f_sibling"]);
    assert.deepEqual(cascade.snapshot.trades.map((t) => t.id), ["t_sibling"]);
    assert.equal(await eng.hasDirtyJournal(), true);

    await eng.flushToSync();
    assert.equal(await eng.hasDirtyJournal(), false);

    // Repeating on an already deleted / missing folder is a clean non-dirty no-op
    const noop = await eng.deleteFolderCascade("f_root");
    assert.deepEqual(noop.removedFolderIds, []);
    assert.deepEqual(noop.snapshot.folders.map((f) => f.id), ["f_sibling"]);
    assert.deepEqual(noop.snapshot.trades.map((t) => t.id), ["t_sibling"]);
    assert.equal(await eng.hasDirtyJournal(), false);
  });
});
