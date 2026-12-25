<script lang="ts">
  import SvgIcon, { type IconName } from "./SvgIcon.svelte";

  export interface PortalMenuItem {
    id: string;
    label: string;
    icon?: IconName;
    danger?: boolean;
    disabled?: boolean;
    separatorBefore?: boolean;
    action: () => void;
  }

  interface Props {
    items: PortalMenuItem[];
    triggerIcon?: IconName;
    triggerLabel?: string;
    triggerSize?: number;
    align?: "left" | "right";
    className?: string;
  }

  let {
    items,
    triggerIcon = "more-horizontal",
    triggerLabel = "More actions",
    triggerSize = 14,
    align = "right",
    className = ""
  }: Props = $props();

  const instanceId = `pm-${Math.random().toString(36).slice(2, 10)}`;
  let open = $state(false);
  let coords = $state({ top: 0, left: 0 });
  let triggerEl = $state<HTMLButtonElement | null>(null);
  let menuEl = $state<HTMLDivElement | null>(null);

  function close() {
    open = false;
  }

  function toggle(e: MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (open) {
      close();
      return;
    }
    window.dispatchEvent(new CustomEvent("ptb:portal-menu-open", { detail: { id: instanceId } }));
    const rect = triggerEl?.getBoundingClientRect();
    if (rect) {
      const estWidth = 196;
      const estHeight = Math.min(items.length * 30 + 12, 340);
      let left = align === "right" ? rect.right - estWidth : rect.left;
      left = Math.max(6, Math.min(left, window.innerWidth - estWidth - 6));
      let top = rect.bottom + 4;
      if (top + estHeight > window.innerHeight - 6) {
        top = Math.max(6, rect.top - estHeight - 4);
      }
      coords = { top, left };
    }
    open = true;
  }

  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return () => {
      node.remove();
    };
  }

  $effect(() => {
    if (!open) return;
    const onOtherOpen = (ev: Event) => {
      const ce = ev as CustomEvent<{ id?: string }>;
      if (ce.detail?.id !== instanceId) close();
    };
    const onDocDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (target && (menuEl?.contains(target) || triggerEl?.contains(target))) return;
      close();
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.stopPropagation();
        close();
      }
    };
    const onScroll = () => close();

    window.addEventListener("ptb:portal-menu-open", onOtherOpen);
    document.addEventListener("mousedown", onDocDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("ptb:portal-menu-open", onOtherOpen);
      document.removeEventListener("mousedown", onDocDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onScroll);
    };
  });
</script>

<button
  bind:this={triggerEl}
  type="button"
  class="el-pm-trigger {open ? 'is-open' : ''} {className}"
  aria-label={triggerLabel}
  aria-haspopup="menu"
  aria-expanded={open}
  title={triggerLabel}
  onclick={toggle}
>
  <SvgIcon name={triggerIcon} size={triggerSize} strokeWidth={1.75} />
</button>

{#if open}
  <div
    bind:this={menuEl}
    {@attach portal}
    class="el-portal-menu"
    role="menu"
    style="top: {coords.top}px; left: {coords.left}px;"
  >
    {#each items as item (item.id)}
      {#if item.separatorBefore}
        <div class="el-pm-sep" role="separator"></div>
      {/if}
      <button
        type="button"
        role="menuitem"
        class="el-pm-item {item.danger ? 'is-danger' : ''}"
        disabled={item.disabled}
        onclick={(e) => {
          e.stopPropagation();
          if (item.disabled) return;
          close();
          item.action();
        }}
      >
        {#if item.icon}
          <SvgIcon name={item.icon} size={13} strokeWidth={1.75} />
        {:else}
          <span class="el-pm-spacer"></span>
        {/if}
        <span class="el-pm-label">{item.label}</span>
      </button>
    {/each}
  </div>
{/if}

<style>
  .el-pm-trigger {
    width: 22px;
    height: 22px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--el-radius-xs);
    background: transparent;
    color: rgba(237, 231, 219, 0.62);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease, box-shadow 0.12s ease;
  }
  .el-pm-trigger:hover,
  .el-pm-trigger.is-open,
  .el-pm-trigger:focus-visible {
    color: var(--el-gold-glow);
    background: var(--el-bg-hover);
    border-color: var(--el-border-gold);
    outline: none;
  }
  .el-pm-trigger:focus-visible {
    box-shadow: var(--el-focus-ring);
  }

  :global(.el-portal-menu) {
    position: fixed;
    z-index: 900100;
    min-width: 186px;
    max-width: 260px;
    max-height: 340px;
    overflow-y: auto;
    padding: 4px;
    border-radius: var(--el-radius-md);
    border: 1px solid var(--el-border-gold-strong, rgba(212, 180, 124, 0.44));
    background: #101114;
    box-shadow: inset 0 1px 0 rgba(255, 244, 220, 0.05), 0 12px 28px rgba(0, 0, 0, 0.54);
    font-family: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, Arial, sans-serif;
  }

  :global(.el-pm-item) {
    width: 100%;
    border: none;
    background: transparent;
    color: #ede7db;
    font-family: inherit;
    font-size: 12px;
    padding: 6px 8px;
    border-radius: 3px;
    display: flex;
    align-items: center;
    gap: 8px;
    text-align: left;
    cursor: pointer;
    transition: background 0.1s ease, color 0.1s ease;
  }
  :global(.el-pm-item:hover:not(:disabled)) {
    background: rgba(200, 176, 138, 0.12);
    color: #f0cf8e;
  }
  :global(.el-pm-item.is-danger) {
    color: #f0a4a4;
  }
  :global(.el-pm-item.is-danger:hover:not(:disabled)) {
    background: rgba(150, 38, 38, 0.34);
    color: #ffd0d0;
  }
  :global(.el-pm-item:disabled) {
    opacity: 0.4;
    cursor: not-allowed;
  }
  :global(.el-pm-sep) {
    height: 1px;
    margin: 4px 6px;
    background: rgba(237, 231, 219, 0.08);
  }
  :global(.el-pm-spacer) {
    width: 13px;
    height: 13px;
    flex-shrink: 0;
  }
  :global(.el-pm-label) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
