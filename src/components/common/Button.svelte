<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    variant?: "gold" | "blue" | "red" | "neutral" | "ghost";
    size?: "sm" | "md";
    disabled?: boolean;
    type?: "button" | "submit" | "reset";
    title?: string;
    active?: boolean;
    className?: string;
    onclick?: (event: MouseEvent) => void;
    children?: Snippet;
  }

  let {
    variant = "neutral",
    size = "md",
    disabled = false,
    type = "button",
    title,
    active = false,
    className = "",
    onclick,
    children
  }: Props = $props();
</script>

<button
  {type}
  {disabled}
  {title}
  class="el-btn el-btn--{variant} el-btn--{size} {active ? 'is-active' : ''} {className}"
  {onclick}
>
  {@render children?.()}
</button>

<style>
  .el-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    border-radius: var(--el-radius-sm);
    font-family: var(--el-font-display);
    font-variant-caps: normal;
    font-weight: 400;
    letter-spacing: 0.03em;
    color: #ddd5c6;
    border: 1px solid rgba(237, 231, 219, 0.13);
    background: linear-gradient(180deg, #16171d 0%, #101116 100%);
    box-shadow: var(--el-specular-top);
    cursor: pointer;
    white-space: nowrap;
    transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
  }

  .el-btn--md {
    height: 28px;
    padding: 0 11px;
    font-size: calc(10.5px * var(--el-text-scale, 1));
  }

  .el-btn--sm {
    height: 24px;
    padding: 0 9px;
    font-size: calc(10px * var(--el-text-scale, 1));
  }

  .el-btn:focus-visible {
    outline: none;
    box-shadow: var(--el-focus-ring);
  }

  .el-btn:disabled {
    opacity: 0.42;
    cursor: not-allowed;
  }

  .el-btn--gold {
    background: var(--el-btn-gold-bg);
    border-color: rgba(212, 180, 124, 0.36);
    color: #ebd7ae;
  }
  .el-btn--gold:hover:not(:disabled) {
    background: var(--el-btn-gold-hover);
    border-color: var(--el-gold-warm);
  }

  .el-btn--blue {
    background: var(--el-btn-blue-bg);
    border-color: rgba(88, 134, 186, 0.36);
    color: #d6e6f8;
  }
  .el-btn--blue:hover:not(:disabled) {
    background: var(--el-btn-blue-hover);
  }

  .el-btn--red {
    background: var(--el-btn-red-bg);
    border-color: rgba(201, 81, 81, 0.45);
    color: #f4c2c2;
  }
  .el-btn--red:hover:not(:disabled) {
    background: var(--el-btn-red-hover);
  }

  .el-btn--neutral:hover:not(:disabled) {
    background: var(--el-bg-hover);
    border-color: var(--el-border-gold);
    color: var(--el-gold-bright);
  }

  .el-btn--ghost {
    background: transparent;
    border-color: transparent;
    box-shadow: none;
    color: var(--el-text-secondary);
  }
  .el-btn--ghost:hover:not(:disabled) {
    background: var(--el-bg-hover);
    color: var(--el-gold-glow);
  }
  .el-btn.is-active {
    border-color: var(--el-gold-warm);
    color: var(--el-gold-glow);
    background: rgba(180, 154, 112, 0.14);
  }
</style>
