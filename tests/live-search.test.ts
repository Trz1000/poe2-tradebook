import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import {
  LiveSearchRegistry,
  computeFolderLiveCounts,
  indexLiveSearchTabsByKey,
  makeLiveSearchKey,
  mergeLocalLiveTabState,
  reportCurrentTabLiveSearch,
  sanitizeLiveSearchTabMap,
  subscribeLiveSearchState
} from "@/lib/services/live-search";
import { FaviconBadgeSync } from "@/lib/services/favicon-badge";
import { PageTitleSync } from "@/lib/services/page-title";
import { STORAGE_KEYS, createMemoryStorage } from "@/lib/services/storage-adapter";
import { detectLiveSearchStatus } from "@/lib/trade/dom";
import { parseTradeLocation } from "@/lib/services/trade-location";
import type {
  BookmarkFolder,
  BookmarkTrade,
  LiveSearchState,
  TradeLocation
} from "@/lib/services/types";

function makeLoc(slug: string, league = "Standard", type: "search" | "exchange" = "search"): TradeLocation {
  return { version: "poe2", type, league, slug };
}

function makeFolder(
  id: string,
  parentId: string | null = null,
  archivedAt: number | null = null
): BookmarkFolder {
  return {
    id,
    title: `Folder ${id}`,
    version: "poe2",
    icon: null,
    parentId,
    order: 0,
    archivedAt,
    createdAt: 0,
    updatedAt: 0
  };
}

function makeTrade(
  id: string,
  folderId: string,
  slug: string,
  archivedAt: number | null = null
): BookmarkTrade {
  return {
    id,
    folderId,
    title: `Trade ${id}`,
    location: makeLoc(slug),
    order: 0,
    completedAt: null,
    archivedAt,
    createdAt: 0,
    updatedAt: 0
  };
}

describe("Live Search keys and sanitization", () => {
  it("makeLiveSearchKey builds stable cross-league keys and handles missing slugs", () => {
    assert.equal(makeLiveSearchKey(null), "");
    assert.equal(makeLiveSearchKey(undefined), "");
    assert.equal(makeLiveSearchKey(makeLoc("")), "");
    assert.equal(makeLiveSearchKey(makeLoc("abc123", "Standard")), "poe2:search:abc123");
    assert.equal(
      makeLiveSearchKey(makeLoc("abc123", "Dawn of the Hunt")),
      "poe2:search:abc123"
    );
    assert.equal(
      makeLiveSearchKey({ version: "poe1", type: "exchange", slug: "xyz" }),
      "poe1:exchange:xyz"
    );
    assert.equal(makeLiveSearchKey(makeLoc("abc123/live", "Standard")), "poe2:search:abc123");
    assert.equal(makeLiveSearchKey(makeLoc(" abc123/ ", "Standard")), "poe2:search:abc123");
  });

  it("sanitizeLiveSearchTabMap keeps valid entries and drops malformed records", () => {
    assert.deepEqual(sanitizeLiveSearchTabMap(null), {});
    assert.deepEqual(sanitizeLiveSearchTabMap([]), {});
    assert.deepEqual(sanitizeLiveSearchTabMap("bad"), {});

    const valid = {
      tabId: 12,
      windowId: 3,
      key: "poe2:search:hh1",
      version: "poe2",
      type: "search",
      slug: "hh1",
      league: "Standard",
      status: "connected",
      updatedAt: 1000
    };

    const sanitized = sanitizeLiveSearchTabMap({
      "12": valid,
      "13": { ...valid, tabId: 13, windowId: null, status: "disconnected" },
      "99": { ...valid, tabId: 14 }, // mismatched entry key
      "-1": { ...valid, tabId: -1 },
      "15": { ...valid, tabId: 15, windowId: 1.5 },
      "16": { ...valid, tabId: 16, version: "poe3" },
      "17": { ...valid, tabId: 17, type: "bulk" },
      "18": { ...valid, tabId: 18, slug: "" },
      "19": { ...valid, tabId: 19, key: "poe2:search:wrong" },
      "20": { ...valid, tabId: 20, status: "none" },
      "21": { ...valid, tabId: 21, updatedAt: Number.NaN },
      "22": { ...valid, tabId: 22, league: 123 },
      "23": null
    });

    assert.deepEqual(Object.keys(sanitized).sort(), ["12", "13"]);
    assert.equal(sanitized["12"].status, "connected");
    assert.equal(sanitized["13"].windowId, null);
    assert.equal(sanitized["13"].status, "disconnected");
  });
});

