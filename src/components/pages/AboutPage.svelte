<script lang="ts">
  import BrandLogo from "../common/BrandLogo.svelte";
  import Button from "../common/Button.svelte";
  import SvgIcon from "../common/SvgIcon.svelte";
  import { CURRENT_VERSION } from "@/lib/whats-new";
  import { t } from "@/lib/i18n/en";
  import { safeSendMessage } from "@/lib/services/storage-adapter";

  interface Props {
    onopenWhatsNew: () => void;
  }

  let { onopenWhatsNew }: Props = $props();

  function openExternal(url: string) {
    void safeSendMessage({ type: "tab:open", url, active: true });
  }
</script>

<div class="el-about">
  <div class="el-about-card">
    <BrandLogo size={42} />
    <h2 class="el-display el-about-name">{t("appName")}</h2>
    <div class="el-about-ver el-tabular">{t("about.version", { version: CURRENT_VERSION })}</div>
    <p class="el-about-tag">{t("appTagline")}</p>
    <Button variant="gold" size="sm" onclick={onopenWhatsNew}>
      <SvgIcon name="sparkles" size={13} />
      {t("about.whatsNew")}
    </Button>
  </div>

  <div class="el-about-links">
    <div class="el-about-links-title el-display">{t("about.linksTitle")}</div>
    <button
      type="button"
      class="el-about-link"
      onclick={() => openExternal("https://www.pathofexile.com/trade2/search/poe2/Standard")}
    >
      <span>{t("about.openTrade")}</span>
      <SvgIcon name="external-link" size={12} />
    </button>
    <button
      type="button"
      class="el-about-link"
      onclick={() => openExternal("https://poe.ninja/poe2/economy")}
    >
      <span>{t("about.openPoeNinja")}</span>
      <SvgIcon name="external-link" size={12} />
    </button>
    <button
      type="button"
      class="el-about-link"
      onclick={() => openExternal("https://poe2db.tw/us/")}
    >
      <span>{t("about.openPoeDb")}</span>
      <SvgIcon name="external-link" size={12} />
    </button>
    <button
      type="button"
      class="el-about-link"
      onclick={() => openExternal("https://github.com/Trz1000/poe2-tradebook")}
    >
      <span>{t("about.openGithub")}</span>
      <SvgIcon name="external-link" size={12} />
    </button>
  </div>

  <p class="el-about-disclaimer">{t("gggDisclaimer")}</p>
</div>

<style>
  .el-about {
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .el-about-card {
    padding: 20px 14px;
    border-radius: var(--el-radius-md);
    border: 1px solid var(--el-border-gold);
    background: var(--el-bg-card);
    box-shadow: var(--el-specular-top);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    text-align: center;
  }
  .el-about-name {
    margin: 4px 0 0;
    font-size: calc(18px * var(--el-text-scale, 1));
    color: var(--el-gold-folder);
  }
  .el-about-ver {
    font-size: calc(11px * var(--el-text-scale, 1));
    color: var(--el-gold-muted);
  }
  .el-about-tag {
    margin: 2px 0 8px;
    font-size: calc(11.5px * var(--el-text-scale, 1));
    color: var(--el-text-secondary);
  }
  .el-about-links {
    padding: 10px 12px;
    border-radius: var(--el-radius-md);
    border: 1px solid var(--el-border-subtle);
    background: var(--el-bg-card);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .el-about-links-title {
    font-size: calc(11.5px * var(--el-text-scale, 1));
    color: var(--el-gold-bright);
    margin-bottom: 4px;
  }
  .el-about-link {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 8px;
    border-radius: var(--el-radius-sm);
    border: 1px solid transparent;
    background: transparent;
    color: var(--el-text-secondary);
    font-size: calc(12px * var(--el-text-scale, 1));
    cursor: pointer;
    text-align: left;
  }
  .el-about-link:hover {
    background: var(--el-bg-hover);
    border-color: var(--el-border-gold);
    color: var(--el-gold-glow);
  }
  .el-about-disclaimer {
    margin: 4px 4px 0;
    font-size: calc(10.5px * var(--el-text-scale, 1));
    color: var(--el-text-muted);
    line-height: 1.45;
    text-align: center;
  }
</style>
