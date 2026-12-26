import type {
  AppSettings,
  BookmarkFolder,
  BookmarkLiveInfo,
  BookmarkTrade,
  FolderLiveCounts,
  PendingDeleteEntry,
  TradeLocation
} from "@/lib/services/types";

export const BOOKMARKS_CTX_KEY = Symbol("el-bookmarks-ctx");

export interface DragPayload {
  kind: "folder" | "trade";
  id: string;
  folderId?: string;
}

export interface BookmarksContext {
  getSettings: () => AppSettings;
  getAllFolders: () => BookmarkFolder[];
  getAllTrades: () => BookmarkTrade[];
  getExpandedMap: () => Record<string, boolean>;
  getAutoExpandedIds: () => Set<string>;
  getVisibleFolderIds: () => Set<string>;
  getVisibleTradeIds: () => Set<string>;
  isFilterActive: () => boolean;
  isShowArchived: () => boolean;
  getActiveLocation: () => TradeLocation | null;
  getLiveByKey: () => Map<string, BookmarkLiveInfo>;
  getFolderLiveCounts: () => Map<string, FolderLiveCounts>;
  getPendingDeletes: () => PendingDeleteEntry[];
  getNowMs: () => number;
  getUniquesMap: () => Map<string, string> | null;
  getEditingFolderId: () => string | null;
  setEditingFolderId: (id: string | null) => void;
  getEditingTradeId: () => string | null;
  setEditingTradeId: (id: string | null) => void;
  getDragState: () => DragPayload | null;
  setDragState: (payload: DragPayload | null) => void;
  toggleFolderExpanded: (folderId: string) => void;
  suggestTradeTitle: () => Promise<string>;
  navigateTrade: (trade: BookmarkTrade, newTab: boolean) => void;
  openFolderTrades: (folderId: string) => void;
}

export function focusAndSelect(node: HTMLInputElement): void {
  queueMicrotask(() => {
    if (!node.isConnected) return;
    node.focus();
    node.select();
  });
}