describe("LiveSearchRegistry concurrency, deduping, ordering, and persistence", () => {
  it("serializes concurrent reports from 5 tabs without dropping updates", async () => {
    const { area } = createMemoryStorage();
    let tick = 100;
    const registry = new LiveSearchRegistry({ store: area, now: () => (tick += 10) });

    await Promise.all([
      registry.reportTab({ tabId: 1, windowId: 1, status: "connected", location: makeLoc("s1") }),
      registry.reportTab({ tabId: 2, windowId: 1, status: "connected", location: makeLoc("s2") }),
      registry.reportTab({ tabId: 3, windowId: 2, status: "disconnected", location: makeLoc("s3") }),
      registry.reportTab({ tabId: 4, windowId: 2, status: "connected", location: makeLoc("s4") }),
      registry.reportTab({ tabId: 5, windowId: 2, status: "connected", location: makeLoc("s5") })
    ]);

    const snap = await registry.getSnapshot();
    assert.equal(Object.keys(snap).length, 5);
    assert.equal(registry.isHydrated(), true);
    assert.equal(registry.hasTabSync(3), true);
    assert.equal(registry.hasTabSync(99), false);

    // Verify persistence and rehydration in a fresh registry instance
    const rehydrated = new LiveSearchRegistry({ store: area });
    const snap2 = await rehydrated.getSnapshot();
    assert.deepEqual(snap2, snap);
  });

  it("deduplicates no-op updates, tracks transitions, and removes tabs cleanly", async () => {
    const { area, data } = createMemoryStorage();
    let setCalls = 0;
    const origSet = area.set.bind(area);
    area.set = async (items) => {
      setCalls += 1;
      await origSet(items);
    };

    let nowMs = 1000;
    const registry = new LiveSearchRegistry({ store: area, now: () => nowMs });

    // Removing unknown tab is a no-op
    assert.equal(await registry.removeTab(999), false);
    await registry.reportTab({ tabId: 999, windowId: 1, status: "none", location: null });
    assert.equal(setCalls, 0);

    await registry.reportTab({
      tabId: 10,
      windowId: 1,
      status: "connected",
      location: makeLoc("ring1", "Standard")
    });
    assert.equal(setCalls, 1);

    // Exact duplicate update should NOT write to storage or bump updatedAt
    nowMs = 2000;
    await registry.reportTab({
      tabId: 10,
      windowId: 1,
      status: "connected",
      location: makeLoc("ring1", "Standard")
    });
    assert.equal(setCalls, 1);
    assert.equal((await registry.getSnapshot())["10"].updatedAt, 1000);

    // Status change writes and updates timestamp
    nowMs = 3000;
    await registry.reportTab({
      tabId: 10,
      windowId: 1,
      status: "disconnected",
      location: makeLoc("ring1", "Standard")
    });
    assert.equal(setCalls, 2);
    assert.equal((await registry.getSnapshot())["10"].status, "disconnected");
    assert.equal((await registry.getSnapshot())["10"].updatedAt, 3000);

    // removeTabs removes only present IDs
    await registry.reportTab({ tabId: 11, windowId: 1, status: "connected", location: makeLoc("belt1") });
    await registry.reportTab({ tabId: 12, windowId: 1, status: "connected", location: makeLoc("boot1") });
    assert.equal(await registry.removeTabs([10, 12, 404]), 2);
    assert.deepEqual(Object.keys(await registry.getSnapshot()), ["11"]);

    await registry.clearAll();
    assert.deepEqual(data.get(STORAGE_KEYS.liveSearchTabs), {});
    assert.deepEqual(await registry.getSnapshot(), {});
  });

  it("orders candidate tabs: other tabs first, connected before disconnected, newest first", async () => {
    const { area } = createMemoryStorage();
    let t = 100;
    const registry = new LiveSearchRegistry({ store: area, now: () => (t += 100) });

    await registry.reportTab({ tabId: 1, windowId: 1, status: "connected", location: makeLoc("dup") }); // 200 (current)
    await registry.reportTab({ tabId: 2, windowId: 1, status: "disconnected", location: makeLoc("dup") }); // 300
    await registry.reportTab({ tabId: 3, windowId: 1, status: "connected", location: makeLoc("dup") }); // 400
    await registry.reportTab({ tabId: 4, windowId: 1, status: "connected", location: makeLoc("dup") }); // 500

    const fromTab1 = await registry.getCandidateTabsForKey("poe2:search:dup", 1);
    assert.deepEqual(
      fromTab1.map((x) => x.tabId),
      [4, 3, 2, 1]
    );

    const fromTab4 = await registry.getCandidateTabsForKey("poe2:search:dup", 4);
    assert.deepEqual(
      fromTab4.map((x) => x.tabId),
      [3, 1, 2, 4]
    );

    assert.deepEqual(await registry.getCandidateTabsForKey("poe2:search:missing", 1), []);
  });
});

