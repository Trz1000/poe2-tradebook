import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  loadUniquesCatalog,
  matchBookmarkIconWithSlug,
  matchItemIconSync,
  resetIconMatcherCacheForTests,
  resolveExtensionAssetUrl,
  resolveFolderIconPath,
  resolveFolderIconUrl,
  sanitizeIconUrl,
  type IconCatalog
} from "@/lib/services/item-icon-matcher";
import { encodeTradeQuerySlug } from "@/lib/features/pinned-item-query";

describe("Smart Bookmark Item Icons", () => {
  it("evaluates equipment slots BEFORE jewel gemstone words (Ruby/Sapphire/Emerald/Diamond Ring -> Ring)", () => {
    const uniques = new Map<string, string>([
      ["mageblood", "icons/poe2/uniques/mageblood.webp"]
    ]);

    for (const title of ["Ruby Ring", "Sapphire Ring", "Emerald Ring", "Diamond Ring"]) {
      const m = matchItemIconSync(title, uniques);
      assert.ok(m, `Expected match for ${title}`);
      assert.equal(m.label, "Ring", `${title} must resolve to Ring, not Jewel`);
      assert.ok(m.src.includes("ring.webp"));
    }

    const jewel = matchItemIconSync("Ruby Jewel", uniques);
    assert.equal(jewel?.label, "Jewel");

    const mb = matchItemIconSync("Mageblood Utility Belt", uniques);
    assert.equal(mb?.isUnique, true);
    assert.equal(mb?.src, "/icons/poe2/uniques/mageblood.webp");
  });

  it("uses bounded retries on transient fetch failures and does not poison cache permanently", async () => {
    resetIconMatcherCacheForTests();
    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      if (calls === 1) return new Response("fail", { status: 500 });
      return new Response(JSON.stringify({ Mageblood: "https://example.com/mb.webp" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }) as typeof fetch;

    const first = await loadUniquesCatalog(mockFetch);
    assert.equal(first, null);
    assert.equal(calls, 1);

    // Immediate retry within backoff window is skipped
    const skipped = await loadUniquesCatalog(mockFetch);
    assert.equal(skipped, null);
    assert.equal(calls, 1);

    // After resetting cache, loadUniquesCatalog accepts bundled paths & trusted HTTPS and rejects untrusted URLs
    resetIconMatcherCacheForTests();
    const sanitizedFetch = (async () =>
      new Response(
        JSON.stringify({
          Mageblood: "icons/poe2/uniques/mageblood.webp",
          Trusted: "https://web.poecdn.com/gen/image/trusted.png",
          Untrusted: "https://example.com/mb.webp",
          Traversal: "../icons/poe2/uniques/evil.webp",
          Js: "javascript:alert(1)"
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as typeof fetch;

    const loaded = await loadUniquesCatalog(sanitizedFetch);
    assert.ok(loaded);
    assert.equal(loaded.get("mageblood"), "icons/poe2/uniques/mageblood.webp");
    assert.equal(loaded.get("trusted"), "https://web.poecdn.com/gen/image/trusted.png");
    assert.equal(loaded.has("untrusted"), false);
    assert.equal(loaded.has("traversal"), false);
    assert.equal(loaded.has("js"), false);
    resetIconMatcherCacheForTests();
  });

  it("decodes compressed H4sI trade query slugs to resolve icons for generic titles", async () => {
    const uniques = new Map<string, string>([
      ["mageblood", "icons/poe2/uniques/mageblood.webp"]
    ]);

    const uniqueSlug = await encodeTradeQuerySlug({ query: { name: "Mageblood" } });
    const uniqueMatch = await matchBookmarkIconWithSlug("My Search", uniqueSlug, uniques);
    assert.equal(uniqueMatch?.isUnique, true);
    assert.equal(uniqueMatch?.src, "/icons/poe2/uniques/mageblood.webp");

    const ringSlug = await encodeTradeQuerySlug({
      query: { filters: { type_filters: { filters: { category: { option: "accessory.ring" } } } } }
    });
    const ringMatch = await matchBookmarkIconWithSlug("Upgrade #2", ringSlug, uniques);
    assert.equal(ringMatch?.label, "Ring");
    assert.ok(ringMatch?.src.includes("ring.webp"));
  });

  it("maps folder icon slugs, filenames, and folder titles to bundled webp paths", () => {
    assert.equal(
      resolveFolderIconPath("icons/ascendancies/infiltrator.png"),
      "icons/poe2/ascendancies/shadow2.webp"
    );
    assert.equal(
      resolveFolderIconPath("master-at-arms"),
      "icons/poe2/ascendancies/duelist1.webp"
    );
    assert.equal(
      resolveFolderIconPath("custom-icon", "Master at Arms"),
      "icons/poe2/ascendancies/duelist1.webp"
    );
    assert.equal(
      resolveFolderIconPath("custom-icon", "Juicing"),
      "icons/poe2/tablets/precursortabletgeneric.webp"
    );
    assert.equal(
      resolveFolderIconPath("custom-icon", "Crafting"),
      "icons/poe2/currencies/chaos-orb.webp"
    );
    assert.equal(
      resolveFolderIconUrl("icons/poe2/currencies/chaos-orb.webp"),
      "/icons/poe2/currencies/chaos-orb.webp"
    );
  });

  it("matches per-mechanic tablet icons distinctly before generic tablet fallback", () => {
    const uniques = new Map<string, string>();
    assert.ok(matchItemIconSync("Expedition Tablet", uniques)?.src.includes("precursortabletexpedition.webp"));
    assert.ok(matchItemIconSync("Abyss Tablet", uniques)?.src.includes("precursortabletabyssunique1.webp"));
    assert.ok(matchItemIconSync("Breach Tablet", uniques)?.src.includes("precursortabletbreach.webp"));
    assert.ok(matchItemIconSync("Delirium Tablet", uniques)?.src.includes("precursortabletdelirium.webp"));
    assert.ok(matchItemIconSync("Ritual Tablet", uniques)?.src.includes("precursortabletritual.webp"));
    assert.ok(matchItemIconSync("Irradiated Tablet", uniques)?.src.includes("precursortabletgeneric.webp"));
  });

  it("sanitizes icon URLs, folder icon paths, and extension asset URLs strictly", () => {
    const rejected = [
      "http://web.poecdn.com/a.png",
      "http://evil.example/a.png",
      "javascript:alert(1)",
      "data:image/png;base64,AAA",
      "https://evil.example/pixel.png",
      "https://web.poecdn.com.evil.example/a.png",
      "//evil.example/a.png",
      "../icons/poe2/categories/ring.webp",
      "icons/poe2/../icon-128.png"
    ];

    for (const bad of rejected) {
      assert.equal(sanitizeIconUrl(bad), null, `sanitizeIconUrl must reject ${bad}`);
      assert.equal(
        resolveFolderIconPath(bad, "Breach"),
        null,
        `resolveFolderIconPath must reject ${bad} without keyword fallback`
      );
      assert.equal(
        resolveExtensionAssetUrl(bad),
        "",
        `resolveExtensionAssetUrl must reject ${bad}`
      );
    }

    assert.equal(
      sanitizeIconUrl("icons/poe2/uniques/mageblood.webp"),
      "icons/poe2/uniques/mageblood.webp"
    );
    assert.equal(
      resolveExtensionAssetUrl("icons/poe2/uniques/mageblood.webp"),
      "/icons/poe2/uniques/mageblood.webp"
    );
    assert.equal(
      resolveFolderIconPath("icons/poe2/uniques/mageblood.webp"),
      "icons/poe2/uniques/mageblood.webp"
    );

    const allowedHttps = [
      "https://web.poecdn.com/gen/image/a.png",
      "https://assets.poe.ninja/a.png",
      "https://poe.ninja/a.png"
    ];
    for (const good of allowedHttps) {
      assert.equal(sanitizeIconUrl(good), good);
      assert.equal(resolveExtensionAssetUrl(good), good);
      assert.equal(resolveFolderIconPath(good), good);
    }
  });

  it("redirects legacy mechanics and categories bundled paths to canonical folders", () => {
    const legacyCases: Array<[string, string]> = [
      ["icons/poe2/mechanics/runes.webp", "icons/poe2/currencies/runes.webp"],
      ["icons/poe2/mechanics/forgemarks.webp", "icons/poe2/currencies/forgemarks.webp"],
      ["icons/poe2/mechanics/verisium.webp", "icons/poe2/currencies/verisium.webp"],
      ["icons/poe2/mechanics/gems.webp", "icons/poe2/misc/gems.webp"],
      ["icons/poe2/mechanics/waystones.webp", "icons/poe2/misc/waystones.webp"],
      ["icons/poe2/mechanics/fragments.webp", "icons/poe2/misc/fragments.webp"],
      ["icons/poe2/categories/ring.webp", "icons/poe2/misc/ring.webp"],
      ["icons/poe2/categories/amulet.webp", "icons/poe2/misc/amulet.webp"],
      ["icons/poe2/categories/belt.webp", "icons/poe2/misc/belt.webp"],
      ["icons/poe2/categories/charm.webp", "icons/poe2/misc/charm.webp"],
      ["icons/poe2/categories/jewel.webp", "icons/poe2/misc/jewel.webp"],
      ["icons/poe2/categories/flask.webp", "icons/poe2/misc/life-flask.webp"],
      ["icons/poe2/categories/gem.webp", "icons/poe2/misc/gems.webp"],
      ["icons/poe2/categories/waystone.webp", "icons/poe2/misc/waystones.webp"],
      ["icons/poe2/categories/rune.webp", "icons/poe2/currencies/runes.webp"],
      ["icons/poe2/categories/essence.webp", "icons/poe2/mechanics/essence.webp"],
      ["icons/poe2/categories/currency.webp", "icons/poe2/currencies/exalted-orb.webp"],
      ["icons/poe2/categories/helmet.webp", "icons/poe2/armours/helmet.webp"],
      ["icons/poe2/categories/body-armour.webp", "icons/poe2/armours/body-armour.webp"],
      ["icons/poe2/categories/gloves.webp", "icons/poe2/armours/gloves.webp"],
      ["icons/poe2/categories/boots.webp", "icons/poe2/armours/boots.webp"],
      ["icons/poe2/categories/focus.webp", "icons/poe2/armours/focus.webp"],
      ["icons/poe2/categories/quiver.webp", "icons/poe2/armours/quiver.webp"],
      ["icons/poe2/categories/shield.webp", "icons/poe2/armours/tower-shield.webp"],
      ["icons/poe2/categories/bow.webp", "icons/poe2/weapons/bow.webp"],
      ["icons/poe2/categories/crossbow.webp", "icons/poe2/weapons/crossbow.webp"],
      ["icons/poe2/categories/dagger.webp", "icons/poe2/weapons/dagger.webp"],
      ["icons/poe2/categories/quarterstaff.webp", "icons/poe2/weapons/quarterstaff.webp"],
      ["icons/poe2/categories/sceptre.webp", "icons/poe2/weapons/sceptre.webp"],
      ["icons/poe2/categories/spear.webp", "icons/poe2/weapons/spear.webp"],
      ["icons/poe2/categories/staff.webp", "icons/poe2/weapons/staff.webp"],
      ["icons/poe2/categories/wand.webp", "icons/poe2/weapons/wand.webp"],
      ["icons/poe2/categories/mace.webp", "icons/poe2/weapons/one-hand-mace.webp"]
    ];

    for (const [legacy, expected] of legacyCases) {
      assert.equal(resolveFolderIconPath(legacy), expected, `${legacy} -> ${expected}`);
    }
    assert.equal(resolveFolderIconPath("runes"), "icons/poe2/currencies/runes.webp");
    assert.equal(resolveFolderIconPath("forgemarks"), "icons/poe2/currencies/forgemarks.webp");
    assert.equal(resolveFolderIconPath("verisium"), "icons/poe2/currencies/verisium.webp");
    assert.equal(resolveFolderIconPath("gems"), "icons/poe2/misc/gems.webp");
    assert.equal(resolveFolderIconPath("waystones"), "icons/poe2/misc/waystones.webp");
    assert.equal(resolveFolderIconPath("fragments"), "icons/poe2/misc/fragments.webp");
  });

  it("matches new weapon, armour, and misc classes by text and compressed slug", async () => {
    const uniques = new Map<string, string>();
    const textCases: Array<[string, string, string]> = [
      ["Claw", "Claw", "icons/poe2/weapons/claw.webp"],
      ["Two-Hand Sword", "Two-Hand Sword", "icons/poe2/weapons/two-hand-sword.webp"],
      ["One-Hand Axe", "One-Hand Axe", "icons/poe2/weapons/one-hand-axe.webp"],
      ["Two-Hand Mace", "Two-Hand Mace", "icons/poe2/weapons/two-hand-mace.webp"],
      ["Flail", "Flail", "icons/poe2/weapons/flail.webp"],
      ["Talisman", "Talisman", "icons/poe2/weapons/talisman.webp"],
      ["Trap", "Trap", "icons/poe2/weapons/trap.webp"],
      ["Buckler", "Buckler", "icons/poe2/armours/buckler.webp"],
      ["Targe", "Targe", "icons/poe2/armours/targe.webp"],
      ["Crest Shield", "Crest Shield", "icons/poe2/armours/crest-shield.webp"],
      ["Tower Shield", "Tower Shield", "icons/poe2/armours/tower-shield.webp"],
      ["Mana Flask", "Mana Flask", "icons/poe2/misc/mana-flask.webp"],
      ["Life Flask", "Life Flask", "icons/poe2/misc/life-flask.webp"],
      ["Fragment", "Fragment", "icons/poe2/misc/fragments.webp"],
      ["Map Fragment", "Fragment", "icons/poe2/misc/fragments.webp"],
      ["Waystone", "Waystone", "icons/poe2/misc/waystones.webp"]
    ];

    for (const [text, expectedLabel, expectedPath] of textCases) {
      const m = matchItemIconSync(text, uniques);
      assert.ok(m, `Expected icon match for ${text}`);
      assert.equal(m.label, expectedLabel, `Label mismatch for ${text}`);
      assert.equal(m.src, `/${expectedPath}`, `Path mismatch for ${text}`);
    }

    const slugCases: Array<[string, string]> = [
      ["weapon.claw", "icons/poe2/weapons/claw.webp"],
      ["weapon.twosword", "icons/poe2/weapons/two-hand-sword.webp"],
      ["weapon.oneaxe", "icons/poe2/weapons/one-hand-axe.webp"],
      ["weapon.flail", "icons/poe2/weapons/flail.webp"],
      ["weapon.talisman", "icons/poe2/weapons/talisman.webp"],
      ["weapon.trap", "icons/poe2/weapons/trap.webp"],
      ["armour.buckler", "icons/poe2/armours/buckler.webp"],
      ["armour.shield", "icons/poe2/armours/tower-shield.webp"],
      ["map.fragment", "icons/poe2/misc/fragments.webp"]
    ];
    for (const [option, expectedPath] of slugCases) {
      const slug = await encodeTradeQuerySlug({
        query: { filters: { type_filters: { filters: { category: { option } } } } }
      });
      const m = await matchBookmarkIconWithSlug("Search", slug, uniques);
      assert.equal(m?.src, `/${expectedPath}`, `Slug category ${option} -> ${expectedPath}`);
    }
  });

  it("maintains valid catalog.json structure and bundled webp files on disk", () => {
    const publicDir = path.resolve(process.cwd(), "public");
    const catalogPath = path.join(publicDir, "icons", "poe2", "catalog.json");
    const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8")) as IconCatalog;

    assert.deepEqual(Object.keys(catalog), [
      "currencies",
      "ascendancies",
      "weapons",
      "armours",
      "mechanics",
      "tablets",
      "misc"
    ]);

    assert.equal(catalog.weapons.length, 18, "weapons should contain all 18 PoE 2 weapon classes");
    assert.equal(catalog.armours.length, 10, "armours should contain all 10 PoE 2 armour classes");
    assert.equal(catalog.mechanics.length, 7, "mechanics should contain only the 7 league mechanics");
    assert.equal(catalog.misc.length, 10, "misc should contain 10 entries");
    assert.equal(
      fs.existsSync(path.join(publicDir, "icons", "poe2", "categories")),
      false,
      "obsolete categories directory must be removed"
    );

    const mechanicSlugs = catalog.mechanics.map((e) => e.id.split("/")[1]);
    assert.deepEqual(
      [...mechanicSlugs].sort(),
      ["abyss", "breach", "delirium", "essence", "expedition", "ritual", "vaal"]
    );
    for (const moved of ["runes", "gems", "waystones", "fragments", "forgemarks", "verisium"]) {
      assert.equal(mechanicSlugs.includes(moved), false, `${moved} must not be in mechanics`);
    }

    const currencySlugs = catalog.currencies.map((e) => e.id.split("/")[1]);
    for (const id of ["runes", "forgemarks", "verisium"]) {
      assert.equal(currencySlugs.includes(id), true, `${id} must be in currencies`);
    }

    const miscSlugs = catalog.misc.map((e) => e.id.split("/")[1]);
    for (const id of ["gems", "waystones", "fragments"]) {
      assert.equal(miscSlugs.includes(id), true, `${id} must be in misc`);
    }

    for (const [groupName, entries] of Object.entries(catalog)) {
      for (const entry of entries) {
        const diskPath = path.join(publicDir, entry.path);
        assert.equal(
          fs.existsSync(diskPath),
          true,
          `Missing icon file for ${groupName}/${entry.id}: ${diskPath}`
        );
      }
    }
  });
});
