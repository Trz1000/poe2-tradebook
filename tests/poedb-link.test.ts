import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import {
  buildPoedbUrl,
  POEDB_BASE,
  POEDB_MODIFIERS_URL,
  resolvePoedbUrl
} from "@/lib/features/poedb-link";

interface RowOptions {
  popupClass: string;
  headerLines: string[];
  props?: string[];
  propsAfterHr?: string[];
  requirements?: string;
}

function makeRow(opts: RowOptions): HTMLElement {
  const headerHtml = opts.headerLines
    .map((line) => `<div class="item-popup__header-line">${line}</div>`)
    .join("");
  const propsHtml = (opts.props ?? [])
    .map((p) => `<div class="item-property">${p}</div>`)
    .join("");
  const hrHtml = opts.propsAfterHr ? `<hr name="properties" />` : "";
  const afterHrHtml = (opts.propsAfterHr ?? [])
    .map((p) => `<div class="item-property">${p}</div>`)
    .join("");
  const reqHtml = opts.requirements
    ? `<div class="item-popup__property--requirements">${opts.requirements}</div>`
    : "";

  const { document } = parseHTML(`
    <!doctype html>
    <html>
      <body>
        <div class="row" data-id="test">
          <div class="item-popup ${opts.popupClass}">
            ${headerHtml}
            ${propsHtml}
            ${hrHtml}
            ${afterHrHtml}
            ${reqHtml}
          </div>
        </div>
      </body>
    </html>
  `);
  return document.querySelector<HTMLElement>(".row")!;
}