describe("Live search aggregation helpers", () => {
  it("indexLiveSearchTabsByKey resolves precedence, counts, inCurrentTab, and otherTabIds", () => {
    const map = {
      "1": {
        tabId: 1,
        windowId: 1,
        key: "poe2:search:a",
        version: "poe2" as const,
        type: "search" as const,
        slug: "a",
        league: "Standard",
        status: "disconnected" as const,
        updatedAt: 500
      },
      "2": {
        tabId: 2,
        windowId: 1,
        key: "poe2:search:a",
        version: "poe2" as const,
        type: "search" as const,
        slug: "a",
        league: "Standard",
        status: "connected" as const,
        updatedAt: 200
      },
      "3": {
        tabId: 3,
        windowId: 1,
        key: "poe2:search:a",
        version: "poe2" as const,
        type: "search" as const,
        slug: "a",
        league: "Standard",
        status: "connected" as const,
        updatedAt: 400
      },
      "4": {
        tabId: 4,
        windowId: 2,
        key: "poe2:search:b",
        version: "poe2" as const,
        type: "search" as const,
        slug: "b",
        league: "Standard",
        status: "disconnected" as const,
        updatedAt: 300
      }
    };

    const indexed = indexLiveSearchTabsByKey(map, 3);
    const infoA = indexed.get("poe2:search:a")!;
    assert.equal(infoA.status, "connected");
    assert.equal(infoA.tabCount, 3);
    assert.equal(infoA.connectedCount, 2);
    assert.equal(infoA.disconnectedCount, 1);
    assert.equal(infoA.inCurrentTab, true);
    assert.deepEqual(infoA.otherTabIds, [2, 1]);

    const infoB = indexed.get("poe2:search:b")!;
    assert.equal(infoB.status, "disconnected");
    assert.equal(infoB.tabCount, 1);
    assert.equal(infoB.inCurrentTab, false);
    assert.deepEqual(infoB.otherTabIds, [4]);
  });

  it("computeFolderLiveCounts rolls up 3 levels, respects showArchived, and survives cycles", () => {
    const folders: BookmarkFolder[] = [
      makeFolder("root", null),
      makeFolder("child", "root"),
      makeFolder("grand", "child"),
      makeFolder("archFolder", null, 12345),
      makeFolder("cycA", "cycB"),
      makeFolder("cycB", "cycA")
    ];

    const trades: BookmarkTrade[] = [
      makeTrade("t1", "root", "s-conn-1"),
      makeTrade("t2", "child", "s-disc-1"),
      makeTrade("t3", "grand", "s-conn-2"),
      makeTrade("t4", "grand", "s-arch", 999),
      makeTrade("t5", "archFolder", "s-conn-3", 999),
      makeTrade("t6", "cycA", "s-conn-4"),
      makeTrade("t7", "cycB", "s-disc-2")
    ];

    const liveByKey = indexLiveSearchTabsByKey(
      {
        "1": {
          tabId: 1,
          windowId: 1,
          key: "poe2:search:s-conn-1",
          version: "poe2",
          type: "search",
          slug: "s-conn-1",
          league: "Standard",
          status: "connected",
          updatedAt: 10
        },
        "2": {
          tabId: 2,
          windowId: 1,
          key: "poe2:search:s-disc-1",
          version: "poe2",
          type: "search",
          slug: "s-disc-1",
          league: "Standard",
          status: "disconnected",
          updatedAt: 10
        },
        "3": {
          tabId: 3,
          windowId: 1,
          key: "poe2:search:s-conn-2",
          version: "poe2",
          type: "search",
          slug: "s-conn-2",
          league: "Standard",
          status: "connected",
          updatedAt: 10
        },
        "4": {
          tabId: 4,
          windowId: 1,
          key: "poe2:search:s-arch",
          version: "poe2",
          type: "search",
          slug: "s-arch",
          league: "Standard",
          status: "connected",
          updatedAt: 10
        },
        "5": {
          tabId: 5,
          windowId: 1,
          key: "poe2:search:s-conn-3",
          version: "poe2",
          type: "search",
          slug: "s-conn-3",
          league: "Standard",
          status: "connected",
          updatedAt: 10
        },
        "6": {
          tabId: 6,
          windowId: 1,
          key: "poe2:search:s-conn-4",
          version: "poe2",
          type: "search",
          slug: "s-conn-4",
          league: "Standard",
          status: "connected",
          updatedAt: 10
        },
        "7": {
          tabId: 7,
          windowId: 1,
          key: "poe2:search:s-disc-2",
          version: "poe2",
          type: "search",
          slug: "s-disc-2",
          league: "Standard",
          status: "disconnected",
          updatedAt: 10
        }
      },
      null
    );

    const activeCounts = computeFolderLiveCounts(folders, trades, liveByKey, false);
    assert.deepEqual(activeCounts.get("grand"), { connected: 1, disconnected: 0 });
    assert.deepEqual(activeCounts.get("child"), { connected: 1, disconnected: 1 });
    assert.deepEqual(activeCounts.get("root"), { connected: 2, disconnected: 1 });
    assert.equal(activeCounts.has("archFolder"), false);
    assert.deepEqual(activeCounts.get("cycA"), { connected: 1, disconnected: 1 });
    assert.deepEqual(activeCounts.get("cycB"), { connected: 1, disconnected: 1 });

    const archivedCounts = computeFolderLiveCounts(folders, trades, liveByKey, true);
    assert.deepEqual(archivedCounts.get("archFolder"), { connected: 1, disconnected: 0 });
    assert.equal(archivedCounts.has("root"), false);
  });
});

