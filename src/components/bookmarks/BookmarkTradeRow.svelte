<script lang="ts">
  import { getContext } from "svelte";
  import { fromAction } from "svelte/attachments";
  import type { BookmarkTrade } from "@/lib/services/types";
  import { BOOKMARKS_CTX_KEY, type BookmarksContext } from "./bookmark-context";
  import {
    duplicateTrade,
    reorderTrades,
    updateTrade
  } from "@/lib/services/bookmarks";
  import {
    cancelPendingDelete,
    depleteBar,
    makePendingDeleteId,
    schedulePendingDelete
  } from "@/lib/services/pending-deletes";
  import { buildTradeUrl, getActiveLeague, isSameTradeSlug } from "@/lib/services/trade-location";
  import {
    matchBookmarkIconWithSlug,
    matchItemIconSync,
    type MatchedItemIcon
  } from "@/lib/services/item-icon-matcher";
  import { pushFlash } from "@/lib/services/flash";
  import { t } from "@/lib/i18n/en";
  import PortalMenu, { type PortalMenuItem } from "../common/PortalMenu.svelte";
  import SvgIcon from "../common/SvgIcon.svelte";

  interface Props {
    trade: BookmarkTrade;
    siblings: BookmarkTrade[];
  }

  let { trade, siblings }: Props = $props();
  const ctx = getContext<BookmarksContext>(BOOKMARKS_CTX_KEY);

  let renaming = $state(false);
  let draftTitle = $state("");
  let dropPos = $state<"before" | "after" | null>(null);
  let imgFailed = $state(false);
  let slugIconMatch = $state<MatchedItemIcon | null>(null);

  const settings = $derived(ctx.getSettings());
  const isCurrent = $derived(isSameTradeSlug(ctx.getActiveLocation(), trade.location));
  const isCompleted = $derived(trade.completedAt !== null);
  const isArchived = $derived(trade.archivedAt !== null);
  const pending = $derived.by(() => {
    const id = makePendingDeleteId("bookmark-trade", trade.folderId, trade.id);
    return ctx.getPendingDeletes().find((e) => e.id === id);
  });

  $effect(() => {
    if (!settings.showBookmarkItemIcons || !trade.location.slug.startsWith("H4sI")) {
      slugIconMatch = null;
      return;
    }
    let cancelled = false;
    void matchBookmarkIconWithSlug(trade.title, trade.location.slug, ctx.getUniquesMap()).then(
      (res) => {
        if (!cancelled) slugIconMatch = res;
      }
    );
    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    void trade.title;
    void trade.location.slug;
    void slugIconMatch?.src;
    imgFailed = false;
  });

  const iconMatch = $derived.by(() => {
    if (!settings.showBookmarkItemIcons || imgFailed) return null;
    if (slugIconMatch) return slugIconMatch;
    return matchItemIconSync(trade.title, ctx.getUniquesMap());
  });
  const visibleActions = $derived(new Set(settings.visibleTradeActions));

  function startRename() {
    draftTitle = trade.title;
    renaming = true;
  }

  function commitRename() {
    const clean = draftTitle.trim();
    renaming = false;
    if (clean && clean !== trade.title) {
      void updateTrade(trade.id, { title: clean });
    }
  }

  function replaceWithCurrent() {
    const active = ctx.getActiveLocation();
    if (!active || !active.slug) {
      pushFlash(t("trade.noActiveSearch"), "alert");
      return;
    }
    void updateTrade(trade.id, { location: active });
    pushFlash(t("trade.replaced"), "success");
  }

  async function copyShareUrl() {
    const url = buildTradeUrl(trade.location, getActiveLeague());
    try {
      await navigator.clipboard.writeText(url);
      pushFlash(t("trade.copiedUrl"), "success");
    } catch {
      pushFlash(t("result.copyFailed"), "alert");
    }
  }

  function queueDelete() {
    void schedulePendingDelete({
      kind: "bookmark-trade",
      scopeId: trade.folderId,
      itemId: trade.id,
      title: trade.title
    });
  }

  const menuItems = $derived.by<PortalMenuItem[]>(() => {
    const items: PortalMenuItem[] = [
      {
        id: "complete",
        label: isCompleted ? t("trade.uncomplete") : t("trade.complete"),
        icon: "check",
        action: () => void updateTrade(trade.id, { completedAt: isCompleted ? null : Date.now() })
      },
      {
        id: "replace",
        label: t("trade.replace"),
        icon: "refresh-cw",
        action: replaceWithCurrent
      },
      {
        id: "rename",
        label: t("trade.rename"),
        icon: "pencil",
        action: startRename
      },
      {
        id: "copyUrl",
        label: t("trade.copyUrl"),
        icon: "link",
        action: () => void copyShareUrl()
      },
      {
        id: "duplicate",
        label: t("trade.duplicate"),
        icon: "copy",
        action: () => void duplicateTrade(trade.id)
      }
    ];

    items.push({
      id: "archive",
      label: isArchived ? t("trade.restore") : t("trade.archive"),
      icon: isArchived ? "archive-restore" : "archive",
      separatorBefore: true,
      action: () => void updateTrade(trade.id, { archivedAt: isArchived ? null : Date.now() })
    });
    items.push({
      id: "delete",
      label: t("trade.delete"),
      icon: "trash-2",
      danger: true,
      action: queueDelete
    });
    return items;
  });

  function onDragStart(e: DragEvent) {
    if (renaming || pending) {
      e.preventDefault();
      return;
    }
    e.stopPropagation();
    ctx.setDragState({
      kind: "trade",
      id: trade.id,
      folderId: trade.folderId
    });
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", trade.id);
    }
  }

  function onDragOver(e: DragEvent) {
    const drag = ctx.getDragState();
    if (!drag || drag.kind !== "trade" || drag.id === trade.id) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    dropPos = e.clientY < rect.top + rect.height / 2 ? "before" : "after";
  }

  function onDragLeave() {
    dropPos = null;
  }

  function onDrop(e: DragEvent) {
    const drag = ctx.getDragState();
    const pos = dropPos;
    dropPos = null;
    if (!drag || drag.kind !== "trade" || drag.id === trade.id || !pos) return;
    e.preventDefault();
    e.stopPropagation();

    const ordered = siblings.map((s) => s.id).filter((id) => id !== drag.id);
    let idx = ordered.indexOf(trade.id);
    if (idx === -1) idx = ordered.length;
    if (pos === "after") idx += 1;
    ordered.splice(idx, 0, drag.id);
    void reorderTrades(ordered, trade.folderId);
    ctx.setDragState(null);
  }

  function onDragEnd() {
    dropPos = null;
    ctx.setDragState(null);
  }
  const undoMeta = $derived.by(() => {
    if (!pending) return null;
    const nowMs = ctx.getNowMs();
    return {
      remainingSec: Math.ceil(Math.max(0, pending.expiresAt - nowMs) / 1000)
    };
  });
