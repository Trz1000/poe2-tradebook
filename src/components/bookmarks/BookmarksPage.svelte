<script lang="ts">
  import { onMount, setContext } from "svelte";
  import type {
    AppSettings,
    BookmarkFolder as FolderModel,
    BookmarkTrade,
    LiveSearchTabMap,
    PendingDeleteEntry,
    PinnedItem,
    TradeLocation
  } from "@/lib/services/types";
  import {
    computeFolderLiveCounts,
    focusLiveSearchTab,
    indexLiveSearchTabsByKey,
    makeLiveSearchKey
  } from "@/lib/services/live-search";
  import { BOOKMARKS_CTX_KEY, type BookmarksContext, type DragPayload } from "./bookmark-context";
  import { filterBookmarks } from "@/lib/services/bookmark-filter";
  import { getSortedChildren } from "@/lib/services/bookmark-folder-tree";
  import {
    bulkUpsertImported,
    createFolder
  } from "@/lib/services/bookmarks";
  import { parseImportPayload } from "@/lib/services/backup-service";
  import { bulkImportPinnedItems } from "@/lib/services/pinned-items";
  import { updateSettings } from "@/lib/services/settings";
  import { loadUniquesCatalog } from "@/lib/services/item-icon-matcher";
  import {
    STORAGE_KEYS,
    getChromeStorage,
    hasChromeRuntime,
    hasChromeStorage,
    safeSendMessage
  } from "@/lib/services/storage-adapter";
  import {
    OPEN_ALL_STAGGER_MS,
    buildTradeUrl,
    getActiveLeague,
    openUrlsStaggered,
    shouldConfirmOpenAll
  } from "@/lib/services/trade-location";
  import { pushFlash } from "@/lib/services/flash";
  import { t } from "@/lib/i18n/en";
  import Button from "../common/Button.svelte";
  import ConfirmDialog from "../common/ConfirmDialog.svelte";
  import EmptyState from "../common/EmptyState.svelte";
  import SvgIcon from "../common/SvgIcon.svelte";
  import PinnedItemsStrip from "./PinnedItemsStrip.svelte";
  import BookmarkFolder from "./BookmarkFolder.svelte";

  interface Props {
    settings: AppSettings;
    folders: FolderModel[];
    trades: BookmarkTrade[];
    pins: PinnedItem[];
    pendingDeletes: PendingDeleteEntry[];
    activeLocation: TradeLocation | null;
    liveSearchTabs: LiveSearchTabMap;
    currentTabId: number | null;
    suggestTradeTitle: () => Promise<string>;
  }

  let {
    settings,
    folders,
    trades,
    pins,
    pendingDeletes,
    activeLocation,
    liveSearchTabs,
    currentTabId,
    suggestTradeTitle
  }: Props = $props();

  let expandedMap = $state<Record<string, boolean>>({});
  let filterOpen = $state(false);
  let filterQuery = $state("");
  let showArchived = $state(false);
  let importOpen = $state(false);
  let importText = $state("");
  let editingFolderId = $state<string | null>(null);
  let editingTradeId = $state<string | null>(null);
  let dragState = $state<DragPayload | null>(null);
  let confirmOpenAll = $state<BookmarkTrade[] | null>(null);
  let uniquesMap = $state<Map<string, string> | null>(null);
  let nowMs = $state(Date.now());

  // Tick countdown cleanly only while pending deletes exist
  $effect(() => {
    if (pendingDeletes.length === 0) return;
    nowMs = Date.now();
    const timer = setInterval(() => {
      nowMs = Date.now();
    }, 200);
    return () => clearInterval(timer);
  });

  onMount(() => {
    void loadUniquesCatalog().then((m) => (uniquesMap = m));
    if (hasChromeStorage()) {
      void getChromeStorage("local")
        .get(STORAGE_KEYS.folderExpanded)
        .then((res) => {
          const raw = res[STORAGE_KEYS.folderExpanded];
          if (raw && typeof raw === "object") {
            expandedMap = raw as Record<string, boolean>;
          }
        });
    }
  });

  function persistExpanded(next: Record<string, boolean>) {
    expandedMap = next;
    if (hasChromeStorage()) {
      void getChromeStorage("local").set({ [STORAGE_KEYS.folderExpanded]: next });
    }
  }

  const filterResult = $derived(
    filterBookmarks(folders, trades, pins, filterOpen ? filterQuery : "", showArchived)
  );
  const liveByKey = $derived(indexLiveSearchTabsByKey(liveSearchTabs, currentTabId));
  const folderLiveCounts = $derived(
    computeFolderLiveCounts(folders, trades, liveByKey, showArchived)
  );

  $effect(() => {
    if (editingTradeId && !filterResult.visibleTradeIds.has(editingTradeId)) {
      editingTradeId = null;
    }
  });

  const rootFolders = $derived(
    getSortedChildren(folders, null, showArchived).filter((f) =>
      filterResult.visibleFolderIds.has(f.id)
    )
  );

  const allExpanded = $derived(
    rootFolders.length > 0 && rootFolders.every((f) => Boolean(expandedMap[f.id]))
  );

  function toggleFolderExpanded(folderId: string) {
    persistExpanded({ ...expandedMap, [folderId]: !expandedMap[folderId] });
  }

  function toggleExpandAll() {
    const next = { ...expandedMap };
    const target = !allExpanded;
    for (const f of folders) {
      if (filterResult.visibleFolderIds.has(f.id)) next[f.id] = target;
    }
    persistExpanded(next);
  }

  function navigateTrade(trade: BookmarkTrade, newTab: boolean) {
    const url = buildTradeUrl(trade.location, getActiveLeague() || trade.location.league);
    if (newTab) {
      void safeSendMessage({ type: "tab:open", url, active: false });
      return;
    }
    const key = makeLiveSearchKey(trade.location);
    if (key && liveByKey.has(key) && hasChromeRuntime()) {
      void focusLiveSearchTab(key).then((res) => {
        if (!res?.ok) {
          void safeSendMessage({ type: "tab:navigate", url });
        }
      });
      return;
    }
    void safeSendMessage({ type: "tab:navigate", url });
  }

  function launchTradeUrls(folderTrades: BookmarkTrade[]) {
    if (folderTrades.length === 0) return;
    const activeLeague = getActiveLeague();
    const urls = folderTrades.map((tr) =>
      buildTradeUrl(tr.location, activeLeague || tr.location.league)
    );
    if (urls.length === 1) {
      void safeSendMessage({ type: "tab:open", url: urls[0], active: false });
      return;
    }
    if (hasChromeRuntime()) {
      void safeSendMessage({
        type: "tab:open-batch",
        urls,
        active: false,
        delayMs: OPEN_ALL_STAGGER_MS
      });
    } else {
      void openUrlsStaggered(
        urls,
        (url) => {
          window.open(url, "_blank", "noopener,noreferrer");
        },
        OPEN_ALL_STAGGER_MS
      );
    }
  }

  function openFolderTrades(folderId: string) {
    const folderTrades = trades
      .filter((tr) => tr.folderId === folderId && tr.archivedAt === null)
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
    if (folderTrades.length === 0) return;
    if (shouldConfirmOpenAll(folderTrades.length)) {
      confirmOpenAll = folderTrades;
      return;
    }
    launchTradeUrls(folderTrades);
  }

  function confirmOpenAllTrades() {
    const target = confirmOpenAll;
    confirmOpenAll = null;
    if (!target || target.length === 0) return;
    launchTradeUrls(target);
  }

  async function handleNewFolder() {
    const created = await createFolder({ title: t("folder.defaultName"), version: "poe2" });
    if (created) {
      persistExpanded({ ...expandedMap, [created.id]: true });
      ctx.setEditingFolderId(created.id);
    }
  }

  async function handleImportSubmit() {
    try {
      const parsed = parseImportPayload(importText, folders, trades);
      await bulkUpsertImported(parsed.folders, parsed.trades);
      if (parsed.pinnedItems.length > 0) {
        await bulkImportPinnedItems(parsed.pinnedItems);
      }
      if (Object.keys(parsed.settingsPatch).length > 0) {
        await updateSettings(parsed.settingsPatch);
      }
      importText = "";
      importOpen = false;
      pushFlash(t("bookmarks.importSuccess", { count: parsed.folderCount }), "success");
    } catch {
      pushFlash(t("bookmarks.importFailed"), "alert");
    }
  }

  const ctx: BookmarksContext = {
    getSettings: () => settings,
    getAllFolders: () => folders,
    getAllTrades: () => trades,
    getExpandedMap: () => expandedMap,
    getAutoExpandedIds: () => filterResult.autoExpandFolderIds,
    getVisibleFolderIds: () => filterResult.visibleFolderIds,
    getVisibleTradeIds: () => filterResult.visibleTradeIds,
    isFilterActive: () => filterResult.active,
    isShowArchived: () => showArchived,
    getActiveLocation: () => activeLocation,
    getLiveByKey: () => liveByKey,
    getFolderLiveCounts: () => folderLiveCounts,
    getPendingDeletes: () => pendingDeletes,
    getNowMs: () => nowMs,
    getUniquesMap: () => uniquesMap,
    getEditingFolderId: () => editingFolderId,
    setEditingFolderId: (id) => {
      editingFolderId = id;
      if (id !== null) editingTradeId = null;
    },
    getEditingTradeId: () => editingTradeId,
    setEditingTradeId: (id) => {
      editingTradeId = id;
      if (id !== null) editingFolderId = null;
    },
    getDragState: () => dragState,
    setDragState: (p) => (dragState = p),
    toggleFolderExpanded,
    suggestTradeTitle: () => suggestTradeTitle(),
    navigateTrade,
    openFolderTrades
  };

  setContext(BOOKMARKS_CTX_KEY, ctx);
