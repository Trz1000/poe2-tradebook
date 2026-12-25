<script lang="ts">
  interface Props {
    label: string;
    description?: string;
    checked: boolean;
    disabled?: boolean;
    nested?: boolean;
    onchange: (next: boolean) => void;
  }

  let {
    label,
    description = "",
    checked,
    disabled = false,
    nested = false,
    onchange
  }: Props = $props();
</script>

<button
  type="button"
  role="switch"
  aria-label={label}
  aria-checked={checked}
  title={description || undefined}
  {disabled}
  class="el-toggle-row {checked ? 'is-on' : ''} {disabled ? 'is-disabled' : ''} {nested ? 'is-nested' : ''}"
  onclick={() => !disabled && onchange(!checked)}
>
  <span class="el-toggle-label">{label}</span>
  <span class="el-switch {checked ? 'is-on' : ''}" aria-hidden="true">
    <span class="el-switch-thumb"></span>
  </span>
</button>

<style>
  .el-toggle-row {
    -webkit-appearance: none;
    appearance: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    min-height: 31px;
    margin: 0;
    padding: 5px 10px;
    border: none;
    border-left: 2px solid transparent;
    border-bottom: 1px solid rgba(237, 231, 219, 0.045);
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    color: #ddd5c6;
    font-family: var(--el-font-display);
    font-weight: 400;
    font-variant-caps: normal;
    font-size: calc(11.5px * var(--el-text-scale, 1));
    line-height: 1.25;
    text-align: left;
    cursor: pointer;
    transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
  }
  .el-toggle-row:last-child {
    border-bottom: none;
  }
  .el-toggle-row:not(.is-disabled):hover {
    background: var(--el-bg-hover);
    border-left-color: rgba(212, 180, 124, 0.55);
    color: #f6efe2;
  }
  .el-toggle-row:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 1px rgba(212, 180, 124, 0.55);
    background: var(--el-bg-hover);
  }
  .el-toggle-row.is-nested {
    padding: 5px 10px 5px 22px;
    background: rgba(9, 10, 13, 0.42);
    position: relative;
  }
  .el-toggle-row.is-nested::before {
    content: "";
    position: absolute;
    left: 12px;
    top: 0;
    bottom: 0;
    width: 1px;
    background: rgba(180, 154, 112, 0.24);
  }
  .el-toggle-row.is-disabled {
    opacity: 0.44;
    cursor: not-allowed;
  }
  .el-toggle-label {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    letter-spacing: 0.025em;
  }
  .el-switch {
    position: relative;
    width: 32px;
    height: 16px;
    flex-shrink: 0;
    border-radius: var(--el-radius-pill);
    border: 1px solid rgba(237, 231, 219, 0.18);
    background: #090a0d;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.65);
    transition: background 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
  }
  .el-toggle-row:hover:not(.is-disabled) .el-switch:not(.is-on) {
    border-color: rgba(212, 180, 124, 0.38);
  }
  .el-switch.is-on {
    background: linear-gradient(180deg, rgba(190, 154, 96, 0.44) 0%, rgba(138, 106, 58, 0.34) 100%);
    border-color: rgba(230, 190, 116, 0.65);
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.35), 0 0 7px rgba(230, 190, 116, 0.18);
  }
  .el-switch-thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: rgba(212, 204, 189, 0.58);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.55);
    transition: transform 0.16s ease, background 0.16s ease, box-shadow 0.16s ease;
  }
  .el-switch.is-on .el-switch-thumb {
    transform: translateX(16px);
    background: #f3d28a;
    box-shadow: 0 0 4px rgba(243, 210, 138, 0.58);
  }
</style>
