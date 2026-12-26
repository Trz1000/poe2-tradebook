<script lang="ts">
  import { getContext, untrack } from "svelte";
  import { fromAction } from "svelte/attachments";
  import type { BookmarkTrade } from "@/lib/services/types";
  import { BOOKMARKS_CTX_KEY, focusAndSelect, type BookmarksContext } from "./bookmark-context";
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
  import { makeLiveSearchKey } from "@/lib/services/live-search";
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

  const isRenaming = $derived(ctx.getEditingTradeId() === trade.id);
  let draftTitle = $state(untrack(() => trade.title));
  let dropPos = $state<"before" | "after" | null>(null);
  let imgFailed = $state(false);
  let slugIconMatch = $state<MatchedItemIcon | null>(null);

  const settings = $derived(ctx.getSettings());
  const isCurrent = $derived(isSameTradeSlug(ctx.getActiveLocation(), trade.location));
  const isCompleted = $derived(trade.completedAt !== null);
  const isArchived = $derived(trade.archivedAt !== null);
  const liveKey = $derived(makeLiveSearchKey(trade.location));
  const liveInfo = $derived(liveKey ? (ctx.getLiveByKey().get(liveKey) ?? null) : null);
  const isLiveConnected = $derived(liveInfo?.status === "connected");
  const isLiveDisconnected = $derived(liveInfo?.status === "disconnected");
  const rowTooltip = $derived.by(() => {
    if (!liveInfo) return trade.title;
    if (isLiveConnected) {
      if (liveInfo.tabCount > 1) {
        return `${trade.title}\n${t("trade.liveSwitchMany", { count: liveInfo.tabCount })}`;
      }
      return `${trade.title}\n${liveInfo.inCurrentTab ? t("trade.liveHere") : t("trade.liveSwitch")}`;
    }
    return `${trade.title}\n${liveInfo.inCurrentTab && liveInfo.otherTabIds.length === 0 ? t("trade.liveLostHere") : t("trade.liveLostSwitch")}`;
  });
  const pending = $derived.by(() => {
    const id = makePendingDeleteId("bookmark-trade", trade.folderId, trade.id);
    return ctx.getPendingDeletes().find((e) => e.id === id);
  });

  $effect(() => {
    if (isRenaming) {
      draftTitle = untrack(() => trade.title);
    }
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
  const hasQuickActions = $derived(
    visibleActions.has("complete") ||
      (visibleActions.has("replace") && !isArchived) ||
      visibleActions.has("rename") ||
      visibleActions.has("copyUrl") ||
      visibleActions.has("delete")
  );

  function startRename() {
    draftTitle = trade.title;
    ctx.setEditingTradeId(trade.id);
  }

  function commitRename() {
    if (!isRenaming) return;
    const clean = draftTitle.trim();
    ctx.setEditingTradeId(null);
    if (clean && clean !== trade.title) {
      void updateTrade(trade.id, { title: clean });
    }
  }

  function cancelRename() {
    draftTitle = trade.title;
    ctx.setEditingTradeId(null);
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
    if (isRenaming) {
      ctx.setEditingTradeId(null);
    }
    void schedulePendingDelete({
      kind: "bookmark-trade",
      scopeId: trade.folderId,
      itemId: trade.id,
      title: trade.title
    });
  }

  const menuItems = $derived.by<PortalMenuItem[]>(() => {
    const items: PortalMenuItem[] = [];
    if (liveInfo && liveInfo.otherTabIds.length > 0) {
      items.push({
        id: "switch-live",
        label: t("trade.switchToLiveTab"),
        icon: "external-link",
        action: () => ctx.navigateTrade(trade, false)
      });
    }
    items.push(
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
    );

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
    if (isRenaming || pending) {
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
    const remainingMs = Math.min(pending.durationMs, Math.max(0, pending.expiresAt - nowMs));
    return {
      remainingSec: Math.ceil(remainingMs / 1000)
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
    class="el-trade-row {isCurrent ? 'is-current' : ''} {isCompleted ? 'is-done' : ''} {isLiveConnected ? 'is-live' : ''} {isLiveDisconnected ? 'is-live-disconnected' : ''} {dropPos ? `drop-${dropPos}` : ''}"
    draggable={!isRenaming}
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

    {#if isRenaming}
      <input
        type="text"
        class="el-tr-rename"
        placeholder={t("trade.titlePlaceholder")}
        bind:value={draftTitle}
        aria-label={t("trade.rename")}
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
            cancelRename();
          }
        }}
      />
    {:else}
      <button
        type="button"
        class="el-tr-main"
        title={rowTooltip}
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
        {#if liveInfo}
          <span
            class="el-tr-live-pill {isLiveConnected ? 'is-connected' : 'is-disconnected'}"
            aria-hidden="true"
          >
            {#if isLiveConnected}
              <span class="el-tr-live-dot"></span>
              <span>
                {liveInfo.tabCount > 1
                  ? `${t("trade.liveBadge")} ×${liveInfo.tabCount}`
                  : t("trade.liveBadge")}
              </span>
            {:else}
              <SvgIcon name="triangle-alert" size={9} strokeWidth={2.2} />
              <span>
                {liveInfo.tabCount > 1
                  ? `${t("trade.liveLostBadge")} ×${liveInfo.tabCount}`
                  : t("trade.liveLostBadge")}
              </span>
            {/if}
          </span>
        {/if}
      </button>
    {/if}

    <div class="el-tr-actions">
      {#if visibleActions.has("complete")}
        <button
          type="button"
          class="el-tr-act el-tr-act--complete {isCompleted ? 'is-active' : ''}"
          title={isCompleted ? t("trade.uncomplete") : t("trade.complete")}
          aria-label={isCompleted ? t("trade.uncomplete") : t("trade.complete")}
          aria-pressed={isCompleted}
          onclick={(e) => {
            e.stopPropagation();
            void updateTrade(trade.id, { completedAt: isCompleted ? null : Date.now() });
          }}
        >
          <SvgIcon name="check" size={12} strokeWidth={2.2} />
        </button>
      {/if}
      {#if visibleActions.has("replace") && !isArchived}
        <button
          type="button"
          class="el-tr-act el-tr-act--replace"
          title={t("trade.replace")}
          aria-label={t("trade.replace")}
          onclick={(e) => {
            e.stopPropagation();
            replaceWithCurrent();
          }}
        >
          <SvgIcon name="refresh-cw" size={12} strokeWidth={1.9} />
        </button>
      {/if}
      {#if visibleActions.has("rename")}
        <button
          type="button"
          class="el-tr-act el-tr-act--rename"
          title={t("trade.rename")}
          aria-label={t("trade.rename")}
          onclick={(e) => {
            e.stopPropagation();
            startRename();
          }}
        >
          <SvgIcon name="pencil" size={12} strokeWidth={1.9} />
        </button>
      {/if}
      {#if visibleActions.has("copyUrl")}
        <button
          type="button"
          class="el-tr-act el-tr-act--copy"
          title={t("trade.copyUrl")}
          aria-label={t("trade.copyUrl")}
          onclick={(e) => {
            e.stopPropagation();
            void copyShareUrl();
          }}
        >
          <SvgIcon name="link" size={12} strokeWidth={1.9} />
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
          <SvgIcon name="trash-2" size={12} strokeWidth={1.9} />
        </button>
      {/if}
      {#if hasQuickActions}
        <span class="el-tr-act-sep" aria-hidden="true"></span>
      {/if}
      <PortalMenu
        items={menuItems}
        triggerSize={13}
        triggerLabel="Trade actions"
        className="el-tr-more"
      />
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
    margin: 0 6px 0 10px;
    padding: 4px 4px 4px 13px;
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
  .el-trade-row.is-live {
    border-left-color: var(--el-live-border);
    background: var(--el-live-bg);
  }
  .el-trade-row.is-live .el-tr-title {
    color: var(--el-live-text);
  }
  .el-trade-row.is-live:hover {
    border-left-color: #5eead4;
    background: linear-gradient(90deg, rgba(45, 212, 191, 0.24) 0%, rgba(45, 212, 191, 0.08) 100%);
  }
  .el-trade-row.is-live-disconnected {
    border-left-color: var(--el-live-warn-border);
    background: var(--el-live-warn-bg);
  }
  .el-trade-row.is-live-disconnected .el-tr-title {
    color: var(--el-live-warn-text);
  }
  .el-trade-row.is-live-disconnected:hover {
    border-left-color: #fb923c;
    background: linear-gradient(90deg, rgba(240, 116, 62, 0.26) 0%, rgba(240, 116, 62, 0.08) 100%);
  }
  .el-trade-row.is-current.is-live {
    border-left-color: var(--el-active-border);
    box-shadow: inset 2px 0 0 var(--el-live-border);
  }
  .el-trade-row.is-current.is-live-disconnected {
    border-left-color: var(--el-active-border);
    box-shadow: inset 2px 0 0 var(--el-live-warn-border);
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
    min-width: 0;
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
  .el-tr-live-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 16px;
    padding: 0 5px;
    border-radius: var(--el-radius-pill);
    font-family: var(--el-font-body);
    font-size: calc(9px * var(--el-text-scale, 1));
    font-weight: 700;
    letter-spacing: 0.05em;
    line-height: 1;
    flex-shrink: 0;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .el-tr-live-pill.is-connected {
    color: #6ef7c8;
    background: var(--el-live-pill-bg);
    border: 1px solid var(--el-live-pill-border);
    box-shadow: 0 0 8px rgba(45, 212, 191, 0.22);
  }
  .el-tr-live-pill.is-disconnected {
    color: #ffb494;
    background: var(--el-live-warn-pill-bg);
    border: 1px solid var(--el-live-warn-pill-border);
    box-shadow: 0 0 8px rgba(240, 116, 62, 0.22);
  }
  .el-tr-live-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #2ee88a;
    flex-shrink: 0;
    animation: el-live-pulse 1.8s ease-in-out infinite;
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
  .el-tr-act-sep {
    width: 1px;
    height: 14px;
    margin: 0 1px;
    background: rgba(237, 231, 219, 0.12);
    flex-shrink: 0;
  }
  .el-tr-act {
    width: 22px;
    height: 22px;
    padding: 0;
    border: 1px solid rgba(237, 231, 219, 0.14);
    border-radius: 4px;
    background: rgba(237, 231, 219, 0.04);
    box-shadow: inset 0 1px 0 rgba(255, 244, 220, 0.04);
    color: rgba(237, 231, 219, 0.72);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      color 0.12s ease,
      background 0.12s ease,
      border-color 0.12s ease,
      box-shadow 0.12s ease;
  }
  .el-tr-act:focus-visible {
    outline: none;
    box-shadow: var(--el-focus-ring);
  }

  /* Complete: muted gem emerald */
  .el-tr-act--complete {
    color: #68b878;
    background: rgba(46, 122, 62, 0.16);
    border-color: rgba(96, 178, 112, 0.32);
  }
  .el-trade-row:hover .el-tr-act--complete {
    color: #82d492;
    background: rgba(46, 122, 62, 0.24);
    border-color: rgba(112, 200, 128, 0.48);
  }
  .el-tr-act--complete:hover {
    color: #c2f5cb;
    background: rgba(46, 122, 62, 0.42);
    border-color: rgba(128, 218, 146, 0.74);
    box-shadow: 0 0 8px rgba(78, 168, 96, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.1);
  }
  .el-tr-act--complete.is-active {
    color: #c6f7cf;
    background: rgba(46, 122, 62, 0.44);
    border-color: rgba(102, 196, 120, 0.72);
    box-shadow: 0 0 7px rgba(78, 168, 96, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.12);
  }
  .el-tr-act--complete.is-active:hover {
    color: #e2ffe7;
    background: rgba(54, 138, 72, 0.54);
    border-color: rgba(138, 226, 154, 0.84);
  }

  /* Replace with current search: arcane sapphire steel-blue */
  .el-tr-act--replace {
    color: #689fd0;
    background: rgba(34, 72, 114, 0.17);
    border-color: rgba(99, 159, 212, 0.3);
  }
  .el-trade-row:hover .el-tr-act--replace {
    color: #84bcec;
    background: rgba(40, 84, 132, 0.26);
    border-color: rgba(120, 178, 232, 0.46);
  }
  .el-tr-act--replace:hover {
    color: #c8e5ff;
    background: rgba(46, 98, 152, 0.44);
    border-color: rgba(146, 202, 252, 0.74);
    box-shadow: 0 0 8px rgba(99, 159, 212, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.1);
  }

  /* Rename: forged warm gold */
  .el-tr-act--rename {
    color: #c8a464;
    background: rgba(166, 132, 72, 0.14);
    border-color: rgba(196, 161, 98, 0.3);
  }
  .el-trade-row:hover .el-tr-act--rename {
    color: #e2c282;
    background: rgba(180, 146, 84, 0.22);
    border-color: rgba(218, 184, 122, 0.46);
  }
  .el-tr-act--rename:hover {
    color: #fce2aa;
    background: rgba(196, 160, 94, 0.34);
    border-color: rgba(240, 207, 142, 0.74);
    box-shadow: 0 0 8px rgba(230, 190, 116, 0.28), inset 0 1px 0 rgba(255, 244, 220, 0.12);
  }

  /* Copy URL: chaos amethyst */
  .el-tr-act--copy {
    color: #a68ad1;
    background: rgba(96, 70, 140, 0.17);
    border-color: rgba(164, 136, 207, 0.3);
  }
  .el-trade-row:hover .el-tr-act--copy {
    color: #bfa6e8;
    background: rgba(110, 82, 160, 0.25);
    border-color: rgba(184, 158, 228, 0.46);
  }
  .el-tr-act--copy:hover {
    color: #e4d6ff;
    background: rgba(126, 94, 182, 0.42);
    border-color: rgba(206, 184, 246, 0.72);
    box-shadow: 0 0 8px rgba(164, 136, 207, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.1);
  }

  /* Delete: muted blood crimson */
  .el-tr-act--danger {
    color: #d27676;
    background: rgba(130, 34, 34, 0.16);
    border-color: rgba(204, 88, 88, 0.31);
  }
  .el-trade-row:hover .el-tr-act--danger {
    color: #ea9090;
    background: rgba(150, 40, 40, 0.28);
    border-color: rgba(220, 104, 104, 0.48);
  }
  .el-tr-act--danger:hover {
    color: #ffc8c8;
    background: rgba(176, 44, 44, 0.46);
    border-color: rgba(238, 124, 124, 0.76);
    box-shadow: 0 0 8px rgba(201, 81, 81, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.1);
  }

  /* Row overflow menu trigger: crisp neutral socket distinct from colored quick actions */
  .el-tr-actions :global(.el-pm-trigger.el-tr-more) {
    border: 1px solid rgba(237, 231, 219, 0.14);
    border-radius: 4px;
    background: rgba(237, 231, 219, 0.04);
    box-shadow: inset 0 1px 0 rgba(255, 244, 220, 0.04);
    color: rgba(237, 231, 219, 0.72);
    opacity: 1;
  }
  .el-trade-row:hover .el-tr-actions :global(.el-pm-trigger.el-tr-more) {
    border-color: rgba(237, 231, 219, 0.24);
    background: rgba(237, 231, 219, 0.075);
    color: rgba(242, 234, 220, 0.92);
  }
  .el-tr-actions :global(.el-pm-trigger.el-tr-more:hover),
  .el-tr-actions :global(.el-pm-trigger.el-tr-more.is-open) {
    color: var(--el-gold-glow);
    background: rgba(200, 176, 138, 0.16);
    border-color: rgba(212, 180, 124, 0.56);
  }
  .el-tr-actions :global(.el-pm-trigger.el-tr-more:focus-visible) {
    color: var(--el-gold-glow);
    border-color: rgba(212, 180, 124, 0.56);
    box-shadow: var(--el-focus-ring);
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
