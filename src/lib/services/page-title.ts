import type { BookmarkTrade, LiveSearchState, TradeLocation } from "./types";
import { detectLiveSearchStatus } from "../trade/dom";
import { SELECTORS } from "../trade/selectors";
import { makeLiveSearchKey } from "./live-search";
import { isSameTradeSlug, parseTradeLocation } from "./trade-location";
import { inferSmartSearchTitle } from "./search-title";

export type { LiveSearchState } from "./types";

const DEFAULT_SITE_TITLE = "Path of Exile 2 Trade";
const STATUS_DEBOUNCE_MS = 250;
const TITLE_MUTATION_THROTTLE_MS = 100;
const HYDRATION_RETRY_DELAYS_MS = [350, 1000, 2500, 5000] as const;
const POST_NAV_RECHECK_MS = 700;

export function parseWoopCount(title: string): number | null {
  const match = title.match(/^\((\d+)\)\s+/);
  if (!match) return null;
  const count = Number.parseInt(match[1], 10);
  return Number.isInteger(count) && count > 0 ? count : null;
}

export function stripTabTitlePrefixes(title: string): string {
  let current = title.trim();
  while (current) {
    const next = current
      .replace(/^\(\d+\)\s+/, "")
      .replace(/^(?:⚡|⚠️)(?:\s+|$)/u, "")
      .trim();
    if (next === current) break;
    current = next;
  }
  return current;
}

export function formatTabTitleWithLiveStatus(
  baseTitle: string,
  status: LiveSearchState,
  woopCount: number | null = null
): string {
  const cleaned = stripTabTitlePrefixes(baseTitle) || DEFAULT_SITE_TITLE;
  const countPrefix =
    status !== "none" && woopCount !== null && Number.isInteger(woopCount) && woopCount > 0
      ? `(${woopCount}) `
      : "";
  return `${countPrefix}${cleaned}`;
}

function sanitizeDefaultSiteTitle(rawTitle: string): string {
  const cleaned = stripTabTitlePrefixes(rawTitle);
  if (!cleaned) return DEFAULT_SITE_TITLE;
  if (/^(?:https?:\/\/)?(?:www\.)?pathofexile2?\.com(?:\/|$)/i.test(cleaned)) {
    return DEFAULT_SITE_TITLE;
  }
  if (/^just a moment(?:\.\.\.|…)?$/i.test(cleaned)) {
    return DEFAULT_SITE_TITLE;
  }
  if (/ - PoE 2 Trade$/i.test(cleaned)) {
    return DEFAULT_SITE_TITLE;
  }
  return cleaned;
}

function getCurrentWindowUrl(): string {
  if (typeof window === "undefined") return "";
  const href = window.location?.href ?? "";
  if (!href || href === "about:blank") return "";
  return href;
}

function shouldIgnoreTitleMutation(target: Node): boolean {
  const el = target.nodeType === 1 ? (target as Element) : target.parentElement;
  if (!el) return true;
  return Boolean(
    el.closest(
      "#poe2-tradebook-sidebar-root, .el-root, .el-portal-menu, .el-affix-pill, .el-toast-container, .el-row-action, .el-affix-actions, .el-equiv-price, .el-legacy-hint, .el-stat-drag-handle, .el-stat-drag-ghost, .el-stat-drop-indicator, .item-popup, .multiselect"
    )
  );
}

export class PageTitleSync {
  private running = false;
  private generation = 0;
  private bodyObserver: MutationObserver | null = null;
  private titleObserver: MutationObserver | null = null;
  private headObserver: MutationObserver | null = null;
  private liveBtnObserver: MutationObserver | null = null;
  private observedTitleEl: Element | null = null;
  private observedLiveEls: Element[] = [];
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private titleThrottleTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingTitleReapply = false;
  private lastTitleEnforceAt = 0;
  private hydrationRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private hydrationRetryIndex = 0;
  private postNavRecheckTimer: ReturnType<typeof setTimeout> | null = null;
  private defaultSiteTitle = DEFAULT_SITE_TITLE;
  private customTitle: string | null = null;
  private customTitleSlug: string | null = null;
  private resolvedSlug: string | null = null;
  private woopCount: number | null = null;
  private lastAppliedTitle = "";
  private activeLocation: TradeLocation | null = null;
  private activeUrl = "";
  private trades: BookmarkTrade[] = [];
  private readonly onStatusChange?: (status: LiveSearchState, location: TradeLocation | null) => void;
  private lastReportedSig = "";
  private lastLiveStatus: LiveSearchState = "none";
  private lastLiveLocation: TradeLocation | null = null;

