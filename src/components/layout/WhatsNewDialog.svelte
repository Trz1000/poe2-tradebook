<script lang="ts">
  import Button from "../common/Button.svelte";
  import { WHATS_NEW } from "@/lib/whats-new";
  import { t } from "@/lib/i18n/en";

  interface Props {
    open: boolean;
    textScale?: number;
    onclose: () => void;
  }

  let { open, textScale = 1, onclose }: Props = $props();
</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="el-root el-modal-backdrop"
    style="--el-text-scale: {textScale};"
    onclick={onclose}
  >
    <div
      class="el-modal"
      role="dialog"
      tabindex="-1"
      aria-modal="true"
      aria-labelledby="el-whats-new-title"
      onclick={(e) => e.stopPropagation()}
    >
      <div class="el-wn-header">
        <h3 id="el-whats-new-title" class="el-display">{t("about.whatsNew")}</h3>
      </div>
      <div class="el-wn-body el-scroll">
        {#each WHATS_NEW as note (note.version)}
          <section class="el-wn-release">
            <div class="el-wn-meta">
              <span class="el-wn-ver">v{note.version}</span>
              <span class="el-wn-date">{note.date}</span>
            </div>
            <h4 class="el-wn-headline">{note.headline}</h4>
            <ul class="el-wn-list">
              {#each note.highlights as item}
                <li>{item}</li>
              {/each}
            </ul>
          </section>
        {/each}
      </div>
      <div class="el-wn-footer">
        <Button variant="gold" size="sm" onclick={onclose}>{t("about.close")}</Button>
      </div>
    </div>
  </div>
{/if}

<style>
  .el-modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--el-z-modal);
    background: rgba(4, 4, 6, 0.72);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }
  .el-modal {
    width: 100%;
    max-width: 390px;
    max-height: 80vh;
    display: flex;
    flex-direction: column;
    border-radius: var(--el-radius-lg);
    border: 1px solid var(--el-border-gold-strong);
    background: var(--el-bg-popover);
    box-shadow: var(--el-shadow-popover);
    overflow: hidden;
  }
  .el-wn-header {
    padding: 12px 16px;
    border-bottom: 1px solid var(--el-border-gold);
    background: var(--el-bg-folder-root);
  }
  .el-wn-header h3 {
    margin: 0;
    font-size: calc(15px * var(--el-text-scale, 1));
    color: var(--el-gold-folder);
  }
  .el-wn-body {
    padding: 14px 16px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .el-wn-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 4px;
  }
  .el-wn-ver {
    font-size: calc(11px * var(--el-text-scale, 1));
    padding: 1px 6px;
    border-radius: 3px;
    background: rgba(180, 154, 112, 0.16);
    border: 1px solid var(--el-border-gold);
    color: var(--el-gold-warm);
    font-variant-numeric: tabular-nums;
  }
  .el-wn-date {
    font-size: calc(10.5px * var(--el-text-scale, 1));
    color: var(--el-text-muted);
  }
  .el-wn-headline {
    margin: 0 0 8px;
    font-size: calc(13px * var(--el-text-scale, 1));
    color: var(--el-text-primary);
  }
  .el-wn-list {
    margin: 0;
    padding-left: 16px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: calc(11.5px * var(--el-text-scale, 1));
    color: var(--el-text-secondary);
    line-height: 1.45;
  }
  .el-wn-footer {
    padding: 10px 16px;
    border-top: 1px solid var(--el-border-subtle);
    display: flex;
    justify-content: flex-end;
  }
</style>
