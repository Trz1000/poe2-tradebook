<script lang="ts">
  import { onDestroy } from "svelte";
  import {
    DEFAULT_SETTINGS,
    type AppSettings,
    type BookmarkFolder,
    type BookmarkTrade,
    type PinnedItem,
    type SidebarSide,
    type TextSize,
    type TradeQuickAction
  } from "@/lib/services/types";
  import { resetSettings, updateSettings } from "@/lib/services/settings";
  import { bulkUpsertImported, forceSyncNow } from "@/lib/services/bookmarks";
  import { bulkImportPinnedItems } from "@/lib/services/pinned-items";
  import { parseImportPayload } from "@/lib/services/backup-service";
  import { pushFlash } from "@/lib/services/flash";
  import { t } from "@/lib/i18n/en";
  import Button from "../common/Button.svelte";
  import ConfirmDialog from "../common/ConfirmDialog.svelte";
  import SvgIcon, { type IconName } from "../common/SvgIcon.svelte";
  import ToggleRow from "../common/ToggleRow.svelte";

  interface Props {
    settings: AppSettings;
    folders: BookmarkFolder[];
    trades: BookmarkTrade[];
    pins: PinnedItem[];
    lastSyncAt: number | null;
    onexport: () => void;
    onpreviewwidth?: (width: number | null) => void;
  }

  let { settings, folders, trades, pins, lastSyncAt, onexport, onpreviewwidth }: Props = $props();

  let draftWidth = $state<number | null>(null);
  let syncing = $state(false);
  let resetConfirmOpen = $state(false);
  let fileInput = $state<HTMLInputElement | null>(null);

  const ALL_ACTIONS: Array<{ id: TradeQuickAction; label: string; title: string; icon: IconName }> = [
    { id: "complete", label: "Complete", title: t("trade.complete"), icon: "check" },
    { id: "replace", label: "Replace", title: t("trade.replace"), icon: "refresh-cw" },
    { id: "rename", label: "Rename", title: t("trade.rename"), icon: "pencil" },
    { id: "copyUrl", label: "Copy URL", title: t("trade.copyUrl"), icon: "link" },
    { id: "delete", label: "Delete", title: t("trade.delete"), icon: "trash-2" }
  ];

  const TEXT_SIZES: TextSize[] = ["small", "medium", "large", "extraLarge"];

  const displayedWidth = $derived(draftWidth ?? settings.sidebarWidth);
  const widthPercent = $derived(
    Math.max(0, Math.min(100, Math.round(((displayedWidth - 320) / (580 - 320)) * 100)))
  );
  const actionItems = $derived(
    ALL_ACTIONS.map((act) => ({
      ...act,
      active: settings.visibleTradeActions.includes(act.id)
    }))
  );
  const activeFolderCount = $derived(folders.filter((f) => f.archivedAt === null).length);
  const activeTradeCount = $derived(trades.filter((tr) => tr.archivedAt === null).length);
  const vaultSummaryText = $derived(
    `${activeFolderCount} ${activeFolderCount === 1 ? "folder" : "folders"} · ${activeTradeCount} ${activeTradeCount === 1 ? "search" : "searches"} · ${pins.length} ${pins.length === 1 ? "pin" : "pins"}`
  );

  const formattedLastSync = $derived.by(() => {
    if (!lastSyncAt) return t("settings.lastSyncNever");
    try {
      return new Date(lastSyncAt).toLocaleString();
    } catch {
      return t("settings.lastSyncNever");
    }
  });

  onDestroy(() => {
    onpreviewwidth?.(null);
  });

  function toggleAction(id: TradeQuickAction) {
    const has = settings.visibleTradeActions.includes(id);
    const next = has
      ? settings.visibleTradeActions.filter((a) => a !== id)
      : [...settings.visibleTradeActions, id];
    void updateSettings({ visibleTradeActions: next });
  }

  function handleWidthInput(e: Event) {
    const val = Number((e.currentTarget as HTMLInputElement).value);
    draftWidth = val;
    onpreviewwidth?.(val);
  }

  function handleWidthCommit(e: Event) {
    const val = Number((e.currentTarget as HTMLInputElement).value);
    draftWidth = null;
    onpreviewwidth?.(null);
    if (val !== settings.sidebarWidth) {
      void updateSettings({ sidebarWidth: val });
    }
  }

  function handleWidthReset() {
    draftWidth = null;
    onpreviewwidth?.(null);
    void updateSettings({ sidebarWidth: DEFAULT_SETTINGS.sidebarWidth });
  }

  async function handleSyncNow() {
    syncing = true;
    try {
      const ts = await forceSyncNow();
      pushFlash(t("settings.syncComplete"), ts !== null ? "success" : "info");
    } catch {
      pushFlash(t("settings.syncFailed"), "alert");
    } finally {
      syncing = false;
    }
  }

  async function handleFileChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseImportPayload(text, folders, trades);
      await bulkUpsertImported(parsed.folders, parsed.trades);
      const addedPins =
        parsed.pinnedItems.length > 0 ? await bulkImportPinnedItems(parsed.pinnedItems) : 0;
      if (Object.keys(parsed.settingsPatch).length > 0) {
        await updateSettings(parsed.settingsPatch);
      }
      pushFlash(
        t("settings.importDone", {
          folders: parsed.folderCount,
          trades: parsed.tradeCount,
          pins: addedPins
        }),
        "success"
      );
    } catch {
      pushFlash(t("settings.importError"), "alert");
    }
  }

  async function handleResetConfirm() {
    resetConfirmOpen = false;
    draftWidth = null;
    onpreviewwidth?.(null);
    await resetSettings();
    pushFlash(t("settings.resetDone"), "info");
  }
