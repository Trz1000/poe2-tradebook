import type { BookmarkTrade, TradeLocation } from "./types";
import { detectLiveSearchStatus } from "../trade/dom";
import { inferSmartSearchTitle } from "./search-title";

export type LiveSearchState = "connected" | "disconnected" | "none";

const STATUS_DEBOUNCE_MS = 250;

export function formatTabTitleWithLiveStatus(baseTitle: string, status: LiveSearchState): string {
  const cleaned = baseTitle.replace(/^(?:⚡|⚠️)\s+/u, "").trim() || "Path of Exile 2 Trade";
  if (status === "connected") return `⚡ ${cleaned}`;
  if (status === "disconnected") return `⚠️ ${cleaned}`;
  return cleaned;
}

function shouldIgnoreTitleMutation(target: Node): boolean {
  const el = target instanceof Element ? target : target.parentElement;
  if (!el) return true;
  return Boolean(
    el.closest(
      "#poe2-tradebook-sidebar-root, .el-root, .el-portal-menu, .el-toast-container, .el-row-action, .el-affix-actions, .el-equiv-price, .el-legacy-hint, .el-stat-drag-handle, .el-stat-drag-ghost, .el-stat-drop-indicator, .item-popup, .multiselect"
    )
  );
}

export class PageTitleSync {
  private generation = 0;
  private observer: MutationObserver | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private baseTitle = "";
  private activeLocation: TradeLocation | null = null;
  private trades: BookmarkTrade[] = [];

  start(initialLocation: TradeLocation | null, trades: BookmarkTrade[]): void {
    this.activeLocation = initialLocation;
    this.trades = trades;
    this.baseTitle = document.title.replace(/^(?:⚡|⚠️)\s+/u, "").trim();
    void this.refresh();

    this.observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (shouldIgnoreTitleMutation(m.target)) continue;
        this.scheduleStatusCheck();
        return;
      }
    });
    this.observer.observe(document.body, { childList: true, subtree: true });
  }

  updateContext(location: TradeLocation | null, trades: BookmarkTrade[]): void {
    this.activeLocation = location;
    this.trades = trades;
    void this.refresh();
  }

  async refresh(): Promise<void> {
    const gen = ++this.generation;
    const inferred = await inferSmartSearchTitle(this.activeLocation, this.trades);
    if (gen !== this.generation) return; // Guard against stale async title lookups
    if (inferred && inferred !== "Saved search") {
      this.baseTitle = `${inferred} - PoE 2 Trade`;
    }
    this.applyStatusOnly();
  }

  private scheduleStatusCheck(): void {
    if (this.debounceTimer !== null) return;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.applyStatusOnly();
    }, STATUS_DEBOUNCE_MS);
  }

  private applyStatusOnly(): void {
    const status = detectLiveSearchStatus(document);
    const next = formatTabTitleWithLiveStatus(this.baseTitle || document.title, status);
    if (document.title !== next) {
      document.title = next;
    }
  }

  stop(): void {
    this.generation += 1;
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.observer?.disconnect();
    this.observer = null;
  }
}
