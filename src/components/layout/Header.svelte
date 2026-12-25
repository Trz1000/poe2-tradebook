<script lang="ts">
  import BrandLogo from "../common/BrandLogo.svelte";
  import SvgIcon from "../common/SvgIcon.svelte";
  import { t } from "@/lib/i18n/en";
  import type { SidebarSide } from "@/lib/services/types";

  interface Props {
    side: SidebarSide;
    onexport: () => void;
    onminimize: () => void;
  }

  let { side, onexport, onminimize }: Props = $props();
  const isDev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
</script>

<header class="el-header">
  <div class="el-header-brand">
    <BrandLogo size={21} />
    <span class="el-header-title el-display">{t("appName")}</span>
    <span class="el-header-badge el-display">{t("appBadge")}</span>
    {#if isDev}
      <span class="el-header-dev">{t("appDevBadge")}</span>
    {/if}
  </div>
  <div class="el-header-actions">
    <button
      type="button"
      class="el-icon-btn"
      title={t("header.exportBackup")}
      aria-label={t("header.exportBackup")}
      onclick={onexport}
    >
      <SvgIcon name="hard-drive-download" size={13} strokeWidth={1.7} />
    </button>
    <span class="el-header-divider" aria-hidden="true"></span>
    <button
      type="button"
      class="el-icon-btn"
      title={t("header.minimize")}
      aria-label={t("header.minimize")}
      onclick={onminimize}
    >
      <SvgIcon
        name={side === "left" ? "chevron-left" : "chevron-right"}
        size={13}
        strokeWidth={1.85}
      />
    </button>
  </div>
</header>

<style>
  .el-header {
    min-height: 41px;
    padding: 0 10px 0 14px;
    background: var(--el-bg-header);
    border-bottom: 1px solid rgba(180, 154, 112, 0.26);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    box-shadow: var(--el-specular-top);
    flex-shrink: 0;
  }
  .el-header-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .el-header-title {
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(15px * var(--el-text-scale, 1));
    color: #d2ba92;
    letter-spacing: 0.06em;
    white-space: nowrap;
  }
  .el-header-badge {
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(9.5px * var(--el-text-scale, 1));
    padding: 2px 6px;
    border-radius: var(--el-radius-sm);
    background: rgba(180, 154, 112, 0.12);
    border: 1px solid rgba(212, 180, 124, 0.28);
    color: #e6be74;
    letter-spacing: 0.05em;
    line-height: 1.2;
    white-space: nowrap;
  }
  .el-header-dev {
    font-size: 9px;
    padding: 1px 4px;
    border-radius: 2px;
    background: rgba(118, 30, 30, 0.42);
    border: 1px solid rgba(201, 81, 81, 0.55);
    color: #f4c2c2;
  }
  .el-header-actions {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }
  .el-header-divider {
    width: 1px;
    height: 15px;
    background: rgba(237, 231, 219, 0.12);
    margin: 0 2px;
  }
  .el-icon-btn {
    width: 26px;
    height: 26px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--el-radius-sm);
    background: transparent;
    color: rgba(237, 231, 219, 0.58);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
  }
  .el-icon-btn:hover,
  .el-icon-btn:focus-visible {
    background: var(--el-bg-hover);
    border-color: var(--el-border-gold);
    color: var(--el-gold-glow);
    outline: none;
  }
</style>
