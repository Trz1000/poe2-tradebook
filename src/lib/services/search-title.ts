import type { BookmarkTrade, TradeLocation } from "./types";
import { isSameTradeSlug } from "./trade-location";
import { extractDomFallbackSearchTitle } from "../trade/dom";

export const POE2_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  weapon: "Weapon",
  "weapon.onemelee": "One-Handed Melee Weapon",
  "weapon.unarmed": "Unarmed",
  "weapon.claw": "Claw",
  "weapon.dagger": "Dagger",
  "weapon.runedagger": "Rune Dagger",
  "weapon.onesword": "One-Handed Sword",
  "weapon.oneaxe": "One-Handed Axe",
  "weapon.onemace": "One-Handed Mace",
  "weapon.spear": "Spear",
  "weapon.flail": "Flail",
  "weapon.twomelee": "Two-Handed Melee Weapon",
  "weapon.twosword": "Two-Handed Sword",
  "weapon.twoaxe": "Two-Handed Axe",
  "weapon.twomace": "Two-Handed Mace",
  "weapon.warstaff": "Quarterstaff",
  "weapon.talisman": "Talisman",
  "weapon.ranged": "Ranged Weapon",
  "weapon.bow": "Bow",
  "weapon.crossbow": "Crossbow",
  "weapon.caster": "Caster Weapon",
  "weapon.wand": "Wand",
  "weapon.sceptre": "Sceptre",
  "weapon.staff": "Staff",
  "weapon.rod": "Fishing Rod",
  "weapon.trap": "Trap",
  armour: "Armour",
  "armour.helmet": "Helmet",
  "armour.chest": "Body Armour",
  "armour.gloves": "Gloves",
  "armour.boots": "Boots",
  "armour.quiver": "Quiver",
  "armour.shield": "Shield",
  "armour.towershield": "Tower Shield",
  "armour.targe": "Targe",
  "armour.crestshield": "Crest Shield",
  "armour.focus": "Focus",
  "armour.buckler": "Buckler",
  accessory: "Accessory",
  "accessory.amulet": "Amulet",
  "accessory.belt": "Belt",
  "accessory.ring": "Ring",
  gem: "Gem",
  "gem.activegem": "Skill Gem",
  "gem.supportgem": "Support Gem",
  "gem.metagem": "Meta Gem",
  jewel: "Jewel",
  flask: "Flask",
  "flask.life": "Life Flask",
  "flask.mana": "Mana Flask",
  "flask.charm": "Charm",
  charm: "Charm",
  map: "Endgame Item",
  "map.waystone": "Waystone",
  "map.fragment": "Map Fragment",
  "map.logbook": "Logbook",
  "map.breachstone": "Breachstone",
  "map.barya": "Barya",
  "map.bosskey": "Pinnacle Key",
  "map.ultimatum": "Ultimatum Key",
  "map.tablet": "Tablet",
  card: "Divination Card",
  "sanctum.relic": "Relic",
  currency: "Currency",
  "currency.omen": "Omen",
  "currency.socketable": "Augment",
  "currency.rune": "Rune",
  "currency.soulcore": "Soul Core",
  "currency.idol": "Idol"
};

export const POE2_RARITY_LABELS: Readonly<Record<string, string>> = {
  normal: "Normal",
  magic: "Magic",
  rare: "Rare",
  unique: "Unique",
  uniquefoil: "Unique (Foil)",
  nonunique: "Non-Unique"
};

function cleanStoreLabel(storeLabel?: string): string {
  const cleaned = storeLabel?.trim().replace(/^Any\s+/i, "").trim() ?? "";
  return !cleaned || cleaned.toLowerCase() === "any" ? "" : cleaned;
}

function humanizeOptionId(raw: string): string {
  const spaced = raw
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!spaced || spaced.toLowerCase() === "any") return "";
  return spaced
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

export function formatCategoryOption(raw: string, storeLabel?: string): string {
  const trimmed = raw.trim();
  const key = trimmed.toLowerCase();
  if (!key || key === "any") return "";
  if (Object.prototype.hasOwnProperty.call(POE2_CATEGORY_LABELS, key)) {
    return POE2_CATEGORY_LABELS[key];
  }
  const fromStore = cleanStoreLabel(storeLabel);
  if (fromStore) return fromStore;
  const segment = trimmed.includes(".") ? trimmed.slice(trimmed.lastIndexOf(".") + 1) : trimmed;
  return humanizeOptionId(segment);
}

export function formatRarityOption(raw: string, storeLabel?: string): string {
  const trimmed = raw.trim();
  const key = trimmed.toLowerCase();
  if (!key || key === "any") return "";
  if (Object.prototype.hasOwnProperty.call(POE2_RARITY_LABELS, key)) {
    return POE2_RARITY_LABELS[key];
  }
  const fromStore = cleanStoreLabel(storeLabel);
  if (fromStore) return fromStore;
  const withoutAny = trimmed.replace(/^any(?:[\s._-]+|(?=[A-Z]))/i, "");
  return humanizeOptionId(withoutAny);
}

export function formatSearchTitle(input: {
  name?: string;
  type?: string;
  term?: string;
  category?: string;
  rarity?: string;
  categoryLabel?: string;
  rarityLabel?: string;
}): string {
  const name = input.name?.trim() ?? "";
  const type = input.type?.trim() ?? "";
  const term = input.term?.trim() ?? "";
  const category = input.category?.trim() ?? "";
  const rarity = input.rarity?.trim() ?? "";

  const categoryLabel = formatCategoryOption(category, input.categoryLabel);
  const rarityLabel = formatRarityOption(rarity, input.rarityLabel);

  if (name) {
    const base =
      type && !name.toLowerCase().includes(type.toLowerCase()) ? `${name} ${type}` : name;
    if (rarity.toLowerCase() === "uniquefoil") return `${base} · Foil`;
    return base;
  }
  if (type) return rarityLabel ? `${type} · ${rarityLabel}` : type;
  if (term) return rarityLabel ? `${term} · ${rarityLabel}` : term;
  if (categoryLabel) return rarityLabel ? `${categoryLabel} · ${rarityLabel}` : categoryLabel;
  if (rarityLabel) return rarityLabel;
  return "";
}

export function requestVueSearchMeta(): Promise<{
  title: string;
  name: string;
  type: string;
  category: string;
  rarity: string;
} | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const reqId = `meta-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const timer = setTimeout(() => {
      window.removeEventListener("ptb:read-search-meta-reply", onReply);
      resolve(null);
    }, 250);
    const onReply = (ev: Event) => {
      const ce = ev as CustomEvent<{
        reqId?: string;
        meta?: { title: string; name: string; type: string; category: string; rarity: string };
      }>;
      if (ce.detail?.reqId !== reqId) return;
      clearTimeout(timer);
      window.removeEventListener("ptb:read-search-meta-reply", onReply);
      resolve(ce.detail.meta ?? null);
    };
    window.addEventListener("ptb:read-search-meta-reply", onReply);
    window.dispatchEvent(new CustomEvent("ptb:read-search-meta", { detail: { reqId } }));
  });
}

export async function inferSmartSearchTitle(
  activeLocation: TradeLocation | null,
  trades: BookmarkTrade[]
): Promise<string> {
  const matched = trades.find((t) => isSameTradeSlug(t.location, activeLocation));
  if (matched) return matched.title;

  const meta = await requestVueSearchMeta();
  const metaTitle = meta?.title || (meta ? formatSearchTitle(meta) : "");
  if (metaTitle) return metaTitle;

  const fallback = extractDomFallbackSearchTitle();
  if (fallback) return fallback;

  return "Saved search";
}
