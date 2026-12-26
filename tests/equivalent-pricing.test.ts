import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { computeEquivalentPricing } from "@/lib/features/equivalent-pricing";
import { ResultActionsCoordinator } from "@/lib/features/result-actions";
import {
  buildNinjaLeagueCandidates,
  isValidExchangeRates,
  parseNinjaExchangeOverview
} from "@/lib/services/poe-ninja";
import { DEFAULT_POE2_LEAGUE, parseTradeLocation } from "@/lib/services/trade-location";
import { DEFAULT_SETTINGS, type AppSettings, type ExchangeRates } from "@/lib/services/types";
import { extractPriceFromRow, getRowPriceContainer } from "@/lib/trade/dom";

const SAMPLE_RATES: ExchangeRates = {
  league: "Standard",
  fetchedAt: Date.now(),
  divineToExalted: 300,
  divineToChaos: 25,
  icons: {
    exalted: "https://assets.poe.ninja/ex.webp",
    chaos: "https://assets.poe.ninja/c.webp",
    divine: "https://assets.poe.ninja/div.webp"
  }
};

function withDom(html: string, fn: (doc: Document) => void): void {
  const { document, window } = parseHTML(html);
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  Object.defineProperty(globalThis, "document", { value: document, configurable: true, writable: true });
  Object.defineProperty(globalThis, "window", { value: window, configurable: true, writable: true });
  try {
    fn(document as unknown as Document);
  } finally {
    if (prevDoc === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      Object.defineProperty(globalThis, "document", { value: prevDoc, configurable: true, writable: true });
    }
    if (prevWin === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, "window", { value: prevWin, configurable: true, writable: true });
    }
  }
}

