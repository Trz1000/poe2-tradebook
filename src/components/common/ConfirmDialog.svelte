<script lang="ts">
  import Button from "./Button.svelte";

  interface Props {
    open: boolean;
    title: string;
    body: string;
    confirmLabel?: string;
    cancelLabel?: string;
    danger?: boolean;
    onconfirm: () => void;
    oncancel: () => void;
  }

  let {
    open,
    title,
    body,
    confirmLabel = "Confirm",
    cancelLabel = "Cancel",
    danger = false,
    onconfirm,
    oncancel
  }: Props = $props();

  $effect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        oncancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="el-modal-backdrop" onclick={oncancel}>
    <div
      class="el-modal"
      role="alertdialog"
      tabindex="-1"
      aria-modal="true"
      aria-labelledby="el-confirm-title"
      onclick={(e) => e.stopPropagation()}
    >
      <h3 id="el-confirm-title" class="el-modal-title el-display">{title}</h3>
      <p class="el-modal-body">{body}</p>
      <div class="el-modal-actions">
        <Button variant="neutral" size="sm" onclick={oncancel}>{cancelLabel}</Button>
        <Button variant={danger ? "red" : "gold"} size="sm" onclick={onconfirm}>
          {confirmLabel}
        </Button>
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
    max-width: 340px;
    border-radius: var(--el-radius-lg);
    border: 1px solid var(--el-border-gold-strong);
    background: var(--el-bg-popover);
    box-shadow: var(--el-shadow-popover);
    padding: 16px;
  }
  .el-modal-title {
    margin: 0 0 8px;
    font-size: calc(15px * var(--el-text-scale, 1));
    color: var(--el-gold-folder);
  }
  .el-modal-body {
    margin: 0 0 16px;
    font-size: calc(12px * var(--el-text-scale, 1));
    color: var(--el-text-secondary);
    line-height: 1.45;
  }
  .el-modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
