/**
 * All 14 PoE 2 Mageblood "Legacy of X" effect descriptions & duplicate scaling
 * (verified against /api/trade2/data/stats stat_264262054 and poe2db.tw/us/Mageblood).
 *
 * PoE 2 mechanic:
 * - Each distinct Legacy of X applies its base buff once (duplicate copies do NOT stack base stats).
 * - Every extra copy beyond the first instance of each Legacy counts as 1 duplicate.
 * - "All Mage's Legacies have X% increased effect per duplicate Mage's Legacy you have"
 *   scales all active Legacies by totalIncreasedPct = duplicateCount * X%, truncating integer values toward zero.
 */

export function scaleLegacyStat(base: number, totalIncreasedPct: number): number {
  if (!Number.isFinite(totalIncreasedPct) || totalIncreasedPct <= 0) return base;
  return Math.floor((base * (100 + totalIncreasedPct)) / 100);
}

const LEGACY_FORMATTERS: Record<string, (incPct: number) => string> = {
  "legacy of amethyst": (p) => `+${scaleLegacyStat(45, p)}% to Chaos Resistance`,
  "legacy of basalt": (p) => `${scaleLegacyStat(150, p)}% increased Armour`,
  "legacy of bismuth": (p) => `+${scaleLegacyStat(45, p)}% to all Elemental Resistances`,
  "legacy of diamond": (p) => `${scaleLegacyStat(75, p)}% increased Critical Hit Chance`,
  "legacy of gold": (p) => `${scaleLegacyStat(45, p)}% increased Rarity of Items found`,
  "legacy of granite": (p) => `+${scaleLegacyStat(2000, p)} to Armour`,
  "legacy of jade": (p) => `+${scaleLegacyStat(2000, p)} to Evasion Rating`,
  "legacy of quicksilver": (p) => `${scaleLegacyStat(30, p)}% increased Movement Speed`,
  "legacy of ruby": (p) =>
    `+${scaleLegacyStat(60, p)}% to Fire Resistance and +${scaleLegacyStat(5, p)}% to Maximum Fire Resistance`,
  "legacy of sapphire": (p) =>
    `+${scaleLegacyStat(60, p)}% to Cold Resistance and +${scaleLegacyStat(5, p)}% to Maximum Cold Resistance`,
  "legacy of silver": (p) => `${scaleLegacyStat(30, p)}% increased Skill Speed`,
  "legacy of stibnite": (p) => `${scaleLegacyStat(150, p)}% increased Evasion Rating`,
  "legacy of sulphur": (p) =>
    `${scaleLegacyStat(60, p)}% increased Damage, and creates Consecrated Ground within 2.5 metres`,
  "legacy of topaz": (p) =>
    `+${scaleLegacyStat(60, p)}% to Lightning Resistance and +${scaleLegacyStat(5, p)}% to Maximum Lightning Resistance`
};

export const MAGEBLOOD_LEGACY_DESCRIPTIONS: Record<string, string> = Object.fromEntries(
  Object.entries(LEGACY_FORMATTERS).map(([key, format]) => [key, format(0)])
);

const LEGACY_NAME_RE = /\b(Legacy of [A-Z][a-z]+)\b/;
const DUPLICATE_EFFECT_RE =
  /\bAll\s+Mage['’]s\s+Legacies\s+have\s+(\d+)%\s+increased\s+effect\s+per\s+duplicate\s+Mage['’]s\s+Legacy\s+you\s+have\b/i;

export function extractLegacyKey(text: string): string | null {
  const m = text.match(LEGACY_NAME_RE);
  if (!m) return null;
  const key = m[1].toLowerCase();
  return key in LEGACY_FORMATTERS ? key : null;
}