describe("Equivalent Currency Pricing", () => {
  it("parses poe.ninja PoE 2 exchange response and orders exalted -> chaos -> divine", () => {
    const rates = parseNinjaExchangeOverview("Standard", {
      core: {
        primary: "divine",
        rates: { exalted: 300, chaos: 25 },
        items: [
          { id: "exalted", image: "https://assets.poe.ninja/ex.webp" },
          { id: "chaos", image: "https://assets.poe.ninja/c.webp" },
          { id: "divine", image: "https://assets.poe.ninja/div.webp" }
        ]
      }
    });
    assert.ok(rates);

    const parts = computeEquivalentPricing(1, "exalted", rates);
    assert.deepEqual(
      parts.map((p) => p.currency),
      ["exalted", "chaos", "divine"]
    );
    assert.equal(parts[0].formatted, "1");
    assert.equal(parts[2].formatted, "0.0033"); // preserves tiny positive divine value
  });

  it("omits unavailable currency cleanly", () => {
    const parts = computeEquivalentPricing(2, "divine", {
      league: "Standard",
      fetchedAt: Date.now(),
      divineToExalted: 300,
      divineToChaos: null,
      icons: { exalted: null, chaos: null, divine: null }
    });
    assert.deepEqual(
      parts.map((p) => p.currency),
      ["exalted", "divine"]
    );
  });

  it("normalizes relative icon URLs and handles non-divine core.primary (exalted / chaos)", () => {
    const fromExalted = parseNinjaExchangeOverview("Standard", {
      core: {
        primary: "exalted",
        items: [
          { id: "exalted", image: "/gen/image/ex.png" },
          { id: "chaos", image: "/gen/image/c.png" },
          { id: "divine", image: "https://assets.poe.ninja/div.webp" }
        ]
      },
      lines: [
        { id: "divine", primaryValue: 200 },
        { id: "chaos", primaryValue: 10 }
      ]
    });
    assert.ok(fromExalted);
    assert.equal(fromExalted.divineToExalted, 200);
    assert.equal(fromExalted.divineToChaos, 20);
    assert.equal(fromExalted.icons.exalted, "https://web.poecdn.com/gen/image/ex.png");
    assert.equal(fromExalted.icons.chaos, "https://web.poecdn.com/gen/image/c.png");
    assert.equal(fromExalted.icons.divine, "https://assets.poe.ninja/div.webp");

    const fromChaos = parseNinjaExchangeOverview("Standard", {
      core: { primary: "chaos" },
      lines: [
        { id: "divine", primaryValue: 25 },
        { id: "exalted", primaryValue: 0.1 }
      ]
    });
    assert.ok(fromChaos);
    assert.equal(fromChaos.divineToChaos, 25);
    assert.equal(fromChaos.divineToExalted, 250);
  });

  it("does not misclassify PoE 2 Greater/Perfect tiered orbs as base Chaos/Exalted orbs", () => {
    const { document } = parseHTML(`
      <div class="row">
        <div class="right">
          <div class="price">
            <span>5×</span>
            <img alt="Greater Chaos Orb" src="https://web.poecdn.com/gchaos.png" />
            <span>Greater Chaos Orb</span>
            <div class="el-equiv-price">equivalent: 63.6 = 5 = 0.202</div>
          </div>
        </div>
      </div>
    `);
    const row = document.querySelector<HTMLElement>(".row")!;
    const parsed = extractPriceFromRow(row);
    assert.equal(parsed.amount, 5);
    assert.equal(parsed.currency, "greater-chaos");

    const rates = {
      league: "Standard",
      fetchedAt: Date.now(),
      divineToExalted: 314,
      divineToChaos: 24.7,
      icons: { exalted: null, chaos: null, divine: null }
    };
    assert.deepEqual(computeEquivalentPricing(parsed.amount!, parsed.currency, rates), []);
  });

  it("parses Merchant/Instant Buyout markup, fee-only rows, comma-thousands/decimals, and prefers .right .price", () => {
    const merchant = parseHTML(`
      <div class="row">
        <div class="middle">
          <div class="price">999 Chaos Orb</div>
        </div>
        <div class="right">
          <div class="price"><span data-field="price">Asking Price: 7× Divine Orb</span><span data-field="fee">Fee: 6,875</span><!----></div>
        </div>
      </div>
    `);
    const merchantRow = merchant.document.querySelector<HTMLElement>(".row")!;
    assert.equal(
      getRowPriceContainer(merchantRow),
      merchant.document.querySelector<HTMLElement>(".right .price")
    );
    const merchantParsed = extractPriceFromRow(merchantRow);
    assert.equal(merchantParsed.amount, 7);
    assert.equal(merchantParsed.currency, "divine");
    assert.equal(merchantParsed.label, "7 div");

    const feeOnly = parseHTML(`
      <div class="row">
        <div class="right">
          <div class="price"><span data-field="fee">Fee: 6,875</span></div>
        </div>
      </div>
    `);
    const feeOnlyParsed = extractPriceFromRow(feeOnly.document.querySelector<HTMLElement>(".row")!);
    assert.equal(feeOnlyParsed.amount, null);
    assert.equal(feeOnlyParsed.currency, "");
    assert.equal(feeOnlyParsed.label, "");

    for (const [text, expected] of [
      ["1,250", 1250],
      ["1,250.5", 1250.5],
      ["1,000,000", 1000000],
      ["0.5", 0.5]
    ] as const) {
      const doc = parseHTML(`
        <div class="row">
          <div class="right">
            <div class="price"><span data-field="price">Asking Price: ${text}× Exalted Orb</span><span data-field="fee">Fee: 12,345</span></div>
          </div>
        </div>
      `);
      const parsed = extractPriceFromRow(doc.document.querySelector<HTMLElement>(".row")!);
      assert.equal(parsed.amount, expected);
      assert.equal(parsed.currency, "exalted");
    }
  });

  it("handles whitespace/generic img.alt fallback and tiered orb detection even when img.alt says base orb", () => {
    const wsAlt = parseHTML(`
      <div class="row">
        <div class="right">
          <div class="price">
            <span>3×</span>
            <img alt="   " title="Chaos Orb" src="https://web.poecdn.com/c.png" />
          </div>
        </div>
      </div>
    `);
    const wsParsed = extractPriceFromRow(wsAlt.document.querySelector<HTMLElement>(".row")!);
    assert.equal(wsParsed.amount, 3);
    assert.equal(wsParsed.currency, "chaos");

    const genericAlt = parseHTML(`
      <div class="row">
        <div class="right">
          <div class="price">
            <span>4×</span>
            <img alt="currency" src="https://web.poecdn.com/ex.png" />
            <span>Exalted Orb</span>
          </div>
        </div>
      </div>
    `);
    const genericParsed = extractPriceFromRow(genericAlt.document.querySelector<HTMLElement>(".row")!);
    assert.equal(genericParsed.amount, 4);
    assert.equal(genericParsed.currency, "exalted");

    const tieredMismatch = parseHTML(`
      <div class="row">
        <div class="right">
          <div class="price">
            <span data-field="price">
              <span>5×</span>
              <img alt="chaos" src="https://web.poecdn.com/gchaos.png" />
              <span>Greater Chaos Orb</span>
            </span>
            <span data-field="fee">Fee: 500</span>
          </div>
        </div>
      </div>
    `);
    const tieredParsed = extractPriceFromRow(tieredMismatch.document.querySelector<HTMLElement>(".row")!);
    assert.equal(tieredParsed.amount, 5);
    assert.equal(tieredParsed.currency, "greater-chaos");
    assert.deepEqual(computeEquivalentPricing(tieredParsed.amount!, tieredParsed.currency, SAMPLE_RATES), []);

    const tieredExalted = parseHTML(`
      <div class="row">
        <div class="right">
          <div class="price">
            <span data-field="price">
              <span>2×</span>
              <img alt="exalted" src="https://web.poecdn.com/gex.png" />
              <span>Greater Exalted Orb</span>
            </span>
          </div>
        </div>
      </div>
    `);
    const tieredExParsed = extractPriceFromRow(tieredExalted.document.querySelector<HTMLElement>(".row")!);
    assert.equal(tieredExParsed.amount, 2);
    assert.equal(tieredExParsed.currency, "greater-exalted");
  });

  it("decodes +-encoded league segments in parseTradeLocation safely", () => {
    const loc = parseTradeLocation("https://www.pathofexile.com/trade2/search/poe2/Conquerors+of+Wraeclast/abc123");
    assert.ok(loc);
    assert.equal(loc.league, "Conquerors of Wraeclast");
    assert.equal(loc.slug, "abc123");

    const malformed = parseTradeLocation("https://www.pathofexile.com/trade2/search/poe2/Bad+%E0%A4%A+League");
    assert.ok(malformed);
    assert.equal(malformed.league, "Bad %E0%A4%A League");

    const emptyAfterDecode = parseTradeLocation("https://www.pathofexile.com/trade2/search/poe2/+++");
    assert.ok(emptyAfterDecode);
    assert.equal(emptyAfterDecode.league, DEFAULT_POE2_LEAGUE);
  });

  it("builds poe.ninja league candidates across standard, HC, SSF, and HC SSF variants", () => {
    assert.deepEqual(buildNinjaLeagueCandidates("Standard"), ["Standard"]);
    assert.deepEqual(
      buildNinjaLeagueCandidates("Conquerors+of+Wraeclast"),
      ["Conquerors of Wraeclast"]
    );
    assert.deepEqual(
      buildNinjaLeagueCandidates("Hardcore Dawn of the Hunt"),
      ["Hardcore Dawn of the Hunt", "HC Dawn of the Hunt"]
    );
    assert.deepEqual(buildNinjaLeagueCandidates("Hardcore"), ["Hardcore"]);
    assert.deepEqual(
      buildNinjaLeagueCandidates("SSF Dawn of the Hunt"),
      ["SSF Dawn of the Hunt", "Dawn of the Hunt"]
    );
    assert.deepEqual(
      buildNinjaLeagueCandidates("HC SSF Dawn of the Hunt"),
      ["HC SSF Dawn of the Hunt", "HC Dawn of the Hunt", "Dawn of the Hunt"]
    );
    assert.deepEqual(
      buildNinjaLeagueCandidates("Hardcore SSF Standard"),
      ["Hardcore SSF Standard", "HC Standard", "Standard"]
    );
    assert.deepEqual(
      buildNinjaLeagueCandidates("SSF Hardcore Standard"),
      ["SSF Hardcore Standard", "HC Standard", "Standard"]
    );
    assert.deepEqual(
      buildNinjaLeagueCandidates("SSF HC Standard"),
      ["SSF HC Standard", "HC Standard", "Standard"]
    );
    assert.deepEqual(buildNinjaLeagueCandidates("   "), []);
  });

  it("validates ExchangeRates cache objects strictly", () => {
    assert.equal(isValidExchangeRates(SAMPLE_RATES), true);
    assert.equal(
      isValidExchangeRates({
        league: "Standard",
        fetchedAt: Date.now(),
        divineToExalted: 250,
        divineToChaos: null,
        icons: { exalted: null, chaos: null, divine: null }
      }),
      true
    );
    assert.equal(
      isValidExchangeRates({
        league: "Standard",
        fetchedAt: Date.now(),
        divineToExalted: null,
        divineToChaos: 25,
        icons: { exalted: null, chaos: null, divine: null }
      }),
      true
    );
    assert.equal(isValidExchangeRates(null), false);
    assert.equal(isValidExchangeRates({}), false);
    assert.equal(isValidExchangeRates({ ...SAMPLE_RATES, league: 123 }), false);
    assert.equal(isValidExchangeRates({ ...SAMPLE_RATES, fetchedAt: Number.NaN }), false);
    assert.equal(isValidExchangeRates({ ...SAMPLE_RATES, icons: null }), false);
    assert.equal(
      isValidExchangeRates({
        ...SAMPLE_RATES,
        divineToExalted: 0,
        divineToChaos: -5
      }),
      false
    );
    assert.equal(
      isValidExchangeRates({
        ...SAMPLE_RATES,
        divineToExalted: null,
        divineToChaos: null
      }),
      false
    );
  });

  it("self-heals equivalent badges across late price hydration, Vue re-renders, and in-place price edits", () => {
    const settings: AppSettings = {
      ...DEFAULT_SETTINGS,
      showEquivalentPricing: true,
      showMagebloodLegacyDescriptions: false
    };

    withDom(
      `
        <div class="row" data-id="listing-1">
          <div class="left">
            <button class="copy"></button>
            <button class="searchBy"></button>
          </div>
          <div class="right"></div>
        </div>
      `,
      (doc) => {
        const coordinator = new ResultActionsCoordinator();
        const internal = coordinator as unknown as {
          rates: ExchangeRates | null;
          ratesLeague: string;
        };
        internal.rates = SAMPLE_RATES;
        internal.ratesLeague = "Standard";

        const row = doc.querySelector<HTMLElement>(".row")!;
        const right = doc.querySelector<HTMLElement>(".right")!;

        // (a) Initial decorate stamps elRowSig before .right .price hydrates
        coordinator.decorateRow(row, settings);
        assert.ok(row.dataset.elRowSig);
        assert.equal(row.querySelector(".el-equiv-price"), null);

        const copySvgBefore = row.querySelector("button.copy svg");
        const pinBtnBefore = row.querySelector(".el-row-action--pin");
        const pinSvgBefore = row.querySelector(".el-row-action--pin svg");
        assert.ok(copySvgBefore);
        assert.ok(pinBtnBefore);
        assert.ok(pinSvgBefore);

        // Hydrate .right .price after elRowSig is already stamped
        right.innerHTML =
          '<div class="price"><span data-field="price">Asking Price: 2× Divine Orb</span><span data-field="fee">Fee: 1,000</span></div>';
        coordinator.decorateRow(row, settings);
        const badge1 = row.querySelector<HTMLElement>(".el-equiv-price");
        assert.ok(badge1);
        assert.equal(row.dataset.elHasEquiv, "1");
        assert.ok(badge1.textContent?.includes("600"));
        assert.ok(badge1.textContent?.includes("50"));
        assert.ok(badge1.textContent?.includes("2"));

        // (b) Vue re-render replaces <div class="price"> innerHTML, wiping .el-equiv-price
        const priceEl = row.querySelector<HTMLElement>(".right .price")!;
        priceEl.innerHTML =
          '<span data-field="price">Asking Price: 2× Divine Orb</span><span data-field="fee">Fee: 1,000</span>';
        assert.equal(row.querySelector(".el-equiv-price"), null);

        coordinator.decorateRow(row, settings);
        const badge2 = row.querySelector<HTMLElement>(".el-equiv-price");
        assert.ok(badge2);
        assert.equal(row.dataset.elHasEquiv, "1");
        // .left buttons and their SVGs were NOT rebuilt
        assert.equal(row.querySelector("button.copy svg"), copySvgBefore);
        assert.equal(row.querySelector(".el-row-action--pin"), pinBtnBefore);
        assert.equal(row.querySelector(".el-row-action--pin svg"), pinSvgBefore);

        // (c) In-place price change updates .el-equiv-price while keeping .left SVGs intact
        const priceField = row.querySelector<HTMLElement>('[data-field="price"]')!;
        priceField.textContent = "Asking Price: 4× Divine Orb";
        coordinator.decorateRow(row, settings);
        const badge3 = row.querySelector<HTMLElement>(".el-equiv-price");
        assert.ok(badge3);
        assert.ok(badge3.textContent?.includes("1,200"));
        assert.ok(badge3.textContent?.includes("100"));
        assert.ok(badge3.textContent?.includes("4"));
        assert.equal(row.querySelector("button.copy svg"), copySvgBefore);
        assert.equal(row.querySelector(".el-row-action--pin svg"), pinSvgBefore);

        // Toggling equivalent pricing off removes badge and clears elHasEquiv
        coordinator.decorateRow(row, { ...settings, showEquivalentPricing: false });
        assert.equal(row.querySelector(".el-equiv-price"), null);
        assert.equal(row.dataset.elHasEquiv, undefined);
      }
    );
  });
});
