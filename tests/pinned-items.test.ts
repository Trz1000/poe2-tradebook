import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync, gzipSync } from "node:zlib";
import {
  buildPinnedItemQueryObject,
  buildPinnedItemSearchSlug,
  repairPinnedSearchSlug,
  selectPriorityStats,
  stripQualityPrefix
} from "@/lib/features/pinned-item-query";
import {
  addPinnedItem,
  bulkImportPinnedItems,
  readPinnedItems
} from "@/lib/services/pinned-items";
import { createMemoryStorage, STORAGE_KEYS } from "@/lib/services/storage-adapter";
import type { PinnedItem } from "@/lib/services/types";

function encodeRawSlug(obj: Record<string, unknown>): string {
  const buf = gzipSync(Buffer.from(JSON.stringify(obj), "utf-8"));
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeSlug(slug: string): Record<string, unknown> {
  const norm = slug.replace(/-/g, "+").replace(/_/g, "/");
  const padded = norm + "=".repeat((4 - (norm.length % 4)) % 4);
  const buf = Buffer.from(padded, "base64");
  const json = gunzipSync(buf).toString("utf-8");
  return JSON.parse(json) as Record<string, unknown>;
}

describe("Pinned Item Search Slug Generator", () => {
  it("prioritizes fractured -> explicit -> implicit and limits to 3 stats, skipping pseudo/statgroup/skill", () => {
    const picked = selectPriorityStats(
      [
        { id: "pseudo.stat_1", kind: "pseudo" },
        { id: "statgroup.123", kind: "statgroup" },
        { id: "skill.stat_5", kind: "skill" },
        { id: "implicit.stat_30", kind: "implicit" },
        { id: "explicit.stat_448592698|133", kind: "explicit" },
        { id: "fractured.stat_10", kind: "fractured" },
        { id: "crafted.stat_99", kind: "crafted" }
      ],
      "rare"
    );
    assert.deepEqual(picked, [
      { id: "fractured.stat_10" },
      { id: "explicit.stat_448592698|133" },
      { id: "implicit.stat_30" }
    ]);
  });

  it("encodes compressed H4sI... slug for Rare item with ilvl, seller, flags, and option suffix preserved", async () => {
    const slug = await buildPinnedItemSearchSlug({
      listingId: "abc123",
      league: "Standard",
      baseType: "Spectral Kris",
      rarity: "rare",
      ilvl: 81,
      seller: "ExileSeller",
      corrupted: true,
      sanctified: true,
      stats: [
        { id: "explicit.stat_448592698|133", kind: "explicit" },
        { id: "fractured.stat_20", kind: "fractured" }
      ]
    });
    assert.ok(slug.startsWith("H4sI"), `Expected gzip base64url slug starting with H4sI, got ${slug.slice(0, 8)}`);
    const decoded = decodeSlug(slug) as {
      query?: unknown;
      status: { option: string };
      type: string;
      stats: Array<{ type: string; filters: Array<{ id: string }> }>;
      filters: {
        trade_filters: { filters: { account: { input: string } } };
        type_filters: { filters: { rarity: { option: string }; ilvl: { min: number; max: number } } };
        misc_filters: { filters: { corrupted: { option: string }; sanctified: { option: string } } };
      };
    };
    assert.equal(decoded.query, undefined, "Slug must encode the inner query object without an outer query wrapper");
    assert.equal(decoded.status.option, "any");
    assert.equal(decoded.type, "Spectral Kris");
    assert.equal(decoded.filters.trade_filters.filters.account.input, "ExileSeller");
    assert.deepEqual(decoded.filters.type_filters.filters.ilvl, { min: 81, max: 81 });
    assert.equal(decoded.filters.misc_filters.filters.corrupted.option, "true");
    assert.equal(decoded.filters.misc_filters.filters.sanctified.option, "true");
    assert.deepEqual(decoded.stats[0].filters, [
      { id: "fractured.stat_20" },
      { id: "explicit.stat_448592698|133" }
    ]);
  });

  it("keeps empty stats array for Unique/Gem/Currency and marks Foil Unique + Unidentified", () => {
    const obj = buildPinnedItemQueryObject({
      listingId: "u1",
      league: "Standard",
      name: "Mageblood",
      baseType: "Utility Belt",
      rarity: "unique",
      foil: true,
      unidentified: true,
      stats: [{ id: "explicit.stat_264262054|8", kind: "explicit" }]
    }) as {
      query?: unknown;
      name: string;
      type: string;
      stats: Array<{ type: string; filters: unknown[] }>;
      filters: {
        type_filters: { filters: { rarity: { option: string } } };
        misc_filters: { filters: { identified: { option: string } } };
      };
    };
    assert.equal(obj.query, undefined);
    assert.equal(obj.name, "Mageblood");
    assert.equal(obj.type, "Utility Belt");
    assert.deepEqual(obj.stats, [{ type: "and", filters: [] }]);
    assert.equal(obj.filters.type_filters.filters.rarity.option, "uniquefoil");
    assert.equal(obj.filters.misc_filters.filters.identified.option, "false");
  });

  it("strips Superior/Exceptional prefixes, omits invalid magic typeLine, and omits rarity filter for gem/currency", () => {
    assert.equal(stripQualityPrefix("Superior Gold Ring"), "Gold Ring");
    assert.equal(stripQualityPrefix("Exceptional Spectral Kris"), "Spectral Kris");
    assert.equal(stripQualityPrefix("  Superior   War Spear "), "War Spear");

    const superiorRare = buildPinnedItemQueryObject({
      listingId: "r1",
      league: "Standard",
      baseType: "Superior Spectral Kris",
      rarity: "rare"
    }) as { type?: string };
    assert.equal(superiorRare.type, "Spectral Kris");

    const magicNoBase = buildPinnedItemQueryObject({
      listingId: "m1",
      league: "Standard",
      typeLine: "Healthy Gold Ring of the Ice",
      rarity: "magic"
    }) as { type?: string };
    assert.equal(magicNoBase.type, undefined, "Must omit invalid magic typeLine when baseType is missing");

    const magicWithBase = buildPinnedItemQueryObject({
      listingId: "m2",
      league: "Standard",
      baseType: "Exceptional Gold Ring",
      typeLine: "Healthy Gold Ring of the Ice",
      rarity: "magic"
    }) as { type?: string };
    assert.equal(magicWithBase.type, "Gold Ring");

    const rare = buildPinnedItemQueryObject({
      listingId: "r2",
      league: "Standard",
      typeLine: "Superior Spectral Kris",
      rarity: "rare"
    }) as { type?: string; stats: unknown[]; filters?: { type_filters?: { filters?: { rarity?: unknown } } } };
    assert.equal(rare.type, "Spectral Kris");
    assert.deepEqual(rare.stats, [{ type: "and", filters: [] }]);
    assert.deepEqual(rare.filters?.type_filters?.filters?.rarity, { option: "rare" });

    const gem = buildPinnedItemQueryObject({
      listingId: "g1",
      league: "Standard",
      typeLine: "Lightning Arrow",
      rarity: "gem"
    }) as { stats: unknown[]; filters?: { type_filters?: { filters?: { rarity?: unknown } } } };
    assert.deepEqual(gem.stats, [{ type: "and", filters: [] }]);
    assert.equal(gem.filters?.type_filters?.filters?.rarity, undefined);

    const curr = buildPinnedItemQueryObject({
      listingId: "c1",
      league: "Standard",
      typeLine: "Divine Orb",
      rarity: "currency"
    }) as { stats: unknown[]; filters?: { type_filters?: { filters?: { rarity?: unknown } } } };
    assert.deepEqual(curr.stats, [{ type: "and", filters: [] }]);
    assert.equal(curr.filters?.type_filters?.filters?.rarity, undefined);
  });

  it("repairs wrapped { query } gzip slugs and leaves valid or non-gzip slugs untouched", async () => {
    const wrappedSlug = encodeRawSlug({
      query: {
        status: { option: "any" },
        type: "Spectral Kris",
        filters: { type_filters: { filters: { rarity: { option: "rare" } } } }
      }
    });
    const repaired = await repairPinnedSearchSlug(wrappedSlug);
    assert.notEqual(repaired, wrappedSlug);
    assert.ok(repaired.startsWith("H4sI"));
    const decoded = decodeSlug(repaired) as {
      query?: unknown;
      status: { option: string };
      type: string;
      stats: Array<{ type: string; filters: unknown[] }>;
      filters: { type_filters: { filters: { rarity: { option: string } } } };
    };
    assert.equal(decoded.query, undefined);
    assert.equal(decoded.status.option, "any");
    assert.equal(decoded.type, "Spectral Kris");
    assert.deepEqual(decoded.stats, [{ type: "and", filters: [] }]);
    assert.deepEqual(decoded.filters.type_filters.filters.rarity, { option: "rare" });

    // Already valid inner-query slug stays identical
    assert.equal(await repairPinnedSearchSlug(repaired), repaired);

    // Non-gzip slug stays identical
    assert.equal(await repairPinnedSearchSlug("abc123def"), "abc123def");
  });

  it("strips untrusted iconUrl and priceIconUrl in readPinnedItems, addPinnedItem, and bulkImportPinnedItems", async () => {
    const prevChrome = (globalThis as { chrome?: unknown }).chrome;
    const local = createMemoryStorage();
    (globalThis as unknown as { chrome: unknown }).chrome = {
      storage: {
        local: local.area,
        sync: createMemoryStorage().area,
        onChanged: { addListener() {} }
      },
      runtime: { id: "test-ext", lastError: null }
    };

    const makePin = (
      id: string,
      listingId: string,
      iconUrl: string | null,
      priceIconUrl: string | null
    ): PinnedItem => ({
      id,
      game: "poe2",
      listingId,
      league: "Standard",
      name: "Mageblood",
      baseType: "Utility Belt",
      typeLine: "Utility Belt",
      rarity: "unique",
      foil: false,
      ilvl: 82,
      seller: "seller1",
      priceLabel: "100 div",
      priceIconUrl,
      iconUrl,
      searchSlug: "abc123",
      pinnedAt: 1000
    });

    try {
      await local.area.set({
        [STORAGE_KEYS.pinnedItemsPoe2]: [
          makePin("pin_stored_bad", "L0", "javascript:alert(1)", "https://evil.example/p.png"),
          makePin(
            "pin_stored_good",
            "L1",
            "https://web.poecdn.com/gen/image/item.png",
            "icons/poe2/currencies/divine-orb.webp"
          )
        ]
      });

      const readBack = await readPinnedItems(local.area);
      assert.equal(readBack[0].iconUrl, null);
      assert.equal(readBack[0].priceIconUrl, null);
      assert.equal(readBack[1].iconUrl, "https://web.poecdn.com/gen/image/item.png");
      assert.equal(readBack[1].priceIconUrl, "icons/poe2/currencies/divine-orb.webp");

      const addedBad = await addPinnedItem(
        makePin("pin_add_bad", "L2", "data:image/png;base64,AAA", "http://web.poecdn.com/a.png")
      );
      assert.equal(addedBad.added, true);
      assert.equal(addedBad.item.iconUrl, null);
      assert.equal(addedBad.item.priceIconUrl, null);

      const addedGood = await addPinnedItem(
        makePin(
          "pin_add_good",
          "L3",
          "icons/poe2/uniques/mageblood.webp",
          "https://web.poecdn.com/gen/image/div.png"
        )
      );
      assert.equal(addedGood.added, true);
      assert.equal(addedGood.item.iconUrl, "icons/poe2/uniques/mageblood.webp");
      assert.equal(addedGood.item.priceIconUrl, "https://web.poecdn.com/gen/image/div.png");

      const importedCount = await bulkImportPinnedItems([
        makePin("pin_imp_bad", "L4", "../icons/poe2/categories/ring.webp", "//evil.example/x.png"),
        makePin(
          "pin_imp_good",
          "L5",
          "https://web.poecdn.com/gen/image/ok.png",
          "icons/poe2/currencies/chaos-orb.webp"
        )
      ]);
      assert.equal(importedCount, 2);

      const finalPins = await readPinnedItems(local.area);
      const byId = new Map(finalPins.map((p) => [p.id, p]));
      assert.equal(byId.get("pin_imp_bad")?.iconUrl, null);
      assert.equal(byId.get("pin_imp_bad")?.priceIconUrl, null);
      assert.equal(byId.get("pin_imp_good")?.iconUrl, "https://web.poecdn.com/gen/image/ok.png");
      assert.equal(byId.get("pin_imp_good")?.priceIconUrl, "icons/poe2/currencies/chaos-orb.webp");
    } finally {
      (globalThis as unknown as { chrome: unknown }).chrome = prevChrome;
    }
  });
});