  constructor(options?: {
    onStatusChange?: (status: LiveSearchState, location: TradeLocation | null) => void;
  }) {
    this.onStatusChange = options?.onStatusChange;
  }

  getCurrentLiveStatus(): { status: LiveSearchState; location: TradeLocation | null } {
    return { status: this.lastLiveStatus, location: this.lastLiveLocation ?? this.activeLocation };
  }

  private readonly onBridgeReady = () => {
    if (!this.running) return;
    void this.refresh({ allowRetries: true });
  };

  private readonly onPageResume = () => {
    if (!this.running) return;
    this.handlePageResume();
  };

  private readonly onVisibilityChange = () => {
    if (!this.running || document.hidden) return;
    this.handlePageResume();
  };

  start(initialLocation: TradeLocation | null, trades: BookmarkTrade[], initialUrl?: string): void {
    if (this.running) {
      this.stop();
    }
    this.running = true;
    this.activeLocation = initialLocation;
    this.activeUrl = initialUrl ?? getCurrentWindowUrl();
    this.trades = trades;
    this.customTitle = null;
    this.customTitleSlug = null;
    this.resolvedSlug = null;
    this.hydrationRetryIndex = 0;
    this.lastTitleEnforceAt = 0;
    this.pendingTitleReapply = false;
    this.lastReportedSig = "";
    this.lastLiveStatus = "none";
    this.lastLiveLocation = null;
    this.defaultSiteTitle = sanitizeDefaultSiteTitle(document.title);
    this.woopCount = parseWoopCount(document.title);

    this.applyStatusOnly();
    this.attachObservers();
    this.attachListeners();
    void this.refresh({ allowRetries: true });
  }

  updateContext(location: TradeLocation | null, trades: BookmarkTrade[], url?: string): void {
    const slugChanged = (this.activeLocation?.slug ?? "") !== (location?.slug ?? "");
    this.activeLocation = location;
    this.activeUrl = url ?? (getCurrentWindowUrl() || this.activeUrl);
    this.trades = trades;

    if (slugChanged) {
      this.resolvedSlug = null;
      this.woopCount = null;
      this.hydrationRetryIndex = 0;
      this.clearHydrationRetryTimer();
      this.clearPostNavRecheckTimer();
      if (!location?.slug) {
        this.customTitle = null;
        this.customTitleSlug = null;
      }
    }

    if (this.running) {
      this.attachObservers();
      this.applyStatusOnly();
    }
    void this.refresh({ allowRetries: true, slugChanged });
  }

  async refresh(options?: { allowRetries?: boolean; slugChanged?: boolean }): Promise<void> {
    const gen = ++this.generation;
    const targetLocation = this.activeLocation;
    const targetSlug = targetLocation?.slug ?? "";
    const isBookmarkMatch = this.trades.some((t) => isSameTradeSlug(t.location, targetLocation));

    const inferred = await inferSmartSearchTitle(targetLocation, this.trades);
    if (gen !== this.generation || !this.running) return;

    if (inferred && inferred !== "Saved search") {
      this.customTitle = `${inferred} - PoE 2 Trade`;
      this.customTitleSlug = targetSlug || "__page__";
      this.resolvedSlug = targetSlug || "__page__";
      this.hydrationRetryIndex = 0;
      this.clearHydrationRetryTimer();
      if (options?.slugChanged && !isBookmarkMatch && targetSlug && this.running) {
        this.clearPostNavRecheckTimer();
        this.postNavRecheckTimer = setTimeout(() => {
          this.postNavRecheckTimer = null;
          if (!this.running) return;
          void this.refresh();
        }, POST_NAV_RECHECK_MS);
      }
    } else {
      if (!targetSlug || options?.slugChanged || this.customTitleSlug !== targetSlug) {
        this.customTitle = null;
        this.customTitleSlug = null;
      }
      if (options?.allowRetries && targetSlug && this.running) {
        this.scheduleHydrationRetry();
      }
    }
    this.applyStatusOnly();
  }