describe("FaviconBadgeSync", () => {
  it("detaches original icon links, injects SVG badge, switches states, dedupes, and restores cleanly", () => {
    const { document } = parseHTML(
      `<!doctype html><html><head><link rel="apple-touch-icon" href="/apple.png" /><link rel="shortcut icon" href="/favicon.ico" /><link rel="icon" href="/icon-32.png" /></head><body></body></html>`
    );
    const prevDoc = globalThis.document;
    (globalThis as unknown as { document: Document }).document = document;
    const sync = new FaviconBadgeSync();
    try {
      // Initial "none" is a no-op
      sync.setStatus("none");
      assert.equal(document.querySelectorAll("link[data-ptb-favicon='1']").length, 0);
      assert.equal(document.querySelectorAll("link[rel]").length, 3);

      // Connected detaches original icon links (leaving apple-touch-icon untouched) and inserts badged SVG icon
      sync.setStatus("connected");
      const badgedLinks = document.querySelectorAll<HTMLLinkElement>("link[data-ptb-favicon='1']");
      assert.equal(badgedLinks.length, 1);
      assert.equal(document.querySelectorAll("link[rel]").length, 2);
      assert.ok(document.querySelector("link[rel='apple-touch-icon']"));
      const connectedHref = badgedLinks[0].getAttribute("href") ?? "";
      assert.ok(connectedHref.startsWith("data:image/svg+xml,"));
      assert.ok(decodeURIComponent(connectedHref).includes("#2ee88a"));

      // Repeating same status is a no-op (keeps exact node and href)
      const sameLink = badgedLinks[0];
      sync.setStatus("connected");
      assert.strictEqual(document.querySelector("link[data-ptb-favicon='1']"), sameLink);
      assert.equal(sameLink.getAttribute("href"), connectedHref);

      // Switching connected -> disconnected updates badge color to amber-red
      sync.setStatus("disconnected");
      const disconnectedHref = sameLink.getAttribute("href") ?? "";
      assert.ok(disconnectedHref.startsWith("data:image/svg+xml,"));
      assert.ok(decodeURIComponent(disconnectedHref).includes("#f2623a"));
      assert.notEqual(disconnectedHref, connectedHref);
      assert.equal(document.querySelectorAll("link[rel]").length, 2);

      // Restoring removes badge and re-attaches original icons
      sync.setStatus("none");
      assert.equal(document.querySelectorAll("link[data-ptb-favicon='1']").length, 0);
      const restored = Array.from(document.querySelectorAll("link[rel]"));
      assert.equal(restored.length, 3);
      assert.deepEqual(
        restored.map((el) => el.getAttribute("href")),
        ["/apple.png", "/favicon.ico", "/icon-32.png"]
      );
    } finally {
      sync.stop();
      (globalThis as unknown as { document: Document | undefined }).document = prevDoc;
    }
  });
});

