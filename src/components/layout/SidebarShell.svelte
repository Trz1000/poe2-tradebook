<script lang="ts">
  import {
    TEXT_SCALE_MAP,
    type AppSettings,
    type BookmarkFolder,
    type BookmarkTrade,
    type LiveSearchTabMap,
    type PendingDeleteEntry,
    type PinnedItem,
    type TradeLocation
  } from "@/lib/services/types";
  import { updateSettings } from "@/lib/services/settings";
  import { subscribeFlash, dismissFlash, type FlashMessage } from "@/lib/services/flash";
  import {
    buildBackupPayload,
    formatBackupFilename,
    triggerJsonDownload
  } from "@/lib/services/backup-service";
  import { pushFlash } from "@/lib/services/flash";
  import { safeSendMessage } from "@/lib/services/storage-adapter";
  import { t } from "@/lib/i18n/en";
  import BrandLogo from "../common/BrandLogo.svelte";
  import SvgIcon from "../common/SvgIcon.svelte";
  import Header from "./Header.svelte";
  import WhatsNewDialog from "./WhatsNewDialog.svelte";
  import BookmarksPage from "../bookmarks/BookmarksPage.svelte";
  import SettingsPage from "../settings/SettingsPage.svelte";
  import AboutPage from "../pages/AboutPage.svelte";

  interface Props {
    settings: AppSettings;
    folders: BookmarkFolder[];
    trades: BookmarkTrade[];
    pins: PinnedItem[];
    pendingDeletes: PendingDeleteEntry[];
    lastSyncAt: number | null;
    activeLocation: TradeLocation | null;
    liveSearchTabs: LiveSearchTabMap;
    currentTabId: number | null;
    suggestTradeTitle: () => Promise<string>;
  }

  let {
    settings,
    folders,
    trades,
    pins,
    pendingDeletes,
    lastSyncAt,
    activeLocation,
    liveSearchTabs,
    currentTabId,
    suggestTradeTitle
  }: Props = $props();

  type PageKey = "bookmarks" | "settings" | "about";
  let page = $state<PageKey>("bookmarks");
  let whatsNewOpen = $state(false);
  let flashes = $state<FlashMessage[]>([]);
  let scrollEl = $state<HTMLDivElement | null>(null);
  let draggingWidth = $state(false);
  let liveWidth = $state<number | null>(null);
  let livePillY = $state<number | null>(null);

  const effectiveWidth = $derived(liveWidth ?? settings.sidebarWidth);
  const effectivePillY = $derived(livePillY ?? settings.restorePillY);
  const isMinimized = $derived(settings.sidebarMinimized);
  const textScale = $derived(TEXT_SCALE_MAP[settings.textSize] ?? 1);

  $effect(() => {
    const unsub = subscribeFlash((list) => (flashes = list));
    return unsub;
  });

  // Sync host page offset classes
  $effect(() => {
    const html = document.documentElement;
    if (settings.sidebarMinimized) {
      html.classList.remove("el-sidebar-docked-left", "el-sidebar-docked-right");
      html.style.removeProperty("--el-sidebar-offset");
    } else {
      html.classList.toggle("el-sidebar-docked-left", settings.sidebarSide === "left");
      html.classList.toggle("el-sidebar-docked-right", settings.sidebarSide === "right");
      html.style.setProperty("--el-sidebar-offset", `${effectiveWidth}px`);
    }
    html.classList.toggle("el-sidebar-dragging", draggingWidth);
    return () => {
      html.classList.remove("el-sidebar-docked-left", "el-sidebar-docked-right", "el-sidebar-dragging");
      html.style.removeProperty("--el-sidebar-offset");
    };
  });

  // Restore scroll position per tab across navigations
  $effect(() => {
    const el = scrollEl;
    if (!el || isMinimized) return;
    void safeSendMessage<{ ok?: boolean; scrollTop?: number }>({ type: "tab:get-scroll" }).then(
      (res) => {
        if (res?.ok && typeof res.scrollTop === "number" && scrollEl) {
          scrollEl.scrollTop = res.scrollTop;
        }
      }
    );
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onScroll = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void safeSendMessage({ type: "tab:set-scroll", scrollTop: el.scrollTop });
      }, 250);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (timer) clearTimeout(timer);
    };
  });

  function handleExport() {
    const payload = buildBackupPayload({ folders, trades, pinnedItems: pins, settings });
    triggerJsonDownload(formatBackupFilename(), payload);
    pushFlash(t("settings.exportDone"), "success");
  }

  // Edge resize handle — attaches window mousemove/mouseup ONLY while dragging
  function startResize(e: MouseEvent) {
    e.preventDefault();
    draggingWidth = true;
    const side = settings.sidebarSide;
    const onMove = (ev: MouseEvent) => {
      const next = side === "left" ? ev.clientX : window.innerWidth - ev.clientX;
      liveWidth = Math.max(320, Math.min(580, Math.round(next)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      draggingWidth = false;
      const finalWidth = liveWidth;
      liveWidth = null;
      if (finalWidth !== null && finalWidth !== settings.sidebarWidth) {
        void updateSettings({ sidebarWidth: finalWidth });
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  // Draggable restore pill Y position (live state during drag, persisted ONCE on mouseup)
  let pillDragMoved = false;
  function startPillDrag(e: MouseEvent) {
    if (e.button !== 0) return;
    pillDragMoved = false;
    const startY = e.clientY;
    const initialTop = settings.restorePillY;
    let nextTop = initialTop;
    const onMove = (ev: MouseEvent) => {
      const delta = ev.clientY - startY;
      if (Math.abs(delta) > 4) pillDragMoved = true;
      nextTop = Math.max(40, Math.min(window.innerHeight - 92, Math.round(initialTop + delta)));
      livePillY = nextTop;
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      const finalY = livePillY;
      livePillY = null;
      if (finalY !== null && finalY !== settings.restorePillY) {
        void updateSettings({ restorePillY: finalY });
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }
</script>

{#if settings.sidebarMinimized}
  <button
    type="button"
    class="el-restore-pill el-restore-pill--{settings.sidebarSide}"
    style="top: {Math.max(40, Math.min(window.innerHeight - 92, effectivePillY))}px;"
    title={t("header.restore")}
    aria-label={t("header.restore")}
    onmousedown={startPillDrag}
    onclick={() => {
      if (!pillDragMoved) void updateSettings({ sidebarMinimized: false });
    }}
  >
    <BrandLogo size={20} />
    <SvgIcon
      name={settings.sidebarSide === "left" ? "chevron-right" : "chevron-left"}
      size={13}
      strokeWidth={2}
    />
  </button>
{:else}
  <div
    class="el-root el-shell el-shell--{settings.sidebarSide}"
    style="width: {effectiveWidth}px; --el-text-scale: {textScale};"
  >
    <Header
      side={settings.sidebarSide}
      onexport={handleExport}
      onminimize={() => void updateSettings({ sidebarMinimized: true })}
    />

    <nav class="el-nav" aria-label="Sidebar navigation">
      <button
        type="button"
        class="el-nav-btn el-nav-btn--tab {page === 'bookmarks' ? 'is-active' : ''}"
        onclick={() => (page = "bookmarks")}
      >
        <SvgIcon name="bookmark" size={12} strokeWidth={1.7} />
        <span class="el-nav-label">{t("nav.bookmarks")}</span>
      </button>
      <button
        type="button"
        class="el-nav-btn el-nav-btn--tab {page === 'settings' ? 'is-active' : ''}"
        onclick={() => (page = "settings")}
      >
        <SvgIcon name="settings-2" size={12} strokeWidth={1.7} />
        <span class="el-nav-label">{t("nav.settings")}</span>
      </button>
      <button
        type="button"
        class="el-nav-btn el-nav-btn--about {page === 'about' ? 'is-active' : ''}"
        title={t("nav.about")}
        aria-label={t("nav.about")}
        onclick={() => (page = "about")}
      >
        <SvgIcon name="info" size={13} strokeWidth={1.7} />
      </button>
    </nav>

    <div bind:this={scrollEl} class="el-shell-scroll el-scroll">
      {#if page === "bookmarks"}
        <BookmarksPage
          {settings}
          {folders}
          {trades}
          {pins}
          {pendingDeletes}
          {activeLocation}
          {liveSearchTabs}
          {currentTabId}
          {suggestTradeTitle}
        />
      {:else if page === "settings"}
        <SettingsPage
          {settings}
          {folders}
          {trades}
          {pins}
          {lastSyncAt}
          onexport={handleExport}
          onpreviewwidth={(w) => (liveWidth = w)}
        />
      {:else}
        <AboutPage onopenWhatsNew={() => (whatsNewOpen = true)} />
      {/if}
    </div>

    {#if flashes.length > 0}
      <div class="el-flash-stack" aria-live="polite">
        {#each flashes as msg (msg.id)}
          <button
            type="button"
            class="el-flash el-flash--{msg.kind}"
            onclick={() => dismissFlash(msg.id)}
          >
            {msg.text}
          </button>
        {/each}
      </div>
    {/if}

    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      class="el-resize-handle el-resize-handle--{settings.sidebarSide}"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      onmousedown={startResize}
    >
      <span class="el-resize-grip"></span>
    </div>
  </div>
{/if}

<WhatsNewDialog open={whatsNewOpen} {textScale} onclose={() => (whatsNewOpen = false)} />

<style>
  .el-shell {
    position: fixed;
    top: 0;
    bottom: 0;
    height: 100vh;
    z-index: var(--el-z-sidebar);
    display: flex;
    flex-direction: column;
    background: var(--el-bg-base);
    color: var(--el-text-primary);
    container-type: inline-size;
    box-shadow: 0 0 28px rgba(0, 0, 0, 0.56);
  }
  .el-shell--left {
    left: 0;
    border-right: 1px solid var(--el-border-gold);
  }
  .el-shell--right {
    right: 0;
    border-left: 1px solid var(--el-border-gold);
  }
  .el-nav {
    min-height: 35px;
    display: flex;
    align-items: stretch;
    background: var(--el-bg-toolbar);
    border-bottom: 1px solid rgba(237, 231, 219, 0.08);
    flex-shrink: 0;
  }
  .el-nav-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 0 12px;
    border: none;
    background: transparent;
    color: rgba(237, 231, 219, 0.56);
    font-family: var(--el-font-display);
    font-size: calc(11px * var(--el-text-scale, 1));
    font-weight: 400;
    font-variant-caps: normal;
    letter-spacing: 0.03em;
    cursor: pointer;
    position: relative;
    transition: color 0.12s ease, background 0.12s ease;
  }
  .el-nav-btn--tab {
    flex: 1 1 0;
    border-right: 1px solid rgba(237, 231, 219, 0.06);
  }
  .el-nav-btn:hover {
    color: var(--el-text-primary);
    background: var(--el-bg-hover);
  }
  .el-nav-btn.is-active {
    color: #f2eadc;
    background: linear-gradient(180deg, rgba(212, 180, 124, 0.02) 0%, rgba(212, 180, 124, 0.11) 100%);
  }
  .el-nav-btn.is-active :global(.el-svg-icon) {
    color: #e6be74;
  }
  .el-nav-btn.is-active::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: #e6be74;
    box-shadow: 0 0 8px rgba(230, 190, 116, 0.28);
  }
  .el-nav-btn--about {
    width: 36px;
    padding: 0;
    flex: 0 0 36px;
    border-left: 1px solid rgba(237, 231, 219, 0.06);
  }
  @container (max-width: 360px) {
    .el-nav-label {
      display: none;
    }
    .el-nav-btn {
      padding: 0 10px;
    }
  }
  .el-shell-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
  }
  .el-flash-stack {
    position: absolute;
    left: 10px;
    right: 10px;
    bottom: 10px;
    z-index: var(--el-z-flash);
    display: flex;
    flex-direction: column;
    gap: 5px;
    pointer-events: none;
  }
  .el-flash {
    pointer-events: auto;
    width: 100%;
    text-align: center;
    padding: 6px 10px;
    border-radius: var(--el-radius-sm);
    border: 1px solid var(--el-border-gold);
    color: #ede7db;
    font-size: calc(11.5px * var(--el-text-scale, 1));
    cursor: pointer;
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.45);
  }
  .el-flash--info {
    background: var(--el-flash-info);
  }
  .el-flash--success {
    background: var(--el-flash-success);
    border-color: rgba(114, 196, 124, 0.45);
  }
  .el-flash--alert {
    background: var(--el-flash-alert);
    border-color: rgba(224, 108, 108, 0.48);
  }
  .el-resize-handle {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 10px;
    cursor: col-resize;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 8;
  }
  .el-resize-handle--left {
    right: -5px;
  }
  .el-resize-handle--right {
    left: -5px;
  }
  .el-resize-grip {
    width: 3px;
    height: 32px;
    border-radius: 99px;
    background: rgba(212, 180, 124, 0.25);
    transition: background 0.14s ease, height 0.14s ease;
  }
  .el-resize-handle:hover .el-resize-grip {
    background: var(--el-gold-warm);
    height: 48px;
  }
  .el-restore-pill {
    position: fixed;
    z-index: 900000;
    width: 38px;
    height: 52px;
    padding: 0;
    background: #0d0e11;
    border: 1px solid rgba(212, 180, 124, 0.36);
    color: #e6be74;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    cursor: pointer;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.54);
    transition: width 0.14s ease, box-shadow 0.14s ease, border-color 0.14s ease;
  }
  .el-restore-pill--left {
    left: 0;
    border-left: none;
    border-radius: 0 6px 6px 0;
  }
  .el-restore-pill--right {
    right: 0;
    border-right: none;
    border-radius: 6px 0 0 6px;
  }
  .el-restore-pill:hover {
    width: 42px;
    border-color: #e6be74;
    box-shadow: 0 0 14px rgba(230, 190, 116, 0.35);
  }
</style>
