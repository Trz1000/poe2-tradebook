import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { formatPoE2ItemForPoB2, pluralizePoE2ItemClass } from "@/lib/features/copy-item-pob2";

function docEl(html: string): Element {
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  const target = document.body.firstElementChild;
  assert.ok(target, "Expected root element");
  return target;
}

describe("PoE 2 Copy Item for Path of Building 2", () => {
  it("formats full Empyrean Razor Spectral Kris with rune, bonded, implicit+desecrated duplicate, sockets before ilvl, and stripped sum/pseudo/actions", () => {
    const row = docEl(`
      <div class="row" data-id="empyrean1">
        <div class="left">
          <div class="sockets"><div class="socket socket--rune"></div></div>
        </div>
        <div class="item-popup item-popup--rare">
          <div class="item-popup__header">
            <div class="item-popup__header-line">Empyrean Razor</div>
            <div class="item-popup__header-line">Spectral Kris</div>
          </div>
          <div class="item-property">Dagger</div>
          <div class="item-property">Quality: <span style="--colour-augmented: 1">+20%</span></div>
          <div class="item-property">Elemental Damage: <span style="--colour-fire-damage: 1">12-24</span>, <span style="--colour-cold-damage: 1">10-20</span>, <span style="--colour-lightning-damage: 1">1-50</span></div>
          <hr name="properties" />
          <div class="item-property item-popup__property--requirements">Requires: Level 76, 96 Dex, 76 Int</div>
          <div class="item-property">Item Level: 81</div>
          <div class="item-mod item-mod--rune" data-field="stat.rune.stat_1">Adds 18 to 26 Cold Damage<span class="el-affix-actions">+ -</span></div>
          <div class="item-mod item-mod--bonded" data-field="stat.rune.stat_2">Bonded: 20% increased Freeze Buildup</div>
          <div class="item-mod item-mod--implicit" data-field="stat.implicit.stat_3">+7 to Maximum Darkness</div>
          <div class="item-mod item-mod--pseudo" data-field="stat.pseudo.stat_9">+50% total Elemental Resistance</div>
          <div class="item-mod" data-field="stat.explicit.stat_99">Sum: 1,234.5</div>
          <div class="item-mod item-mod--desecrated" data-field="stat.desecrated.stat_3">+7 to Maximum Darkness<span class="lc l">P2</span></div>
          <div class="item-mod item-mod--crafted" data-field="stat.crafted.stat_4">12% increased Attack Speed</div>
          <div class="item-popup__flavour-text">Whispered across broken skies.</div>
          <div class="item-property" style="--colour-currency: 1">~b/o 12 divine</div>
        </div>
      </div>
    `);

    const text = formatPoE2ItemForPoB2(row);
    const lines = text.split("\n");

    assert.ok(text.startsWith("Item Class: Daggers\nRarity: Rare\nEmpyrean Razor\nSpectral Kris"));
    assert.ok(text.includes("Quality: +20% (augmented)"));
    assert.ok(text.includes("12-24 (fire)"));
    assert.ok(text.includes("10-20 (cold)"));
    assert.ok(text.includes("1-50 (lightning)"));

    // Sockets MUST come BEFORE Item Level
    const socketsIdx = lines.indexOf("Sockets: S");
    const ilvlIdx = lines.indexOf("Item Level: 81");
    assert.ok(socketsIdx > -1, "Expected Sockets: S");
    assert.ok(ilvlIdx > socketsIdx, "Item Level must appear after Sockets");

    // Rune + Bonded must have (rune), NOT (augment)
    assert.ok(text.includes("Adds 18 to 26 Cold Damage (rune)"));
    assert.ok(text.includes("Bonded: 20% increased Freeze Buildup (rune)"));
    assert.ok(!text.includes("(augment)"));

    // Implicit AND identical desecrated explicit both preserved with unified advanced headers
    assert.ok(text.includes("{ Implicit Modifier }\n+7 to Maximum Darkness (implicit)"));
    assert.ok(text.includes("{ Desecrated Prefix Modifier }\n+7 to Maximum Darkness (desecrated)"));
    assert.ok(text.includes("{ Crafted Modifier }\n12% increased Attack Speed (crafted)"));
    assert.ok(text.includes("Note: ~b/o 12 divine"));

    // Stripped elements
    assert.ok(!text.includes("total Elemental Resistance"));
    assert.ok(!text.includes("Sum:"));
    assert.ok(!text.includes("+ -"));
    assert.ok(!text.includes("P2"));
    assert.ok(!text.includes("Whispered across broken skies"));
    // Bare "Dagger" omitted from properties section
    assert.ok(!lines.includes("Dagger"));
  });

  it("normalizes Sanctified Sceptre Granted Skill colon and status flag", () => {
    const row = docEl(`
      <div class="row" data-id="sceptre1">
        <div class="item-popup item-popup--rare">
          <div class="item-popup__header">
            <div class="item-popup__header-line">Omen Spire</div>
            <div class="item-popup__header-line">Rattling Sceptre</div>
          </div>
          <div class="item-property">Sceptre</div>
          <hr name="properties" />
          <div class="item-property">Item Level: 82</div>
          <div class="item-popup__property--skill">Grants Skill Level 18 Skeletal Warrior Minion</div>
          <div class="item-mod" data-field="stat.explicit.stat_10">+1 to Level of all Minion Skills</div>
          <div class="item-popup__sanctified">Sanctified</div>
        </div>
      </div>
    `);

    const text = formatPoE2ItemForPoB2(row);
    assert.ok(text.includes("Item Class: Sceptres"));
    assert.ok(text.includes("Grants Skill: Level 18 Skeletal Warrior Minion"));
    assert.ok(text.includes("--------\nGrants Skill: Level 18 Skeletal Warrior Minion\n--------"));
    assert.ok(text.includes("\nSanctified"));
  });

  it("handles Twice Corrupted Unique Jewel with enchant, Limited to, and stripped flavour", () => {
    const row = docEl(`
      <div class="row" data-id="jewel1">
        <div class="item-popup item-popup--unique">
          <div class="item-popup__header">
            <div class="item-popup__header-line">Against the Darkness</div>
            <div class="item-popup__header-line">Time-Lost Diamond</div>
          </div>
          <div class="item-property">Jewel</div>
          <div class="item-property">Limited to: 1</div>
          <hr name="properties" />
          <div class="item-property">Item Level: 80</div>
          <div class="item-mod item-mod--enchant" data-field="stat.enchant.stat_1">Small Passive Skills in Radius also grant +2% Fire Resistance</div>
          <div class="item-popup__flavour-text">Flavour text removed.</div>
          <div class="item-popup__desc-text">Description removed.</div>
          <div class="item-popup__corrupted">Twice Corrupted</div>
        </div>
      </div>
    `);

    const text = formatPoE2ItemForPoB2(row);
    assert.ok(text.includes("Item Class: Jewels"));
    assert.ok(text.includes("Rarity: Unique"));
    assert.ok(text.includes("Limited to: 1"));
    assert.ok(text.includes("Small Passive Skills in Radius also grant +2% Fire Resistance (enchant)"));
    assert.ok(text.includes("Twice Corrupted"));
    assert.ok(!text.includes("Flavour text removed"));
    assert.ok(!text.includes("Description removed"));
  });

  it("handles Vaal class normalization, jewel sockets, combined flags, desecrated wrapper, multi-line mods, and foil unique", () => {
    assert.equal(pluralizePoE2ItemClass("Vaal Body Armour"), "Body Armours");
    assert.equal(pluralizePoE2ItemClass("Tower Shield"), "Shields");
    assert.equal(pluralizePoE2ItemClass("Focus"), "Foci");
    assert.equal(pluralizePoE2ItemClass("Quarterstaff"), "Quarterstaves");
    assert.equal(pluralizePoE2ItemClass("Staff"), "Staves");

    const row = docEl(`
      <div class="row" data-id="armour1">
        <div class="left">
          <div class="sockets">
            <div class="socket socket--rune"></div>
            <div class="socket socket--rune"></div>
            <div class="socket socket--jewel"></div>
          </div>
        </div>
        <div class="item-popup item-popup--rare">
          <div class="item-popup__header">
            <div class="item-popup__header-line">Dusk Mantle</div>
            <div class="item-popup__header-line">Expert Waxed Jacket</div>
          </div>
          <div class="item-property">Vaal Body Armour</div>
          <hr name="properties" />
          <div class="item-property">Item Level: 79</div>
          <div class="item-mod item-mod--fractured item-mod--crafted" data-field="stat.fractured.stat_1">Line One<br />Line Two</div>
          <div class="item-popup__desecrated">
            <div class="item-mod" data-field="stat.explicit.stat_2">Desecrated Prefix</div>
          </div>
        </div>
      </div>
    `);

    const text = formatPoE2ItemForPoB2(row);
    assert.ok(text.includes("Item Class: Body Armours"));
    assert.ok(text.includes("Sockets: S S J"));
    // Multi-line <br> hybrid mod shares ONE header
    assert.ok(
      text.includes(
        "{ Fractured Crafted Modifier }\nLine One (fractured) (crafted)\nLine Two (fractured) (crafted)"
      )
    );
    assert.equal(
      (text.match(/\{ Fractured Crafted Modifier \}/g) ?? []).length,
      1,
      "Multi-line <br> mod must share a single header"
    );
    assert.ok(text.includes("Fractured Item"));
    // Unrevealed Desecrated Prefix has header and NO (desecrated) inline suffix
    assert.ok(text.includes("{ Desecrated Prefix Modifier }\nDesecrated Prefix"));
    assert.ok(!text.includes("Desecrated Prefix (desecrated)"));
  });

  it("handles foil unique, magic, and normal items with raw markup stripped", () => {
    const foil = docEl(`
      <div class="row">
        <div class="item-popup item-popup--unique item-popup--foil">
          <div class="item-popup__header">
            <div class="item-popup__header-line">Mageblood</div>
            <div class="item-popup__header-line">Utility Belt</div>
          </div>
          <div class="item-property">Belt</div>
          <hr name="properties" />
          <div class="item-property">Item Level: 84</div>
          <div class="item-mod" data-field="stat.explicit.stat_1">[ChaosResistance|Chaos Resistance] +20%</div>
        </div>
      </div>
    `);
    const text = formatPoE2ItemForPoB2(foil);
    assert.ok(text.includes("Item Class: Belts"));
    assert.ok(text.includes("Rarity: Unique"));
    assert.ok(text.includes("Chaos Resistance +20%"));
    assert.ok(!text.includes("[ChaosResistance|"));
    assert.ok(!text.includes("{ Modifier }"), "Unique items must not emit spurious advanced headers");
    assert.ok(text.includes("Foil Unique"));
  });

  it("keeps Unique items clean without spurious advanced headers", () => {
    const jewel = docEl(`
      <div class="row">
        <div class="item-popup item-popup--unique">
          <div class="item-popup__header">
            <div class="item-popup__header-line">Against the Darkness</div>
            <div class="item-popup__header-line">Time-Lost Diamond</div>
          </div>
          <div class="item-property">Jewel</div>
          <div class="item-mod item-mod--implicit" data-field="stat.implicit.stat_1">+5 to Strength</div>
          <div class="item-mod item-mod--explicit" data-field="stat.explicit.stat_2">Notable Passive Skills in Radius also grant +4% Cold Resistance</div>
        </div>
      </div>
    `);
    const text = formatPoE2ItemForPoB2(jewel);
    assert.ok(!text.includes("{ Implicit Modifier }"));
    assert.ok(!text.includes("{ Modifier }"));
    assert.ok(text.includes("+5 to Strength (implicit)"));
    assert.ok(text.includes("Notable Passive Skills in Radius also grant +4% Cold Resistance"));
  });

  it("handles live trade2 HTML: P2/S3 badges stripped, Implicits vs Explicits grouped, Fractured Item status added, Magic rarity detected, and runes/reqs/sockets/properties preserved", () => {
    const row = docEl(`
      <div class="row" data-id="coe1">
        <div class="left">
          <div class="sockets"><div class="socket socket--rune"></div></div>
        </div>
        <div class="item-popup item-popup--rare">
          <div class="item-popup__header">
            <div class="item-popup__header-line">Empyrean Razor</div>
            <div class="item-popup__header-line">Spectral Kris</div>
          </div>
          <div class="item-popup__content">
            <div class="item-property">Dagger</div>
            <div class="item-property">Quality: <span style="--colour-augmented: 1">+20%</span></div>
            <div class="item-property item-popup__property--requirements">Requires: Level 76, 96 Dex</div>
            <div class="item-property">Item Level: 81</div>
            <div class="item-mod item-mod--rune"><span data-field="stat.rune.stat_1" class="s lc"><span>Adds 18 to 26 Cold Damage</span></span></div>
            <div class="item-mod item-mod--implicit"><span data-field="stat.implicit.stat_3" class="s lc"><span>+7 to Maximum Darkness</span></span></div>
            <div class="item-mod item-mod--explicit">
              <span data-field="stat.explicit.stat_709508406" class="s lc"><span>Adds 82 to 125 Fire Damage</span></span>
              <span class="lc l pr">P2</span>
              <span class="lc r pr"></span>
              <span class="el-affix-actions">+−</span>
            </div>
            <div class="item-mod item-mod--explicit item-mod--fractured">
              <span data-field="stat.fractured.stat_20" class="s lc"><span>24% increased Critical Hit Chance</span></span>
              <span class="lc l pr">S3</span>
            </div>
            <div class="item-mod item-mod--desecrated">
              <span data-field="stat.desecrated.stat_9" class="s lc"><span>+10 to Intelligence</span></span>
              <span class="lc l pr">S2</span>
            </div>
            <div><span class="lc" style="color: var(--colour-unmet);">Corrupted</span></div>
          </div>
        </div>
      </div>
    `);

    const out = formatPoE2ItemForPoB2(row);
    assert.ok(out.includes("Item Class: Daggers\nRarity: Rare\nEmpyrean Razor\nSpectral Kris"));
    assert.ok(out.includes("Quality: +20% (augmented)"));
    assert.ok(out.includes("Requires: Level 76, 96 Dex"));
    assert.ok(out.includes("Sockets: S"));
    assert.ok(out.includes("Item Level: 81"));
    assert.ok(out.includes("Adds 18 to 26 Cold Damage (rune)"));
    assert.ok(out.includes("{ Implicit Modifier }\n+7 to Maximum Darkness (implicit)"));
    assert.ok(out.includes("{ Prefix Modifier }\nAdds 82 to 125 Fire Damage"));
    assert.ok(out.includes("{ Fractured Suffix Modifier }\n24% increased Critical Hit Chance (fractured)"));
    assert.ok(out.includes("{ Desecrated Suffix Modifier }\n+10 to Intelligence (desecrated)"));
    assert.ok(out.includes("Fractured Item"));
    assert.ok(out.includes("Corrupted"));
    assert.ok(!out.includes("P2"));
    assert.ok(!out.includes("S3"));
    assert.ok(!out.includes("S2"));
    assert.ok(!out.includes("+−"));

    // Explicits must be grouped together (not separated by -------- per mod)
    const expSection = out.split("\n--------\n").find((s) => s.includes("Adds 82 to 125 Fire Damage"));
    assert.ok(expSection?.includes("24% increased Critical Hit Chance (fractured)"));
    assert.ok(expSection?.includes("+10 to Intelligence (desecrated)"));

    const magic = docEl(`
      <div class="item-popup item-popup--magic">
        <div class="item-popup__header-line">Ruby Ring of the Ice</div>
        <div class="item-property">Ring</div>
        <div class="item-mod"><span data-field="stat.explicit.stat_1">+15% to Cold Resistance</span><span class="lc l pr">S1</span></div>
      </div>
    `);
    const magicOut = formatPoE2ItemForPoB2(magic);
    assert.ok(magicOut.includes("Rarity: Magic"));
    assert.ok(magicOut.includes("{ Suffix Modifier }\n+15% to Cold Resistance"));
    assert.ok(!magicOut.includes("S1"));
  });

  it("handles live trade2 plain status divs, non-levelled Grants Skill, inner span data-field, and all 6 foil header classes", () => {
    for (const foilClass of ["--amethyst", "--aureate", "--cobalt", "--ruby", "--sunset", "--verdant"]) {
      const foilRow = docEl(`
        <div class="row">
          <div class="item-popup item-popup__header${foilClass}">
            <div class="item-popup__header-line">Headhunter</div>
            <div class="item-popup__header-line">Heavy Belt</div>
          </div>
        </div>
      `);
      const out = formatPoE2ItemForPoB2(foilRow);
      assert.ok(out.includes("Rarity: Unique"), `Expected Unique for ${foilClass}`);
      assert.ok(out.includes("Foil Unique"), `Expected Foil Unique for ${foilClass}`);
      assert.ok(!out.includes("{ Modifier }"), `Unexpected advanced header for ${foilClass}`);
    }

    const liveRow = docEl(`
      <div class="row" data-id="live1">
        <div class="item-popup item-popup--rare">
          <div class="item-popup__header">
            <div class="item-popup__header-line">Storm Pike</div>
            <div class="item-popup__header-line">War Spear</div>
          </div>
          <div class="item-popup__content">
            <div class="item-property">Spear</div>
            <div class="item-property">Item Level: 80</div>
            <div class="item-popup__property--skill">Grants Skill Spear Throw</div>
            <div class="item-mod item-mod--explicit">
              <span data-field="stat.explicit.stat_709508406" class="s lc"><span>Adds 82 to 125 Fire Damage</span></span>
              <span class="lc l pr">P2</span>
            </div>
            <div class="item-mod item-mod--explicit">
              <span data-field="stat.pseudo.stat_99" class="s lc"><span>+40% total Resistance</span></span>
            </div>
            <div><span class="lc" style="color: var(--colour-unmet);">Corrupted</span></div>
            <div><span class="lc" style="color: var(--colour-sanctified);">Sanctified</span></div>
          </div>
        </div>
      </div>
    `);
    const text = formatPoE2ItemForPoB2(liveRow);
    assert.ok(text.includes("Grants Skill: Spear Throw"));
    assert.ok(text.includes("{ Prefix Modifier }\nAdds 82 to 125 Fire Damage"));
    assert.ok(!text.includes("P2"));
    assert.ok(!text.includes("total Resistance"));
    assert.ok(text.includes("\nCorrupted\n"));
    assert.ok(text.includes("\nSanctified"));
  });
});
