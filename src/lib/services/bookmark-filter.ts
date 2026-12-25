import type { BookmarkFolder, BookmarkTrade, PinnedItem } from "./types";
import { getAncestorIds } from "./bookmark-folder-tree";

export function tokenizeFilter(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

export function matchesTokens(text: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const hay = text.toLowerCase();
  return tokens.every((tok) => hay.includes(tok));
}

export interface BookmarkFilterResult {
  active: boolean;
  tokens: string[];
  visibleFolderIds: Set<string>;
  autoExpandFolderIds: Set<string>;
  visibleTradeIds: Set<string>;
  visiblePinIds: Set<string>;
}

export function filterBookmarks(
  folders: BookmarkFolder[],
  trades: BookmarkTrade[],
  pins: PinnedItem[],
  query: string,
  showArchived: boolean
): BookmarkFilterResult {
  const tokens = tokenizeFilter(query);
  const active = tokens.length > 0;
  const visibleFolderIds = new Set<string>();
  const autoExpandFolderIds = new Set<string>();
  const visibleTradeIds = new Set<string>();
  const visiblePinIds = new Set<string>();

  const scopedFolders = folders.filter((f) =>
    showArchived ? f.archivedAt !== null : f.archivedAt === null
  );
  const scopedFolderMap = new Map(scopedFolders.map((f) => [f.id, f]));
  const scopedTrades = trades.filter((t) => {
    const folder = scopedFolderMap.get(t.folderId);
    if (!folder) return false;
    return showArchived ? t.archivedAt !== null || folder.archivedAt !== null : t.archivedAt === null;
  });

  if (!active) {
    for (const f of scopedFolders) visibleFolderIds.add(f.id);
    for (const t of scopedTrades) visibleTradeIds.add(t.id);
    for (const p of pins) visiblePinIds.add(p.id);
    return {
      active: false,
      tokens,
      visibleFolderIds,
      autoExpandFolderIds,
      visibleTradeIds,
      visiblePinIds
    };
  }

  for (const p of pins) {
    const hay = `${p.name} ${p.baseType} ${p.typeLine} ${p.seller} ${p.priceLabel}`;
    if (matchesTokens(hay, tokens)) visiblePinIds.add(p.id);
  }

  const revealFolderAndAncestors = (folderId: string) => {
    if (!scopedFolderMap.has(folderId)) return;
    visibleFolderIds.add(folderId);
    for (const anc of getAncestorIds(scopedFolders, folderId)) {
      visibleFolderIds.add(anc);
      autoExpandFolderIds.add(anc);
    }
  };

  for (const f of scopedFolders) {
    if (matchesTokens(f.title, tokens)) {
      revealFolderAndAncestors(f.id);
      // Include trades in directly matching folder
      for (const t of scopedTrades) {
        if (t.folderId === f.id) visibleTradeIds.add(t.id);
      }
    }
  }

  for (const t of scopedTrades) {
    const folder = scopedFolderMap.get(t.folderId);
    if (!folder) continue;
    const ancestorTitles = getAncestorIds(scopedFolders, folder.id)
      .map((id) => scopedFolderMap.get(id)?.title ?? "")
      .join(" ");
    const hay = `${ancestorTitles} ${folder.title} ${t.title} ${t.location.slug}`;
    if (matchesTokens(hay, tokens)) {
      visibleTradeIds.add(t.id);
      revealFolderAndAncestors(folder.id);
      autoExpandFolderIds.add(folder.id);
    }
  }

  return {
    active: true,
    tokens,
    visibleFolderIds,
    autoExpandFolderIds,
    visibleTradeIds,
    visiblePinIds
  };
}
