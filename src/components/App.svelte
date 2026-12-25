<script lang="ts">
  import { onMount } from "svelte";
  import {
    DEFAULT_SETTINGS,
    type AppSettings,
    type BookmarkFolder,
    type BookmarkTrade,
    type PendingDeleteEntry,
    type PinnedItem,
    type TradeLocation
  } from "@/lib/services/types";
  import { loadSettings, subscribeSettings } from "@/lib/services/settings";
  import {
    loadBookmarks,
    subscribeBookmarks,
    subscribeLastSyncAt
  } from "@/lib/services/bookmarks";
  import { loadPendingDeletes, subscribePendingDeletes } from "@/lib/services/pending-deletes";
  import {
    clearPendingPinHighlight,
    consumePendingPinHighlight,
    loadPinnedItems,
    subscribePinnedItems
  } from "@/lib/services/pinned-items";
  import {
    getActiveTradeLocation,
    subscribeLocationChange
  } from "@/lib/services/trade-location";
  import { inferSmartSearchTitle } from "@/lib/services/search-title";
  import { PageTitleSync } from "@/lib/services/page-title";
  import { ResultActionsCoordinator } from "@/lib/features/result-actions";
  import type { AffixPlanStatus } from "@/lib/features/affix-planner";
  import { showHostToast } from "@/lib/services/flash";
  import { t } from "@/lib/i18n/en";
  import SidebarShell from "./layout/SidebarShell.svelte";

  let settings = $state<AppSettings>({ ...DEFAULT_SETTINGS });
  let folders = $state<BookmarkFolder[]>([]);
  let trades = $state<BookmarkTrade[]>([]);
  let pins = $state<PinnedItem[]>([]);
  let pendingDeletes = $state<PendingDeleteEntry[]>([]);
  let lastSyncAt = $state<number | null>(null);
  let activeLocation = $state<TradeLocation | null>(getActiveTradeLocation());

  const coordinator = new ResultActionsCoordinator();
  const titleSync = new PageTitleSync();

  onMount(() => {
    let hlObserver: MutationObserver | null = null;
    let hlTimer: ReturnType<typeof setTimeout> | null = null;

    const stopHighlightWatcher = () => {
      if (hlTimer !== null) {
        clearTimeout(hlTimer);
        hlTimer = null;
      }
      if (hlObserver) {
        hlObserver.disconnect();
        hlObserver = null;
      }
    };

    const tryApplyHighlight = (): boolean => {
      const targetId = consumePendingPinHighlight();
      if (!targetId) {
        stopHighlightWatcher();
        return false;
      }
      const row = document.querySelector<HTMLElement>(`.row[data-id="${CSS.escape(targetId)}"]`);
      if (!row) return false;
      clearPendingPinHighlight();
      stopHighlightWatcher();
      row.scrollIntoView({ block: "center", behavior: "smooth" });
      row.classList.remove("el-pinned-glow");
      void row.offsetWidth;
      row.classList.add("el-pinned-glow");
      setTimeout(() => row.classList.remove("el-pinned-glow"), 2100);
      return true;
    };

    const startHighlightWatcherIfNeeded = () => {
      stopHighlightWatcher();
      if (!consumePendingPinHighlight()) return;
      if (tryApplyHighlight()) return;
      hlObserver = new MutationObserver(() => {
        tryApplyHighlight();
      });
      hlObserver.observe(document.body, { childList: true, subtree: true });
      hlTimer = setTimeout(stopHighlightWatcher, 15_000);
    };

    void loadSettings();
    void loadBookmarks();
    void loadPinnedItems();
    void loadPendingDeletes();

    coordinator.start();
    titleSync.start(activeLocation, trades);

    let hasLoadedResultSettings = false;
    let prevResultSig = "";
    const getResultSig = (s: AppSettings) =>
      [
        s.showPinnedItems ? "1" : "0",
        s.showPoe2CopyButton ? "1" : "0",
        s.showPoedbButton ? "1" : "0",
        s.showMagebloodLegacyDescriptions ? "1" : "0",
        s.showEquivalentPricing ? "1" : "0",
        s.showResultActions ? "1" : "0"
      ].join("|");

    const unsubSettings = subscribeSettings((next) => {
      settings = next;
      const nextSig = getResultSig(next);
      if (!hasLoadedResultSettings || nextSig !== prevResultSig) {
        hasLoadedResultSettings = true;
        prevResultSig = nextSig;
        coordinator.onSettingsOrLeagueChanged(next);
      }
    });
    const unsubBookmarks = subscribeBookmarks((snap) => {
      folders = snap.folders;
      trades = snap.trades;
      titleSync.updateContext(activeLocation, trades);
    });
    const unsubPins = subscribePinnedItems((list) => {
      pins = list;
    });
    const unsubDeletes = subscribePendingDeletes((list) => {
      pendingDeletes = list;
    });
    const unsubSync = subscribeLastSyncAt((ts) => {
      lastSyncAt = ts;
    });
    const unsubLoc = subscribeLocationChange((loc, url) => {
      activeLocation = loc;
      coordinator.onSettingsOrLeagueChanged(settings);
      titleSync.updateContext(loc, trades, url);
      startHighlightWatcherIfNeeded();
    });

    // Listen for MAIN-world direct affix "+" / "−" action results
    const onAffixActionResult = (ev: Event) => {
      const ce = ev as CustomEvent<{
        action?: "add" | "exclude";
        status?: AffixPlanStatus;
        moved?: boolean;
      }>;
      const action = ce.detail?.action === "exclude" ? "exclude" : "add";
      const status = ce.detail?.status ?? "unavailable";
      if (status === "complete") {
        const key = ce.detail?.moved
          ? action === "exclude"
            ? "searchTools.status.movedToExclude"
            : "searchTools.status.movedToAdd"
          : action === "exclude"
            ? "searchTools.status.excluded"
            : "searchTools.status.added";
        showHostToast(t(key), "success");
        return;
      }
      if (status === "duplicate") {
        showHostToast(
          t(
            action === "exclude"
              ? "searchTools.status.duplicateExclude"
              : "searchTools.status.duplicateAdd"
          ),
          "info"
        );
        return;
      }
      const key = `searchTools.status.${status}` as const;
      showHostToast(t(key), "alert");
    };

    window.addEventListener("ptb:affix-action-result", onAffixActionResult);

    // Only observe document.body when there is an active pending pin jump highlight
    startHighlightWatcherIfNeeded();

    return () => {
      coordinator.stop();
      titleSync.stop();
      stopHighlightWatcher();
      unsubSettings();
      unsubBookmarks();
      unsubPins();
      unsubDeletes();
      unsubSync();
      unsubLoc();
      window.removeEventListener("ptb:affix-action-result", onAffixActionResult);
    };
  });
</script>

<SidebarShell
  {settings}
  {folders}
  {trades}
  {pins}
  {pendingDeletes}
  {lastSyncAt}
  {activeLocation}
  suggestTradeTitle={() => inferSmartSearchTitle(activeLocation, trades)}
/>
