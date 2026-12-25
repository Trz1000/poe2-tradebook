<script lang="ts">
  import SvgIcon, { type IconName } from "./SvgIcon.svelte";

  interface Props {
    icon?: IconName;
    title: string;
    body?: string;
  }

  let { icon = "folder", title, body = "" }: Props = $props();
</script>

<div class="el-empty">
  <div class="el-empty-icon">
    <SvgIcon name={icon} size={22} strokeWidth={1.5} />
  </div>
  <div class="el-empty-title el-display">{title}</div>
  {#if body}
    <p class="el-empty-body">{body}</p>
  {/if}
</div>

<style>
  .el-empty {
    margin: 18px 10px;
    padding: 24px 18px;
    text-align: center;
    border-radius: var(--el-radius-md);
    border: 1px dashed var(--el-border-gold);
    background: rgba(15, 16, 19, 0.65);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }
  .el-empty-icon {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--el-gold-muted);
    border: 1px solid var(--el-border-gold);
    background: rgba(180, 154, 112, 0.08);
  }
  .el-empty-title {
    font-size: calc(13.5px * var(--el-text-scale, 1));
    color: var(--el-gold-bright);
  }
  .el-empty-body {
    margin: 0;
    max-width: 260px;
    font-size: calc(11.5px * var(--el-text-scale, 1));
    color: var(--el-text-muted);
  }
</style>
