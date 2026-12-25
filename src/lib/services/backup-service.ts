import type {
  AppSettings,
  BookmarkFolder,
  BookmarkTrade,
  GameVersion,
  PinnedItem
} from "./types";
import { sanitizeSettings } from "./settings";
import { clonePlain } from "./storage-adapter";
import { canCreateSubfolder, getFolderDepth } from "./bookmark-folder-tree";
import { generateEntityId } from "./bookmark-sync-engine";
import { parseTradeLocation } from "./trade-location";
import { sanitizeIconUrl } from "./item-icon-matcher";

export interface TradeBookBackup {
  app: "PoE2 TradeBook";
  schema: 1;
  exportedAt: string;
  data: {
    folders: BookmarkFolder[];
    trades: BookmarkTrade[];
    pinnedItems: PinnedItem[];
    settings: AppSettings;
  };
}

export interface ParsedBackupImport {
  folders: BookmarkFolder[];
  trades: BookmarkTrade[];
  pinnedItems: PinnedItem[];
  settingsPatch: Partial<AppSettings>;
  folderCount: number;
  tradeCount: number;
  pinCount: number;
}

export function buildBackupPayload(input: {
  folders: BookmarkFolder[];
  trades: BookmarkTrade[];
  pinnedItems: PinnedItem[];
  settings: AppSettings;
}): TradeBookBackup {
  return {
    app: "PoE2 TradeBook",
    schema: 1,
    exportedAt: new Date().toISOString(),
    data: {
      folders: clonePlain(input.folders),
      trades: clonePlain(input.trades),
      pinnedItems: clonePlain(input.pinnedItems),
      settings: clonePlain(input.settings)
    }
  };
}

