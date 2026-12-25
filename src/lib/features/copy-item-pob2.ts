/**
 * Unified PoE 2 -> Path of Building 2 (Item.lua) & Craft of Exile (poe2Item) formatter.
 * Pure DOM parser: works in real browsers and linkedom tests.
 */

const PLURAL_ITEM_CLASS_MAP: Record<string, string> = {
  "Body Armour": "Body Armours",
  Helmet: "Helmets",
  Gloves: "Gloves",
  Boots: "Boots",
  Belt: "Belts",
  Amulet: "Amulets",
  Ring: "Rings",
  Jewel: "Jewels",
  Quiver: "Quivers",
  Focus: "Foci",
  Foci: "Foci",
  Shield: "Shields",
  Targe: "Shields",
  Buckler: "Shields",
  "Tower Shield": "Shields",
  "Crest Shield": "Shields",
  "Small Shield": "Shields",
  "Spirit Shield": "Shields",
  Bow: "Bows",
  Crossbow: "Crossbows",
  Wand: "Wands",
  Staff: "Staves",
  Staves: "Staves",
  Quarterstaff: "Quarterstaves",
  Quarterstaves: "Quarterstaves",
  Sceptre: "Sceptres",
  Spear: "Spears",
  Dagger: "Daggers",
  "Rune Dagger": "Daggers",
  Claw: "Claws",
  Flail: "Flails",
  "One Hand Sword": "One Hand Swords",
  "Two Hand Sword": "Two Hand Swords",
  "One Hand Axe": "One Hand Axes",
  "Two Hand Axe": "Two Hand Axes",
  "One Hand Mace": "One Hand Maces",
  "Two Hand Mace": "Two Hand Maces",
  "Life Flask": "Life Flasks",
  "Mana Flask": "Mana Flasks",
  Charm: "Charms",
  Waystone: "Waystones",
  Tablet: "Tablets",
  "Precursor Tablet": "Tablets",
  "Skill Gem": "Skill Gems",
  "Support Gem": "Support Gems",
  "Spirit Gem": "Skill Gems",
  "Meta Gem": "Skill Gems",
  Currency: "Stackable Currency"
};

const STATUS_FLAGS = new Set([
  "Unidentified",
  "Mirrored",
  "Sanctified",
  "Twice Corrupted",
  "Corrupted",
  "Split",
  "Foil Unique",
  "Fractured Item"
]);

const FOIL_HEADER_RE = /--(?:foil|relic|amethyst|aureate|cobalt|ruby|sunset|verdant)\b|\b(?:foil|relic)\b/i;

export function getDataField(el: Element): string {
  return (
    el.getAttribute("data-field") ||
    el.querySelector("[data-field]")?.getAttribute("data-field") ||
    ""
  );
}

export function pluralizePoE2ItemClass(rawClass: string): string {
  const stripped = rawClass.replace(/^Vaal\s+/i, "").trim();
  if (!stripped) return "";
  if (PLURAL_ITEM_CLASS_MAP[stripped]) return PLURAL_ITEM_CLASS_MAP[stripped];
  for (const [singular, plural] of Object.entries(PLURAL_ITEM_CLASS_MAP)) {
    if (stripped.toLowerCase() === singular.toLowerCase()) return plural;
  }
  if (stripped.endsWith("s") || stripped.endsWith("Armour")) {
    return stripped === "Body Armour" ? "Body Armours" : stripped;
  }
  return `${stripped}s`;
}

export function stripPoE2Markup(text: string): string {
  return text
    .replace(/\[[^\]|]+\|([^\]]+)\]/g, "$1")
    .replace(/\[([^\]]+)\]/g, "$1")
    .replace(/<[^>]+>\{([^}]*)\}/g, "$1")
    .replace(/\u00a0/g, " ");
}

function normalizeInlineText(text: string): string {
  return stripPoE2Markup(text).replace(/[ \t]+/g, " ").trim();
}