describe("resolvePoedbUrl", () => {
  it("routes magic, normal, and unique charms properly", () => {
    // Exact reported bug: magic 1-line Staunching Charm WITH unrecognized lines before/after Charm
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--magic",
          headerLines: ["Staunching Charm of Duration"],
          props: ["Used when you start Bleeding", "Charm", "Lasts 3 Seconds"],
          propsAfterHr: ["Item Level: 75"]
        })
      ),
      `${POEDB_BASE}/Charms#ModifiersCalc`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--magic",
          headerLines: ["Perpetual Staunching Charm of Duration"],
          props: ["Charm", "Used when you start Bleeding", "Lasts 3 Seconds"],
          propsAfterHr: ["Item Level: 75"]
        })
      ),
      `${POEDB_BASE}/Charms#ModifiersCalc`
    );
    // Without .item-property fallback
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--magic",
          headerLines: ["Staunching Charm of Duration"]
        })
      ),
      `${POEDB_BASE}/Charms#ModifiersCalc`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--magic",
          headerLines: ["Perpetual Staunching Charm of Duration"]
        })
      ),
      `${POEDB_BASE}/Charms#ModifiersCalc`
    );
    // Normal Charm
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--normal",
          headerLines: ["Staunching Charm"],
          props: ["Charm"]
        })
      ),
      `${POEDB_BASE}/Charms#ModifiersCalc`
    );
    // Unique Charm
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--unique",
          headerLines: ["Sanguis Heroum", "Staunching Charm"],
          props: ["Charm"]
        })
      ),
      `${POEDB_BASE}/Sanguis_Heroum`
    );
  });

  it("handles accessories and avoids jewel/rare-name misclassifications", () => {
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--magic",
          headerLines: ["Ruby Ring of the Ice"]
        })
      ),
      `${POEDB_BASE}/Rings#ModifiersCalc`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--magic",
          headerLines: ["Ruby Charm of Duration"]
        })
      ),
      `${POEDB_BASE}/Charms#ModifiersCalc`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: ["Ruby Ring", "Heavy Belt"]
        })
      ),
      `${POEDB_BASE}/Belts#ModifiersCalc`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: ["Gale Coil", "Stellar Amulet"],
          props: ["Amulet"]
        })
      ),
      `${POEDB_BASE}/Amulets#ModifiersCalc`
    );
  });

  it("maps all 18 weapon classes accurately via property and base-line fallback", () => {
    const weaponCases: Array<[string, string, string]> = [
      ["Claw", "Razor Claw", "Claws#ModifiersCalc"],
      ["Dagger", "Skinning Knife", "Daggers#ModifiersCalc"],
      ["Rune Dagger", "Carving Knife", "Daggers#ModifiersCalc"],
      ["Wand", "Withered Wand", "Wands#ModifiersCalc"],
      ["One Hand Sword", "Broad Sword", "One_Hand_Swords#ModifiersCalc"],
      ["One Hand Axe", "Cleaving Axe", "One_Hand_Axes#ModifiersCalc"],
      ["One Hand Mace", "Iron Mace", "One_Hand_Maces#ModifiersCalc"],
      ["Sceptre", "Ochre Sceptre", "Sceptres#ModifiersCalc"],
      ["Spear", "Hunting Spear", "Spears#ModifiersCalc"],
      ["Flail", "Iron Flail", "Flails#ModifiersCalc"],
      ["Bow", "Shortbow", "Bows#ModifiersCalc"],
      ["Staff", "Ashen Staff", "Staves#ModifiersCalc"],
      ["Two Hand Sword", "Vaal Greatsword", "Two_Hand_Swords#ModifiersCalc"],
      ["Two Hand Axe", "Great Axe", "Two_Hand_Axes#ModifiersCalc"],
      ["Two Hand Mace", "Great Hammer", "Two_Hand_Maces#ModifiersCalc"],
      ["Quarterstaff", "Wrapped Quarterstaff", "Quarterstaves#ModifiersCalc"],
      ["Crossbow", "Makeshift Crossbow", "Crossbows#ModifiersCalc"],
      ["Trap", "Spike Trap", "Traps#ModifiersCalc"],
      ["Talisman", "Wolf Talisman", "Talismans#ModifiersCalc"]
    ];

    for (const [cls, base, slug] of weaponCases) {
      assert.equal(
        resolvePoedbUrl(
          makeRow({
            popupClass: "item-popup--rare",
            headerLines: ["Doom Edge", base],
            props: [cls]
          })
        ),
        `${POEDB_BASE}/${slug}`,
        `explicit class ${cls}`
      );
    }

    // Fallback without explicit .item-property
    const fallbackWeapons: Array<[string, string]> = [
      ["Iron Mace", "One_Hand_Maces#ModifiersCalc"],
      ["Two-Handed Mace of the Titan", "Two_Hand_Maces#ModifiersCalc"],
      ["Great Hammer", "Two_Hand_Maces#ModifiersCalc"],
      ["Wrapped Quarterstaff", "Quarterstaves#ModifiersCalc"],
      ["Ashen Staff", "Staves#ModifiersCalc"],
      ["Hunting Spear", "Spears#ModifiersCalc"],
      ["Iron Flail", "Flails#ModifiersCalc"],
      ["Wolf Talisman", "Talismans#ModifiersCalc"],
      ["Spike Trap", "Traps#ModifiersCalc"],
      ["Heavy Crossbow", "Crossbows#ModifiersCalc"],
      ["Dualstring Bow", "Bows#ModifiersCalc"],
      ["Attuned Wand", "Wands#ModifiersCalc"],
      ["Rattling Sceptre", "Sceptres#ModifiersCalc"],
      ["Bloodletting Dagger", "Daggers#ModifiersCalc"],
      ["Talon Claw", "Claws#ModifiersCalc"]
    ];
    for (const [base, slug] of fallbackWeapons) {
      assert.equal(
        resolvePoedbUrl(
          makeRow({
            popupClass: "item-popup--magic",
            headerLines: [base]
          })
        ),
        `${POEDB_BASE}/${slug}`,
        `fallback ${base}`
      );
    }
  });

  it("maps armours by defences and requirements while blocking non-body triple-attr 404s", () => {
    const bodyVariants: Array<[string[], string]> = [
      [["Armour: 500"], "Body_Armours_str"],
      [["Evasion Rating: 400"], "Body_Armours_dex"],
      [["Energy Shield: 200"], "Body_Armours_int"],
      [["Armour: 300", "Evasion Rating: 300"], "Body_Armours_str_dex"],
      [["Armour: 300", "Energy Shield: 150"], "Body_Armours_str_int"],
      [["Evasion Rating: 300", "Energy Shield: 150"], "Body_Armours_dex_int"],
      [["Armour: 200", "Evasion Rating: 200", "Energy Shield: 100"], "Body_Armours_str_dex_int"]
    ];
    for (const [defProps, slug] of bodyVariants) {
      assert.equal(
        resolvePoedbUrl(
          makeRow({
            popupClass: "item-popup--rare",
            headerLines: ["Bramble Shell", "Ornate Plate"],
            props: ["Vaal Body Armour", ...defProps]
          })
        ),
        `${POEDB_BASE}/${slug}#ModifiersCalc`
      );
    }

    // Requirements fallback for Gloves / Boots / Helmet
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: ["Storm Fist", "Layered Gauntlets"],
          props: ["Gloves"],
          requirements: "Requires Level 65, 50 Str, 50 Dex"
        })
      ),
      `${POEDB_BASE}/Gloves_str_dex#ModifiersCalc`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: ["Wind Step", "Silk Slippers"],
          props: ["Boots", "Energy Shield: 110"]
        })
      ),
      `${POEDB_BASE}/Boots_int#ModifiersCalc`
    );

    // Non-body triple-attr defences NEVER emit 404 *_str_dex_int
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: ["Tri Crown", "Grand Visage"],
          props: ["Helmet", "Armour: 100", "Evasion: 100", "Energy Shield: 100"],
          requirements: "Requires Level 60, 40 Str, 40 Int"
        })
      ),
      `${POEDB_BASE}/Helmets_str_int#ModifiersCalc`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: ["Tri Grip", "Strange Gloves"],
          props: ["Gloves", "Armour: 100", "Evasion: 100", "Energy Shield: 100"],
          requirements: "Requires Level 60, 40 Str, 40 Dex, 40 Int"
        })
      ),
      POEDB_MODIFIERS_URL
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: ["Tri Walk", "Strange Boots"],
          props: ["Boots", "Armour: 100", "Evasion: 100", "Energy Shield: 100"]
        })
      ),
      POEDB_MODIFIERS_URL
    );
  });

  it("maps off-hands and disambiguates generic Shield by name and defences", () => {
    const direct: Array<[string, string, string]> = [
      ["Quiver", "Volant Quiver", "Quivers#ModifiersCalc"],
      ["Focus", "Crystal Focus", "Foci#ModifiersCalc"],
      ["Tower Shield", "Stone Tower Shield", "Tower_Shields#ModifiersCalc"],
      ["Targe", "Iron Targe", "Targes#ModifiersCalc"],
      ["Buckler", "Wooden Buckler", "Bucklers#ModifiersCalc"],
      ["Crest Shield", "Emblem Crest Shield", "Crest_Shields#ModifiersCalc"]
    ];
    for (const [cls, base, slug] of direct) {
      assert.equal(
        resolvePoedbUrl(
          makeRow({
            popupClass: "item-popup--rare",
            headerLines: ["Vanguard Ward", base],
            props: [cls]
          })
        ),
        `${POEDB_BASE}/${slug}`
      );
    }

    // Generic Shield disambiguated by base name
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: ["Bastion Wall", "Pelage Targe of the Tower"],
          props: ["Shield"]
        })
      ),
      `${POEDB_BASE}/Targes#ModifiersCalc`
    );
    // Generic Shield disambiguated by defences
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: ["Aegis", "Ancient Shield"],
          props: ["Shield", "Armour: 150", "Energy Shield: 60"]
        })
      ),
      `${POEDB_BASE}/Crest_Shields#ModifiersCalc`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: ["Parry", "Light Shield"],
          props: ["Shield", "Evasion Rating: 180"]
        })
      ),
      `${POEDB_BASE}/Bucklers#ModifiersCalc`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: ["Wall", "Heavy Shield"],
          props: ["Shield", "Armour: 300"]
        })
      ),
      `${POEDB_BASE}/Tower_Shields#ModifiersCalc`
    );
    // Generic Shield with invalid 3-attr defences falls back to requirements
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: ["Odd Guard", "Strange Shield"],
          props: ["Shield", "Armour: 100", "Evasion Rating: 100", "Energy Shield: 50"],
          requirements: "Requires Level 50, 40 Str, 40 Dex"
        })
      ),
      `${POEDB_BASE}/Targes#ModifiersCalc`
    );
  });

  it("maps jewels, flasks, relics, tablets, waystones, logbooks, and ultimatums", () => {
    // Jewels: 4 basic + 4 Time-Lost + magic affixed + misleading rare Line 0
    for (const gem of ["Ruby", "Emerald", "Sapphire", "Diamond"]) {
      assert.equal(
        resolvePoedbUrl(
          makeRow({
            popupClass: "item-popup--rare",
            headerLines: ["Chimeric Glimmer", gem],
            props: ["Jewel"]
          })
        ),
        `${POEDB_BASE}/${gem}#ModifiersCalc`
      );
      assert.equal(
        resolvePoedbUrl(
          makeRow({
            popupClass: "item-popup--magic",
            headerLines: [`Vibrant Time-Lost ${gem} of Archery`],
            props: ["Jewel"]
          })
        ),
        `${POEDB_BASE}/Time-Lost_${gem}#ModifiersCalc`
      );
    }
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: ["Ruby Glimmer", "Sapphire"]
        })
      ),
      `${POEDB_BASE}/Sapphire#ModifiersCalc`
    );

    // Flasks
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--magic",
          headerLines: ["Colossal Life Flask of Seething"],
          props: ["Life Flask"]
        })
      ),
      `${POEDB_BASE}/Life_Flasks#ModifiersCalc`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--magic",
          headerLines: ["Transcendent Mana Flask"],
          props: ["Mana Flask"]
        })
      ),
      `${POEDB_BASE}/Mana_Flasks#ModifiersCalc`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--magic",
          headerLines: ["Bubbling Mystic Draught"],
          props: ["Flask", "Recovers 520 Mana over 3.5 Seconds"]
        })
      ),
      `${POEDB_BASE}/Mana_Flasks#ModifiersCalc`
    );

    // Relics (all 7 + suffix precedence + generic fallback)
    for (const r of ["Urn", "Amphora", "Vase", "Seal", "Coffer", "Tapestry", "Incense"]) {
      assert.equal(
        resolvePoedbUrl(
          makeRow({
            popupClass: "item-popup--magic",
            headerLines: [`Bountiful ${r} Relic`],
            props: ["Relic"]
          })
        ),
        `${POEDB_BASE}/${r}_Relic#ModifiersCalc`
      );
    }
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--magic",
          headerLines: ["Bountiful Urn Relic of the Seal"],
          props: ["Relic"]
        })
      ),
      `${POEDB_BASE}/Urn_Relic#ModifiersCalc`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: ["Ancient Mystery", "Unknown Relic"],
          props: ["Relic"]
        })
      ),
      `${POEDB_BASE}/Relics#ModifiersCalc`
    );

    // Tablets (all 8 + suffix precedence)
    const tabletCases: Array<[string, string]> = [
      ["Breach Tablet", "Breach_Tablet#ModifiersCalc"],
      ["Expedition Tablet", "Expedition_Tablet#ModifiersCalc"],
      ["Delirium Tablet", "Delirium_Tablet#ModifiersCalc"],
      ["Ritual Tablet", "Ritual_Tablet#ModifiersCalc"],
      ["Overseer Tablet", "Overseer_Tablet#ModifiersCalc"],
      ["Abyssal Tablet", "Abyss_Tablet#ModifiersCalc"],
      ["Temple Tablet", "Temple_Tablet#ModifiersCalc"],
      ["Irradiated Tablet", "Irradiated_Tablet#ModifiersCalc"],
      ["Precursor Tablet of the Overseer", "Irradiated_Tablet#ModifiersCalc"]
    ];
    for (const [base, slug] of tabletCases) {
      assert.equal(
        resolvePoedbUrl(
          makeRow({
            popupClass: "item-popup--magic",
            headerLines: [base],
            props: ["Tablet"]
          })
        ),
        `${POEDB_BASE}/${slug}`,
        base
      );
    }

    // Waystones
    const waystoneCases: Array<[number | null, string]> = [
      [1, "Waystones_low_tier"],
      [5, "Waystones_low_tier"],
      [6, "Waystones_mid_tier"],
      [10, "Waystones_mid_tier"],
      [11, "Waystones_top_tier"],
      [15, "Waystones_top_tier"],
      [16, "Waystones_top_tier"],
      [null, "Waystones"]
    ];
    for (const [tier, slug] of waystoneCases) {
      assert.equal(
        resolvePoedbUrl(
          makeRow({
            popupClass: "item-popup--rare",
            headerLines: ["Lost Path", tier ? `Waystone (Tier ${tier})` : "Waystone"],
            props: tier ? ["Waystone", `Waystone Tier: ${tier}`] : ["Waystone"]
          })
        ),
        `${POEDB_BASE}/${slug}`,
        `tier ${tier}`
      );
    }

    // Logbook, Inscribed Ultimatum & Assassin Coins (Prospero's Coin)
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--currency",
          headerLines: ["Expedition Logbook"]
        })
      ),
      `${POEDB_BASE}/Expedition_Logbook`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--currency",
          headerLines: ["Inscribed Ultimatum"]
        })
      ),
      `${POEDB_BASE}/Inscribed_Ultimatum#ModifiersCalc`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--magic",
          headerLines: ["Shimmering Prospero's Coin of Precision"],
          props: ["Coin"],
          propsAfterHr: ["Item Level: 80"]
        })
      ),
      `${POEDB_BASE}/Prosperos_Coin#CoinMods`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--magic",
          headerLines: ["Prospero's Coin of the Shadow"]
        })
      ),
      `${POEDB_BASE}/Prosperos_Coin#CoinMods`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--normal",
          headerLines: ["Prospero’s Coin"],
          props: ["Assassin Coin"]
        })
      ),
      `${POEDB_BASE}/Prosperos_Coin#CoinMods`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--currency",
          headerLines: ["Prospero's Coin"],
          props: ["Coin"]
        })
      ),
      `${POEDB_BASE}/Prosperos_Coin#CoinMods`
    );
  });

  it("handles uniques, gems, currency, non-modifiable items, unknown fallbacks, and empty rows", () => {
    // Normal unique, foil unique, unidentified 1-line unique, apostrophe
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--unique",
          headerLines: ["Mageblood", "Utility Belt"]
        })
      ),
      `${POEDB_BASE}/Mageblood`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--amethyst",
          headerLines: ["Headhunter", "Heavy Belt"]
        })
      ),
      `${POEDB_BASE}/Headhunter`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--unique",
          headerLines: ["Heavy Belt"]
        })
      ),
      `${POEDB_BASE}/Heavy_Belt`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--unique",
          headerLines: ["Atziri's Disdain", "Gold Circlet"]
        })
      ),
      `${POEDB_BASE}/Atziris_Disdain`
    );
    assert.equal(buildPoedbUrl("Atziri’s Rule"), `${POEDB_BASE}/Atziris_Rule`);

    // Gems (including skipping unrecognized tag line before Skill Gem)
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--gem",
          headerLines: ["Spark"],
          props: ["Projectile, Lightning, Duration", "Skill Gem"]
        })
      ),
      `${POEDB_BASE}/Spark`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--gem",
          headerLines: ["Uncut Skill Gem (Level 19)"]
        })
      ),
      `${POEDB_BASE}/Uncut_Skill_Gem`
    );

    // Currency & non-modifiable normal items
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--currency",
          headerLines: ["Divine Orb"]
        })
      ),
      `${POEDB_BASE}/Divine_Orb`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--currency",
          headerLines: ["Omen of Whittling"]
        })
      ),
      `${POEDB_BASE}/Omen_of_Whittling`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--normal",
          headerLines: ["Iron Rune"],
          props: ["Socketable"]
        })
      ),
      `${POEDB_BASE}/Iron_Rune`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--normal",
          headerLines: ["Soul Core of Azcapa"],
          props: ["Augment"]
        })
      ),
      `${POEDB_BASE}/Soul_Core_of_Azcapa`
    );
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--normal",
          headerLines: ["Djinn Barya"],
          props: ["Trial Coins"]
        })
      ),
      `${POEDB_BASE}/Djinn_Barya`
    );

    // Unknown non-unique fallback -> Modifiers page (never dead slug)
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--magic",
          headerLines: ["Glorious Mystery Contraption of Wonders"]
        })
      ),
      POEDB_MODIFIERS_URL
    );

    // Empty skeleton row -> ""
    assert.equal(
      resolvePoedbUrl(
        makeRow({
          popupClass: "item-popup--rare",
          headerLines: []
        })
      ),
      ""
    );
  });
});