</script>

<div class="el-bookmarks">
  <div class="el-bm-toolbar">
    <div class="el-bm-primary">
      <Button variant="gold" size="md" onclick={() => void handleNewFolder()}>
        <SvgIcon name="folder-plus" size={12} strokeWidth={1.65} />
        {t("bookmarks.newFolder")}
      </Button>
      <Button
        variant="neutral"
        size="md"
        active={importOpen}
        onclick={() => (importOpen = !importOpen)}
      >
        <SvgIcon name="download" size={12} strokeWidth={1.65} />
        {t("bookmarks.import")}
      </Button>
    </div>

    <div class="el-bm-capsule">
      <button
        type="button"
        class="el-cap-btn {filterOpen ? 'is-active' : ''}"
        title={t("bookmarks.filter")}
        aria-label={t("bookmarks.filter")}
        onclick={() => {
          filterOpen = !filterOpen;
          if (!filterOpen) filterQuery = "";
        }}
      >
        <SvgIcon name="search" size={12} strokeWidth={1.65} />
      </button>
      <button
        type="button"
        class="el-cap-btn"
        title={allExpanded ? t("bookmarks.collapseAll") : t("bookmarks.expandAll")}
        aria-label={allExpanded ? t("bookmarks.collapseAll") : t("bookmarks.expandAll")}
        onclick={toggleExpandAll}
      >
        <SvgIcon name={allExpanded ? "chevrons-up" : "chevrons-down"} size={12} strokeWidth={1.65} />
      </button>
      <button
        type="button"
        class="el-cap-btn {showArchived ? 'is-active' : ''}"
        title={showArchived ? t("bookmarks.hideArchived") : t("bookmarks.showArchived")}
        aria-label={showArchived ? t("bookmarks.hideArchived") : t("bookmarks.showArchived")}
        onclick={() => (showArchived = !showArchived)}
      >
        <SvgIcon name="archive" size={12} strokeWidth={1.65} />
      </button>
    </div>
  </div>

  {#if filterOpen}
    <div class="el-bm-filter-row">
      <SvgIcon name="search" size={12} />
      <input
        type="text"
        class="el-bm-filter-input"
        placeholder={t("bookmarks.filterPlaceholder")}
        bind:value={filterQuery}
        onkeydown={(e) => {
          if (e.key === "Escape") {
            filterQuery = "";
            filterOpen = false;
          }
        }}
      />
      {#if filterQuery}
        <button
          type="button"
          class="el-bm-filter-clear"
          aria-label={t("bookmarks.clearFilter")}
          onclick={() => (filterQuery = "")}
        >
          <SvgIcon name="x" size={12} />
        </button>
      {/if}
    </div>
  {/if}

  {#if importOpen}
    <div class="el-bm-import">
      <textarea
        class="el-bm-import-area"
        rows="4"
        placeholder={t("bookmarks.importPlaceholder")}
        bind:value={importText}
      ></textarea>
      <div class="el-bm-import-actions">
        <Button variant="neutral" size="sm" onclick={() => (importOpen = false)}>
          {t("bookmarks.importCancel")}
        </Button>
        <Button
          variant="gold"
          size="sm"
          disabled={!importText.trim()}
          onclick={() => void handleImportSubmit()}
        >
          {t("bookmarks.importSubmit")}
        </Button>
      </div>
    </div>
  {/if}

  {#if settings.showPinnedItems && !showArchived}
    <PinnedItemsStrip
      items={pins}
      {pendingDeletes}
      visiblePinIds={filterResult.visiblePinIds}
      filterActive={filterResult.active}
      {nowMs}
    />
  {/if}

  <div class="el-bm-list">
    {#if rootFolders.length === 0}
      {#if filterResult.active}
        <EmptyState
          icon="search"
          title={t("bookmarks.emptyFilterTitle")}
          body={t("bookmarks.emptyFilterBody")}
        />
      {:else if showArchived}
        <EmptyState
          icon="archive"
          title={t("bookmarks.emptyArchivedTitle")}
          body={t("bookmarks.emptyArchivedBody")}
        />
      {:else}
        <EmptyState
          icon="folder-plus"
          title={t("bookmarks.emptyTitle")}
          body={t("bookmarks.emptyBody")}
        />
      {/if}
    {:else}
      {#each rootFolders as folder (folder.id)}
        <BookmarkFolder {folder} depth={0} />
      {/each}
    {/if}
  </div>
</div>

<ConfirmDialog
  open={confirmOpenAll !== null}
  title={t("folder.openAllConfirmTitle", { count: confirmOpenAll?.length ?? 0 })}
  body={t("folder.openAllConfirmBody")}
  confirmLabel={t("folder.openAllConfirmAction")}
  cancelLabel={t("bookmarks.importCancel")}
  danger={false}
  onconfirm={confirmOpenAllTrades}
  oncancel={() => (confirmOpenAll = null)}
/>

<style>
  .el-bookmarks {
    display: flex;
    flex-direction: column;
    min-height: 100%;
  }
  .el-bm-toolbar {
    position: sticky;
    top: 0;
    z-index: 6;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 12px;
    background: var(--el-bg-toolbar);
    border-bottom: 1px solid rgba(237, 231, 219, 0.065);
  }
  .el-bm-primary {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }
  .el-bm-capsule {
    display: inline-flex;
    align-items: center;
    height: 28px;
    padding: 0 2px;
    gap: 1px;
    border-radius: var(--el-radius-sm);
    border: 1px solid rgba(237, 231, 219, 0.12);
    background: #101116;
    box-shadow: var(--el-specular-top);
    overflow: hidden;
    flex-shrink: 0;
  }
  .el-cap-btn {
    width: 27px;
    height: 24px;
    padding: 0;
    border: none;
    border-radius: 2px;
    background: transparent;
    color: var(--el-text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: color 0.12s ease, background 0.12s ease;
  }
  .el-cap-btn:hover {
    color: var(--el-gold-glow);
    background: var(--el-bg-hover);
  }
  .el-cap-btn.is-active {
    color: var(--el-gold-warm);
    background: rgba(180, 154, 112, 0.16);
  }
  .el-bm-filter-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    background: var(--el-bg-input);
    border-bottom: 1px solid var(--el-border-gold);
    color: var(--el-gold-muted);
  }
  .el-bm-filter-input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    color: var(--el-text-primary);
    font-size: calc(12px * var(--el-text-scale, 1));
    outline: none;
  }
  .el-bm-filter-clear {
    width: 20px;
    height: 20px;
    padding: 0;
    border: none;
    border-radius: 3px;
    background: transparent;
    color: var(--el-text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
  .el-bm-filter-clear:hover {
    color: var(--el-gold-glow);
  }
  .el-bm-import {
    padding: 8px;
    background: #0d0e12;
    border-bottom: 1px solid var(--el-border-gold);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .el-bm-import-area {
    width: 100%;
    padding: 6px 8px;
    border-radius: var(--el-radius-sm);
    border: 1px solid var(--el-border-gold);
    background: var(--el-bg-input);
    color: var(--el-text-primary);
    font-family: monospace;
    font-size: 11px;
    resize: vertical;
  }
  .el-bm-import-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }
  .el-bm-list {
    padding: 10px 12px 16px;
    display: flex;
    flex-direction: column;
    gap: 9px;
  }
</style>
