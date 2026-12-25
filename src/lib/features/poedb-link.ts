import { detectRarity } from "./copy-item-pob2";
import { stripQualityPrefix } from "./pinned-item-query";

export const POEDB_BASE = "https://poe2db.tw/us";
export const POEDB_MODIFIERS_URL = "https://poe2db.tw/us/Modifiers";

type ModClassKey =
  | "claw"
  | "dagger"
  | "wand"
  | "one_hand_sword"
  | "one_hand_axe"
  | "one_hand_mace"
  | "sceptre"
  | "spear"
  | "flail"
  | "bow"
  | "staff"
  | "two_hand_sword"
  | "two_hand_axe"
  | "two_hand_mace"
  | "quarterstaff"
  | "crossbow"
  | "trap"
  | "talisman"
  | "amulet"
  | "ring"
  | "belt"
  | "quiver"
  | "tower_shield"
  | "targe"
  | "buckler"
  | "crest_shield"
  | "focus"
  | "shield"
  | "body_armour"
  | "helmet"
  | "gloves"
  | "boots"
  | "life_flask"
  | "mana_flask"
  | "flask"
  | "charm"
  | "jewel"
  | "relic"
  | "tablet"
  | "waystone"
  | "expedition_logbook"
  | "inscribed_ultimatum"
  | "prosperos_coin";

interface AttrFlags {
  str: boolean;
  dex: boolean;
  int: boolean;
}

const DIRECT_MOD_SLUGS: Partial<Record<ModClassKey, string>> = {
  // Weapons (18)
  claw: "Claws#ModifiersCalc",
  dagger: "Daggers#ModifiersCalc",
  wand: "Wands#ModifiersCalc",
  one_hand_sword: "One_Hand_Swords#ModifiersCalc",
  one_hand_axe: "One_Hand_Axes#ModifiersCalc",
  one_hand_mace: "One_Hand_Maces#ModifiersCalc",
  sceptre: "Sceptres#ModifiersCalc",
  spear: "Spears#ModifiersCalc",
  flail: "Flails#ModifiersCalc",
  bow: "Bows#ModifiersCalc",
  staff: "Staves#ModifiersCalc",
  two_hand_sword: "Two_Hand_Swords#ModifiersCalc",
  two_hand_axe: "Two_Hand_Axes#ModifiersCalc",
  two_hand_mace: "Two_Hand_Maces#ModifiersCalc",
  quarterstaff: "Quarterstaves#ModifiersCalc",
  crossbow: "Crossbows#ModifiersCalc",
  trap: "Traps#ModifiersCalc",
  talisman: "Talismans#ModifiersCalc",
  // Accessories (3)
  amulet: "Amulets#ModifiersCalc",
  ring: "Rings#ModifiersCalc",
  belt: "Belts#ModifiersCalc",
  // Off-hands (5 direct)
  quiver: "Quivers#ModifiersCalc",
  tower_shield: "Tower_Shields#ModifiersCalc",
  targe: "Targes#ModifiersCalc",
  buckler: "Bucklers#ModifiersCalc",
  crest_shield: "Crest_Shields#ModifiersCalc",
  focus: "Foci#ModifiersCalc",
  // Flasks & Charms (3 direct)
  life_flask: "Life_Flasks#ModifiersCalc",
  mana_flask: "Mana_Flasks#ModifiersCalc",
  charm: "Charms#ModifiersCalc"
};

