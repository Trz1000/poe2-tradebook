import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { computeEquivalentPricing } from "@/lib/features/equivalent-pricing";
import { parseNinjaExchangeOverview } from "@/lib/services/poe-ninja";
import { extractPriceFromRow } from "@/lib/trade/dom";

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
});