export function triggerJsonDownload(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatBackupFilename(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `poe2-tradebook-backup-${y}-${m}-${d}.json`;
}

function normalizeGameVersion(v: unknown): GameVersion {
  if (v === "1" || v === 1 || v === "poe1") return "poe1";
  if (v === "2" || v === 2 || v === "poe2") return "poe2";
  return "poe2";
}

function normalizeTradeLocation(raw: Record<string, unknown> | undefined): BookmarkTrade["location"] | null {
  if (!raw) return null;
  if (typeof raw.url === "string") {
    const parsed = parseTradeLocation(raw.url);
    if (parsed) return parsed;
  }
  const slug = typeof raw.slug === "string" ? raw.slug : "";
  const league = typeof raw.league === "string" && raw.league ? raw.league : "Standard";
  const type = raw.type === "exchange" ? "exchange" : "search";
  const version = normalizeGameVersion(raw.version);
  if (!slug) return null;
  return { version, type, league, slug };
}

function dedupeMerge(
  incomingFolders: BookmarkFolder[],
  incomingTrades: BookmarkTrade[],
  existingFolders: BookmarkFolder[],
  existingTrades: BookmarkTrade[]
): { folders: BookmarkFolder[]; trades: BookmarkTrade[] } {
  const existingFolderById = new Map(existingFolders.map((f) => [f.id, f]));
  const existingTradeKeys = new Set(
    existingTrades.map((t) => `${t.folderId}|${t.location.version}|${t.location.type}|${t.location.slug}`)
  );

  const foldersToUpsert: BookmarkFolder[] = [];
  for (const f of incomingFolders) {
    if (!existingFolderById.has(f.id)) {
      foldersToUpsert.push(f);
    }
  }
  const tradesToUpsert: BookmarkTrade[] = [];
  for (const t of incomingTrades) {
    const key = `${t.folderId}|${t.location.version}|${t.location.type}|${t.location.slug}`;
    if (!existingTradeKeys.has(key)) {
      existingTradeKeys.add(key);
      tradesToUpsert.push(t);
    }
  }
  return { folders: foldersToUpsert, trades: tradesToUpsert };
}

function decodeBase64Json(input: string): unknown | null {
  try {
    const trimmed = input.trim();
    const normalized = trimmed.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const decoded =
      typeof atob === "function" ? atob(padded) : Buffer.from(padded, "base64").toString("utf-8");
    const bytes = Uint8Array.from(decoded, (c) => c.charCodeAt(0));
    const text = new TextDecoder().decode(bytes);
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function parseImportPayload(
  rawText: string,
  existingFolders: BookmarkFolder[] = [],
  existingTrades: BookmarkTrade[] = []
): ParsedBackupImport {
  let parsed: unknown;
  const trimmed = rawText.trim();
  if (!trimmed) throw new Error("Empty import payload.");

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    parsed = JSON.parse(trimmed);
  } else {
    const b64 = decodeBase64Json(trimmed);
    if (!b64) throw new Error("Invalid import format.");
    parsed = b64;
  }

  const now = Date.now();
  const root = parsed as Record<string, unknown>;

  // 1) Native PoE2 TradeBook schema 1 JSON backup
  if (
    root &&
    root.schema === 1 &&
    (!root.app || root.app === "PoE2 TradeBook") &&
    root.data &&
    typeof root.data === "object"
  ) {
    const data = root.data as {
      folders?: unknown[];
      trades?: unknown[];
      pinnedItems?: PinnedItem[];
      settings?: Partial<AppSettings>;
    };
    const rawFolders = (Array.isArray(data.folders) ? data.folders : []).filter(
      (f): f is Record<string, unknown> => Boolean(f) && typeof f === "object"
    );
    const legacyCatsByFolder = new Map<string, Array<Record<string, unknown>>>();
    const inFolders: BookmarkFolder[] = rawFolders.map((raw) => {
      const clean = clonePlain(raw) as unknown as BookmarkFolder & { categories?: unknown };
      if (Array.isArray(raw.categories) && raw.categories.length > 0) {
        legacyCatsByFolder.set(clean.id, raw.categories as Array<Record<string, unknown>>);
      }
      delete clean.categories;
      clean.icon = sanitizeIconUrl(clean.icon);
      return clean;
    });

    const combinedTree: BookmarkFolder[] = existingFolders.map((f) => clonePlain(f));
    const seenTreeIds = new Set(combinedTree.map((f) => f.id));
    for (const f of inFolders) {
      if (!seenTreeIds.has(f.id)) {
        seenTreeIds.add(f.id);
        combinedTree.push(clonePlain(f));
      }
    }

    const catToSubfolder = new Map<string, string>();
    const foldersWithLegacyCats = inFolders
      .filter((f) => legacyCatsByFolder.has(f.id))
      .sort((a, b) => {
        const da = getFolderDepth(combinedTree, a.id);
        const db = getFolderDepth(combinedTree, b.id);
        return da - db || a.order - b.order || a.createdAt - b.createdAt;
      });

    for (const folder of foldersWithLegacyCats) {
      const rawCats = legacyCatsByFolder.get(folder.id) ?? [];
      const sortedCats = [...rawCats].sort((a, b) => {
        const oa = typeof a?.order === "number" ? a.order : 0;
        const ob = typeof b?.order === "number" ? b.order : 0;
        return oa - ob;
      });
      let nextChildOrder =
        combinedTree
          .filter((f) => (f.parentId ?? null) === folder.id)
          .reduce((m, f) => Math.max(m, f.order), -1) + 1;

      sortedCats.forEach((cat, idx) => {
        const rawCatId =
          typeof cat?.id === "string" && cat.id.trim() ? cat.id.trim() : `${folder.id}_${idx}`;
        const subId = `fld_cat_${rawCatId}`;
        if (seenTreeIds.has(subId)) {
          if (typeof cat?.id === "string" && cat.id) {
            catToSubfolder.set(`${folder.id}:${cat.id}`, subId);
          }
          return;
        }
        if (!canCreateSubfolder(combinedTree, folder.id)) return;
        const sub: BookmarkFolder = {
          id: subId,
          title: (typeof cat?.title === "string" && cat.title.trim()) || "Subfolder",
          version: folder.version,
          icon: null,
          parentId: folder.id,
          order: nextChildOrder++,
          archivedAt: folder.archivedAt ?? null,
          createdAt: typeof cat?.updatedAt === "number" ? cat.updatedAt : folder.createdAt,
          updatedAt: now
        };
        seenTreeIds.add(subId);
        combinedTree.push(sub);
        inFolders.push(sub);
        if (typeof cat?.id === "string" && cat.id) {
          catToSubfolder.set(`${folder.id}:${cat.id}`, subId);
        }
      });
    }

    const rawTrades = (Array.isArray(data.trades) ? data.trades : []).filter(
      (t): t is Record<string, unknown> => Boolean(t) && typeof t === "object"
    );
    const inTrades: BookmarkTrade[] = rawTrades.map((raw) => {
      const clean = clonePlain(raw) as unknown as BookmarkTrade & { categoryId?: unknown };
      const rawCategoryId = typeof raw.categoryId === "string" ? raw.categoryId : null;
      delete clean.categoryId;
      if (rawCategoryId) {
        const mappedSubId = catToSubfolder.get(`${clean.folderId}:${rawCategoryId}`);
        if (mappedSubId) clean.folderId = mappedSubId;
      }
      return clean;
    });

    const inPins = (Array.isArray(data.pinnedItems) ? data.pinnedItems : [])
      .filter((p): p is PinnedItem => Boolean(p) && typeof p === "object")
      .map((p) => ({
        ...clonePlain(p),
        iconUrl: sanitizeIconUrl(p.iconUrl),
        priceIconUrl: sanitizeIconUrl(p.priceIconUrl)
      }));
    const merged = dedupeMerge(inFolders, inTrades, existingFolders, existingTrades);
    return {
      folders: merged.folders,
      trades: merged.trades,
      pinnedItems: inPins,
      settingsPatch: data.settings ? sanitizeSettings(data.settings) : {},
      folderCount: merged.folders.length,
      tradeCount: merged.trades.length,
      pinCount: inPins.length
    };
  }

  // 2) Portable folder export ({ folder, trades, subfolders? })
  if (root && root.folder && typeof root.folder === "object") {
    const f = root.folder as Record<string, unknown>;
    const newRootId = generateEntityId("fld");
    const rootFolder: BookmarkFolder = {
      id: newRootId,
      title: typeof f.title === "string" && f.title ? f.title : "Imported folder",
      version: normalizeGameVersion(f.version),
      icon: sanitizeIconUrl(f.icon),
      parentId: null,
      order: existingFolders.length,
      archivedAt: null,
      createdAt: now,
      updatedAt: now
    };
    const importedFolders: BookmarkFolder[] = [rootFolder];
    const folderIdMap = new Map<string, string>();
    if (typeof f.id === "string" && f.id) {
      folderIdMap.set(f.id, newRootId);
    }

    // Legacy categories -> child subfolders
    const rawCats = Array.isArray(f.categories) ? (f.categories as Array<Record<string, unknown>>) : [];
    const sortedCats = [...rawCats].sort((a, b) => {
      const oa = typeof a?.order === "number" ? a.order : 0;
      const ob = typeof b?.order === "number" ? b.order : 0;
      return oa - ob;
    });
    const catMap = new Map<string, string>();
    let nextRootChildOrder = 0;
    sortedCats.forEach((c) => {
      if (!canCreateSubfolder(importedFolders, newRootId)) return;
      const subId = generateEntityId("fld");
      if (typeof c?.id === "string" && c.id) catMap.set(c.id, subId);
      importedFolders.push({
        id: subId,
        title: (typeof c?.title === "string" && c.title.trim()) || "Subfolder",
        version: rootFolder.version,
        icon: null,
        parentId: newRootId,
        order: typeof c?.order === "number" ? c.order : nextRootChildOrder,
        archivedAt: null,
        createdAt: now,
        updatedAt: now
      });
      nextRootChildOrder += 1;
    });

    // Nested subfolders array from current exportPortableFolder
    const rawSubfolders = Array.isArray(root.subfolders)
      ? (root.subfolders as Array<Record<string, unknown>>).filter(
          (s): s is Record<string, unknown> => Boolean(s) && typeof s === "object"
        )
      : [];
    const pendingSubs = rawSubfolders
      .map((raw, idx) => ({ raw, idx }))
      .sort((a, b) => {
        const oa = typeof a.raw.order === "number" ? a.raw.order : a.idx;
        const ob = typeof b.raw.order === "number" ? b.raw.order : b.idx;
        return oa - ob;
      });
    const resolvedIdx = new Set<number>();
    let madeProgress = true;
    while (madeProgress && resolvedIdx.size < pendingSubs.length) {
      madeProgress = false;
      for (const item of pendingSubs) {
        if (resolvedIdx.has(item.idx)) continue;
        const rawId = typeof item.raw.id === "string" ? item.raw.id : "";
        if (rawId && folderIdMap.has(rawId)) {
          resolvedIdx.add(item.idx);
          madeProgress = true;
          continue;
        }
        const rawParentId = typeof item.raw.parentId === "string" ? item.raw.parentId : null;
        const mappedParentId =
          rawParentId && folderIdMap.has(rawParentId) ? folderIdMap.get(rawParentId)! : null;
        if (!mappedParentId) continue;

        if (canCreateSubfolder(importedFolders, mappedParentId)) {
          const subId = generateEntityId("fld");
          if (rawId) folderIdMap.set(rawId, subId);
          importedFolders.push({
            id: subId,
            title: (typeof item.raw.title === "string" && item.raw.title.trim()) || "Subfolder",
            version: normalizeGameVersion(item.raw.version ?? f.version),
            icon: sanitizeIconUrl(item.raw.icon),
            parentId: mappedParentId,
            order: typeof item.raw.order === "number" ? item.raw.order : item.idx,
            archivedAt: null,
            createdAt: now,
            updatedAt: now
          });
        } else if (rawId) {
          // Flatten trades if nested past MAX_FOLDER_DEPTH
          folderIdMap.set(rawId, mappedParentId);
        }
        resolvedIdx.add(item.idx);
        madeProgress = true;
      }
    }

    const rawTrades = Array.isArray(root.trades) ? (root.trades as Array<Record<string, unknown>>) : [];
    const trades: BookmarkTrade[] = [];
    rawTrades.forEach((tr, idx) => {
      const loc = normalizeTradeLocation(tr.location as Record<string, unknown> | undefined);
      if (!loc) return;
      let targetFolderId = newRootId;
      if (typeof tr.categoryId === "string" && catMap.has(tr.categoryId)) {
        targetFolderId = catMap.get(tr.categoryId)!;
      } else if (typeof tr.folderId === "string" && folderIdMap.has(tr.folderId)) {
        targetFolderId = folderIdMap.get(tr.folderId)!;
      }
      trades.push({
        id: generateEntityId("trd"),
        folderId: targetFolderId,
        title: typeof tr.title === "string" ? tr.title : "Saved search",
        location: loc,
        order: typeof tr.order === "number" ? tr.order : idx,
        completedAt: null,
        archivedAt: null,
        createdAt: now,
        updatedAt: now
      });
    });
    return {
      folders: importedFolders,
      trades,
      pinnedItems: [],
      settingsPatch: {},
      folderCount: importedFolders.length,
      tradeCount: trades.length,
      pinCount: 0
    };
  }

  throw new Error("Unrecognized backup format.");
}

export function exportPortableFolder(
  folder: BookmarkFolder,
  trades: BookmarkTrade[],
  allFolders: BookmarkFolder[] = []
): string {
  const subfolders: Array<{
    id: string;
    parentId: string | null;
    title: string;
    version: GameVersion;
    icon: string | null;
    order: number;
  }> = [];
  const exportedFolderIds = new Set<string>([folder.id]);
  const queue: string[] = [folder.id];

  while (queue.length > 0) {
    const parentId = queue.shift()!;
    const children = allFolders
      .filter((f) => f.parentId === parentId && f.archivedAt === null)
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
    for (const child of children) {
      if (exportedFolderIds.has(child.id)) continue;
      exportedFolderIds.add(child.id);
      subfolders.push({
        id: child.id,
        parentId: child.parentId,
        title: child.title,
        version: child.version,
        icon: child.icon,
        order: child.order
      });
      queue.push(child.id);
    }
  }

  const payload = {
    app: "PoE2 TradeBook",
    type: "folder",
    folder: {
      id: folder.id,
      title: folder.title,
      version: folder.version,
      icon: folder.icon
    },
    subfolders,
    trades: trades
      .filter((t) => exportedFolderIds.has(t.folderId) && t.archivedAt === null)
      .map((t) => ({
        title: t.title,
        folderId: t.folderId,
        order: t.order,
        location: t.location
      }))
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