function shouldStripNode(el: Element): boolean {
  const cls = el.className?.toString() ?? "";
  if (
    /\b(el-affix-actions|el-legacy-hint|el-equiv-price|lc|item-popup__flavour-text|item-popup__desc-text|item-popup__sec-desc-text|item-mod--pseudo)\b/.test(
      cls
    )
  ) {
    // Only strip .lc.l or .lc.r tier badges (not plain .lc wrappers)
    if (/\blc\b/.test(cls) && !/\b(l|r)\b/.test(cls) && !/\b(el-affix-actions|el-legacy-hint|item-mod--pseudo|flavour|desc)\b/.test(cls)) {
      return false;
    }
    return true;
  }
  const df = el.getAttribute("data-field") ?? "";
  if (df.startsWith("stat.pseudo.") || df.startsWith("statgroup.")) return true;
  return false;
}

function collectCleanTextLines(
  el: Element,
  options?: { annotateAugmented?: boolean; annotateElemental?: boolean }
): string[] {
  const walk = (node: Node): string => {
    if (node.nodeType === 3 /* TEXT_NODE */) {
      return node.nodeValue ?? "";
    }
    if (node.nodeType !== 1 /* ELEMENT_NODE */) return "";
    const elem = node as Element;
    const tag = elem.tagName.toLowerCase();
    if (tag === "br") return "\n";
    if (shouldStripNode(elem)) return "";

    let inner = "";
    for (const child of Array.from(elem.childNodes)) {
      inner += walk(child);
    }

    const cls = elem.className?.toString() ?? "";
    const style = elem.getAttribute("style") ?? "";
    const df = elem.getAttribute("data-field") ?? "";
    const isTrimmedValue = inner.trim().length > 0;

    if (options?.annotateElemental && isTrimmedValue) {
      if (style.includes("--colour-fire-damage") || /\bcolourFire\b/.test(cls)) {
        if (!/\(fire\)/i.test(inner)) inner = `${inner} (fire)`;
      } else if (style.includes("--colour-cold-damage") || /\bcolourCold\b/.test(cls)) {
        if (!/\(cold\)/i.test(inner)) inner = `${inner} (cold)`;
      } else if (style.includes("--colour-lightning-damage") || /\bcolourLightning\b/.test(cls)) {
        if (!/\(lightning\)/i.test(inner)) inner = `${inner} (lightning)`;
      }
    }

    if (options?.annotateAugmented && isTrimmedValue) {
      if (
        style.includes("--colour-augmented") ||
        /\bcolourAugmented\b/.test(cls) ||
        /\baugmented\b/.test(df)
      ) {
        if (!/\(augmented\)/i.test(inner)) {
          inner = `${inner} (augmented)`;
        }
      }
    }

    if (tag === "div" || tag === "p") {
      return `\n${inner}\n`;
    }
    return inner;
  };

  const raw = walk(el);
  return raw
    .split(/\r?\n/)
    .map((line) => normalizeInlineText(line))
    .filter(Boolean);
}

export function detectRarity(popup: Element): { rarity: string; isFoil: boolean } {
  const cls = [
    popup.className?.toString() ?? "",
    popup.querySelector(".item-popup__header")?.className?.toString() ?? "",
    popup.closest(".row")?.className?.toString() ?? ""
  ].join(" ");

  const isFoil = FOIL_HEADER_RE.test(cls);
  if (isFoil) return { rarity: "Unique", isFoil: true };
  if (/--unique\b|--runic-unique\b|\buniquePopup\b/i.test(cls)) return { rarity: "Unique", isFoil: false };
  if (/--rare\b|--runic-rare\b|\brarePopup\b/i.test(cls)) return { rarity: "Rare", isFoil: false };
  if (/--magic\b|--runic-magic\b|\bmagicPopup\b/i.test(cls)) return { rarity: "Magic", isFoil: false };
  if (/--normal\b|--runic-normal\b|\bnormalPopup\b/i.test(cls)) return { rarity: "Normal", isFoil: false };
  if (/--gem\b|\bgemPopup\b/i.test(cls)) return { rarity: "Gem", isFoil: false };
  if (/--currency\b|\bcurrencyPopup\b/i.test(cls)) return { rarity: "Currency", isFoil: false };
  return { rarity: "Rare", isFoil: false };
}