describe("PageTitleSync status callback & expanded detectLiveSearchStatus", () => {
  it("detectLiveSearchStatus skips hidden alerts, detects .results .status disconnects, and falls back to .controls buttons", () => {
    const { document } = parseHTML(`
      <!doctype html>
      <html>
        <body>
          <div class="search-bar">too many live searches in huge search bar</div>
          <div class="alert hidden">Live search disconnected</div>
          <div class="alert" hidden>Disconnected from server</div>
          <div class="alert" style="display: none;">You must be logged in to use live search</div>
          <div class="results"><div class="status">25 results found</div></div>
          <div class="controls"><button class="btn">Deactivate Live Search</button></div>
        </body>
      </html>
    `);

    const searchBar = document.querySelector(".search-bar")!;
    let searchBarRead = false;
    Object.defineProperty(searchBar, "textContent", {
      get() {
        searchBarRead = true;
        return "too many live searches";
      }
    });

    assert.equal(detectLiveSearchStatus(document, "https://www.pathofexile.com/trade2/search/poe2/Standard/x1"), "connected");
    assert.equal(searchBarRead, false, "Must never read .search-bar.textContent");

    const statusEl = document.querySelector(".results .status")!;
    for (const phrase of [
      "Too many live searches",
      "Disconnected from server",
      "You must be logged in to use live search"
    ]) {
      statusEl.textContent = phrase;
      assert.equal(
        detectLiveSearchStatus(document, "https://www.pathofexile.com/trade2/search/poe2/Standard/x1/live"),
        "disconnected",
        `Expected disconnected for phrase: ${phrase}`
      );
      assert.equal(searchBarRead, false);
    }

    // Hidden status node is skipped
    statusEl.classList.add("hidden");
    assert.equal(
      detectLiveSearchStatus(document, "https://www.pathofexile.com/trade2/search/poe2/Standard/x1"),
      "connected"
    );
  });

  it("emits onStatusChange only when status, key, or league changes and exposes getCurrentLiveStatus", async () => {
    const urlA = "https://www.pathofexile.com/trade2/search/poe2/Standard/abc1/live";
    const urlB = "https://www.pathofexile.com/trade2/search/poe2/Standard/abc1";
    const urlC = "https://www.pathofexile.com/trade2/search/poe2/Standard/def2/live";
    const { window, document } = parseHTML(
      "<!doctype html><html><head><title>Trade - Path of Exile</title></head><body><button class='livesearch-btn active'>Deactivate Live Search</button></body></html>"
    );
    let currentHref = urlA;
    Object.defineProperty(window, "location", {
      configurable: true,
      get: () => ({ href: currentHref })
    });

    class FakeMutationObserver {
      observe() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    }

    const prevWin = globalThis.window;
    const prevDoc = globalThis.document;
    const prevMO = globalThis.MutationObserver;
    const prevEvent = globalThis.Event;
    const prevCE = globalThis.CustomEvent;
    (globalThis as unknown as { window: Window }).window = window as unknown as Window;
    (globalThis as unknown as { document: Document }).document = document;
    (globalThis as unknown as { MutationObserver: typeof MutationObserver }).MutationObserver =
      FakeMutationObserver as unknown as typeof MutationObserver;
    (globalThis as unknown as { Event: typeof Event }).Event = window.Event as unknown as typeof Event;
    (globalThis as unknown as { CustomEvent: typeof CustomEvent }).CustomEvent =
      window.CustomEvent as unknown as typeof CustomEvent;

    const events: Array<{ status: LiveSearchState; slug: string }> = [];
    const sync = new PageTitleSync({
      onStatusChange: (status, loc) => {
        events.push({ status, slug: loc?.slug ?? "" });
      }
    });
    const onMetaReq = (ev: Event) => {
      const ce = ev as CustomEvent<{ reqId?: string }>;
      window.dispatchEvent(
        new CustomEvent("ptb:read-search-meta-reply", {
          detail: { reqId: ce.detail?.reqId, meta: null }
        })
      );
    };
    window.addEventListener("ptb:read-search-meta", onMetaReq);

    try {
      sync.start(parseTradeLocation(urlA), [], urlA);
      assert.deepEqual(events, [{ status: "connected", slug: "abc1" }]);
      assert.equal(sync.getCurrentLiveStatus().status, "connected");
      assert.equal(sync.getCurrentLiveStatus().location?.slug, "abc1");

      // Repeated refresh with identical status/key/league does NOT re-emit
      await sync.refresh();
      assert.equal(events.length, 1);

      // Update context with same status and same slug does NOT re-emit
      currentHref = urlB;
      sync.updateContext(parseTradeLocation(urlB), [], urlB);
      assert.equal(events.length, 1);

      // Stop live button -> emits "none"
      const btn = document.querySelector(".livesearch-btn")!;
      btn.className = "livesearch-btn";
      btn.textContent = "Activate Live Search";
      sync.updateContext(parseTradeLocation(urlB), [], urlB);
      assert.deepEqual(events[events.length - 1], { status: "none", slug: "abc1" });

      // Even if activeLocation still held old slug, applyStatusOnly parses fresh window.location.href
      currentHref = urlC;
      btn.className = "livesearch-btn active";
      btn.textContent = "Deactivate Live Search";
      await sync.refresh();
      assert.deepEqual(events[events.length - 1], { status: "connected", slug: "def2" });

      await new Promise((resolve) => setTimeout(resolve, 25));
      sync.stop();
      assert.equal(sync.getCurrentLiveStatus().status, "none");
    } finally {
      window.removeEventListener("ptb:read-search-meta", onMetaReq);
      sync.stop();
      await new Promise((resolve) => setTimeout(resolve, 25));
      (globalThis as unknown as { window: Window | undefined }).window = prevWin;
      (globalThis as unknown as { document: Document | undefined }).document = prevDoc;
      (globalThis as unknown as { MutationObserver: typeof MutationObserver | undefined }).MutationObserver =
        prevMO;
      (globalThis as unknown as { Event: typeof Event }).Event = prevEvent;
      (globalThis as unknown as { CustomEvent: typeof CustomEvent }).CustomEvent = prevCE;
    }
  });

  it("mergeLocalLiveTabState highlights current tab immediately and removes cleanly on none", () => {
    const loc = makeLoc("hh99", "Standard");
    const optimistic = mergeLocalLiveTabState({}, null, "connected", loc);
    assert.equal(optimistic.effectiveTabId, -1);
    const indexed = indexLiveSearchTabsByKey(optimistic.tabs, optimistic.effectiveTabId);
    assert.equal(indexed.get("poe2:search:hh99")?.status, "connected");
    assert.equal(indexed.get("poe2:search:hh99")?.inCurrentTab, true);

    const existing = {
      "42": {
        tabId: 42,
        windowId: 1,
        key: "poe2:search:hh99",
        version: "poe2" as const,
        type: "search" as const,
        slug: "hh99",
        league: "Standard",
        status: "connected" as const,
        updatedAt: 500
      }
    };
    const cleared = mergeLocalLiveTabState(existing, 42, "none", loc);
    assert.deepEqual(cleared.tabs, {});
    assert.equal(cleared.effectiveTabId, 42);
  });

  it("reportCurrentTabLiveSearch clones Svelte-style Proxies and subscribeLiveSearchState prevents stale get-state overwrites", async () => {
    const prevChrome = (globalThis as unknown as { chrome?: unknown }).chrome;
    const onChangedListeners: Array<
      (changes: Record<string, { newValue?: unknown }>, area: string) => void
    > = [];
    let sentLocation: unknown = null;
    const pendingGetState: { resolve: ((resp: unknown) => void) | null } = { resolve: null };

    const fakeChrome = {
      runtime: {
        id: "test-ext-id",
        lastError: null,
        sendMessage(msg: Record<string, unknown>, cb: (resp: unknown) => void) {
          if (msg.type === "livesearch:report") {
            // structuredClone throws if Proxy was not stripped
            sentLocation = structuredClone(msg.location);
            cb({
              ok: true,
              currentTabId: 42,
              tabs: {
                "42": {
                  tabId: 42,
                  windowId: 1,
                  key: "poe2:search:prox1",
                  version: "poe2",
                  type: "search",
                  slug: "prox1",
                  league: "Standard",
                  status: "connected",
                  updatedAt: 100
                }
              }
            });
            return;
          }
          if (msg.type === "livesearch:get-state") {
            pendingGetState.resolve = cb;
          }
        }
      },
      storage: {
        local: {
          async get() {
            return {};
          },
          async set() {},
          async remove() {}
        },
        onChanged: {
          addListener(fn: (changes: Record<string, { newValue?: unknown }>, area: string) => void) {
            onChangedListeners.push(fn);
          },
          removeListener(fn: (changes: Record<string, { newValue?: unknown }>, area: string) => void) {
            const idx = onChangedListeners.indexOf(fn);
            if (idx >= 0) onChangedListeners.splice(idx, 1);
          }
        }
      }
    };
    (globalThis as unknown as { chrome: unknown }).chrome = fakeChrome;

    try {
      const proxiedLoc = new Proxy(makeLoc("prox1/live", "Standard"), {});
      assert.throws(() => structuredClone(proxiedLoc), /DataCloneError|could not be cloned/i);
      const reportRes = await reportCurrentTabLiveSearch("connected", proxiedLoc);
      assert.equal(reportRes?.ok, true);
      assert.equal(reportRes?.currentTabId, 42);
      assert.deepEqual(sentLocation, makeLoc("prox1", "Standard"));

      // Subscribe, fire newer storage change BEFORE slow get-state resolves with empty {}
      const snapshots: Array<{ keys: string[]; tabId: number | null }> = [];
      const unsub = subscribeLiveSearchState((st) => {
        snapshots.push({ keys: Object.keys(st.tabs), tabId: st.currentTabId });
      });

      const liveTabs = {
        "42": {
          tabId: 42,
          windowId: 1,
          key: "poe2:search:prox1",
          version: "poe2",
          type: "search",
          slug: "prox1",
          league: "Standard",
          status: "connected",
          updatedAt: 200
        }
      };
      for (const fn of onChangedListeners) {
        fn({ [STORAGE_KEYS.liveSearchTabs]: { newValue: liveTabs } }, "local");
      }
      pendingGetState.resolve?.({ ok: true, currentTabId: 42, tabs: {} });
      await new Promise((resolve) => setTimeout(resolve, 10));

      assert.deepEqual(snapshots[snapshots.length - 1], { keys: ["42"], tabId: 42 });
      unsub();
    } finally {
      (globalThis as unknown as { chrome: unknown }).chrome = prevChrome;
    }
  });
});