const EXPLICIT_MOD_CLASS_MAP: Record<string, ModClassKey> = {
  // Weapons
  claw: "claw",
  claws: "claw",
  dagger: "dagger",
  daggers: "dagger",
  "rune dagger": "dagger",
  "rune daggers": "dagger",
  wand: "wand",
  wands: "wand",
  "one hand sword": "one_hand_sword",
  "one handed sword": "one_hand_sword",
  "one hand swords": "one_hand_sword",
  "one handed swords": "one_hand_sword",
  "one hand axe": "one_hand_axe",
  "one handed axe": "one_hand_axe",
  "one hand axes": "one_hand_axe",
  "one handed axes": "one_hand_axe",
  "one hand mace": "one_hand_mace",
  "one handed mace": "one_hand_mace",
  "one hand maces": "one_hand_mace",
  "one handed maces": "one_hand_mace",
  sceptre: "sceptre",
  sceptres: "sceptre",
  spear: "spear",
  spears: "spear",
  flail: "flail",
  flails: "flail",
  bow: "bow",
  bows: "bow",
  staff: "staff",
  staves: "staff",
  "two hand sword": "two_hand_sword",
  "two handed sword": "two_hand_sword",
  "two hand swords": "two_hand_sword",
  "two handed swords": "two_hand_sword",
  "two hand axe": "two_hand_axe",
  "two handed axe": "two_hand_axe",
  "two hand axes": "two_hand_axe",
  "two handed axes": "two_hand_axe",
  "two hand mace": "two_hand_mace",
  "two handed mace": "two_hand_mace",
  "two hand maces": "two_hand_mace",
  "two handed maces": "two_hand_mace",
  quarterstaff: "quarterstaff",
  quarterstaves: "quarterstaff",
  warstaff: "quarterstaff",
  warstaves: "quarterstaff",
  crossbow: "crossbow",
  crossbows: "crossbow",
  trap: "trap",
  traps: "trap",
  talisman: "talisman",
  talismans: "talisman",
  // Accessories
  amulet: "amulet",
  amulets: "amulet",
  ring: "ring",
  rings: "ring",
  belt: "belt",
  belts: "belt",
  // Off-hands
  quiver: "quiver",
  quivers: "quiver",
  "tower shield": "tower_shield",
  "tower shields": "tower_shield",
  targe: "targe",
  targes: "targe",
  buckler: "buckler",
  bucklers: "buckler",
  "crest shield": "crest_shield",
  "crest shields": "crest_shield",
  focus: "focus",
  foci: "focus",
  shield: "shield",
  shields: "shield",
  // Armours
  "body armour": "body_armour",
  "body armours": "body_armour",
  helmet: "helmet",
  helmets: "helmet",
  glove: "gloves",
  gloves: "gloves",
  boot: "boots",
  boots: "boots",
  // Flasks & Charms
  "life flask": "life_flask",
  "life flasks": "life_flask",
  "mana flask": "mana_flask",
  "mana flasks": "mana_flask",
  flask: "flask",
  flasks: "flask",
  charm: "charm",
  charms: "charm",
  // Jewels, Relics, Tablets, Waystones & Special
  jewel: "jewel",
  jewels: "jewel",
  relic: "relic",
  relics: "relic",
  tablet: "tablet",
  tablets: "tablet",
  "precursor tablet": "tablet",
  "precursor tablets": "tablet",
  waystone: "waystone",
  waystones: "waystone",
  "expedition logbook": "expedition_logbook",
  "expedition logbooks": "expedition_logbook",
  "inscribed ultimatum": "inscribed_ultimatum",
  "inscribed ultimatums": "inscribed_ultimatum",
  coin: "prosperos_coin",
  coins: "prosperos_coin",
  "assassin coin": "prosperos_coin",
  "assassin coins": "prosperos_coin"
};

const NON_MOD_CLASSES = new Set([
  "stackable currency",
  "currency",
  "socketable",
  "augment",
  "augments",
  "rune",
  "runes",
  "soul core",
  "soul cores",
  "idol",
  "idols",
  "omen",
  "omens",
  "catalyst",
  "catalysts",
  "essence",
  "essences",
  "distilled emotion",
  "distilled emotions",
  "liquid emotion",
  "liquid emotions",
  "breachstone",
  "breachstones",
  "splinter",
  "splinters",
  "skill gem",
  "skill gems",
  "support gem",
  "support gems",
  "spirit gem",
  "spirit gems",
  "meta gem",
  "meta gems",
  "meta skill gem",
  "meta skill gems",
  "lineage support",
  "lineage supports",
  "incubator",
  "incubators",
  "map fragment",
  "map fragments",
  "misc map item",
  "misc map items",
  "waystone fragment",
  "waystone fragments",
  "pinnacle key",
  "pinnacle keys",
  "vault key",
  "vault keys",
  "sanctum key",
  "ultimatum key",
  "trial coin",
  "trial coins",
  "divination card",
  "divination cards"
]);

const ARMOUR_PREFIX: Partial<Record<ModClassKey, string>> = {
  body_armour: "Body_Armours",
  helmet: "Helmets",
  gloves: "Gloves",
  boots: "Boots"
};