export function extractDuplicateEffectPercent(text: string): number | null {
  const m = text.match(DUPLICATE_EFFECT_RE);
  if (!m) return null;
  const parsed = Number(m[1]);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function formatLegacyEffect(legacyKey: string, totalIncreasedPct = 0): string | null {
  const formatter = LEGACY_FORMATTERS[legacyKey.toLowerCase()];
  return formatter ? formatter(totalIncreasedPct) : null;
}

export function findLegacyDescription(text: string, totalIncreasedPct = 0): string | null {
  const key = extractLegacyKey(text);
  return key ? formatLegacyEffect(key, totalIncreasedPct) : null;
}

function upsertHintAfterMod(mod: HTMLElement, text: string, extraClass = ""): void {
  const sig = `${extraClass}|${text}`;
  const nextEl = mod.nextElementSibling as HTMLElement | null;
  if (
    mod.dataset.elLegacySig === sig &&
    nextEl?.classList.contains("el-legacy-hint") &&
    nextEl.textContent === text
  ) {
    return;
  }
  mod.dataset.elLegacyBound = "1";
  mod.dataset.elLegacySig = sig;
  const className = extraClass ? `el-legacy-hint ${extraClass}` : "el-legacy-hint";
  if (nextEl?.classList.contains("el-legacy-hint")) {
    nextEl.className = className;
    nextEl.textContent = text;
    return;
  }
  const hint = document.createElement("div");
  hint.className = className;
  hint.textContent = text;
  mod.insertAdjacentElement("afterend", hint);
}

function removeHintAfterMod(mod: HTMLElement): void {
  const nextEl = mod.nextElementSibling;
  if (nextEl?.classList.contains("el-legacy-hint")) {
    nextEl.remove();
  }
  delete mod.dataset.elLegacyBound;
  delete mod.dataset.elLegacySig;
}

export function decorateMagebloodLegacies(row: HTMLElement): void {
  const mods = Array.from(row.querySelectorAll<HTMLElement>(".item-mod, .explicitMod, .fracturedMod"));
  const legacyMods: Array<{ mod: HTMLElement; key: string }> = [];
  let effectMod: HTMLElement | null = null;
  let effectPerDuplicate = 0;

  for (const mod of mods) {
    const raw = (mod.textContent ?? "").replace(/\s+/g, " ").trim();
    const key = extractLegacyKey(raw);
    if (key) {
      legacyMods.push({ mod, key });
      continue;
    }
    const pct = extractDuplicateEffectPercent(raw);
    if (pct !== null) {
      effectMod = mod;
      effectPerDuplicate = pct;
    }
  }

  if (legacyMods.length === 0) return;

  const distinctKeys = new Set(legacyMods.map((entry) => entry.key));
  const duplicateCount = Math.max(0, legacyMods.length - distinctKeys.size);
  const totalIncreasedPct = duplicateCount * effectPerDuplicate;

  const seenKeys = new Set<string>();
  for (const { mod, key } of legacyMods) {
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      const desc = formatLegacyEffect(key, totalIncreasedPct);
      if (desc) upsertHintAfterMod(mod, desc);
    } else {
      const dupText =
        effectPerDuplicate > 0
          ? `Duplicate — does not stack (+${effectPerDuplicate}% effect to all Legacies)`
          : "Duplicate — does not stack";
      upsertHintAfterMod(mod, dupText, "el-legacy-hint--dup");
    }
  }

  if (effectMod) {
    if (duplicateCount > 0 && effectPerDuplicate > 0) {
      const dupLabel = duplicateCount === 1 ? "duplicate" : "duplicates";
      upsertHintAfterMod(
        effectMod,
        `${duplicateCount} ${dupLabel} · +${totalIncreasedPct}% total increased effect`,
        "el-legacy-hint--summary"
      );
    } else {
      removeHintAfterMod(effectMod);
    }
  }
}

export function removeMagebloodLegacyHints(root: ParentNode = document): void {
  for (const el of root.querySelectorAll(".el-legacy-hint")) {
    el.remove();
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-el-legacy-bound]")) {
    delete el.dataset.elLegacyBound;
    delete el.dataset.elLegacySig;
  }
}
