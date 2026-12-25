import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { formatTabTitleWithLiveStatus } from "@/lib/services/page-title";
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
  openUrlsStaggered,
  parseTradeLocation,
  shouldConfirmOpenAll
} from "@/lib/services/trade-location";

describe("Page Title, Mageblood Legacies, and Trade Location", () => {
  it("prefixes live-search status cleanly without duplicating badges", () => {
    assert.equal(formatTabTitleWithLiveStatus("Jewels - PoE 2 Trade", "connected"), "⚡ Jewels - PoE 2 Trade");
    assert.equal(
      formatTabTitleWithLiveStatus("⚡ Jewels - PoE 2 Trade", "disconnected"),
      "⚠️ Jewels - PoE 2 Trade"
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
});
