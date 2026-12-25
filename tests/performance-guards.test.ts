import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { detectLiveSearchStatus } from "@/lib/trade/dom";
import { scanAndInjectAffixControls } from "@/lib/features/affix-controls";
import {
  extractPinMetadataFromDom,
  ResultActionsCoordinator
} from "@/lib/features/result-actions";
import { DEFAULT_SETTINGS } from "@/lib/services/types";

describe("Trade Load Performance Guards", () => {
  it("detectLiveSearchStatus never reads .search-bar textContent and skips huge alert containers", () => {
    const { document } = parseHTML(`
      <!doctype html>
      <html>
        <body>
          <div class="search-bar">live search disconnected across 10000 options</div>
          <div class="toast"><div class="toast-message">Item whisper copied</div></div>
          <button class="livesearch-btn active">Deactivate Live Search</button>
        </body>
      </html>
    `);

    const searchBar = document.querySelector(".search-bar")!;
    let searchBarRead = false;
    Object.defineProperty(searchBar, "textContent", {
      get() {
        searchBarRead = true;
        return "live search disconnected";
      }
    });

    const status = detectLiveSearchStatus(document);
    assert.equal(searchBarRead, false, "Must never read .search-bar.textContent");
    assert.equal(status, "connected");

    // Compact toast disconnect alert IS still detected
    document.querySelector(".toast-message")!.textContent = "Live search disconnected";
    assert.equal(detectLiveSearchStatus(document), "disconnected");
  });

  it("scanAndInjectAffixControls stamps data-el-affix-bound on all mods (including ineligible) and adds el-has-affix only to eligible mods", () => {
    const { document } = parseHTML(`
      <!doctype html>
      <html>
        <body>
          <div class="item-popup">
            <div class="item-mod" data-field="stat.explicit.stat_1">+42 to Maximum Life</div>
            <div class="item-mod" data-field="stat.pseudo.stat_2">+50% total Resistance</div>
          </div>
        </body>
      </html>
    `);

    const prevDoc = globalThis.document;
    (globalThis as unknown as { document: Document }).document = document;
    try {
      scanAndInjectAffixControls(document);
      const eligible = document.querySelector('[data-field="stat.explicit.stat_1"]')!;
      const pseudo = document.querySelector('[data-field="stat.pseudo.stat_2"]')!;

      assert.equal(eligible.getAttribute("data-el-affix-bound"), "1");
      assert.equal(eligible.classList.contains("el-has-affix"), true);
      assert.equal(eligible.querySelectorAll(".el-affix-actions").length, 1);

      assert.equal(pseudo.getAttribute("data-el-affix-bound"), "1");
      assert.equal(pseudo.classList.contains("el-has-affix"), false);
      assert.equal(pseudo.querySelectorAll(".el-affix-actions").length, 0);

      // Second pass must be a complete no-op (no duplicate nodes or re-cloning)
      let cloneCalls = 0;
      const origClone = pseudo.cloneNode.bind(pseudo);
      pseudo.cloneNode = ((deep?: boolean) => {
        cloneCalls += 1;
        return origClone(deep);
      }) as typeof pseudo.cloneNode;

      scanAndInjectAffixControls(document);
      assert.equal(cloneCalls, 0, "Ineligible mod must not be re-cloned on repeat scan");
      assert.equal(eligible.querySelectorAll(".el-affix-actions").length, 1);
    } finally {
      (globalThis as unknown as { document: Document | undefined }).document = prevDoc;
    }
  });

  it("ResultActionsCoordinator preserves existing button SVG nodes without mutating innerHTML on repeat passes", () => {
    const { document } = parseHTML(`
      <!doctype html>
      <html>
        <body>
          <div class="results">
            <div class="row" data-id="row1">
              <div class="left">
                <button class="refresh"></button>
                <button class="copy" title="Copy item"></button>
                <button class="searchBy" title="Search by stats"></button>
              </div>
              <div class="middle">
                <div class="item-popup item-popup--rare">
                  <div class="item-popup__header-line">Test Ring</div>
                </div>
              </div>
            </div>
          </div>
        </body>
      </html>
    `);

    const prevDoc = globalThis.document;
    (globalThis as unknown as { document: Document }).document = document;
    try {
      const row = document.querySelector<HTMLElement>(".row")!;
      const coordinator = new ResultActionsCoordinator();

      // First pass injects SVGs and pin button, leaves button.refresh untouched, and never injects .el-row-action--coe
      coordinator.decorateRow(row, DEFAULT_SETTINGS);
      const refreshBtn = row.querySelector<HTMLButtonElement>("button.refresh")!;
      assert.equal(refreshBtn.dataset.elRestyled, undefined, "button.refresh must not be restyled");
      assert.equal(refreshBtn.querySelector("svg"), null, "button.refresh must not receive an SVG");
      assert.equal(row.querySelector(".el-row-action--coe"), null, "Must never inject .el-row-action--coe");
      const pinBtn = row.querySelector<HTMLButtonElement>(".el-row-action--pin")!;
      const copyBtn = row.querySelector<HTMLButtonElement>("button.copy")!;
      assert.ok(pinBtn, "Expected pin button after first pass");
      const firstPinSvg = pinBtn.querySelector("svg");
      const firstCopySvg = copyBtn.querySelector("svg");
      assert.ok(firstPinSvg, "Expected pin SVG");
      assert.ok(firstCopySvg, "Expected copy SVG");
      assert.equal(pinBtn.getAttribute("data-el-pin-state"), "0");
      assert.equal(copyBtn.getAttribute("data-el-tooltip"), "Copy item (PoB 2 & CoE)");
      assert.equal(copyBtn.getAttribute("aria-label"), "Copy item (PoB 2 & CoE)");
      assert.equal(copyBtn.hasAttribute("title"), false);

      const searchByBtn = row.querySelector<HTMLButtonElement>("button.searchBy")!;
      assert.equal(searchByBtn.getAttribute("data-el-tooltip"), "Filter by item stats");
      assert.equal(searchByBtn.getAttribute("aria-label"), "Filter by item stats");
      assert.equal(searchByBtn.hasAttribute("title"), false);

      assert.equal(pinBtn.getAttribute("data-el-tooltip"), "Pin item to sidebar");
      assert.equal(pinBtn.getAttribute("aria-label"), "Pin item to sidebar");
      assert.equal(pinBtn.hasAttribute("title"), false);

      // Second pass must NOT replace innerHTML or recreate SVG nodes
      let pinInnerWrites = 0;
      Object.defineProperty(pinBtn, "innerHTML", {
        set() {
          pinInnerWrites += 1;
        },
        get() {
          return "";
        }
      });

      coordinator.decorateRow(row, DEFAULT_SETTINGS);
      assert.equal(pinInnerWrites, 0, "pinBtn.innerHTML must not be rewritten on unchanged repeat pass");
      assert.strictEqual(pinBtn.querySelector("svg"), firstPinSvg);
      assert.strictEqual(copyBtn.querySelector("svg"), firstCopySvg);
    } finally {
      (globalThis as unknown as { document: Document | undefined }).document = prevDoc;
    }
  });

  it("injects affix +/- on live trade2 mods where data-field is on inner span", () => {
    const { document } = parseHTML(`
      <!doctype html>
      <html>
        <body>
          <div class="item-mod item-mod--explicit">
            <span data-field="stat.explicit.stat_709508406" class="s lc"><span>Adds 82 to 125 Fire Damage</span></span>
            <span class="lc l pr">P2</span>
          </div>
          <div class="item-mod item-mod--explicit">
            <span data-field="stat.pseudo.stat_1" class="s lc"><span>+40% total Resistance</span></span>
          </div>
        </body>
      </html>
    `);
    const prevDoc = globalThis.document;
    (globalThis as unknown as { document: Document }).document = document;
    try {
      scanAndInjectAffixControls(document);
      const mods = document.querySelectorAll(".item-mod");
      assert.equal(mods[0].classList.contains("el-has-affix"), true);
      assert.equal(mods[0].querySelectorAll(".el-affix-actions button").length, 2);
      assert.equal(mods[1].classList.contains("el-has-affix"), false);
      assert.equal(mods[1].getAttribute("data-el-affix-bound"), "1");
    } finally {
      (globalThis as unknown as { document: Document | undefined }).document = prevDoc;
    }
  });

  it("extractPinMetadataFromDom extracts ilvl, status flags, inner stats, and non-socket icon URL", () => {
    const { document } = parseHTML(`
      <!doctype html>
      <html>
        <body>
          <div class="row" data-id="pin1">
            <div class="left">
              <div class="newItemContainer">
                <div class="icon">
                  <img src="https://web.poecdn.com/item.png" />
                  <div class="sockets"><img src="https://web.poecdn.com/socket.png" /></div>
                </div>
              </div>
            </div>
            <div class="item-popup item-popup--rare">
              <div class="item-popup__content">
                <div class="item-property">Item Level: 83</div>
                <div class="item-mod item-mod--fractured"><span data-field="stat.fractured.stat_10">+30% Fire Res</span></div>
                <div class="item-mod item-mod--explicit"><span data-field="stat.pseudo.stat_99">Pseudo skipped</span></div>
                <div><span class="lc" style="color: var(--colour-unmet);">Corrupted</span></div>
                <div><span class="lc" style="color: var(--colour-sanctified);">Sanctified</span></div>
              </div>
            </div>
          </div>
        </body>
      </html>
    `);
    const meta = extractPinMetadataFromDom(document.querySelector(".row")!);
    assert.equal(meta.ilvl, 83);
    assert.equal(meta.corrupted, true);
    assert.equal(meta.sanctified, true);
    assert.equal(meta.fractured, true);
    assert.equal(meta.iconUrl, "https://web.poecdn.com/item.png");
    assert.deepEqual(meta.stats, [{ id: "fractured.stat_10", kind: "fractured" }]);
  });

  it("respects showPinnedItems: false and restores native hidden copy button when showPoe2CopyButton: false", () => {
    const { document } = parseHTML(`
      <!doctype html>
      <html>
        <body>
          <div class="results">
            <div class="row" data-id="r1">
              <div class="left">
                <button class="copy hidden" hidden></button>
              </div>
            </div>
          </div>
        </body>
      </html>
    `);
    const prevDoc = globalThis.document;
    (globalThis as unknown as { document: Document }).document = document;
    try {
      const row = document.querySelector<HTMLElement>(".row")!;
      const coordinator = new ResultActionsCoordinator();

      coordinator.decorateRow(row, {
        ...DEFAULT_SETTINGS,
        showPinnedItems: true,
        showPoe2CopyButton: true
      });
      assert.ok(row.querySelector(".el-row-action--pin"));
      const copyBtn = row.querySelector<HTMLButtonElement>("button.copy")!;
      assert.equal(copyBtn.classList.contains("el-copy-enabled"), true);
      assert.equal(copyBtn.hasAttribute("hidden"), false);

      coordinator.decorateRow(row, {
        ...DEFAULT_SETTINGS,
        showPinnedItems: false,
        showPoe2CopyButton: false
      });
      assert.equal(row.querySelector(".el-row-action--pin"), null);
      assert.equal(copyBtn.classList.contains("el-copy-enabled"), false);
      assert.equal(copyBtn.hasAttribute("hidden"), true);
      assert.equal(copyBtn.classList.contains("hidden"), true);
    } finally {
      (globalThis as unknown as { document: Document | undefined }).document = prevDoc;
    }
  });
});
