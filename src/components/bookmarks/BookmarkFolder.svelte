<script lang="ts">
  import { getContext, untrack } from "svelte";
  import { fromAction } from "svelte/attachments";
  import type { BookmarkFolder } from "@/lib/services/types";
  import { BOOKMARKS_CTX_KEY, focusAndSelect, type BookmarksContext } from "./bookmark-context";
  import {
    canCreateSubfolder,
    canNestFolder,
    getSortedChildren
  } from "@/lib/services/bookmark-folder-tree";
  import {
    createFolder,
    createTrade,
    duplicateFolder,
    updateFolder,
    updateTrade
  } from "@/lib/services/bookmarks";
  import {
    FOLDER_UNDO_DURATION_MS,
    cancelPendingDelete,
    depleteBar,
    makePendingDeleteId,
    schedulePendingDelete
  } from "@/lib/services/pending-deletes";
  import { exportPortableFolder } from "@/lib/services/backup-service";
  import { resolveFolderIconUrl } from "@/lib/services/item-icon-matcher";
  import { pushFlash } from "@/lib/services/flash";
  import { t } from "@/lib/i18n/en";
  import PortalMenu, { type PortalMenuItem } from "../common/PortalMenu.svelte";
  import SvgIcon from "../common/SvgIcon.svelte";
  import FolderIconPicker from "./FolderIconPicker.svelte";
  import BookmarkTradeRow from "./BookmarkTradeRow.svelte";
  import BookmarkFolderSelf from "./BookmarkFolder.svelte";

  interface Props {
    folder: BookmarkFolder;
    depth: number;
  }

  let { folder, depth }: Props = $props();
  const ctx = getContext<BookmarksContext>(BOOKMARKS_CTX_KEY);

  let draftTitle = $state(untrack(() => folder.title));
  let savingSearch = $state(false);
  let showIconPicker = $state(false);
  let dragOverHeader = $state(false);
  let iconFailed = $state(false);

  const isRoot = $derived(depth === 0);
  const isArchived = $derived(folder.archivedAt !== null);
  const isEditing = $derived(ctx.getEditingFolderId() === folder.id);
  const pending = $derived.by(() => {
    const id = makePendingDeleteId("bookmark-folder", folder.version, folder.id);
    return ctx.getPendingDeletes().find((e) => e.id === id);
  });
  const undoMeta = $derived.by(() => {
    if (!pending) return null;
    const nowMs = ctx.getNowMs();
    const remainingMs = Math.min(pending.durationMs, Math.max(0, pending.expiresAt - nowMs));
    return {
      remainingSec: Math.ceil(remainingMs / 1000)
    };
  });
  const isExpanded = $derived.by(() => {
    if (ctx.getAutoExpandedIds().has(folder.id)) return true;
    return Boolean(ctx.getExpandedMap()[folder.id]);
  });
  const folderIconUrl = $derived(
    iconFailed ? null : resolveFolderIconUrl(folder.icon, folder.title)
  );

  $effect(() => {
    // Reset error state whenever the folder's configured icon changes
    void folder.icon;
    iconFailed = false;
  });

  $effect(() => {
    if (isEditing) {
      draftTitle = untrack(() => folder.title);
    }
  });

  const allFolders = $derived(ctx.getAllFolders());
  const childFolders = $derived(
    getSortedChildren(allFolders, folder.id, ctx.isShowArchived()).filter((f) =>
      ctx.getVisibleFolderIds().has(f.id)
    )
  );
  const folderTrades = $derived(
    ctx
      .getAllTrades()
      .filter((tr) => tr.folderId === folder.id && ctx.getVisibleTradeIds().has(tr.id))
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
  );
  const totalCount = $derived(folderTrades.length);
  const canAddSub = $derived(canCreateSubfolder(allFolders, folder.id));
  const liveCounts = $derived(ctx.getFolderLiveCounts().get(folder.id) ?? null);
  const hasLiveConnected = $derived((liveCounts?.connected ?? 0) > 0);
  const hasLiveDisconnected = $derived((liveCounts?.disconnected ?? 0) > 0);

  function commitRename() {
    if (!isEditing) return;
    const clean = draftTitle.trim();
    ctx.setEditingFolderId(null);
    if (clean && clean !== folder.title) {
      void updateFolder(folder.id, { title: clean });
    }
  }

  async function saveCurrentSearch() {
    if (savingSearch) return;
    const active = ctx.getActiveLocation();
    if (!active || !active.slug) {
      pushFlash(t("trade.noActiveSearch"), "alert");
      return;
    }
    savingSearch = true;
    try {
      const suggested = await ctx.suggestTradeTitle();
      const title = suggested.trim() || t("trade.defaultName");
      const created = await createTrade({
        folderId: folder.id,
        title,
        location: active
      });
      if (created) {
        ctx.setEditingTradeId(created.id);
      }
    } finally {
      savingSearch = false;
    }
  }

  async function handleNewSubfolder() {
    if (!canAddSub) {
      pushFlash(t("folder.maxDepth"), "alert");
      return;
    }
    const created = await createFolder({
      title: t("folder.defaultSubName"),
      version: "poe2",
      parentId: folder.id
    });
    if (created) {
      if (!isExpanded) ctx.toggleFolderExpanded(folder.id);
      ctx.setEditingFolderId(created.id);
    }
  }

  function queueDelete() {
    if (ctx.getEditingFolderId() === folder.id) {
      ctx.setEditingFolderId(null);
    }
    showIconPicker = false;
    void schedulePendingDelete({
      kind: "bookmark-folder",
      scopeId: folder.version,
      itemId: folder.id,
      title: folder.title,
      durationMs: FOLDER_UNDO_DURATION_MS
    });
  }

  async function copyFolderExport() {
    const code = exportPortableFolder(folder, ctx.getAllTrades(), ctx.getAllFolders());
    try {
      await navigator.clipboard.writeText(code);
      pushFlash(t("folder.exported"), "success");
    } catch {
      pushFlash(t("result.copyFailed"), "alert");
    }
  }

  const menuItems = $derived.by<PortalMenuItem[]>(() => {
    const items: PortalMenuItem[] = [
      {
        id: "open-all",
        label: t("folder.openAll"),
        icon: "external-link",
        disabled: totalCount === 0,
        action: () => ctx.openFolderTrades(folder.id)
      },
      {
        id: "rename",
        label: t("folder.rename"),
        icon: "pencil",
        action: () => {
          draftTitle = folder.title;
          ctx.setEditingFolderId(folder.id);
          showIconPicker = true;
        }
      },
      {
        id: "duplicate",
        label: t("folder.duplicate"),
        icon: "copy",
        action: () => void duplicateFolder(folder.id)
      },
      {
        id: "export",
        label: t("folder.export"),
        icon: "download",
        action: () => void copyFolderExport()
      }
    ];

    if (folder.parentId !== null) {
      items.push({
        id: "move-top",
        label: t("folder.moveToTop"),
        icon: "chevron-up",
        action: () => void updateFolder(folder.id, { parentId: null })
      });
    }

    items.push({
      id: "archive",
      label: isArchived ? t("folder.restore") : t("folder.archive"),
      icon: isArchived ? "archive-restore" : "archive",
      separatorBefore: true,
      action: () => void updateFolder(folder.id, { archivedAt: isArchived ? null : Date.now() })
    });

    items.push({
      id: "delete",
      label: t("folder.delete"),
      icon: "trash-2",
      danger: true,
      action: queueDelete
    });

    return items;
  });

  function onHeaderDragStart(e: DragEvent) {
    if (isEditing) {
      e.preventDefault();
      return;
    }
    e.stopPropagation();
    ctx.setDragState({ kind: "folder", id: folder.id });
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", folder.id);
    }
  }

  function onHeaderDragOver(e: DragEvent) {
    const drag = ctx.getDragState();
    if (!drag) return;
    if (drag.kind === "folder" && !canNestFolder(allFolders, drag.id, folder.id)) return;
    if (drag.kind === "trade" && drag.folderId === folder.id) return;
    e.preventDefault();
    e.stopPropagation();
    dragOverHeader = true;
  }

  function onHeaderDrop(e: DragEvent) {
    const drag = ctx.getDragState();
    dragOverHeader = false;
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    if (drag.kind === "folder") {
      if (canNestFolder(allFolders, drag.id, folder.id)) {
        void updateFolder(drag.id, { parentId: folder.id });
        if (!isExpanded) ctx.toggleFolderExpanded(folder.id);
      }
    } else if (drag.kind === "trade" && drag.folderId !== folder.id) {
      void updateTrade(drag.id, { folderId: folder.id });
    }
    ctx.setDragState(null);
  }