</script>

<div class="el-settings">
  <!-- 1) Trade Page -->
  <section class="el-scard">
    <header class="el-scard-head">
      <span class="el-scard-icon">
        <SvgIcon name="sliders-horizontal" size={11} strokeWidth={1.9} />
      </span>
      <h3 class="el-scard-title">{t("settings.group.trade")}</h3>
    </header>
    <div class="el-scard-body">
      <ToggleRow
        label={t("settings.autoFuzzy")}
        description={t("settings.autoFuzzyDesc")}
        checked={settings.autoFuzzySearch}
        onchange={(v) => void updateSettings({ autoFuzzySearch: v })}
      />
      <ToggleRow
        label={t("settings.showResultActions")}
        description={t("settings.showResultActionsDesc")}
        checked={settings.showResultActions}
        onchange={(v) => void updateSettings({ showResultActions: v })}
      />
      <ToggleRow
        label={t("settings.showPoe2CopyButton")}
        description={t("settings.showPoe2CopyButtonDesc")}
        checked={settings.showPoe2CopyButton}
        onchange={(v) => void updateSettings({ showPoe2CopyButton: v })}
      />
      <ToggleRow
        label={t("settings.showPoedbButton")}
        description={t("settings.showPoedbButtonDesc")}
        checked={settings.showPoedbButton}
        onchange={(v) => void updateSettings({ showPoedbButton: v })}
      />
      <ToggleRow
        label={t("settings.showEquivalentPricing")}
        description={t("settings.showEquivalentPricingDesc")}
        checked={settings.showEquivalentPricing}
        onchange={(v) => void updateSettings({ showEquivalentPricing: v })}
      />
      <ToggleRow
        label={t("settings.showMagebloodLegacyDescriptions")}
        description={t("settings.showMagebloodLegacyDescriptionsDesc")}
        checked={settings.showMagebloodLegacyDescriptions}
        onchange={(v) => void updateSettings({ showMagebloodLegacyDescriptions: v })}
      />
    </div>
  </section>

  <!-- 2) Sidebar & Bookmarks -->
  <section class="el-scard">
    <header class="el-scard-head">
      <span class="el-scard-icon">
        <SvgIcon name="bookmark" size={11} strokeWidth={1.9} />
      </span>
      <h3 class="el-scard-title">{t("settings.group.sidebar")}</h3>
    </header>
    <div class="el-scard-body">
      <div class="el-inline-row">
        <span class="el-row-label">{t("settings.sidebarSide")}</span>
        <div class="el-seg el-seg--side">
          {#each (["left", "right"] as SidebarSide[]) as side}
            <button
              type="button"
              class="el-seg-btn {settings.sidebarSide === side ? 'is-active' : ''}"
              aria-pressed={settings.sidebarSide === side}
              onclick={() => void updateSettings({ sidebarSide: side })}
            >
              {side === "left" ? t("settings.sidebarSideLeft") : t("settings.sidebarSideRight")}
            </button>
          {/each}
        </div>
      </div>

      <div class="el-inline-row">
        <span class="el-row-label">{t("settings.textSize")}</span>
        <div class="el-seg el-seg--size">
          {#each TEXT_SIZES as size}
            <button
              type="button"
              class="el-seg-btn el-seg-btn--compact {settings.textSize === size ? 'is-active' : ''}"
              title={t(`settings.textSize.${size}`)}
              aria-label={t(`settings.textSize.${size}`)}
              aria-pressed={settings.textSize === size}
              onclick={() => void updateSettings({ textSize: size })}
            >
              {t(`settings.textSize.short.${size}`)}
            </button>
          {/each}
        </div>
      </div>

      <div class="el-width-row">
        <div class="el-width-head">
          <label class="el-row-label" for="el-sidebar-width">{t("settings.sidebarWidth")}</label>
          <div class="el-width-meta">
            {#if displayedWidth !== DEFAULT_SETTINGS.sidebarWidth}
              <button
                type="button"
                class="el-width-reset"
                onclick={handleWidthReset}
              >
                {t("settings.resetWidth")}
              </button>
            {/if}
            <span class="el-tabular el-width-pill">{displayedWidth}px</span>
          </div>
        </div>
        <input
          id="el-sidebar-width"
          class="el-range"
          type="range"
          min="320"
          max="580"
          step="10"
          style="--el-range-pct: {widthPercent}%;"
          value={displayedWidth}
          oninput={handleWidthInput}
          onchange={handleWidthCommit}
        />
      </div>

      <ToggleRow
        label={t("settings.showPinnedItems")}
        description={t("settings.showPinnedItemsDesc")}
        checked={settings.showPinnedItems}
        onchange={(v) => void updateSettings({ showPinnedItems: v })}
      />
      <ToggleRow
        label={t("settings.showBookmarkItemIcons")}
        description={t("settings.showBookmarkItemIconsDesc")}
        checked={settings.showBookmarkItemIcons}
        onchange={(v) => void updateSettings({ showBookmarkItemIcons: v })}
      />

      <div class="el-chips-row">
        <span class="el-chips-label" title={t("settings.visibleTradeActionsDesc")}>
          {t("settings.rowQuickButtons")}
        </span>
        <div class="el-chips">
          {#each actionItems as act (act.id)}
            <button
              type="button"
              class="el-chip {act.active ? 'is-active' : ''}"
              title={act.title}
              aria-label={act.title}
              aria-pressed={act.active}
              onclick={() => toggleAction(act.id)}
            >
              <span class="el-chip-icon">
                <SvgIcon name={act.icon} size={10} strokeWidth={1.9} />
              </span>
              <span>{act.label}</span>
            </button>
          {/each}
        </div>
      </div>
    </div>
  </section>

  <!-- 3) Sync & Backup -->
  <section class="el-scard">
    <header class="el-scard-head">
      <span class="el-scard-icon">
        <SvgIcon name="hard-drive-download" size={11} strokeWidth={1.9} />
      </span>
      <h3 class="el-scard-title">{t("settings.group.backup")}</h3>
    </header>
    <div class="el-scard-body el-backup-body">
      <div class="el-vault-bar">
        <span class="el-vault-counts el-tabular">{vaultSummaryText}</span>
        <span class="el-sync-status" title={t("settings.lastSync")}>
          <span class="el-sync-dot {lastSyncAt ? 'is-ok' : ''}" aria-hidden="true"></span>
          <span class="el-sync-time el-tabular">{formattedLastSync}</span>
        </span>
      </div>

      <div class="el-backup-actions">
        <Button
          variant="gold"
          size="sm"
          title={t("settings.syncNowDesc")}
          disabled={syncing}
          onclick={() => void handleSyncNow()}
        >
          <SvgIcon name="refresh-cw" size={11} />
          {t("settings.syncNow")}
        </Button>
        <Button variant="neutral" size="sm" title={t("settings.exportDesc")} onclick={onexport}>
          <SvgIcon name="download" size={11} />
          {t("settings.exportButton")}
        </Button>
        <Button
          variant="neutral"
          size="sm"
          title={t("settings.importDesc")}
          onclick={() => fileInput?.click()}
        >
          <SvgIcon name="upload" size={11} />
          {t("settings.importButton")}
        </Button>
        <input
          bind:this={fileInput}
          class="el-file-input"
          type="file"
          accept="application/json,.json"
          hidden
          tabindex="-1"
          aria-hidden="true"
          onchange={(e) => void handleFileChange(e)}
        />
      </div>
    </div>
  </section>

  <!-- 4) Footer Reset -->
  <div class="el-settings-footer">
    <button
      type="button"
      class="el-reset-btn"
      onclick={() => (resetConfirmOpen = true)}
    >
      <SvgIcon name="rotate-ccw" size={11} strokeWidth={1.85} />
      <span>{t("settings.reset")}</span>
    </button>
  </div>
</div>

<ConfirmDialog
  open={resetConfirmOpen}
  title={t("settings.resetConfirmTitle")}
  body={t("settings.resetConfirmBody")}
  confirmLabel={t("settings.reset")}
  danger={false}
  onconfirm={() => void handleResetConfirm()}
  oncancel={() => (resetConfirmOpen = false)}
/>

<style>
  .el-settings {
    padding: 8px 10px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .el-scard {
    position: relative;
    border-radius: var(--el-radius-md);
    border: 1px solid rgba(180, 154, 112, 0.24);
    background: #0f1014;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.36);
    overflow: hidden;
  }
  .el-scard::before {
    content: "";
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 1px;
    background: var(--el-gold-top-hairline);
    opacity: 0.85;
    pointer-events: none;
    z-index: 2;
  }
  .el-scard-head {
    display: flex;
    align-items: center;
    gap: 7px;
    min-height: 29px;
    padding: 4px 10px;
    background: linear-gradient(180deg, #1d1a14 0%, #121110 100%);
    border-bottom: 1px solid rgba(180, 154, 112, 0.16);
  }
  .el-scard-icon {
    width: 19px;
    height: 19px;
    border-radius: 3px;
    background: #090807;
    border: 1px solid rgba(212, 180, 124, 0.3);
    color: #e6be74;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    box-shadow: inset 0 1px 0 rgba(255, 244, 220, 0.06);
  }
  .el-scard-title {
    margin: 0;
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(11.5px * var(--el-text-scale, 1));
    letter-spacing: 0.04em;
    color: #e6c88a;
    text-shadow: 0 1px 0 #000;
  }
  .el-scard-body {
    padding: 0;
  }

  .el-inline-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 32px;
    padding: 4px 10px;
    border-bottom: 1px solid rgba(237, 231, 219, 0.045);
  }
  .el-row-label {
    margin: 0;
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(11.5px * var(--el-text-scale, 1));
    letter-spacing: 0.025em;
    color: #ddd5c6;
    white-space: nowrap;
  }
  .el-seg {
    display: inline-flex;
    gap: 2px;
    padding: 2px;
    border: 1px solid rgba(237, 231, 219, 0.1);
    border-radius: var(--el-radius-sm);
    background: #090a0d;
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.5);
    flex-shrink: 0;
  }
  .el-seg--side {
    min-width: 108px;
  }
  .el-seg--size {
    min-width: 120px;
  }
  .el-seg-btn {
    flex: 1 1 0;
    height: 21px;
    padding: 0 7px;
    border: 1px solid transparent;
    border-radius: 2px;
    background: transparent;
    color: rgba(237, 231, 219, 0.58);
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(10.5px * var(--el-text-scale, 1));
    letter-spacing: 0.02em;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    white-space: nowrap;
    transition: color 0.12s ease, background 0.12s ease, border-color 0.12s ease;
  }
  .el-seg-btn--compact {
    padding: 0 5px;
    min-width: 26px;
  }
  .el-seg-btn:hover {
    color: #f2eadc;
    background: rgba(200, 176, 138, 0.08);
  }
  .el-seg-btn.is-active {
    background: linear-gradient(180deg, rgba(190, 160, 112, 0.24) 0%, rgba(130, 106, 70, 0.12) 100%);
    border-color: rgba(212, 180, 124, 0.4);
    color: #f2eadc;
    box-shadow: inset 0 1px 0 rgba(255, 244, 220, 0.08);
  }
  .el-seg-btn:focus-visible {
    outline: none;
    box-shadow: var(--el-focus-ring);
  }

  .el-width-row {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 6px 10px 8px;
    border-bottom: 1px solid rgba(237, 231, 219, 0.045);
  }
  .el-width-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .el-width-meta {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .el-width-reset {
    border: none;
    background: transparent;
    padding: 1px 4px;
    border-radius: 2px;
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(9.5px * var(--el-text-scale, 1));
    letter-spacing: 0.03em;
    color: rgba(212, 186, 146, 0.72);
    cursor: pointer;
    transition: color 0.12s ease, background 0.12s ease;
  }
  .el-width-reset:hover {
    color: #f0cf8e;
    background: var(--el-bg-hover);
  }
  .el-width-pill {
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(10px * var(--el-text-scale, 1));
    letter-spacing: 0.03em;
    padding: 1px 6px;
    border-radius: var(--el-radius-pill);
    background: #090a0d;
    border: 1px solid rgba(180, 154, 112, 0.24);
    color: #e6be74;
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.5);
  }
  .el-range {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 4px;
    margin: 2px 0;
    border-radius: var(--el-radius-pill);
    background: linear-gradient(
      90deg,
      rgba(212, 180, 124, 0.68) 0%,
      rgba(212, 180, 124, 0.68) var(--el-range-pct, 50%),
      #090a0d var(--el-range-pct, 50%),
      #090a0d 100%
    );
    border: 1px solid rgba(180, 154, 112, 0.24);
    outline: none;
    cursor: pointer;
  }
  .el-range::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 13px;
    height: 13px;
    border-radius: 50%;
    background: radial-gradient(circle at 35% 35%, #f6e0a8 0%, #d4ad64 65%, #8f6b32 100%);
    border: 1px solid #18140e;
    box-shadow: 0 0 0 1px rgba(230, 190, 116, 0.55), 0 1px 4px rgba(0, 0, 0, 0.65);
    cursor: pointer;
    transition: transform 0.12s ease, box-shadow 0.12s ease;
  }
  .el-range:hover::-webkit-slider-thumb {
    transform: scale(1.08);
    box-shadow: 0 0 0 1px rgba(240, 207, 142, 0.8), 0 0 7px rgba(230, 190, 116, 0.35);
  }
  .el-range:focus-visible::-webkit-slider-thumb {
    box-shadow: var(--el-focus-ring);
  }

  .el-chips-row {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 6px 10px 8px;
  }
  .el-chips-label {
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(10.5px * var(--el-text-scale, 1));
    letter-spacing: 0.03em;
    color: rgba(212, 186, 146, 0.72);
  }
  .el-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .el-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding: 0 7px 0 6px;
    border-radius: var(--el-radius-sm);
    border: 1px solid rgba(237, 231, 219, 0.1);
    background: #0a0b0f;
    color: rgba(237, 231, 219, 0.56);
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(10px * var(--el-text-scale, 1));
    letter-spacing: 0.02em;
    line-height: 1;
    cursor: pointer;
    white-space: nowrap;
    transition: border-color 0.12s ease, background 0.12s ease, color 0.12s ease;
  }
  .el-chip:hover {
    border-color: rgba(180, 154, 112, 0.34);
    color: #f2eadc;
  }
  .el-chip:focus-visible {
    outline: none;
    box-shadow: var(--el-focus-ring);
  }
  .el-chip-icon {
    display: inline-flex;
    align-items: center;
    color: rgba(237, 231, 219, 0.44);
  }
  .el-chip.is-active {
    border-color: rgba(212, 180, 124, 0.44);
    background: linear-gradient(180deg, rgba(190, 160, 112, 0.22) 0%, rgba(130, 106, 70, 0.1) 100%);
    color: #f2eadc;
    box-shadow: inset 0 1px 0 rgba(255, 244, 220, 0.08);
  }
  .el-chip.is-active .el-chip-icon {
    color: #e6be74;
  }

  .el-backup-body {
    padding: 8px 10px 9px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .el-vault-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px 8px;
    padding: 5px 8px;
    border-radius: var(--el-radius-sm);
    background: #0a0b0f;
    border: 1px solid rgba(237, 231, 219, 0.08);
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.45);
    font-size: calc(10px * var(--el-text-scale, 1));
    line-height: 1.3;
  }
  .el-vault-counts {
    color: #e6c88a;
    font-family: var(--el-font-display);
    font-weight: 400;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }
  .el-sync-status {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }
  .el-sync-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: rgba(180, 154, 112, 0.45);
    flex-shrink: 0;
  }
  .el-sync-dot.is-ok {
    background: #58b86b;
    box-shadow: 0 0 6px rgba(88, 184, 107, 0.55);
  }
  .el-sync-time {
    color: rgba(212, 186, 146, 0.78);
    font-family: var(--el-font-body);
    font-size: calc(10px * var(--el-text-scale, 1));
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .el-backup-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .el-backup-actions .el-file-input {
    display: none !important;
  }

  .el-settings-footer {
    display: flex;
    justify-content: center;
    padding: 2px 0 4px;
  }
  .el-reset-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    border: 1px solid transparent;
    border-radius: var(--el-radius-sm);
    background: transparent;
    color: rgba(237, 231, 219, 0.48);
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(10.5px * var(--el-text-scale, 1));
    letter-spacing: 0.03em;
    cursor: pointer;
    transition: color 0.12s ease, background 0.12s ease, border-color 0.12s ease;
  }
  .el-reset-btn:hover {
    color: #e6c88a;
    border-color: rgba(180, 154, 112, 0.24);
    background: rgba(200, 176, 138, 0.08);
  }
  .el-reset-btn:focus-visible {
    outline: none;
    box-shadow: var(--el-focus-ring);
  }
</style>
