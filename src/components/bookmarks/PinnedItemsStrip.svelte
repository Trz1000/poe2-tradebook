<script lang="ts">
  import { onMount } from "svelte";
  import { fromAction } from "svelte/attachments";
  import type { PendingDeleteEntry, PinnedItem } from "@/lib/services/types";
  import { buildTradeUrl, getActiveLeague } from "@/lib/services/trade-location";
  import {
    setPendingPinHighlight
  } from "@/lib/services/pinned-items";
  import { repairPinnedSearchSlug } from "@/lib/features/pinned-item-query";
  import {
    cancelPendingDelete,
    depleteBar,
    makePendingDeleteId,
    schedulePendingDelete
  } from "@/lib/services/pending-deletes";
  import { STORAGE_KEYS, getChromeStorage, hasChromeStorage, safeSendMessage } from "@/lib/services/storage-adapter";
  import {
    loadUniquesCatalog,
    matchItemIconSync,
    resolveExtensionAssetUrl,
    sanitizeIconUrl
  } from "@/lib/services/item-icon-matcher";
  import { t } from "@/lib/i18n/en";
  import SvgIcon from "../common/SvgIcon.svelte";

  interface Props {
    items: PinnedItem[];
    pendingDeletes: PendingDeleteEntry[];
    visiblePinIds: Set<string>;
    filterActive: boolean;
    nowMs: number;
  }

  let { items, pendingDeletes, visiblePinIds, filterActive, nowMs }: Props = $props();

  let collapsed = $state(false);
  let uniques = $state<Map<string, string> | null>(null);
  let failedImgs = $state<Record<string, boolean>>({});

  onMount(() => {
    void loadUniquesCatalog().then((m) => (uniques = m));
    if (hasChromeStorage()) {
      void getChromeStorage("local")
        .get(STORAGE_KEYS.pinnedCollapsed)
        .then((res) => {
          collapsed = Boolean(res[STORAGE_KEYS.pinnedCollapsed]);
        });
    }
    const onAdded = () => {
      collapsed = false;
      if (hasChromeStorage()) {
        void getChromeStorage("local").set({ [STORAGE_KEYS.pinnedCollapsed]: false });
      }
    };
    window.addEventListener("ptb:pin-added", onAdded);
    return () => window.removeEventListener("ptb:pin-added", onAdded);
  });

  const visibleRows = $derived(
    (filterActive ? items.filter((p) => visiblePinIds.has(p.id)) : items).map((pin) => {
      const pending = getPending(pin.id);
      const displayTitle =
        pin.name && pin.baseType && pin.name !== pin.baseType
          ? `${pin.name} ${pin.baseType}`
          : pin.name || pin.typeLine || pin.baseType;
      const safePriceIcon = sanitizeIconUrl(pin.priceIconUrl);
      const priceIconSrc = safePriceIcon ? resolveExtensionAssetUrl(safePriceIcon) : "";
      return {
        pin,
        pending,
        iconInfo: getDisplayIcon(pin),
        priceIconSrc,
        displayTitle,
        remainingSec: pending
          ? Math.ceil(Math.min(pending.durationMs, Math.max(0, pending.expiresAt - nowMs)) / 1000)
          : 0
      };
    })
  );
  const visibleItems = $derived(visibleRows.map((r) => r.pin));

  function toggleCollapsed() {
    collapsed = !collapsed;
    if (hasChromeStorage()) {
      void getChromeStorage("local").set({ [STORAGE_KEYS.pinnedCollapsed]: collapsed });
    }
  }

  function getPending(pinId: string): PendingDeleteEntry | undefined {
    const id = makePendingDeleteId("pinned-item", "poe2", pinId);
    return pendingDeletes.find((e) => e.id === id);
  }

  async function navigatePin(pin: PinnedItem, newTab: boolean) {
    const league = getActiveLeague() || pin.league || "Standard";
    const slug = await repairPinnedSearchSlug(pin.searchSlug);
    const url = buildTradeUrl(
      { version: "poe2", type: "search", league, slug },
      league
    );
    if (newTab) {
      void safeSendMessage({ type: "tab:open", url, active: false });
      return;
    }
    setPendingPinHighlight(pin.listingId);
    void safeSendMessage({ type: "tab:navigate", url });
  }

  function queueRemove(pin: PinnedItem) {
    void schedulePendingDelete({
      kind: "pinned-item",
      scopeId: "poe2",
      itemId: pin.id,
      title: pin.name || pin.baseType || pin.typeLine || "Pinned item"
    });
  }

  function clearAll() {
    for (const pin of visibleItems) {
      if (!getPending(pin.id)) queueRemove(pin);
    }
  }

  function getDisplayIcon(pin: PinnedItem): { src: string; isUnique: boolean } | null {
    const safeIcon = sanitizeIconUrl(pin.iconUrl);
    if (safeIcon && !failedImgs[pin.id]) {
      const resolved = resolveExtensionAssetUrl(safeIcon);
      if (resolved) return { src: resolved, isUnique: pin.rarity === "unique" };
    }
    const smart = matchItemIconSync(pin.name || pin.baseType || pin.typeLine, uniques);
    if (smart) return { src: smart.src, isUnique: smart.isUnique || pin.rarity === "unique" };
    return null;
  }
