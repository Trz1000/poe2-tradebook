import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import {
  formatTabTitleWithLiveStatus,
  PageTitleSync,
  parseWoopCount,
  stripTabTitlePrefixes
} from "@/lib/services/page-title";
import { detectLiveSearchStatus, extractDomFallbackSearchTitle } from "@/lib/trade/dom";
import {
  formatCategoryOption,
  formatRarityOption,
  formatSearchTitle
} from "@/lib/services/search-title";
import {
  decorateMagebloodLegacies,
  findLegacyDescription,
  MAGEBLOOD_LEGACY_DESCRIPTIONS,
  removeMagebloodLegacyHints
} from "@/lib/features/mageblood-legacy";
import { formatPoE2ItemForPoB2 } from "@/lib/features/copy-item-pob2";
import {
  buildTradeUrl,
  isLiveSearchUrl,
  openUrlsStaggered,
  parseTradeLocation,
  shouldConfirmOpenAll,
  subscribeLocationChange
} from "@/lib/services/trade-location";
import type { BookmarkTrade, TradeLocation } from "@/lib/services/types";

describe("Page Title, Mageblood Legacies, and Trade Location", () => {
  it("keeps tab titles clean without emoji prefixes while stripping legacy ⚡/⚠️ badges", () => {
    assert.equal(formatTabTitleWithLiveStatus("Jewels - PoE 2 Trade", "connected"), "Jewels - PoE 2 Trade");
    assert.equal(
      formatTabTitleWithLiveStatus("⚡ Jewels - PoE 2 Trade", "disconnected"),
      "Jewels - PoE 2 Trade"
    );
    assert.equal(formatTabTitleWithLiveStatus("⚠️ Jewels - PoE 2 Trade", "none"), "Jewels - PoE 2 Trade");
  });

  it("formats PoE 2 category, rarity, and search titles cleanly", () => {
    assert.equal(formatCategoryOption("armour.boots"), "Boots");
    assert.equal(formatCategoryOption("weapon.warstaff"), "Quarterstaff");
    assert.equal(formatCategoryOption("armour.cloak", "Any Cloak"), "Cloak");
    assert.equal(formatCategoryOption("armour.cloak", "Any"), "Cloak");
    assert.equal(formatCategoryOption("jewel.time_lost"), "Time Lost");
    assert.equal(formatCategoryOption("armour.heavyBoots"), "Heavy Boots");
    assert.equal(formatCategoryOption("any"), "");
    assert.equal(formatCategoryOption("toString"), "To String");

    assert.equal(formatRarityOption("nonunique"), "Non-Unique");
    assert.equal(formatRarityOption("uniquefoil"), "Unique (Foil)");
    assert.equal(formatRarityOption("custom_tier", "Any Mythic"), "Mythic");
    assert.equal(formatRarityOption("any_custom"), "Custom");
    assert.equal(formatRarityOption("any"), "");

    assert.equal(formatSearchTitle({ category: "armour.boots", rarity: "nonunique" }), "Boots · Non-Unique");
    assert.equal(formatSearchTitle({ name: "Headhunter", type: "Heavy Belt" }), "Headhunter Heavy Belt");
    assert.equal(
      formatSearchTitle({ name: "Headhunter Heavy Belt", type: "Heavy Belt" }),
      "Headhunter Heavy Belt"
    );
    assert.equal(
      formatSearchTitle({ name: "Mageblood", type: "Utility Belt", rarity: "uniquefoil" }),
      "Mageblood Utility Belt · Foil"
    );
    assert.equal(formatSearchTitle({ type: "Portent Amulet", rarity: "nonunique" }), "Portent Amulet · Non-Unique");
    assert.equal(formatSearchTitle({ term: "Breachstone", rarity: "rare" }), "Breachstone · Rare");
    assert.equal(formatSearchTitle({ rarity: "unique" }), "Unique");
    assert.equal(formatSearchTitle({}), "");
  });

  it("covers all 14 verified PoE 2 Mageblood Legacy of X effects", () => {
    assert.equal(Object.keys(MAGEBLOOD_LEGACY_DESCRIPTIONS).length, 14);
    assert.ok(findLegacyDescription("Legacy of Quicksilver")?.includes("30% increased Movement Speed"));
    assert.ok(findLegacyDescription("Legacy of Ruby")?.includes("+5% to Maximum Fire Resistance"));
    assert.equal(findLegacyDescription("+20 to Strength"), null);
  });

  it("renders Mageblood Legacy descriptions as inline subtext directly below each mod without leaking into PoB2 copy", () => {
    const { document } = parseHTML(`
      <div class="row">
        <div class="item-popup item-popup--unique">
          <div class="item-popup__header-line">Mageblood</div>
          <div class="item-popup__header-line">Utility Belt</div>
          <div class="item-popup__content">
            <div class="item-mod"><span>Legacy of Stibnite</span></div>
            <div class="item-mod"><span>Legacy of Sapphire</span></div>
            <div class="item-mod"><span>Legacy of Sapphire</span></div>
            <div class="item-mod"><span>Legacy of Jade</span></div>
            <div class="item-mod"><span>All Mage’s Legacies have 31% increased effect per duplicate Mage’s Legacy you have</span></div>
          </div>
        </div>
      </div>
    `);
    const prevDoc = globalThis.document;
    (globalThis as unknown as { document: Document }).document = document;
    try {
      const row = document.querySelector<HTMLElement>(".row")!;
      decorateMagebloodLegacies(row);
      decorateMagebloodLegacies(row); // idempotent on repeat calls

      const hints = Array.from(row.querySelectorAll(".el-legacy-hint"));
      assert.equal(hints.length, 5);
      // 1 duplicate @ 31% => floor(150*1.31)=196, floor(60*1.31)=78, floor(5*1.31)=6, floor(2000*1.31)=2620
      assert.equal(hints[0].textContent, "196% increased Evasion Rating");
      assert.equal(hints[1].textContent, "+78% to Cold Resistance and +6% to Maximum Cold Resistance");
      assert.equal(hints[2].textContent, "Duplicate — does not stack (+31% effect to all Legacies)");
      assert.equal(hints[2].classList.contains("el-legacy-hint--dup"), true);
      assert.equal(hints[3].textContent, "+2620 to Evasion Rating");
      assert.equal(hints[4].textContent, "1 duplicate · +31% total increased effect");
      assert.equal(hints[4].classList.contains("el-legacy-hint--summary"), true);

      // Subtext must sit directly after each mod, not inside it, and must not leak into PoB2 copy
      const mods = row.querySelectorAll(".item-mod");
      assert.strictEqual(mods[0].nextElementSibling, hints[0]);
      assert.strictEqual(mods[2].nextElementSibling, hints[2]);
      assert.strictEqual(mods[4].nextElementSibling, hints[4]);
      const pob2 = formatPoE2ItemForPoB2(row);
      assert.ok(pob2.includes("Legacy of Stibnite"));
      assert.equal(pob2.includes("196% increased Evasion Rating"), false);
      assert.equal(pob2.includes("Duplicate — does not stack"), false);

      removeMagebloodLegacyHints(row);
      assert.equal(row.querySelectorAll(".el-legacy-hint").length, 0);
      assert.equal(mods[0].getAttribute("data-el-legacy-bound"), null);
    } finally {
      (globalThis as unknown as { document: Document | undefined }).document = prevDoc;
    }
  });

  it("scales Mageblood math for multiple duplicates (two pairs, 4x stack) and preserves Sulphur's fixed 2.5m radius", () => {
    const { document } = parseHTML(`
      <div class="row" id="pairs">
        <div class="item-mod">Legacy of Quicksilver</div>
        <div class="item-mod">Legacy of Quicksilver</div>
        <div class="item-mod">Legacy of Sulphur</div>
        <div class="item-mod">Legacy of Sulphur</div>
        <div class="item-mod">All Mage's Legacies have 40% increased effect per duplicate Mage's Legacy you have</div>
      </div>
      <div class="row" id="quad">
        <div class="item-mod">Legacy of Gold</div>
        <div class="item-mod">Legacy of Gold</div>
        <div class="item-mod">Legacy of Gold</div>
        <div class="item-mod">Legacy of Gold</div>
        <div class="item-mod">All Mage's Legacies have 50% increased effect per duplicate Mage's Legacy you have</div>
      </div>
    `);
    const prevDoc = globalThis.document;
    (globalThis as unknown as { document: Document }).document = document;
    try {
      const pairs = document.querySelector<HTMLElement>("#pairs")!;
      decorateMagebloodLegacies(pairs);
      const pairHints = Array.from(pairs.querySelectorAll(".el-legacy-hint")).map((h) => h.textContent);
      // 2 duplicates * 40% = +80%: Quicksilver 30*1.8=54%, Sulphur 60*1.8=108% (2.5m unchanged)
      assert.deepEqual(pairHints, [
        "54% increased Movement Speed",
        "Duplicate — does not stack (+40% effect to all Legacies)",
        "108% increased Damage, and creates Consecrated Ground within 2.5 metres",
        "Duplicate — does not stack (+40% effect to all Legacies)",
        "2 duplicates · +80% total increased effect"
      ]);

      const quad = document.querySelector<HTMLElement>("#quad")!;
      decorateMagebloodLegacies(quad);
      const quadHints = Array.from(quad.querySelectorAll(".el-legacy-hint")).map((h) => h.textContent);
      // 3 duplicates * 50% = +150%: Gold floor(45*250/100)=112%
      assert.deepEqual(quadHints, [
        "112% increased Rarity of Items found",
        "Duplicate — does not stack (+50% effect to all Legacies)",
        "Duplicate — does not stack (+50% effect to all Legacies)",
        "Duplicate — does not stack (+50% effect to all Legacies)",
        "3 duplicates · +150% total increased effect"
      ]);
    } finally {
      (globalThis as unknown as { document: Document | undefined }).document = prevDoc;
    }
  });

  it("parses PoE 2 trade URLs and rewrites leagues cleanly", () => {
    const loc = parseTradeLocation("https://www.pathofexile.com/trade2/search/poe2/Standard/abc123");
    assert.deepEqual(loc, {
      version: "poe2",
      type: "search",
      league: "Standard",
      slug: "abc123"
    });
    assert.equal(
      buildTradeUrl(loc!, "Conquerors of Wraeclast"),
      "https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast/abc123"
    );
  });

  it("guards open-all confirmation threshold and staggers batch tab opens", async () => {
    for (let n = 0; n <= 5; n += 1) {
      assert.equal(shouldConfirmOpenAll(n), false, `count ${n} should not require confirm`);
    }
    assert.equal(shouldConfirmOpenAll(6), true);
    assert.equal(shouldConfirmOpenAll(12), true);

    const events: string[] = [];
    const urls = ["https://example.com/1", "https://example.com/2", "https://example.com/3"];
    await openUrlsStaggered(
      urls,
      (url) => {
        events.push(`open:${url}`);
      },
      250,
      async (ms) => {
        events.push(`sleep:${ms}`);
      }
    );
    assert.deepEqual(events, [
      "open:https://example.com/1",
      "sleep:250",
      "open:https://example.com/2",
      "sleep:250",
      "open:https://example.com/3"
    ]);

    const emptyEvents: string[] = [];
    await openUrlsStaggered(
      [],
      (url) => {
        emptyEvents.push(`open:${url}`);
      },
      250,
      async (ms) => {
        emptyEvents.push(`sleep:${ms}`);
      }
    );
    assert.deepEqual(emptyEvents, []);
  });

  it("identifies live search URLs accurately across PoE 2 and PoE 1 formats", () => {
    assert.equal(
      isLiveSearchUrl("https://www.pathofexile.com/trade2/search/poe2/Standard/abc123/live"),
      true
    );
    assert.equal(
      isLiveSearchUrl("https://pathofexile.com/trade2/exchange/poe2/Dawn%20of%20the%20Hunt/xyz/LIVE?sort=price"),
      true
    );
    assert.equal(
      isLiveSearchUrl("https://www.pathofexile2.com/trade/search/Standard/abc123/live/"),
      true
    );
    assert.equal(
      isLiveSearchUrl("https://www.pathofexile2.com/trade/search/poe2/Standard/abc123/live"),
      true
    );
    assert.equal(
      isLiveSearchUrl("https://www.pathofexile.com/trade/search/Standard/abc123/live"),
      true
    );
    assert.equal(
      isLiveSearchUrl("https://www.pathofexile.com/trade2/search/poe2/Standard/abc123"),
      false
    );
    assert.equal(
      isLiveSearchUrl("https://www.pathofexile.com/trade2/search/poe2/Standard/abc123/other"),
      false
    );
    assert.equal(
      isLiveSearchUrl("https://www.pathofexile.com/trade2/search/poe2/Standard/live"),
      false
    );
    assert.equal(
      isLiveSearchUrl("https://www.pathofexile.com/trade2/search/poe2/live"),
      false
    );
    assert.equal(
      isLiveSearchUrl("https://www.pathofexile.com/trade2/search/poe2/Standard"),
      false
    );
    assert.equal(
      isLiveSearchUrl("http://www.pathofexile.com/trade2/search/poe2/Standard/abc123/live"),
      false
    );
    assert.equal(
      isLiveSearchUrl("https://evil.example/trade2/search/poe2/Standard/abc123/live"),
      false
    );
    assert.equal(isLiveSearchUrl("not a url"), false);
  });

  it("subscribes to navigation currententrychange, focus, and visible visibilitychange events", () => {
    const { window, document } = parseHTML("<!doctype html><html><head></head><body></body></html>");
    const nav = new EventTarget();
    let currentHref = "https://www.pathofexile.com/trade2/search/poe2/Standard/abc123";
    let hidden = false;
    Object.defineProperty(window, "location", {
      configurable: true,
      get: () => ({ href: currentHref })
    });
    Object.defineProperty(window, "navigation", {
      configurable: true,
      value: nav
    });
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hidden
    });

    const prevWin = globalThis.window;
    const prevDoc = globalThis.document;
    const prevEvent = globalThis.Event;
    const prevCustomEvent = globalThis.CustomEvent;
    (globalThis as unknown as { window: Window }).window = window as unknown as Window;
    (globalThis as unknown as { document: Document }).document = document;
    (globalThis as unknown as { Event: typeof Event }).Event = window.Event as unknown as typeof Event;
    (globalThis as unknown as { CustomEvent: typeof CustomEvent }).CustomEvent =
      window.CustomEvent as unknown as typeof CustomEvent;
    const seen: string[] = [];
    const unsub = subscribeLocationChange((_loc, url) => seen.push(url));
    try {
      currentHref = "https://www.pathofexile.com/trade2/search/poe2/Standard/abc123/live";
      nav.dispatchEvent(new prevEvent("currententrychange"));
      assert.equal(seen.length, 1);
      assert.ok(seen[0].endsWith("/live"));

      currentHref = "https://www.pathofexile.com/trade2/search/poe2/Standard/abc123";
      hidden = true;
      document.dispatchEvent(new Event("visibilitychange"));
      assert.equal(seen.length, 1, "Must ignore visibilitychange while document is hidden");

      hidden = false;
      document.dispatchEvent(new Event("visibilitychange"));
      assert.equal(seen.length, 2);

      currentHref = "https://www.pathofexile.com/trade2/search/poe2/Standard/def456/live";
      window.dispatchEvent(new Event("focus"));
      assert.equal(seen.length, 3);

      unsub();
      currentHref = "https://www.pathofexile.com/trade2/search/poe2/Standard/ghi789";
      nav.dispatchEvent(new prevEvent("currententrychange"));
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
      assert.equal(seen.length, 3, "Unsubscribe must remove all listeners");
    } finally {
      unsub();
      (globalThis as unknown as { window: Window | undefined }).window = prevWin;
      (globalThis as unknown as { document: Document | undefined }).document = prevDoc;
      (globalThis as unknown as { Event: typeof Event }).Event = prevEvent;
      (globalThis as unknown as { CustomEvent: typeof CustomEvent }).CustomEvent = prevCustomEvent;
    }
  });

  it("parses woop counts, strips stacked prefixes, and formats tab titles with status", () => {
    assert.equal(parseWoopCount("(3) Trade - Path of Exile"), 3);
    assert.equal(parseWoopCount("(12) ⚡ Headhunter - PoE 2 Trade"), 12);
    assert.equal(parseWoopCount("(0) Trade - Path of Exile"), null);
    assert.equal(parseWoopCount("Trade (3) - Path of Exile"), null);

    assert.equal(
      stripTabTitlePrefixes("(3) ⚡ ⚠️ Headhunter - PoE 2 Trade"),
      "Headhunter - PoE 2 Trade"
    );
    assert.equal(stripTabTitlePrefixes("  (2)   (4)  ⚡ Rings  "), "Rings");

    assert.equal(
      formatTabTitleWithLiveStatus("Headhunter - PoE 2 Trade", "connected", 3),
      "(3) Headhunter - PoE 2 Trade"
    );
    assert.equal(
      formatTabTitleWithLiveStatus("(5) ⚡ Headhunter - PoE 2 Trade", "disconnected", 2),
      "(2) Headhunter - PoE 2 Trade"
    );
    assert.equal(
      formatTabTitleWithLiveStatus("(3) ⚡ Headhunter - PoE 2 Trade", "none", 3),
      "Headhunter - PoE 2 Trade"
    );
    assert.equal(formatTabTitleWithLiveStatus("(3) ⚡ ", "connected", 3), "(3) Path of Exile 2 Trade");
    assert.equal(formatTabTitleWithLiveStatus("Jewels - PoE 2 Trade", "connected"), "Jewels - PoE 2 Trade");
  });

  it("detectLiveSearchStatus uses /live URL fallback while letting disconnects override it", () => {
    const liveUrl = "https://www.pathofexile.com/trade2/search/poe2/Standard/abc123/live";
    const normalUrl = "https://www.pathofexile.com/trade2/search/poe2/Standard/abc123";

    const missingBtn = parseHTML("<html><body><div class='search-bar'></div></body></html>");
    assert.equal(detectLiveSearchStatus(missingBtn.document, liveUrl), "connected");
    assert.equal(detectLiveSearchStatus(missingBtn.document, normalUrl), "none");

    const nonActiveLink = parseHTML(
      "<html><body><a data-livesearch class='live'>Live Search</a></body></html>"
    );
    assert.equal(detectLiveSearchStatus(nonActiveLink.document, liveUrl), "connected");
    assert.equal(detectLiveSearchStatus(nonActiveLink.document, normalUrl), "none");

    const disconnectBtn = parseHTML(
      "<html><body><a data-livesearch class='live'>Reconnect Live Search</a></body></html>"
    );
    assert.equal(detectLiveSearchStatus(disconnectBtn.document, liveUrl), "disconnected");

    const statusErr = parseHTML(
      "<html><body><div class='livesearch-status error'>Lost connection</div></body></html>"
    );
    assert.equal(detectLiveSearchStatus(statusErr.document, liveUrl), "disconnected");

    const toastErr = parseHTML(
      "<html><body><div class='alert'>Live search failed to connect (rate limit)</div></body></html>"
    );
    assert.equal(detectLiveSearchStatus(toastErr.document, liveUrl), "disconnected");
  });

  it("extractDomFallbackSearchTitle prefers unfocused search input and multiselect__single over result headers", () => {
    const withInput = parseHTML(`
      <html><body>
        <div class="search-panel"><div class="search-bar"><div class="search-left">
          <input value="Astramentis" />
        </div></div></div>
        <div class="item-popup__header-line">Wrong Row Item</div>
      </body></html>
    `);
    assert.equal(extractDomFallbackSearchTitle(withInput.document), "Astramentis");

    // Focused input should be skipped so half-typed text does not flicker into tab title
    const input = withInput.document.querySelector("input")!;
    Object.defineProperty(withInput.document, "activeElement", {
      configurable: true,
      get: () => input
    });
    assert.equal(extractDomFallbackSearchTitle(withInput.document), "Wrong Row Item");

    const withPlaceholder = parseHTML(`
      <html><body>
        <div class="search-bar"><div class="search-left">
          <input value="Search Items..." />
          <span class="multiselect__single">Any</span>
        </div></div>
        <div class="item-popup__header-line">Headhunter</div>
      </body></html>
    `);
    assert.equal(extractDomFallbackSearchTitle(withPlaceholder.document), "Headhunter");

    const withMultiselect = parseHTML(`
      <html><body>
        <div class="search-bar"><div class="search-left">
          <span class="multiselect__single">Mageblood</span>
        </div></div>
      </body></html>
    `);
    assert.equal(extractDomFallbackSearchTitle(withMultiselect.document), "Mageblood");
  });
});