</script>

{#if pending && undoMeta}
  <article class="el-folder {isRoot ? 'is-root' : 'is-sub'} el-folder--undo">
    <div class="el-fh-undo">
      <div class="el-fh-undo-info">
        <span class="el-fh-undo-title" title={folder.title}>{folder.title}</span>
        <span class="el-fh-undo-time el-tabular">
          {pending.status === "committing"
            ? t("trade.committing")
            : t("trade.deletingIn", { seconds: undoMeta.remainingSec })}
        </span>
      </div>
      <button
        type="button"
        class="el-fh-undo-btn"
        disabled={pending.status === "committing"}
        onclick={() => void cancelPendingDelete(pending.id)}
      >
        <SvgIcon name="undo-2" size={11} />
        {t("trade.undo")}
      </button>
    </div>
    <div
      class="el-fh-progress"
      {@attach fromAction(depleteBar, () => ({
        startedAt: pending.startedAt,
        durationMs: pending.durationMs
      }))}
    ></div>
  </article>
{:else}
<article
  class="el-folder {isRoot ? 'is-root' : 'is-sub'} {isExpanded ? 'is-open' : ''} {!isExpanded && hasLiveConnected ? 'has-live' : ''} {!isExpanded && hasLiveDisconnected ? 'has-live-disconnected' : ''}"
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="el-folder-head {dragOverHeader ? 'is-drag-over' : ''}"
    draggable={!isEditing}
    ondragstart={onHeaderDragStart}
    ondragover={onHeaderDragOver}
    ondragleave={() => (dragOverHeader = false)}
    ondrop={onHeaderDrop}
    ondragend={() => {
      dragOverHeader = false;
      ctx.setDragState(null);
    }}
    onpointerdown={(e) => {
      if (e.button === 1 && !isEditing) e.preventDefault();
    }}
    onauxclick={(e) => {
      if (e.button === 1 && !isEditing) {
        e.preventDefault();
        ctx.openFolderTrades(folder.id);
      }
    }}
  >
    {#if isEditing}
      <div class="el-fh-edit">
        <input
          type="text"
          class="el-fh-input"
          bind:value={draftTitle}
          {@attach focusAndSelect}
          onblur={commitRename}
          onkeydown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              commitRename();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              ctx.setEditingFolderId(null);
              showIconPicker = false;
            }
          }}
        />
      </div>
    {:else}
      <button
        type="button"
        class="el-fh-toggle"
        aria-expanded={isExpanded}
        onclick={() => ctx.toggleFolderExpanded(folder.id)}
      >
        {#if isRoot}
          <span class="el-fh-grip" aria-hidden="true">
            <SvgIcon name="grip-vertical" size={10} strokeWidth={1.6} />
          </span>
        {/if}
        <span class="el-fh-icon-box">
          {#if folderIconUrl}
            <img
              src={folderIconUrl}
              alt=""
              loading="lazy"
              onerror={() => (iconFailed = true)}
            />
          {:else}
            <SvgIcon name="folder" size={isRoot ? 15 : 12} strokeWidth={1.65} />
          {/if}
        </span>
        <span class="el-fh-title el-display">{folder.title}</span>
        {#if liveCounts && liveCounts.connected > 0}
          <span
            class="el-fh-live is-connected el-tabular"
            title={t("folder.liveActiveCount", { count: liveCounts.connected })}
            aria-label={t("folder.liveActiveCount", { count: liveCounts.connected })}
          >
            <span class="el-fh-live-dot" aria-hidden="true"></span>
            {liveCounts.connected}
          </span>
        {/if}
        {#if liveCounts && liveCounts.disconnected > 0}
          <span
            class="el-fh-live is-disconnected el-tabular"
            title={t("folder.liveLostCount", { count: liveCounts.disconnected })}
            aria-label={t("folder.liveLostCount", { count: liveCounts.disconnected })}
          >
            <SvgIcon name="triangle-alert" size={9} strokeWidth={2.2} />
            {liveCounts.disconnected}
          </span>
        {/if}
        {#if totalCount > 0}
          <span class="el-fh-count el-tabular">{totalCount}</span>
        {/if}
        <span class="el-fh-chevron" aria-hidden="true">
          <SvgIcon
            name={isExpanded ? "chevron-down" : "chevron-right"}
            size={isRoot ? 12 : 10}
            strokeWidth={1.8}
          />
        </span>
      </button>
    {/if}
    <PortalMenu items={menuItems} triggerSize={12} triggerLabel="Folder actions" />
  </div>

  {#if showIconPicker}
    <FolderIconPicker
      selected={folder.icon}
      onpick={(path) => {
        void updateFolder(folder.id, { icon: path });
        showIconPicker = false;
      }}
      onclose={() => (showIconPicker = false)}
    />
  {/if}

  {#if isExpanded}
    <div class="el-folder-body">
      {#if folderTrades.length > 0}
        <div role="list">
          {#each folderTrades as tr (tr.id)}
            <BookmarkTradeRow trade={tr} siblings={folderTrades} />
          {/each}
        </div>
      {/if}

      {#if childFolders.length > 0}
        <div class="el-subfolders">
          {#each childFolders as sub (sub.id)}
            <BookmarkFolderSelf folder={sub} depth={depth + 1} />
          {/each}
        </div>
      {/if}

      {#if !isArchived}
        <div class="el-folder-footer">
          <button type="button" class="el-save-ghost" onclick={() => void saveCurrentSearch()}>
            <SvgIcon name="plus" size={11} />
            <span>{t("folder.saveSearch")}</span>
          </button>
          {#if canAddSub}
            <button
              type="button"
              class="el-sub-btn"
              title={t("folder.newSubfolder")}
              aria-label={t("folder.newSubfolder")}
              onclick={() => void handleNewSubfolder()}
            >
              <SvgIcon name="folder-plus" size={12} />
            </button>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</article>
{/if}

<style>
  .el-folder {
    border-radius: var(--el-radius-md);
    overflow: hidden;
  }
  .el-folder.is-root {
    border: 1px solid rgba(180, 154, 112, 0.2);
    background: #0f1014;
    position: relative;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.3);
    transition: border-color 0.14s ease, box-shadow 0.14s ease;
  }
  .el-folder.is-root:hover {
    border-color: rgba(180, 154, 112, 0.3);
  }
  .el-folder.is-root.is-open {
    border-color: rgba(180, 154, 112, 0.32);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.42);
  }
  .el-folder.is-root::before {
    content: "";
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 1px;
    background: var(--el-gold-top-hairline);
    opacity: 0.45;
    pointer-events: none;
    z-index: 2;
    transition: opacity 0.14s ease;
  }
  .el-folder.is-root.is-open::before {
    opacity: 1;
  }
  .el-folder.is-sub {
    margin: 6px 10px;
    background: var(--el-bg-subfolder);
    border: 1px solid rgba(180, 154, 112, 0.16);
    border-left: 2px solid var(--el-border-subfolder);
  }
  .el-folder.is-sub.is-open {
    border-left-color: var(--el-gold-accent);
  }
  .el-folder.is-root.has-live {
    border-color: rgba(45, 212, 191, 0.42);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.36), inset 0 0 0 1px rgba(45, 212, 191, 0.12);
  }
  .el-folder.is-sub.has-live {
    border-color: rgba(45, 212, 191, 0.34);
    border-left-color: var(--el-live-border);
  }
  .el-folder.is-root.has-live-disconnected {
    border-color: rgba(240, 116, 62, 0.5);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.38), inset 0 0 0 1px rgba(240, 116, 62, 0.16);
  }
  .el-folder.is-sub.has-live-disconnected {
    border-color: rgba(240, 116, 62, 0.42);
    border-left-color: var(--el-live-warn-border);
  }
  .el-folder-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 5px;
    padding: 6px 8px 6px 6px;
    cursor: pointer;
  }
  .el-folder.is-root > .el-folder-head {
    background: linear-gradient(180deg, #1d1a14 0%, #121110 100%);
    min-height: 40px;
    padding: 6px 10px 6px 8px;
  }
  .el-folder.is-root > .el-folder-head:hover {
    background: linear-gradient(180deg, #221e17 0%, #161411 100%);
  }
  .el-folder.is-root.is-open > .el-folder-head {
    background: linear-gradient(180deg, #252017 0%, #151310 100%);
    border-bottom: 1px solid rgba(180, 154, 112, 0.2);
  }
  .el-folder.is-sub > .el-folder-head {
    min-height: 32px;
    padding: 6px 8px 6px 13px;
    background: rgba(20, 18, 15, 0.72);
  }
  .el-folder.is-sub.is-open > .el-folder-head {
    border-bottom: 1px solid rgba(180, 154, 112, 0.14);
  }
  .el-folder-head.is-drag-over {
    outline: 1px dashed var(--el-gold-warm);
    outline-offset: -1px;
  }
  .el-fh-toggle {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--el-gold-folder);
    cursor: pointer;
    text-align: left;
  }
  .el-fh-grip {
    width: 10px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: rgba(212, 180, 124, 0.55);
    opacity: 0.24;
    cursor: grab;
    flex-shrink: 0;
    margin-right: -2px;
    transition: opacity 0.12s ease;
  }
  .el-folder-head:hover .el-fh-grip {
    opacity: 0.7;
  }
  .el-folder.is-sub .el-fh-toggle {
    color: var(--el-gold-subfolder);
  }
  .el-fh-icon-box {
    width: 26px;
    height: 26px;
    padding: 2px;
    border-radius: 4px;
    background: #090807;
    border: 1px solid rgba(212, 180, 124, 0.34);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    overflow: hidden;
    color: var(--el-gold-muted);
    box-shadow: inset 0 1px 0 rgba(255, 244, 220, 0.06), 0 1px 3px rgba(0, 0, 0, 0.45);
  }
  .el-folder.is-sub .el-fh-icon-box {
    width: 20px;
    height: 20px;
    padding: 1px;
    border-radius: 3px;
  }
  .el-fh-icon-box img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    border-radius: 2px;
  }
  .el-folder.is-sub .el-fh-icon-box img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  .el-fh-title {
    flex: 1;
    min-width: 0;
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(13.5px * var(--el-text-scale, 1));
    letter-spacing: 0.03em;
    color: #e6c88a;
    text-shadow: 0 1px 0 #000;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .el-folder.is-sub .el-fh-title {
    font-size: calc(12.5px * var(--el-text-scale, 1));
    letter-spacing: 0.02em;
    color: #e2cfa8;
  }
  .el-fh-live {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 17px;
    padding: 0 5px;
    border-radius: var(--el-radius-pill);
    font-family: var(--el-font-body);
    font-size: calc(9.5px * var(--el-text-scale, 1));
    font-weight: 700;
    line-height: 1;
    flex-shrink: 0;
  }
  .el-fh-live.is-connected {
    color: #6ef7c8;
    background: var(--el-live-pill-bg);
    border: 1px solid var(--el-live-pill-border);
  }
  .el-fh-live.is-disconnected {
    color: #ffb494;
    background: var(--el-live-warn-pill-bg);
    border: 1px solid var(--el-live-warn-pill-border);
  }
  .el-fh-live-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: #2ee88a;
    flex-shrink: 0;
    animation: el-live-pulse 1.8s ease-in-out infinite;
  }
  .el-fh-count {
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(10px * var(--el-text-scale, 1));
    letter-spacing: 0.04em;
    min-width: 20px;
    height: 18px;
    padding: 0 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--el-radius-pill);
    background: rgba(9, 9, 11, 0.58);
    border: 1px solid rgba(180, 154, 112, 0.2);
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.45);
    color: rgba(212, 186, 146, 0.76);
    flex-shrink: 0;
  }
  .el-fh-chevron {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: rgba(212, 198, 172, 0.52);
    flex-shrink: 0;
  }
  .el-folder-body {
    background: #0f1014;
    padding-top: 3px;
  }
  .el-fh-edit {
    flex: 1;
    min-width: 0;
  }
  .el-fh-input {
    width: 100%;
    height: 24px;
    padding: 0 7px;
    border-radius: 3px;
    border: 1px solid var(--el-gold-warm);
    background: var(--el-bg-input);
    color: var(--el-text-primary);
    font-size: calc(12.5px * var(--el-text-scale, 1));
  }
  .el-subfolders {
    padding: 2px 0;
  }
  .el-folder-footer {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px 10px;
  }
  .el-save-ghost {
    flex: 1;
    height: 28px;
    padding: 3px 8px 3px 15px;
    border-radius: var(--el-radius-sm);
    border: 1px dashed rgba(180, 154, 112, 0.2);
    background: transparent;
    color: rgba(210, 186, 146, 0.72);
    font-family: var(--el-font-display);
    font-variant-caps: normal;
    font-weight: 400;
    font-size: calc(11.5px * var(--el-text-scale, 1));
    letter-spacing: 0.02em;
    display: inline-flex;
    align-items: center;
    justify-content: flex-start;
    gap: 8px;
    cursor: pointer;
    transition: border-color 0.12s ease, color 0.12s ease, background 0.12s ease;
  }
  .el-save-ghost:hover {
    border-color: var(--el-gold-warm);
    color: var(--el-gold-glow);
    background: rgba(180, 154, 112, 0.08);
  }
  .el-sub-btn {
    width: 28px;
    height: 28px;
    padding: 0;
    border-radius: var(--el-radius-sm);
    border: 1px dashed rgba(180, 154, 112, 0.2);
    background: transparent;
    color: rgba(210, 186, 146, 0.62);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
  }
  .el-sub-btn:hover {
    color: var(--el-gold-glow);
    border-color: var(--el-gold-warm);
    background: var(--el-bg-hover);
  }
  .el-folder--undo {
    position: relative;
    background: var(--el-delete-bg);
    border-color: rgba(201, 81, 81, 0.35);
    border-left: 2px solid var(--el-delete-accent);
  }
  .el-folder.is-root.el-folder--undo {
    background: var(--el-delete-bg);
    border-color: rgba(201, 81, 81, 0.38);
    border-left: 2px solid var(--el-delete-accent);
  }
  .el-folder.is-root.el-folder--undo:hover {
    border-color: rgba(201, 81, 81, 0.5);
    border-left-color: var(--el-delete-accent);
  }
  .el-folder.is-root.el-folder--undo::before {
    display: none;
  }
  .el-folder.is-sub.el-folder--undo {
    background: var(--el-delete-bg);
    border-color: rgba(201, 81, 81, 0.34);
    border-left: 2px solid var(--el-delete-accent);
  }
  .el-fh-undo {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 40px;
    padding: 6px 10px;
  }
  .el-folder.is-sub > .el-fh-undo {
    min-height: 32px;
    padding: 4px 8px;
  }
  .el-fh-undo-info {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .el-fh-undo-title {
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(12.5px * var(--el-text-scale, 1));
    color: var(--el-text-secondary);
    text-decoration: line-through;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .el-folder.is-sub .el-fh-undo-title {
    font-size: calc(11.5px * var(--el-text-scale, 1));
  }
  .el-fh-undo-time {
    font-size: calc(10.5px * var(--el-text-scale, 1));
    color: var(--el-delete-text);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .el-fh-undo-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 3px;
    border: 1px solid rgba(201, 81, 81, 0.45);
    background: rgba(130, 34, 34, 0.34);
    color: #f6c4c4;
    font-size: calc(10.5px * var(--el-text-scale, 1));
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
  }
  .el-fh-undo-btn:hover:not(:disabled) {
    background: rgba(176, 44, 44, 0.46);
    border-color: rgba(238, 124, 124, 0.72);
    color: #ffe0e0;
  }
  .el-fh-undo-btn:focus-visible {
    outline: none;
    box-shadow: var(--el-focus-ring);
  }
  .el-fh-undo-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .el-fh-progress {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: var(--el-delete-accent);
    transform-origin: left center;
    animation-name: el-deplete;
    animation-timing-function: linear;
    animation-fill-mode: forwards;
  }
</style>
