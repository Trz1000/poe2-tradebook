<script lang="ts">
  import { onMount } from "svelte";
  import { loadSettings, subscribeSettings, updateSettings } from "@/lib/services/settings";
  import { DEFAULT_SETTINGS, type AppSettings } from "@/lib/services/types";
  import { t } from "@/lib/i18n/en";
  import { safeSendMessage } from "@/lib/services/storage-adapter";
  import BrandLogo from "../common/BrandLogo.svelte";
  import Button from "../common/Button.svelte";
  import SvgIcon from "../common/SvgIcon.svelte";
  import ToggleRow from "../common/ToggleRow.svelte";

  let settings = $state<AppSettings>({ ...DEFAULT_SETTINGS });
  let showToggles = $state(true);

  onMount(() => {
    void loadSettings();
    const unsub = subscribeSettings((s) => (settings = s));
    return unsub;
  });

  function openTrade() {
    void safeSendMessage({
      type: "tab:open",
      url: "https://www.pathofexile.com/trade2/search/poe2/Standard",
      active: true
    });
  }
</script>

<main class="el-popup el-root">
  <header class="el-pop-head">
    <div class="el-pop-brand">
      <BrandLogo size={26} />
      <div>
        <div class="el-display el-pop-title">{t("appName")}</div>
        <div class="el-pop-sub">{t("appTagline")}</div>
      </div>
    </div>
  </header>

  <Button variant="gold" onclick={openTrade}>
    <SvgIcon name="external-link" size={13} />
    {t("popup.openTrade")}
  </Button>

  <p class="el-pop-hint">{t("popup.openHint")}</p>

  <section class="el-pop-card">
    <button
      type="button"
      class="el-pop-acc"
      onclick={() => (showToggles = !showToggles)}
    >
      <span class="el-display">{t("popup.quickToggles")}</span>
      <SvgIcon name={showToggles ? "chevron-down" : "chevron-right"} size={12} />
    </button>
    {#if showToggles}
      <div class="el-pop-toggles">
        <ToggleRow
          label={t("settings.autoFuzzy")}
          checked={settings.autoFuzzySearch}
          onchange={(v) => void updateSettings({ autoFuzzySearch: v })}
        />
        <ToggleRow
          label={t("settings.showPoe2CopyButton")}
          checked={settings.showPoe2CopyButton}
          onchange={(v) => void updateSettings({ showPoe2CopyButton: v })}
        />
        <ToggleRow
          label={t("settings.showResultActions")}
          checked={settings.showResultActions}
          onchange={(v) => void updateSettings({ showResultActions: v })}
        />
      </div>
    {/if}
  </section>
</main>

<style>
  .el-popup {
    width: 300px;
    padding: 12px;
    background: var(--el-bg-base);
    color: var(--el-text-primary);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .el-pop-head {
    padding-bottom: 8px;
    border-bottom: 1px solid var(--el-border-gold);
  }
  .el-pop-brand {
    display: flex;
    align-items: center;
    gap: 9px;
  }
  .el-pop-title {
    font-size: 15px;
    color: var(--el-gold-folder);
  }
  .el-pop-sub {
    font-size: 10.5px;
    color: var(--el-text-muted);
  }
  .el-pop-hint {
    margin: 0;
    font-size: 11px;
    color: var(--el-text-muted);
    line-height: 1.4;
  }
  .el-pop-card {
    border-radius: var(--el-radius-md);
    border: 1px solid var(--el-border-gold);
    background: var(--el-bg-card);
    overflow: hidden;
  }
  .el-pop-acc {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 10px;
    border: none;
    background: transparent;
    color: var(--el-gold-bright);
    cursor: pointer;
    font-size: 12px;
  }
  .el-pop-toggles {
    padding: 2px 0;
    border-top: 1px solid rgba(237, 231, 219, 0.05);
  }
</style>