describe("PageTitleSync end-to-end recovery", () => {
  interface ObserverRecord {
    target: Node;
    options: MutationObserverInit;
    callback: MutationCallback;
    disconnected: boolean;
  }

  function setupDomHarness(html: string, initialUrl: string) {
    const { window, document } = parseHTML(html);
    let currentHref = initialUrl;
    let hidden = false;
    const records: ObserverRecord[] = [];

    Object.defineProperty(window, "location", {
      configurable: true,
      get: () => ({ href: currentHref })
    });
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hidden
    });

    class FakeMutationObserver {
      private owned: ObserverRecord[] = [];
      constructor(private readonly callback: MutationCallback) {}
      observe(target: Node, options: MutationObserverInit = {}) {
        const rec: ObserverRecord = { target, options, callback: this.callback, disconnected: false };
        this.owned.push(rec);
        records.push(rec);
      }
      disconnect() {
        for (const rec of this.owned) rec.disconnected = true;
        this.owned = [];
      }
      takeRecords() {
        return [];
      }
    }

    const notifyObservers = (target: Node) => {
      for (const rec of [...records]) {
        if (rec.disconnected) continue;
        const matches =
          rec.target === target ||
          (rec.options.subtree && typeof rec.target.contains === "function" && rec.target.contains(target));
        if (matches) {
          rec.callback([{ target } as MutationRecord], {} as MutationObserver);
        }
      }
    };

    const prevWin = globalThis.window;
    const prevDoc = globalThis.document;
    const prevMO = globalThis.MutationObserver;
    const prevEvent = globalThis.Event;
    const prevCustomEvent = globalThis.CustomEvent;
    (globalThis as unknown as { window: Window }).window = window as unknown as Window;
    (globalThis as unknown as { document: Document }).document = document;
    (globalThis as unknown as { MutationObserver: typeof MutationObserver }).MutationObserver =
      FakeMutationObserver as unknown as typeof MutationObserver;
    (globalThis as unknown as { Event: typeof Event }).Event = window.Event as unknown as typeof Event;
    (globalThis as unknown as { CustomEvent: typeof CustomEvent }).CustomEvent =
      window.CustomEvent as unknown as typeof CustomEvent;

    return {
      window,
      document,
      records,
      setUrl(url: string) {
        currentHref = url;
      },
      setHidden(next: boolean) {
        hidden = next;
      },
      notifyObservers,
      restore() {
        (globalThis as unknown as { window: Window | undefined }).window = prevWin;
        (globalThis as unknown as { document: Document | undefined }).document = prevDoc;
        (globalThis as unknown as { MutationObserver: typeof MutationObserver | undefined }).MutationObserver =
          prevMO;
        (globalThis as unknown as { Event: typeof Event }).Event = prevEvent;
        (globalThis as unknown as { CustomEvent: typeof CustomEvent }).CustomEvent = prevCustomEvent;
      }
    };
  }

  const flushAsync = async (ms = 20) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  };

  const makeBookmark = (slug: string, title: string): BookmarkTrade => {
    const location: TradeLocation = {
      version: "poe2",
      type: "search",
      league: "Standard",
      slug
    };
    return {
      id: `bm-${slug}`,
      folderId: "folder-1",
      title,
      location,
      order: 0,
      completedAt: null,
      archivedAt: null,
      createdAt: 0,
      updatedAt: 0
    };
  };

  it("restores item title immediately on external title overwrite and preserves/clears woop count", async () => {
    const url = "https://www.pathofexile.com/trade2/search/poe2/Standard/hh123/live";
    const env = setupDomHarness(
      "<!doctype html><html><head><title>Trade - Path of Exile</title></head><body><button class='livesearch-btn active'>Deactivate Live Search</button></body></html>",
      url
    );
    const sync = new PageTitleSync();
    const loc = parseTradeLocation(url)!;
    const trades = [makeBookmark("hh123", "Headhunter")];
    try {
      sync.start(loc, trades, url);
      await flushAsync();
      assert.equal(env.document.title, "Headhunter - PoE 2 Trade");

      const titleEl = env.document.querySelector("title")!;
      // Simulate PoE Trade resetting tab title completely
      env.document.title = "Trade - Path of Exile";
      env.notifyObservers(titleEl);
      assert.equal(env.document.title, "Headhunter - PoE 2 Trade");

      // Simulate PoE Trade adding a (3) woop notification prefix
      env.document.title = "(3) Trade - Path of Exile";
      env.notifyObservers(titleEl);
      // Throttle allows immediate leading-edge recovery after >=100ms, or trailing within 100ms
      await flushAsync(130);
      assert.equal(env.document.title, "(3) Headhunter - PoE 2 Trade");

      // Simulate PoE clearing woop count when user focuses tab
      env.document.title = "Trade - Path of Exile";
      env.window.dispatchEvent(new Event("focus"));
      assert.equal(env.document.title, "Headhunter - PoE 2 Trade");
    } finally {
      sync.stop();
      env.restore();
    }
  });

  it("recovers item title when ptb:bridge-ready fires after start and on async hydration", async () => {
    const url = "https://www.pathofexile.com/trade2/search/poe2/Standard/late1/live";
    const env = setupDomHarness(
      "<!doctype html><html><head><title>Trade - Path of Exile</title></head><body></body></html>",
      url
    );
    const sync = new PageTitleSync();
    const loc = parseTradeLocation(url)!;
    let bridgeTitle = "";
    const onMetaReq = (ev: Event) => {
      if (!bridgeTitle) return;
      const ce = ev as CustomEvent<{ reqId?: string }>;
      env.window.dispatchEvent(
        new CustomEvent("ptb:read-search-meta-reply", {
          detail: {
            reqId: ce.detail?.reqId,
            meta: { title: bridgeTitle, name: bridgeTitle, type: "", category: "", rarity: "" }
          }
        })
      );
    };
    env.window.addEventListener("ptb:read-search-meta", onMetaReq);
    try {
      sync.start(loc, [], url);
      assert.equal(env.document.title, "Trade - Path of Exile");

      bridgeTitle = "Ingenuity";
      env.window.dispatchEvent(new CustomEvent("ptb:bridge-ready"));
      await flushAsync();
      assert.equal(env.document.title, "Ingenuity - PoE 2 Trade");
    } finally {
      env.window.removeEventListener("ptb:read-search-meta", onMetaReq);
      sync.stop();
      env.restore();
    }
  });

  it("preserves item title when toggling /slug <-> /slug/live and resets on blank search", async () => {
    const normalUrl = "https://www.pathofexile.com/trade2/search/poe2/Standard/tog1";
    const liveUrl = `${normalUrl}/live`;
    const blankUrl = "https://www.pathofexile.com/trade2/search/poe2/Standard";
    const env = setupDomHarness(
      "<!doctype html><html><head><title>Trade - Path of Exile</title></head><body><div class='search-bar'><div class='search-left'><input value='Original Sin' /></div></div></body></html>",
      normalUrl
    );
    const sync = new PageTitleSync();
    const onMetaReq = (ev: Event) => {
      const ce = ev as CustomEvent<{ reqId?: string }>;
      env.window.dispatchEvent(
        new CustomEvent("ptb:read-search-meta-reply", {
          detail: { reqId: ce.detail?.reqId, meta: null }
        })
      );
    };
    env.window.addEventListener("ptb:read-search-meta", onMetaReq);
    try {
      sync.start(parseTradeLocation(normalUrl), [], normalUrl);
      await flushAsync();
      assert.equal(env.document.title, "Original Sin - PoE 2 Trade");

      // Toggle into /live without losing the title synchronously
      env.setUrl(liveUrl);
      sync.updateContext(parseTradeLocation(liveUrl), [], liveUrl);
      assert.equal(env.document.title, "Original Sin - PoE 2 Trade");
      assert.equal(sync.getCurrentLiveStatus().status, "connected");

      // Toggle back to non-live
      env.setUrl(normalUrl);
      sync.updateContext(parseTradeLocation(normalUrl), [], normalUrl);
      assert.equal(env.document.title, "Original Sin - PoE 2 Trade");
      assert.equal(sync.getCurrentLiveStatus().status, "none");

      // Remove search input and navigate to blank search (empty slug)
      env.document.querySelector("input")!.remove();
      env.setUrl(blankUrl);
      sync.updateContext(parseTradeLocation(blankUrl), [], blankUrl);
      await flushAsync(5);
      assert.equal(env.document.title, "Trade - Path of Exile");
    } finally {
      env.window.removeEventListener("ptb:read-search-meta", onMetaReq);
      sync.stop();
      env.restore();
    }
  });

  it("sanitizes raw pathofexile.com, Just a moment, and stale PoE 2 Trade titles at start", async () => {
    for (const badTitle of [
      "pathofexile.com",
      "https://www.pathofexile.com/trade2/search/poe2/Standard/abc",
      "Just a moment...",
      "Stale Item - PoE 2 Trade"
    ]) {
      const url = "https://www.pathofexile.com/trade2/search/poe2/Standard";
      const env = setupDomHarness(
        `<!doctype html><html><head><title>${badTitle}</title></head><body></body></html>`,
        url
      );
      const sync = new PageTitleSync();
      const onMetaReq = (ev: Event) => {
        const ce = ev as CustomEvent<{ reqId?: string }>;
        env.window.dispatchEvent(
          new CustomEvent("ptb:read-search-meta-reply", {
            detail: { reqId: ce.detail?.reqId, meta: null }
          })
        );
      };
      env.window.addEventListener("ptb:read-search-meta", onMetaReq);
      try {
        sync.start(parseTradeLocation(url), [], url);
        await flushAsync(5);
        assert.equal(env.document.title, "Path of Exile 2 Trade", `Failed to sanitize: ${badTitle}`);
      } finally {
        env.window.removeEventListener("ptb:read-search-meta", onMetaReq);
        sync.stop();
        env.restore();
      }
    }
  });

  it("reacts to in-place .livesearch-btn class and text changes and replaced <title> nodes", async () => {
    const url = "https://www.pathofexile.com/trade2/search/poe2/Standard/btn1";
    const env = setupDomHarness(
      "<!doctype html><html><head><title>Trade - Path of Exile</title></head><body><button class='livesearch-btn active'>Deactivate Live Search</button></body></html>",
      url
    );
    const sync = new PageTitleSync();
    const trades = [makeBookmark("btn1", "Temporalis")];
    try {
      sync.start(parseTradeLocation(url), trades, url);
      await flushAsync();
      assert.equal(env.document.title, "Temporalis - PoE 2 Trade");
      assert.equal(sync.getCurrentLiveStatus().status, "connected");

      const btn = env.document.querySelector(".livesearch-btn")!;
      btn.className = "livesearch-btn error";
      btn.textContent = "Live Search Disconnected";
      env.notifyObservers(btn);
      assert.equal(env.document.title, "Temporalis - PoE 2 Trade");
      assert.equal(sync.getCurrentLiveStatus().status, "disconnected");

      btn.className = "livesearch-btn active";
      btn.textContent = "Deactivate Live Search";
      env.notifyObservers(btn);
      assert.equal(env.document.title, "Temporalis - PoE 2 Trade");
      assert.equal(sync.getCurrentLiveStatus().status, "connected");

      // Replace <title> inside <head> and confirm headObserver re-attaches and enforces title
      const oldTitle = env.document.querySelector("title")!;
      oldTitle.remove();
      const newTitle = env.document.createElement("title");
      newTitle.textContent = "Trade - Path of Exile";
      env.document.head.appendChild(newTitle);
      env.notifyObservers(env.document.head);
      await flushAsync(130);
      assert.equal(env.document.title, "Temporalis - PoE 2 Trade");
    } finally {
      sync.stop();
      env.restore();
    }
  });

  it("clears stale customTitle on slug change even if a concurrent refresh supersedes slugChanged", async () => {
    const urlA = "https://www.pathofexile.com/trade2/search/poe2/Standard/slugA/live";
    const urlB = "https://www.pathofexile.com/trade2/search/poe2/Standard/slugB/live";
    const env = setupDomHarness(
      "<!doctype html><html><head><title>Trade - Path of Exile</title></head><body></body></html>",
      urlA
    );
    const sync = new PageTitleSync();
    const trades = [makeBookmark("slugA", "Headhunter")];
    const onMetaReq = (ev: Event) => {
      const ce = ev as CustomEvent<{ reqId?: string }>;
      env.window.dispatchEvent(
        new CustomEvent("ptb:read-search-meta-reply", {
          detail: { reqId: ce.detail?.reqId, meta: null }
        })
      );
    };
    env.window.addEventListener("ptb:read-search-meta", onMetaReq);
    try {
      sync.start(parseTradeLocation(urlA), trades, urlA);
      await flushAsync();
      assert.equal(env.document.title, "Headhunter - PoE 2 Trade");

      // Navigate to unbookmarked slugB, immediately followed by a superseding refresh (slugChanged omitted)
      env.setUrl(urlB);
      sync.updateContext(parseTradeLocation(urlB), trades, urlB);
      void sync.refresh();
      await flushAsync();
      assert.equal(env.document.title, "Trade - Path of Exile");
    } finally {
      env.window.removeEventListener("ptb:read-search-meta", onMetaReq);
      sync.stop();
      env.restore();
    }
  });
});