function isSumRow(text: string): boolean {
  return /^Sum:\s*[+-]?[\d,]+(?:\.\d+)?$/i.test(text.trim());
}

function appendFlags(line: string, flags: string[]): string {
  if (flags.length === 0) return line;
  // Don't double-append exact suffix
  let out = line;
  for (const flag of flags) {
    const tag = `(${flag})`;
    if (!out.toLowerCase().includes(tag.toLowerCase())) {
      out += ` ${tag}`;
    }
  }
  return out;
}

export function normalizeGrantedSkillLine(line: string): string {
  // Normalize both levelled ("Grants Skill Level 15 Lightning Bolt") and non-levelled ("Grants Skill Spear Throw")
  if (/^Grants Skill:/i.test(line)) return line;
  if (/^Grants Skill\s+/i.test(line)) {
    return line.replace(/^Grants Skill\s+/i, "Grants Skill: ");
  }
  return line;
}

export function formatPoE2ItemForPoB2(rowOrPopup: Element): string {
  const popup = rowOrPopup.matches?.(".item-popup, .itemPopupContainer")
    ? rowOrPopup
    : rowOrPopup.querySelector(".item-popup, .itemPopupContainer") ?? rowOrPopup;
  const rowRoot = rowOrPopup.closest?.(".row") ?? rowOrPopup;

  // 1) Header (Item Class, Rarity, Name / Base)
  const { rarity, isFoil } = detectRarity(popup);
  const headerLines = Array.from(
    popup.querySelectorAll(".item-popup__header-line, .itemHeader .itemName")
  )
    .map((el) => normalizeInlineText(el.textContent ?? ""))
    .filter(Boolean);

  // Properties before <hr name="properties">
  const allProps = Array.from(popup.querySelectorAll(".item-property, .property"));
  const hrProps = popup.querySelector('hr[name="properties"]');

  let itemClassRaw = "";
  const propertiesLines: string[] = [];
  const requirementsLines: string[] = [];
  let itemLevelLine = "";
  const skillLines: string[] = [];
  const statusFlags: string[] = [];
  const noteLines: string[] = [];

  if (isFoil) statusFlags.push("Foil Unique");

  const isBeforeHr = (el: Element): boolean => {
    if (!hrProps) return true;
    const pos = el.compareDocumentPosition(hrProps);
    // DOCUMENT_POSITION_FOLLOWING (4): hrProps comes AFTER el
    return (pos & 4) !== 0;
  };

  for (const propEl of allProps) {
    if (shouldStripNode(propEl)) continue;
    const cls = propEl.className?.toString() ?? "";
    const df = propEl.getAttribute("data-field") ?? "";

    // Skip price widgets inside popup
    if (propEl.closest(".price, .item-popup__price")) continue;

    // Requirements block
    if (cls.includes("item-popup__property--requirements") || cls.includes("requirements")) {
      const reqLines = collectCleanTextLines(propEl);
      for (const l of reqLines) {
        if (l) requirementsLines.push(l);
      }
      continue;
    }

    // Granted skill block inside properties
    if (cls.includes("item-popup__property--skill") || df.startsWith("stat.skill.")) {
      for (const l of collectCleanTextLines(propEl)) {
        skillLines.push(normalizeGrantedSkillLine(l));
      }
      continue;
    }

    const lines = collectCleanTextLines(propEl, {
      annotateAugmented: true,
      annotateElemental: true
    });
    if (lines.length === 0) continue;

    const joined = lines.join(" ");

    // Item Level extracted and deferred to after Sockets!
    const ilvlMatch = joined.match(/^Item Level:\s*(\d+)/i);
    if (ilvlMatch) {
      itemLevelLine = `Item Level: ${ilvlMatch[1]}`;
      continue;
    }

    // Status flags appearing as properties
    if (STATUS_FLAGS.has(joined)) {
      if (!statusFlags.includes(joined)) statusFlags.push(joined);
      continue;
    }

    // Note / currency price lines
    const style = propEl.getAttribute("style") ?? "";
    if (
      style.includes("--colour-currency") ||
      cls.includes("itemNote") ||
      /^~(?:b\/o|price)\b/i.test(joined) ||
      /^Note:\s*/i.test(joined)
    ) {
      const note = joined.replace(/^Note:\s*/i, "");
      if (note) noteLines.push(`Note: ${note}`);
      continue;
    }

    // Bare first property before <hr name="properties"> with no ":", no data-field, and no digits = Item Class
    if (
      !itemClassRaw &&
      isBeforeHr(propEl) &&
      !joined.includes(":") &&
      !df &&
      !/\d/.test(joined) &&
      lines.length === 1
    ) {
      itemClassRaw = joined;
      continue;
    }

    for (const l of lines) {
      if (STATUS_FLAGS.has(l)) {
        if (!statusFlags.includes(l)) statusFlags.push(l);
      } else if (!isSumRow(l)) {
        propertiesLines.push(l);
      }
    }
  }

  // Fallback Item Level scan on any element
  if (!itemLevelLine) {
    const ilvlEl = popup.querySelector(".item-popup__ilvl, [data-field='ilvl']");
    if (ilvlEl) {
      const m = (ilvlEl.textContent ?? "").match(/(\d+)/);
      if (m) itemLevelLine = `Item Level: ${m[1]}`;
    }
  }

  // Fallback requirements block if not tagged as .item-property
  if (requirementsLines.length === 0) {
    for (const reqEl of Array.from(
      popup.querySelectorAll(".item-popup__property--requirements, .requirements")
    )) {
      for (const l of collectCleanTextLines(reqEl)) {
        requirementsLines.push(l);
      }
    }
  }

  // 4) Sockets: .left .sockets .socket (fallback .sockets .socket)
  const socketContainer =
    rowRoot.querySelector(".left .sockets") ?? popup.querySelector(".sockets") ?? rowRoot.querySelector(".sockets");
  let socketsLine = "";
  if (socketContainer) {
    const sockets = Array.from(socketContainer.querySelectorAll(".socket"));
    if (sockets.length > 0) {
      const tokens = sockets.map((s) => {
        const sc = s.className?.toString() ?? "";
        return sc.includes("socket--jewel") || sc.includes("jewel") ? "J" : "S";
      });
      socketsLine = `Sockets: ${tokens.join(" ")}`;
    }
  }

  // 9) Granted skill lists outside .item-property
  for (const skEl of Array.from(
    popup.querySelectorAll(".item-popup__skill-list, .item-popup__property--skill, .grantedSkills")
  )) {
    if (shouldStripNode(skEl)) continue;
    for (const l of collectCleanTextLines(skEl)) {
      const norm = normalizeGrantedSkillLine(l);
      if (norm && !skillLines.includes(norm)) skillLines.push(norm);
    }
  }

  // Mods buckets
  const enchantLines: string[] = [];
  const runeLines: string[] = [];
  const implicitLines: string[] = [];
  const explicitLines: string[] = [];

  const emitAdvancedHeaders = rarity === "Normal" || rarity === "Magic" || rarity === "Rare";

  const modElements = Array.from(
    popup.querySelectorAll(
      ".item-mod, .explicitMod, .implicitMod, .enchantMod, .runeMod, .fracturedMod, .craftedMod, .desecratedMod"
    )
  );

  for (const modEl of modElements) {
    if (shouldStripNode(modEl)) continue;
    const cls = modEl.className?.toString() ?? "";
    const df = getDataField(modEl).toLowerCase();

    if (df.startsWith("stat.pseudo.") || df.startsWith("statgroup.") || cls.includes("item-mod--pseudo")) {
      continue;
    }

    // Read P/S tier badge BEFORE collectCleanTextLines strips .lc.l
    const tierLabel = modEl.querySelector(".lc.l")?.textContent?.trim() ?? "";
    const isPrefix = /^P\d*/i.test(tierLabel);
    const isSuffix = /^S\d*/i.test(tierLabel);

    const lines = collectCleanTextLines(modEl).filter((l) => l && !isSumRow(l));
    if (lines.length === 0) continue;

    // Granted skill mod inside mod container
    if (df.startsWith("stat.skill.")) {
      for (const l of lines) skillLines.push(normalizeGrantedSkillLine(l));
      continue;
    }

    // Check status flag accidentally rendered as .item-mod
    if (lines.length === 1 && STATUS_FLAGS.has(lines[0])) {
      if (!statusFlags.includes(lines[0])) statusFlags.push(lines[0]);
      continue;
    }

    // Unrevealed desecrated modifier preserved verbatim (no (desecrated) suffix)
    const unrevealedMatch =
      lines.length === 1 ? lines[0].match(/^Desecrated (Prefix|Suffix)$/i) : null;
    if (unrevealedMatch) {
      if (emitAdvancedHeaders) {
        const affixType = unrevealedMatch[1].toLowerCase() === "prefix" ? "Prefix" : "Suffix";
        explicitLines.push(`{ Desecrated ${affixType} Modifier }`);
      }
      explicitLines.push(lines[0]);
      continue;
    }

    // Bucket classification
    if (cls.includes("item-mod--enchant") || cls.includes("enchantMod") || df.startsWith("stat.enchant.")) {
      for (const l of lines) enchantLines.push(appendFlags(l, ["enchant"]));
      continue;
    }

    if (
      cls.includes("item-mod--rune") ||
      cls.includes("item-mod--augment") ||
      cls.includes("item-mod--bonded") ||
      cls.includes("runeMod") ||
      df.startsWith("stat.rune.")
    ) {
      // PoB2 recognizes (rune), NOT (augment) — apply to every line including Bonded:
      for (const l of lines) runeLines.push(appendFlags(l, ["rune"]));
      continue;
    }

    if (cls.includes("item-mod--implicit") || cls.includes("implicitMod") || df.startsWith("stat.implicit.")) {
      const isImplicitFractured = cls.includes("fractured") || df.startsWith("stat.fractured.");
      const isImplicitCrafted = cls.includes("crafted") || df.startsWith("stat.crafted.");
      const flags = ["implicit"];
      if (isImplicitFractured) flags.push("fractured");
      if (isImplicitCrafted) flags.push("crafted");
      if (emitAdvancedHeaders) {
        const headerTags: string[] = [];
        if (isImplicitFractured) headerTags.push("Fractured");
        if (isImplicitCrafted) headerTags.push("Crafted");
        implicitLines.push(
          headerTags.length > 0
            ? `{ ${headerTags.join(" ")} Implicit Modifier }`
            : "{ Implicit Modifier }"
        );
      }
      for (const l of lines) implicitLines.push(appendFlags(l, flags));
      continue;
    }

    // Explicit bucket with combined flags (ignore non-PoB2 visual classes like forgemarked)
    const isFractured = cls.includes("fractured") || df.startsWith("stat.fractured.");
    const isDesecrated =
      cls.includes("desecrated") ||
      df.startsWith("stat.desecrated.") ||
      Boolean(modEl.closest(".item-popup__desecrated"));
    const isMutated = cls.includes("mutated") || df.startsWith("stat.mutated.");
    const isCrafted = cls.includes("crafted") || df.startsWith("stat.crafted.");

    const expFlags: string[] = [];
    if (isFractured) {
      expFlags.push("fractured");
      if (!statusFlags.includes("Fractured Item")) statusFlags.push("Fractured Item");
    }
    if (isDesecrated) expFlags.push("desecrated");
    if (isMutated) expFlags.push("mutated");
    if (isCrafted) expFlags.push("crafted");

    if (emitAdvancedHeaders || isPrefix || isSuffix) {
      const headerTags: string[] = [];
      if (isFractured) headerTags.push("Fractured");
      if (isDesecrated) headerTags.push("Desecrated");
      if (isMutated) headerTags.push("Mutated");
      if (isCrafted) headerTags.push("Crafted");
      const affixLabel = isPrefix
        ? "Prefix Modifier"
        : isSuffix
          ? "Suffix Modifier"
          : "Modifier";
      explicitLines.push(
        headerTags.length > 0 ? `{ ${headerTags.join(" ")} ${affixLabel} }` : `{ ${affixLabel} }`
      );
    }

    for (const l of lines) {
      explicitLines.push(appendFlags(l, expFlags));
    }
  }

  // Standalone status flags & notes in popup (including plain .item-popup__content > div status lines on live trade2)
  for (const el of Array.from(
    popup.querySelectorAll(
      ".item-popup__content > div, .item-popup > div, .item-popup__corrupted, .item-popup__mirrored, .item-popup__sanctified, .item-popup__unidentified, .item-popup__split, .item-popup__status, .unmet, .corrupted, .itemNote"
    )
  )) {
    const cls = el.className?.toString() ?? "";
    if (
      /\b(item-mod|item-property|item-popup__header|item-popup__flavour-text|item-popup__desc-text|item-popup__sec-desc-text|el-legacy-hint|el-equiv-price|el-affix-actions)\b/.test(
        cls
      )
    ) {
      continue;
    }
    const t = normalizeInlineText(el.textContent ?? "");
    if (STATUS_FLAGS.has(t)) {
      if (!statusFlags.includes(t)) statusFlags.push(t);
    } else if (/^~(?:b\/o|price)\b/i.test(t) || /^Note:\s*/i.test(t)) {
      const cleanNote = `Note: ${t.replace(/^Note:\s*/i, "")}`;
      if (!noteLines.includes(cleanNote)) noteLines.push(cleanNote);
    }
  }

  // Standalone note elements anywhere with --colour-currency
  for (const el of Array.from(popup.querySelectorAll('[style*="--colour-currency"]'))) {
    if (el.closest(".price, .item-popup__price")) continue;
    const t = normalizeInlineText(el.textContent ?? "");
    if (/^~(?:b\/o|price)\b/i.test(t) || /^Note:\s*/i.test(t)) {
      const cleanNote = `Note: ${t.replace(/^Note:\s*/i, "")}`;
      if (!noteLines.includes(cleanNote)) noteLines.push(cleanNote);
    }
  }

  // Assemble exact 12-section order separated by --------
  const sections: string[] = [];

  const headerSection: string[] = [];
  if (itemClassRaw) {
    headerSection.push(`Item Class: ${pluralizePoE2ItemClass(itemClassRaw)}`);
  }
  headerSection.push(`Rarity: ${rarity}`);
  for (const hl of headerLines) headerSection.push(hl);
  sections.push(headerSection.join("\n"));

  if (propertiesLines.length > 0) sections.push(propertiesLines.join("\n"));
  if (requirementsLines.length > 0) sections.push(requirementsLines.join("\n"));
  if (socketsLine) sections.push(socketsLine);
  if (itemLevelLine) sections.push(itemLevelLine);
  if (enchantLines.length > 0) sections.push(enchantLines.join("\n"));
  if (runeLines.length > 0) sections.push(runeLines.join("\n"));
  if (implicitLines.length > 0) sections.push(implicitLines.join("\n"));
  if (skillLines.length > 0) sections.push(skillLines.join("\n"));
  if (explicitLines.length > 0) sections.push(explicitLines.join("\n"));
  if (statusFlags.length > 0) sections.push(statusFlags.join("\n"));
  if (noteLines.length > 0) sections.push(noteLines.join("\n"));

  return sections.join("\n--------\n");
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "true");
  ta.style.position = "fixed";
  ta.style.top = "-9999px";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    ta.remove();
  }
}