</script>

{#if pending && undoMeta}
  <div class="el-trade-row el-trade-row--undo">
    <div class="el-tr-undo-info">
      <span class="el-tr-undo-title">{trade.title}</span>
      <span class="el-tr-undo-time el-tabular">
        {pending.status === "committing"
          ? t("trade.committing")
          : t("trade.deletingIn", { seconds: undoMeta.remainingSec })}
      </span>
    </div>
    <button
      type="button"
      class="el-tr-undo-btn"
      disabled={pending.status === "committing"}
      onclick={() => void cancelPendingDelete(pending.id)}
    >
      <SvgIcon name="undo-2" size={11} />
      {t("trade.undo")}
    </button>
    <div
      class="el-tr-progress"
      {@attach fromAction(depleteBar, () => ({
        startedAt: pending.startedAt,
        durationMs: pending.durationMs
      }))}
    ></div>
  </div>
{:else}
  <div
    class="el-trade-row {isCurrent ? 'is-current' : ''} {isCompleted ? 'is-done' : ''} {dropPos ? `drop-${dropPos}` : ''}"
    draggable={!renaming}
    role="listitem"
    ondragstart={onDragStart}
    ondragover={onDragOver}
    ondragleave={onDragLeave}
    ondrop={onDrop}
    ondragend={onDragEnd}
  >
    <span class="el-tr-drag" aria-hidden="true">
      <SvgIcon name="grip-vertical" size={11} strokeWidth={1.6} />
    </span>

    {#if renaming}
      <input
        type="text"
        class="el-tr-rename"
        bind:value={draftTitle}
        aria-label={t("trade.rename")}
        onblur={commitRename}
        onkeydown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commitRename();
          } else if (e.key === "Escape") {
            e.preventDefault();
            renaming = false;
          }
        }}
      />
    {:else}
      <button
        type="button"
        class="el-tr-main"
        title={trade.title}
        onpointerdown={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onclick={(e) => ctx.navigateTrade(trade, e.ctrlKey || e.metaKey)}
        onauxclick={(e) => {
          if (e.button === 1) {
            e.preventDefault();
            ctx.navigateTrade(trade, true);
          }
        }}
      >
        {#if settings.showBookmarkItemIcons}
          <span class="el-tr-icon {iconMatch?.isUnique ? 'is-unique' : ''}">
            {#if iconMatch}
              <img
                src={iconMatch.src}
                alt=""
                loading="lazy"
                onerror={() => (imgFailed = true)}
              />
            {:else}
              <SvgIcon name="search" size={10} />
            {/if}
          </span>
        {/if}
        <span class="el-tr-title">{trade.title}</span>
      </button>
    {/if}

    <div class="el-tr-actions">
      {#if visibleActions.has("complete")}
        <button
          type="button"
          class="el-tr-act"
          title={isCompleted ? t("trade.uncomplete") : t("trade.complete")}
          aria-label={isCompleted ? t("trade.uncomplete") : t("trade.complete")}
          onclick={(e) => {
            e.stopPropagation();
            void updateTrade(trade.id, { completedAt: isCompleted ? null : Date.now() });
          }}
        >
          <SvgIcon name="check" size={12} />
        </button>
      {/if}
      {#if visibleActions.has("replace") && !isArchived}
        <button
          type="button"
          class="el-tr-act"
          title={t("trade.replace")}
          aria-label={t("trade.replace")}
          onclick={(e) => {
            e.stopPropagation();
            replaceWithCurrent();
          }}
        >
          <SvgIcon name="refresh-cw" size={11} />
        </button>
      {/if}
      {#if visibleActions.has("rename")}
        <button
          type="button"
          class="el-tr-act"
          title={t("trade.rename")}
          aria-label={t("trade.rename")}
          onclick={(e) => {
            e.stopPropagation();
            startRename();
          }}
        >
          <SvgIcon name="pencil" size={11} />
        </button>
      {/if}
      {#if visibleActions.has("copyUrl")}
        <button
          type="button"
          class="el-tr-act"
          title={t("trade.copyUrl")}
          aria-label={t("trade.copyUrl")}
          onclick={(e) => {
            e.stopPropagation();
            void copyShareUrl();
          }}
        >
          <SvgIcon name="link" size={11} />
        </button>
      {/if}
      {#if visibleActions.has("delete")}
        <button
          type="button"
          class="el-tr-act el-tr-act--danger"
          title={t("trade.delete")}
          aria-label={t("trade.delete")}
          onclick={(e) => {
            e.stopPropagation();
            queueDelete();
          }}
        >
          <SvgIcon name="trash-2" size={11} />
        </button>
      {/if}
      <PortalMenu items={menuItems} triggerSize={12} triggerLabel="Trade actions" />
    </div>
  </div>
{/if}

<style>
  .el-trade-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 33px;
    margin: 0 10px;
    padding: 4px 0 4px 13px;
    border-left: 2px solid transparent;
    border-radius: 0 3px 3px 0;
    border-bottom: 1px solid rgba(237, 231, 219, 0.045);
    transition: background 0.12s ease, border-color 0.12s ease;
  }
  .el-trade-row:last-child {
    border-bottom: none;
  }
  .el-trade-row:hover {
    background: var(--el-bg-hover);
    border-left-color: rgba(212, 180, 124, 0.55);
  }
  .el-trade-row:hover .el-tr-title {
    color: #f6efe2;
  }
  .el-trade-row.is-done {
    border-left-color: var(--el-done-border);
    background: var(--el-done-bg);
  }
  .el-trade-row.is-done .el-tr-title {
    color: var(--el-done-text);
  }
  .el-trade-row.is-current {
    border-left-color: var(--el-active-border);
    background: var(--el-active-bg);
  }
  .el-trade-row.is-current .el-tr-title {
    color: var(--el-active-text);
  }
  .el-trade-row.drop-before::before,
  .el-trade-row.drop-after::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    height: 2px;
    background: linear-gradient(90deg, #f3d28a, #e6be74);
    box-shadow: 0 0 6px rgba(230, 190, 116, 0.65);
    pointer-events: none;
    z-index: 3;
  }
  .el-trade-row.drop-before::before {
    top: -1px;
  }
  .el-trade-row.drop-after::after {
    bottom: -1px;
  }
  .el-tr-drag {
    position: absolute;
    left: 1px;
    top: 50%;
    transform: translateY(-50%);
    width: 11px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--el-text-dim);
    opacity: 0;
    cursor: grab;
    flex-shrink: 0;
    transition: opacity 0.12s ease;
  }
  .el-trade-row:hover .el-tr-drag {
    opacity: 0.72;
  }
  .el-tr-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 0;
    border: none;
    background: transparent;
    color: #ddd5c6;
    text-align: left;
    cursor: pointer;
  }
  .el-tr-icon {
    width: 20px;
    height: 20px;
    padding: 1px;
    border-radius: 3px;
    background: #0a0b0f;
    border: 1px solid rgba(237, 231, 219, 0.11);
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.55);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    overflow: hidden;
    color: var(--el-text-dim);
  }
  .el-tr-icon.is-unique {
    border-color: rgba(198, 122, 54, 0.72);
    background: rgba(58, 34, 14, 0.35);
    box-shadow: 0 0 6px rgba(198, 122, 54, 0.3);
  }
  .el-tr-icon img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  .el-tr-title {
    font-family: var(--el-font-display);
    font-variant-caps: normal;
    font-weight: 400;
    font-size: calc(12.5px * var(--el-text-scale, 1));
    letter-spacing: 0.03em;
    line-height: 1.25;
    color: #ddd5c6;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .el-tr-rename {
    flex: 1;
    min-width: 0;
    height: 24px;
    padding: 0 6px;
    border-radius: 3px;
    border: 1px solid var(--el-gold-warm);
    background: var(--el-bg-input);
    color: var(--el-text-primary);
    font-size: calc(12.5px * var(--el-text-scale, 1));
  }
  .el-tr-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }
  .el-tr-act {
    width: 22px;
    height: 22px;
    padding: 0;
    border: none;
    border-radius: 3px;
    background: transparent;
    color: var(--el-text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    opacity: 0.36;
    transition: opacity 0.12s ease, color 0.12s ease, background 0.12s ease;
  }
  .el-trade-row:hover .el-tr-act {
    opacity: 0.68;
  }
  .el-tr-act:hover {
    opacity: 1 !important;
    color: var(--el-gold-glow);
    background: rgba(200, 176, 138, 0.12);
  }
  .el-tr-act--danger:hover {
    color: #f4a4a4;
    background: rgba(150, 38, 38, 0.28);
  }
  .el-trade-row--undo {
    background: var(--el-delete-bg);
    border-left: 2px solid var(--el-delete-accent);
    padding: 5px 8px;
    justify-content: space-between;
    overflow: hidden;
  }
  .el-tr-undo-info {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .el-tr-undo-title {
    font-size: calc(11.5px * var(--el-text-scale, 1));
    color: var(--el-text-secondary);
    text-decoration: line-through;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .el-tr-undo-time {
    font-size: calc(10.5px * var(--el-text-scale, 1));
    color: var(--el-delete-text);
    white-space: nowrap;
  }
  .el-tr-undo-btn {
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
  }
  .el-tr-undo-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .el-tr-progress {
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