function makePoedbSlug(name: string): string {
  return encodeURIComponent(
    name
      .trim()
      .replace(/['’]/g, "")
      .replace(/\s+/g, "_")
  );
}

export function buildPoedbUrl(name: string): string {
  return `${POEDB_BASE}/${makePoedbSlug(name)}`;
}

export function getItemTitleFromRow(row: Element): { name: string; baseType: string; typeLine: string } {
  const popup = row.querySelector(".item-popup, .itemPopupContainer") ?? row;
  const lines = Array.from(popup.querySelectorAll(".item-popup__header-line, .itemHeader .itemName"))
    .map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (lines.length >= 2) {
    return { name: lines[0], baseType: lines[1], typeLine: lines[1] };
  }
  return { name: "", baseType: lines[0] ?? "", typeLine: lines[0] ?? "" };
}

export function resolvePoedbLookupName(row: HTMLElement): string {
  const popup = row.querySelector(".item-popup, .itemPopupContainer") ?? row;
  const { rarity } = detectRarity(popup);
  const titleMeta = getItemTitleFromRow(popup);
  const raw =
    rarity.toLowerCase() === "unique"
      ? titleMeta.name || titleMeta.baseType || titleMeta.typeLine
      : titleMeta.baseType || titleMeta.typeLine || titleMeta.name;
  return stripQualityPrefix(raw);
}

function getNormalizedLines(el: Element): string[] {
  const walk = (node: Node): string => {
    if (node.nodeType === 3) {
      return node.nodeValue ?? "";
    }
    if (node.nodeType !== 1) return "";
    const elem = node as Element;
    const tag = elem.tagName.toLowerCase();
    if (tag === "br") return "\n";
    let inner = "";
    for (const child of Array.from(elem.childNodes)) {
      inner += walk(child);
    }
    if (tag === "div" || tag === "p") {
      return `\n${inner}\n`;
    }
    return inner;
  };

  return walk(el)
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function parseRequirementAttrs(text: string, target: AttrFlags): void {
  if (/(?:\b\d+\s*(?:str|strength)\b|\b(?:str|strength)\s*:?\s*\d+\b)/i.test(text)) {
    target.str = true;
  }
  if (/(?:\b\d+\s*(?:dex|dexterity)\b|\b(?:dex|dexterity)\s*:?\s*\d+\b)/i.test(text)) {
    target.dex = true;
  }
  if (/(?:\b\d+\s*(?:int|intelligence)\b|\b(?:int|intelligence)\s*:?\s*\d+\b)/i.test(text)) {
    target.int = true;
  }
}

function formatAttrSuffix(attrs: AttrFlags, allowTriple: boolean): string {
  const parts: string[] = [];
  if (attrs.str) parts.push("str");
  if (attrs.dex) parts.push("dex");
  if (attrs.int) parts.push("int");
  if (parts.length === 0) return "";
  if (parts.length === 3 && !allowTriple) return "";
  return parts.join("_");
}

function stripOfSuffix(baseLine: string): string {
  return baseLine.replace(/\s+of\s+.*$/i, "").trim();
}

function capitalizeWord(word: string): string {
  const lower = word.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function matchSpecialClass(
  text: string
): "expedition_logbook" | "inscribed_ultimatum" | "prosperos_coin" | null {
  if (/\bexpedition\s+logbook\b|\blogbook\b/i.test(text)) return "expedition_logbook";
  if (/\binscribed\s+ultimatum\b/i.test(text)) return "inscribed_ultimatum";
  if (/\bprospero['’]?s\s+coins?\b|\bassassin(?:'|’)?s?\s+coins?\b/i.test(text)) {
    return "prosperos_coin";
  }
  return null;
}

function matchBaseClass(text: string): ModClassKey | null {
  const special = matchSpecialClass(text);
  if (special) return special;

  if (/\bwaystones?\b/i.test(text)) return "waystone";
  if (/\btablets?\b/i.test(text)) return "tablet";
  if (/\brelics?\b/i.test(text)) return "relic";
  if (/\bcoins?\b/i.test(text) && !/\btrial\s+coins?\b/i.test(text)) return "prosperos_coin";

  if (/\bmana\s+flasks?\b/i.test(text)) return "mana_flask";
  if (/\blife\s+flasks?\b/i.test(text)) return "life_flask";
  if (/\bflasks?\b/i.test(text)) return "flask";

  // Equipment slots BEFORE bare jewel gemstones
  if (/\bcharms?\b/i.test(text)) return "charm";
  if (/\brings?\b/i.test(text)) return "ring";
  if (/\bamulets?\b/i.test(text)) return "amulet";
  if (/\bbelts?\b|\bsash\b/i.test(text)) return "belt";
  if (/\btower\s+shields?\b/i.test(text)) return "tower_shield";
  if (/\bcrest\s+shields?\b/i.test(text)) return "crest_shield";
  if (/\btarges?\b/i.test(text)) return "targe";
  if (/\bbucklers?\b/i.test(text)) return "buckler";
  if (/\bshields?\b/i.test(text)) return "shield";
  if (/\bfocus\b|\bfoci\b/i.test(text)) return "focus";
  if (/\bquivers?\b/i.test(text)) return "quiver";
  if (/\b(?:gloves?|gauntlets?|mitts?|bracers?|cuffs?|wraps?)\b/i.test(text)) return "gloves";
  if (/\b(?:boots?|greaves?|slippers?|shoes?|sabatons?|sandals?|leggings?)\b/i.test(text)) return "boots";
  if (/\b(?:helmets?|helms?|crowns?|circlets?|hoods?|caps?|masks?|tiaras?|greathelms?|casques?|visages?|bascinets?|sallets?)\b/i.test(text)) {
    return "helmet";
  }
  if (/\b(?:body\s+armours?|cuirass(?:es)?|robes?|vests?|coats?|jackets?|brigandines?|mails?|plates?|garbs?|mantles?|regalias?|raiments?|tunics?|vestments?|doublets?|hauberks?|jerkins?|cloaks?|armours?)\b/i.test(text)) {
    return "body_armour";
  }

  // Weapons (specific / 2H before generic)
  if (/\bcrossbows?\b/i.test(text)) return "crossbow";
  if (/\bbows?\b/i.test(text)) return "bow";
  if (/\bquartersta(?:ff|ves)\b|\bwarsta(?:ff|ves)\b/i.test(text)) return "quarterstaff";
  if (/\bsta(?:ff|ves)\b/i.test(text)) return "staff";
  if (/\bwands?\b/i.test(text)) return "wand";
  if (/\bsceptres?\b/i.test(text)) return "sceptre";
  if (/\bspears?\b/i.test(text)) return "spear";
  if (/\bflails?\b/i.test(text)) return "flail";
  if (/\bclaws?\b/i.test(text)) return "claw";
  if (/\bdaggers?\b|\bkris\b/i.test(text)) return "dagger";
  if (/\btalismans?\b/i.test(text)) return "talisman";
  if (/\btraps?\b/i.test(text)) return "trap";
  if (/\b(?:two[\s-]?hand(?:ed)?|2h)\s+swords?\b|\bgreat[\s-]?swords?\b|\bclaymores?\b/i.test(text)) return "two_hand_sword";
  if (/\b(?:one[\s-]?hand(?:ed)?|1h)\s+swords?\b|\bswords?\b/i.test(text)) return "one_hand_sword";
  if (/\b(?:two[\s-]?hand(?:ed)?|2h)\s+axes?\b|\bgreat[\s-]?axes?\b/i.test(text)) return "two_hand_axe";
  if (/\b(?:one[\s-]?hand(?:ed)?|1h)\s+axes?\b|\baxes?\b/i.test(text)) return "one_hand_axe";
  if (/\b(?:two[\s-]?hand(?:ed)?|2h)\s+(?:maces?|hammers?)\b|\bgreat[\s-]?(?:hammers?|clubs?)\b|\bmauls?\b/i.test(text)) {
    return "two_hand_mace";
  }
  if (/\b(?:one[\s-]?hand(?:ed)?|1h)\s+(?:maces?|hammers?)\b|\bmaces?\b|\bhammers?\b|\bclubs?\b/i.test(text)) {
    return "one_hand_mace";
  }

  // Jewels AFTER equipment slots
  if (/\bjewels?\b|\btime[\s-]?lost\s+(?:ruby|emerald|sapphire|diamond)\b|\b(?:ruby|emerald|sapphire|diamond)\b/i.test(text)) {
    return "jewel";
  }

  return null;
}

function inferModClassFromBaseLine(baseLine: string): ModClassKey | null {
  if (!baseLine) return null;
  const beforeOf = stripOfSuffix(baseLine);
  return (beforeOf ? matchBaseClass(beforeOf) : null) ?? matchBaseClass(baseLine);
}

function resolveWithBeforeOfFallback<T>(baseLine: string, matcher: (text: string) => T | null): T | null {
  const beforeOf = stripOfSuffix(baseLine);
  return (beforeOf ? matcher(beforeOf) : null) ?? matcher(baseLine);
}

function resolveFlaskUrl(baseLine: string, recoversMana: boolean, recoversLife: boolean): string {
  const slug = resolveWithBeforeOfFallback(baseLine, (text) => {
    if (/\bmana\b/i.test(text)) return "Mana_Flasks#ModifiersCalc";
    if (/\blife\b/i.test(text)) return "Life_Flasks#ModifiersCalc";
    return null;
  });
  if (slug) return `${POEDB_BASE}/${slug}`;
  if (recoversMana) return `${POEDB_BASE}/Mana_Flasks#ModifiersCalc`;
  if (recoversLife) return `${POEDB_BASE}/Life_Flasks#ModifiersCalc`;
  return POEDB_MODIFIERS_URL;
}

function resolveShieldByAttrs(attrs: AttrFlags): string | null {
  if (attrs.str && attrs.dex && !attrs.int) return `${POEDB_BASE}/Targes#ModifiersCalc`;
  if (attrs.str && attrs.int && !attrs.dex) return `${POEDB_BASE}/Crest_Shields#ModifiersCalc`;
  if (attrs.dex && !attrs.str && !attrs.int) return `${POEDB_BASE}/Bucklers#ModifiersCalc`;
  if (attrs.str && !attrs.dex && !attrs.int) return `${POEDB_BASE}/Tower_Shields#ModifiersCalc`;
  return null;
}

function resolveShieldUrl(baseLine: string, defences: AttrFlags, requirements: AttrFlags): string {
  const byName = resolveWithBeforeOfFallback(baseLine, (text) => {
    if (/\btarges?\b/i.test(text)) return "Targes#ModifiersCalc";
    if (/\bbucklers?\b/i.test(text)) return "Bucklers#ModifiersCalc";
    if (/\bcrest\s+shields?\b/i.test(text)) return "Crest_Shields#ModifiersCalc";
    if (/\btower\s+shields?\b/i.test(text)) return "Tower_Shields#ModifiersCalc";
    return null;
  });
  if (byName) return `${POEDB_BASE}/${byName}`;

  return (
    resolveShieldByAttrs(defences) ??
    resolveShieldByAttrs(requirements) ??
    POEDB_MODIFIERS_URL
  );
}

function resolveJewelUrl(baseLine: string): string {
  const slug = resolveWithBeforeOfFallback(baseLine, (text) => {
    const timeLost = text.match(/\btime[\s-]?lost\s+(ruby|emerald|sapphire|diamond)\b/i);
    if (timeLost) return `Time-Lost_${capitalizeWord(timeLost[1])}#ModifiersCalc`;
    const basic = text.match(/\b(ruby|emerald|sapphire|diamond)\b/i);
    if (basic) return `${capitalizeWord(basic[1])}#ModifiersCalc`;
    return null;
  });
  return slug ? `${POEDB_BASE}/${slug}` : POEDB_MODIFIERS_URL;
}

function resolveRelicUrl(baseLine: string): string {
  const slug = resolveWithBeforeOfFallback(baseLine, (text) => {
    const m = text.match(/\b(urn|amphora|vase|seal|coffer|tapestry|incense)\b/i);
    if (m) return `${capitalizeWord(m[1])}_Relic#ModifiersCalc`;
    return null;
  });
  return `${POEDB_BASE}/${slug ?? "Relics#ModifiersCalc"}`;
}

function resolveTabletUrl(baseLine: string): string {
  const slug = resolveWithBeforeOfFallback(baseLine, (text) => {
    if (/\bbreach\b/i.test(text)) return "Breach_Tablet#ModifiersCalc";
    if (/\bexpedition\b/i.test(text)) return "Expedition_Tablet#ModifiersCalc";
    if (/\bdelirium\b/i.test(text)) return "Delirium_Tablet#ModifiersCalc";
    if (/\britual\b/i.test(text)) return "Ritual_Tablet#ModifiersCalc";
    if (/\boverseer\b/i.test(text)) return "Overseer_Tablet#ModifiersCalc";
    if (/\babyss(?:al)?\b/i.test(text)) return "Abyss_Tablet#ModifiersCalc";
    if (/\btemple\b/i.test(text)) return "Temple_Tablet#ModifiersCalc";
    if (/\birradiated\b|\bprecursor\b/i.test(text)) return "Irradiated_Tablet#ModifiersCalc";
    return null;
  });
  return slug ? `${POEDB_BASE}/${slug}` : POEDB_MODIFIERS_URL;
}

function resolveWaystoneUrl(waystoneTier: number | null): string {
  if (waystoneTier !== null && waystoneTier >= 1) {
    if (waystoneTier <= 5) return `${POEDB_BASE}/Waystones_low_tier`;
    if (waystoneTier <= 10) return `${POEDB_BASE}/Waystones_mid_tier`;
    return `${POEDB_BASE}/Waystones_top_tier`;
  }
  return `${POEDB_BASE}/Waystones`;
}

export function resolvePoedbUrl(row: HTMLElement): string {
  const popup = row.querySelector(".item-popup, .itemPopupContainer") ?? row;
  const { rarity: rawRarity } = detectRarity(popup);
  const rarity = rawRarity.toLowerCase();
  const titleMeta = getItemTitleFromRow(popup);
  const nonUniqueBaseLine = stripQualityPrefix(titleMeta.baseType || titleMeta.typeLine);

  const hrProps = popup.querySelector('hr[name="properties"]');
  const isBeforeHr = (el: Element): boolean => {
    if (!hrProps) return true;
    return (el.compareDocumentPosition(hrProps) & 4) !== 0;
  };

  const defences: AttrFlags = { str: false, dex: false, int: false };
  const requirements: AttrFlags = { str: false, dex: false, int: false };
  let waystoneTier: number | null = null;
  let recoversLife = false;
  let recoversMana = false;
  let matchedModClass: ModClassKey | null = null;
  let matchedNonModClass = false;

  for (const propEl of Array.from(popup.querySelectorAll(".item-property, .property"))) {
    if (propEl.closest(".price, .item-popup__price")) continue;
    const lines = getNormalizedLines(propEl);
    if (lines.length === 0) continue;

    const isRequirementsProp = /^Requires\b/i.test(lines[0]);
    for (const line of lines) {
      if (/^Armour\s*:/i.test(line)) defences.str = true;
      if (/^Evasion(?:\s+Rating)?\s*:/i.test(line)) defences.dex = true;
      if (/^Energy\s+Shield\s*:/i.test(line)) defences.int = true;

      if (waystoneTier === null) {
        const tierMatch = line.match(/^(?:Waystone|Map)\s+Tier\s*:\s*(\d+)/i);
        if (tierMatch) waystoneTier = Number(tierMatch[1]);
      }

      if (/^Recovers\b.*\bLife\b/i.test(line)) recoversLife = true;
      if (/^Recovers\b.*\bMana\b/i.test(line)) recoversMana = true;

      if (isRequirementsProp || /^Requires\b/i.test(line)) {
        parseRequirementAttrs(line, requirements);
      }
    }

    if (lines.length === 1 && isBeforeHr(propEl)) {
      const joined = lines[0];
      if (!joined.includes(":") && !/\d/.test(joined)) {
        const normalized = joined
          .replace(/^Vaal\s+/i, "")
          .replace(/[-_]+/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
        if (!matchedModClass && EXPLICIT_MOD_CLASS_MAP[normalized]) {
          matchedModClass = EXPLICIT_MOD_CLASS_MAP[normalized];
        } else if (!matchedNonModClass && NON_MOD_CLASSES.has(normalized)) {
          matchedNonModClass = true;
        }
      }
    }
  }

  for (const reqEl of Array.from(popup.querySelectorAll(".item-popup__property--requirements, .requirements"))) {
    if (reqEl.closest(".price, .item-popup__price")) continue;
    for (const line of getNormalizedLines(reqEl)) {
      parseRequirementAttrs(line, requirements);
    }
  }

  if (waystoneTier === null) {
    const fallbackTier = nonUniqueBaseLine.match(/\(\s*Tier\s*(\d+)\s*\)/i);
    if (fallbackTier) waystoneTier = Number(fallbackTier[1]);
  }

  // 1. Empty row guard
  if (!titleMeta.name && !titleMeta.baseType && !matchedModClass && !matchedNonModClass) {
    return "";
  }

  // 2. Unique
  if (rarity === "unique") {
    const target = stripQualityPrefix(titleMeta.name || titleMeta.baseType || titleMeta.typeLine);
    return target ? buildPoedbUrl(target) : "";
  }

  // 3. Gem
  if (rarity === "gem") {
    const target = stripQualityPrefix(titleMeta.name || titleMeta.baseType || titleMeta.typeLine)
      .replace(/\s*\(Level\s+\d+\)\s*$/i, "")
      .trim();
    return target ? buildPoedbUrl(target) : "";
  }

  // 4. Expedition Logbook / Inscribed Ultimatum / Assassin Coin (Prospero's Coin)
  const specialClass =
    matchedModClass === "expedition_logbook" ||
    matchedModClass === "inscribed_ultimatum" ||
    matchedModClass === "prosperos_coin"
      ? matchedModClass
      : resolveWithBeforeOfFallback(nonUniqueBaseLine, matchSpecialClass);
  if (specialClass === "expedition_logbook") {
    return `${POEDB_BASE}/Expedition_Logbook`;
  }
  if (specialClass === "inscribed_ultimatum") {
    return `${POEDB_BASE}/Inscribed_Ultimatum#ModifiersCalc`;
  }
  if (specialClass === "prosperos_coin") {
    return `${POEDB_BASE}/Prosperos_Coin#CoinMods`;
  }

  // 5. Currency
  if (rarity === "currency") {
    const target = stripQualityPrefix(titleMeta.name || titleMeta.baseType || titleMeta.typeLine);
    return target ? buildPoedbUrl(target) : "";
  }

  // 6. Non-modifiable Normal items
  if (
    (matchedNonModClass && !matchedModClass) ||
    (rarity === "normal" && /\bdjinn\s+barya\b/i.test(nonUniqueBaseLine))
  ) {
    const target = stripQualityPrefix(titleMeta.baseType || titleMeta.name || titleMeta.typeLine)
      .replace(/\s*\(Level\s+\d+\)\s*$/i, "")
      .trim();
    return target ? buildPoedbUrl(target) : "";
  }

  // 7. Modifiable non-uniques
  const modClass = matchedModClass ?? inferModClassFromBaseLine(nonUniqueBaseLine);
  if (!modClass) return POEDB_MODIFIERS_URL;

  const directSlug = DIRECT_MOD_SLUGS[modClass];
  if (directSlug) return `${POEDB_BASE}/${directSlug}`;

  const armourPrefix = ARMOUR_PREFIX[modClass];
  if (armourPrefix) {
    const allowTriple = modClass === "body_armour";
    const suffix =
      formatAttrSuffix(defences, allowTriple) || formatAttrSuffix(requirements, allowTriple);
    return suffix ? `${POEDB_BASE}/${armourPrefix}_${suffix}#ModifiersCalc` : POEDB_MODIFIERS_URL;
  }

  switch (modClass) {
    case "flask":
      return resolveFlaskUrl(nonUniqueBaseLine, recoversMana, recoversLife);
    case "shield":
      return resolveShieldUrl(nonUniqueBaseLine, defences, requirements);
    case "jewel":
      return resolveJewelUrl(nonUniqueBaseLine);
    case "relic":
      return resolveRelicUrl(nonUniqueBaseLine);
    case "tablet":
      return resolveTabletUrl(nonUniqueBaseLine);
    case "waystone":
      return resolveWaystoneUrl(waystoneTier);
    case "prosperos_coin":
      return `${POEDB_BASE}/Prosperos_Coin#CoinMods`;
    default:
      return POEDB_MODIFIERS_URL;
  }
}