  private needsTitleResolution(): boolean {
    const targetSlug = this.activeLocation?.slug ?? "";
    if (!targetSlug) return false;
    return this.resolvedSlug !== targetSlug;
  }

  private attachObservers(): void {
    if (!this.running) return;
    this.attachHeadObserver();
    this.attachTitleObserver();
    this.attachLiveBtnObserver();
    if (!this.bodyObserver && document.body) {
      this.bodyObserver = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (shouldIgnoreTitleMutation(m.target)) continue;
          this.scheduleStatusCheck();
          return;
        }
      });
      this.bodyObserver.observe(document.body, { childList: true, subtree: true });
    }
  }

  private attachHeadObserver(): void {
    if (this.headObserver || !document.head || !this.running) return;
    this.headObserver = new MutationObserver(() => {
      if (!this.running) return;
      this.attachTitleObserver();
      if (document.title !== this.lastAppliedTitle) {
        this.onTitleMutation();
      }
    });
    this.headObserver.observe(document.head, { childList: true });
  }

  private attachTitleObserver(): void {
    const titleEl = document.querySelector("title");
    if (titleEl === this.observedTitleEl && this.titleObserver) return;
    this.titleObserver?.disconnect();
    this.titleObserver = null;
    this.observedTitleEl = null;
    if (!titleEl || !this.running) return;
    this.titleObserver = new MutationObserver(() => this.onTitleMutation());
    this.titleObserver.observe(titleEl, {
      childList: true,
      characterData: true,
      subtree: true
    });
    this.observedTitleEl = titleEl;
  }

  private attachLiveBtnObserver(): void {
    const targets: Element[] = [];
    const btn = document.querySelector(SELECTORS.liveSearchStatusBtn);
    if (btn) targets.push(btn);
    const extraEls = document.querySelectorAll(".livesearch-status, .results .status, .resultset .status");
    for (const el of extraEls) {
      if (!targets.includes(el)) targets.push(el);
    }

    const sameTargets =
      targets.length === this.observedLiveEls.length &&
      targets.every((el, idx) => el === this.observedLiveEls[idx]);
    if (sameTargets && (targets.length === 0 || this.liveBtnObserver)) return;

    this.liveBtnObserver?.disconnect();
    this.liveBtnObserver = null;
    this.observedLiveEls = [];
    if (targets.length === 0 || !this.running) return;
    this.liveBtnObserver = new MutationObserver(() => {
      if (!this.running) return;
      this.applyStatusOnly();
    });
    for (const target of targets) {
      this.liveBtnObserver.observe(target, {
        attributes: true,
        attributeFilter: ["class"],
        characterData: true,
        childList: true,
        subtree: true
      });
    }
    this.observedLiveEls = targets;
  }

  private attachListeners(): void {
    if (typeof window !== "undefined") {
      window.addEventListener("ptb:bridge-ready", this.onBridgeReady);
      window.addEventListener("focus", this.onPageResume);
      window.addEventListener("pageshow", this.onPageResume);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.onVisibilityChange);
    }
  }

  private detachListeners(): void {
    if (typeof window !== "undefined") {
      window.removeEventListener("ptb:bridge-ready", this.onBridgeReady);
      window.removeEventListener("focus", this.onPageResume);
      window.removeEventListener("pageshow", this.onPageResume);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.onVisibilityChange);
    }
  }

  private onTitleMutation(): void {
    if (!this.running) return;
    if (document.title === this.lastAppliedTitle) return;
    this.woopCount = parseWoopCount(document.title);
    const now = Date.now();
    const elapsed = now - this.lastTitleEnforceAt;
    if (this.titleThrottleTimer === null && elapsed >= TITLE_MUTATION_THROTTLE_MS) {
      this.lastTitleEnforceAt = now;
      this.applyStatusOnly();
      return;
    }
    this.pendingTitleReapply = true;
    if (this.titleThrottleTimer === null) {
      const remaining = Math.max(0, TITLE_MUTATION_THROTTLE_MS - elapsed);
      this.titleThrottleTimer = setTimeout(() => {
        this.titleThrottleTimer = null;
        if (!this.running || !this.pendingTitleReapply) return;
        this.pendingTitleReapply = false;
        this.lastTitleEnforceAt = Date.now();
        if (document.title !== this.lastAppliedTitle) {
          this.woopCount = parseWoopCount(document.title);
        }
        this.applyStatusOnly();
      }, remaining);
    }
  }

  private scheduleStatusCheck(): void {
    if (this.debounceTimer !== null) return;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (!this.running) return;
      this.attachLiveBtnObserver();
      this.applyStatusOnly();
      if (this.needsTitleResolution()) {
        void this.refresh();
      }
    }, STATUS_DEBOUNCE_MS);
  }

  private scheduleHydrationRetry(): void {
    if (!this.running || this.hydrationRetryTimer !== null) return;
    if (this.hydrationRetryIndex >= HYDRATION_RETRY_DELAYS_MS.length) return;
    const delay = HYDRATION_RETRY_DELAYS_MS[this.hydrationRetryIndex];
    this.hydrationRetryIndex += 1;
    this.hydrationRetryTimer = setTimeout(() => {
      this.hydrationRetryTimer = null;
      if (!this.running || !this.needsTitleResolution()) return;
      void this.refresh({ allowRetries: true });
    }, delay);
  }

  private clearHydrationRetryTimer(): void {
    if (this.hydrationRetryTimer !== null) {
      clearTimeout(this.hydrationRetryTimer);
      this.hydrationRetryTimer = null;
    }
  }

  private clearPostNavRecheckTimer(): void {
    if (this.postNavRecheckTimer !== null) {
      clearTimeout(this.postNavRecheckTimer);
      this.postNavRecheckTimer = null;
    }
  }

  private handlePageResume(): void {
    this.attachTitleObserver();
    this.attachLiveBtnObserver();
    if (document.title !== this.lastAppliedTitle) {
      this.woopCount = parseWoopCount(document.title);
    }
    this.applyStatusOnly();
    if (this.needsTitleResolution()) {
      void this.refresh({ allowRetries: true });
    }
  }

  private applyStatusOnly(): void {
    const currentUrl = getCurrentWindowUrl() || this.activeUrl;
    const status = detectLiveSearchStatus(document, currentUrl);
    const parsedFromUrl = currentUrl ? parseTradeLocation(currentUrl) : null;
    const rawLocation = parsedFromUrl ?? this.activeLocation;
    const effectiveLocation: TradeLocation | null = rawLocation
      ? {
          version: rawLocation.version,
          type: rawLocation.type,
          league: rawLocation.league,
          slug: rawLocation.slug
        }
      : null;

    this.lastLiveStatus = status;
    this.lastLiveLocation = effectiveLocation;
    if (status === "none") {
      this.woopCount = null;
    }
    const next = formatTabTitleWithLiveStatus(
      this.customTitle || this.defaultSiteTitle,
      status,
      this.woopCount
    );
    this.lastAppliedTitle = next;
    if (document.title !== next) {
      document.title = next;
    }
    if (this.running) {
      const sig = `${status}|${makeLiveSearchKey(effectiveLocation)}|${effectiveLocation?.league ?? ""}`;
      if (sig !== this.lastReportedSig) {
        this.lastReportedSig = sig;
        this.onStatusChange?.(status, effectiveLocation);
      }
    }
    if (this.running && !this.observedTitleEl) {
      this.attachTitleObserver();
    }
  }

  stop(): void {
    this.running = false;
    this.generation += 1;
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.titleThrottleTimer !== null) {
      clearTimeout(this.titleThrottleTimer);
      this.titleThrottleTimer = null;
    }
    this.pendingTitleReapply = false;
    this.clearHydrationRetryTimer();
    this.clearPostNavRecheckTimer();
    this.bodyObserver?.disconnect();
    this.bodyObserver = null;
    this.titleObserver?.disconnect();
    this.titleObserver = null;
    this.headObserver?.disconnect();
    this.headObserver = null;
    this.liveBtnObserver?.disconnect();
    this.liveBtnObserver = null;
    this.observedTitleEl = null;
    this.observedLiveEls = [];
    this.customTitleSlug = null;
    this.lastAppliedTitle = "";
    this.lastReportedSig = "";
    this.lastLiveStatus = "none";
    this.lastLiveLocation = null;
    this.detachListeners();
  }
}