</script>

{#if visibleItems.length > 0}
  <section class="el-pinned-strip" aria-label={t("pins.title")}>
    <div class="el-ps-header">
      <button type="button" class="el-ps-toggle" onclick={toggleCollapsed}>
        <SvgIcon name="pin" size={12} strokeWidth={1.9} />
        <span class="el-display el-ps-title">{t("pins.title")}</span>
        <span class="el-ps-count el-tabular">{visibleItems.length}</span>
        <SvgIcon name={collapsed ? "chevron-right" : "chevron-down"} size={12} />
      </button>
      {#if !collapsed}
        <button type="button" class="el-ps-clear" onclick={clearAll}>
          {t("pins.clear")}
        </button>
      {/if}
    </div>

    {#if !collapsed}
      <div class="el-ps-list">
        {#each visibleRows as row (row.pin.id)}
          {#if row.pending}
            <div class="el-ps-row el-ps-row--undo">
              <div class="el-ps-undo-copy">
                <span class="el-ps-undo-title">{row.displayTitle}</span>
                <span class="el-ps-undo-time el-tabular">
                  {row.pending.status === "committing"
                    ? t("pins.committing")
                    : t("pins.removingIn", { seconds: row.remainingSec })}
                </span>
              </div>
              <button
                type="button"
                class="el-ps-undo-btn"
                disabled={row.pending.status === "committing"}
                onclick={() => void cancelPendingDelete(row.pending!.id)}
              >
                <SvgIcon name="undo-2" size={12} />
                {t("trade.undo")}
              </button>
              <div
                class="el-ps-progress"
                {@attach fromAction(depleteBar, () => ({
                  startedAt: row.pending!.startedAt,
                  durationMs: row.pending!.durationMs
                }))}
              ></div>
            </div>
          {:else}
            <div class="el-ps-row">
              <button
                type="button"
                class="el-ps-main"
                onpointerdown={(e) => {
                  if (e.button === 1) e.preventDefault();
                }}
                onclick={(e) => void navigatePin(row.pin, e.ctrlKey || e.metaKey)}
                onauxclick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    void navigatePin(row.pin, true);
                  }
                }}
                title={row.displayTitle}
              >
                <span class="el-ps-icon {row.iconInfo?.isUnique ? 'is-unique' : ''}">
                  {#if row.iconInfo}
                    <img
                      src={row.iconInfo.src}
                      alt=""
                      loading="lazy"
                      onerror={() => {
                        failedImgs = { ...failedImgs, [row.pin.id]: true };
                      }}
                    />
                  {:else}
                    <SvgIcon name="pin" size={11} />
                  {/if}
                </span>
                <span class="el-ps-name">{row.displayTitle}</span>
              </button>
              <span class="el-ps-meta el-tabular">
                {#if row.priceIconSrc}
                  <img class="el-ps-curr" src={row.priceIconSrc} alt="" loading="lazy" />
                {/if}
                {#if row.pin.priceLabel}
                  <span class="el-ps-price">{row.pin.priceLabel}</span>
                {/if}
                {#if row.pin.seller}
                  <span class="el-ps-seller" title={row.pin.seller}>{row.pin.seller}</span>
                {/if}
              </span>
              <button
                type="button"
                class="el-ps-done"
                title={t("pins.markDone")}
                aria-label={t("pins.markDone")}
                onclick={(e) => {
                  e.stopPropagation();
                  queueRemove(row.pin);
                }}
              >
                <SvgIcon name="check" size={12} strokeWidth={2.2} />
              </button>
            </div>
          {/if}
        {/each}
      </div>
    {/if}
  </section>
{/if}

<style>
  .el-pinned-strip {
    margin: 8px 8px 4px;
    border-radius: var(--el-radius-md);
    border: 1px solid var(--el-border-gold);
    border-left: 2px solid var(--el-gold-accent);
    background: var(--el-bg-pinned);
    overflow: hidden;
  }
  .el-ps-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 8px;
    background: var(--el-bg-pinned-header);
    border-bottom: 1px solid rgba(180, 154, 112, 0.14);
  }
  .el-ps-toggle {
    flex: 1;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 0;
    border: none;
    background: transparent;
    color: var(--el-gold-folder);
    cursor: pointer;
    text-align: left;
  }
  .el-ps-title {
    font-size: calc(11.5px * var(--el-text-scale, 1));
    letter-spacing: 0.05em;
  }
  .el-ps-count {
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(10px * var(--el-text-scale, 1));
    padding: 0 5px;
    border-radius: var(--el-radius-pill);
    background: rgba(180, 154, 112, 0.16);
    color: var(--el-gold-bright);
  }
  .el-ps-clear {
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    border: none;
    background: transparent;
    color: var(--el-text-muted);
    font-size: calc(10.5px * var(--el-text-scale, 1));
    cursor: pointer;
    padding: 2px 5px;
    border-radius: 3px;
  }
  .el-ps-clear:hover {
    color: var(--el-gold-glow);
    background: var(--el-bg-hover);
  }
  .el-ps-list {
    display: flex;
    flex-direction: column;
  }
  .el-ps-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 6px 4px 7px;
    border-bottom: 1px solid rgba(237, 231, 219, 0.045);
    min-height: 28px;
  }
  .el-ps-row:last-child {
    border-bottom: none;
  }
  .el-ps-row:hover {
    background: var(--el-bg-hover);
  }
  .el-ps-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--el-text-primary);
    cursor: pointer;
    text-align: left;
  }
  .el-ps-icon {
    width: 18px;
    height: 18px;
    border-radius: 3px;
    background: #121318;
    border: 1px solid var(--el-border-subtle);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: var(--el-gold-muted);
  }
  .el-ps-icon.is-unique {
    border-color: var(--el-unique-glow);
    box-shadow: 0 0 6px rgba(198, 122, 54, 0.3);
  }
  .el-ps-icon img {
    width: 16px;
    height: 16px;
    object-fit: contain;
  }
  .el-ps-name {
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(12px * var(--el-text-scale, 1));
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .el-ps-meta {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
    max-width: 130px;
    font-size: calc(10.5px * var(--el-text-scale, 1));
    color: var(--el-gold-bright);
  }
  .el-ps-curr {
    width: 13px;
    height: 13px;
    object-fit: contain;
  }
  .el-ps-seller {
    color: var(--el-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 64px;
  }
  .el-ps-done {
    width: 22px;
    height: 22px;
    padding: 0;
    border: 1px solid rgba(94, 196, 146, 0.3);
    border-radius: 4px;
    background: rgba(46, 108, 78, 0.16);
    box-shadow: inset 0 1px 0 rgba(255, 244, 220, 0.04);
    color: #6bc494;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: color 0.12s ease, background 0.12s ease, border-color 0.12s ease, box-shadow 0.12s ease;
  }
  .el-ps-row:hover .el-ps-done {
    color: #8adbb0;
    border-color: rgba(112, 212, 162, 0.48);
    background: rgba(46, 108, 78, 0.26);
  }
  .el-ps-done:hover {
    color: #c8f7df;
    border-color: rgba(132, 228, 178, 0.74);
    background: rgba(46, 118, 84, 0.44);
    box-shadow: 0 0 8px rgba(94, 196, 146, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.1);
  }
  .el-ps-done:focus-visible {
    outline: none;
    box-shadow: var(--el-focus-ring);
  }
  .el-ps-row--undo {
    background: var(--el-pin-undo-bg);
    border-left: 2px solid var(--el-pin-undo-accent);
    justify-content: space-between;
    overflow: hidden;
  }
  .el-ps-undo-copy {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .el-ps-undo-title {
    font-size: calc(11.5px * var(--el-text-scale, 1));
    color: var(--el-text-secondary);
    text-decoration: line-through;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .el-ps-undo-time {
    font-size: calc(10.5px * var(--el-text-scale, 1));
    color: var(--el-pin-undo-text);
    white-space: nowrap;
  }
  .el-ps-undo-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 3px;
    border: 1px solid rgba(94, 196, 146, 0.45);
    background: rgba(46, 108, 78, 0.3);
    color: #d6f5e5;
    font-size: calc(10.5px * var(--el-text-scale, 1));
    cursor: pointer;
    flex-shrink: 0;
  }
  .el-ps-undo-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .el-ps-progress {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: var(--el-pin-undo-accent);
    transform-origin: left center;
    animation-name: el-deplete;
    animation-timing-function: linear;
    animation-fill-mode: forwards;
  }
</style>
