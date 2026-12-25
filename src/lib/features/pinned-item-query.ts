import type { PinnedItem } from "../services/types";

export interface PinQueryInput {
  listingId: string;
  league: string;
  name?: string;
  baseType?: string;
  typeLine?: string;
  rarity: PinnedItem["rarity"];
  foil?: boolean;
  ilvl?: number | null;
  seller?: string;
  corrupted?: boolean;
  mirrored?: boolean;
  fractured?: boolean;
  sanctified?: boolean;
  unidentified?: boolean;
  stats?: Array<{ id: string; kind: string }>;
}

const STAT_PRIORITY_ORDER = [
  "fractured",
  "explicit",
  "implicit",
  "desecrated",
  "crafted",
  "mutated",
  "enchant",
  "rune"
];

export function selectPriorityStats(
  stats: Array<{ id: string; kind: string }> | undefined,
  rarity: PinnedItem["rarity"]
): Array<{ id: string }> {
  if (!stats || stats.length === 0) return [];
  // Skip stats for Uniques, Gems, and Currency
  if (rarity === "unique" || rarity === "gem" || rarity === "currency") {
    return [];
  }
  const eligible = stats.filter((s) => {
    const id = s.id.trim();
    if (!id) return false;
    if (/^(pseudo|statgroup|skill)\./i.test(id)) return false;
    if (/^(pseudo|statgroup|skill)$/i.test(s.kind)) return false;
    return true;
  });

  const rank = (kind: string) => {
    const idx = STAT_PRIORITY_ORDER.indexOf(kind.toLowerCase());
    return idx === -1 ? 99 : idx;
  };

  eligible.sort((a, b) => rank(a.kind) - rank(b.kind));

  const picked: Array<{ id: string }> = [];
  const seen = new Set<string>();
  for (const s of eligible) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    picked.push({ id: s.id });
    if (picked.length >= 3) break;
  }
  return picked;
}

export function stripQualityPrefix(raw: string): string {
  return raw.trim().replace(/^(?:Superior|Exceptional)\s+/i, "").trim();
}

export function buildPinnedItemQueryObject(input: PinQueryInput): Record<string, unknown> {
  const query: Record<string, unknown> = {
    status: { option: "any" }
  };

  if (input.name && input.rarity === "unique") {
    query.name = input.name;
  }
  const baseType = input.baseType?.trim() ?? "";
  const typeLine = input.typeLine?.trim() ?? "";
  if (baseType) {
    query.type = stripQualityPrefix(baseType);
  } else if (typeLine && input.rarity !== "magic") {
    query.type = stripQualityPrefix(typeLine);
  }

  const statFilters = selectPriorityStats(input.stats, input.rarity);
  query.stats = [{ type: "and", filters: statFilters }];

  const filters: Record<string, { filters: Record<string, unknown> }> = {};

  if (input.seller) {
    filters.trade_filters = {
      filters: {
        account: { input: input.seller }
      }
    };
  }

  const typeFilters: Record<string, unknown> = {};
  if (input.rarity && input.rarity !== "gem" && input.rarity !== "currency") {
    typeFilters.rarity = { option: input.foil ? "uniquefoil" : input.rarity };
  }
  if (typeof input.ilvl === "number" && input.ilvl > 0) {
    typeFilters.ilvl = { min: input.ilvl, max: input.ilvl };
  }
  if (Object.keys(typeFilters).length > 0) {
    filters.type_filters = { filters: typeFilters };
  }

  const miscFilters: Record<string, unknown> = {};
  if (input.corrupted) miscFilters.corrupted = { option: "true" };
  if (input.mirrored) miscFilters.mirrored = { option: "true" };
  if (input.fractured) miscFilters.fractured_item = { option: "true" };
  if (input.sanctified) miscFilters.sanctified = { option: "true" };
  if (input.unidentified) miscFilters.identified = { option: "false" };
  if (Object.keys(miscFilters).length > 0) {
    filters.misc_filters = { filters: miscFilters };
  }

  if (Object.keys(filters).length > 0) {
    query.filters = filters;
  }

  return query;
}

function base64UrlToBytes(slug: string): Uint8Array<ArrayBuffer> {
  const normalized = slug.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  if (typeof atob === "function") {
    const bin = atob(padded);
    const bytes = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  const buf = Buffer.from(padded, "base64");
  const bytes = new Uint8Array(new ArrayBuffer(buf.length));
  bytes.set(buf);
  return bytes;
}

export async function repairPinnedSearchSlug(slug: string): Promise<string> {
  if (!slug || !slug.startsWith("H4sI") || typeof DecompressionStream === "undefined") {
    return slug;
  }
  try {
    const bytes = base64UrlToBytes(slug);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    const json = await new Response(stream).text();
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return slug;
    }
    const obj = parsed as Record<string, unknown>;
    const nested = obj.query;
    if (
      nested &&
      typeof nested === "object" &&
      !Array.isArray(nested) &&
      !("status" in obj) &&
      !("filters" in obj)
    ) {
      const inner: Record<string, unknown> = { ...(nested as Record<string, unknown>) };
      if (typeof inner.type === "string") {
        inner.type = stripQualityPrefix(inner.type);
      }
      if (!Array.isArray(inner.stats)) {
        inner.stats = [{ type: "and", filters: [] }];
      }
      return await encodeTradeQuerySlug(inner);
    }
    return slug;
  } catch {
    return slug;
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = typeof btoa === "function" ? btoa(bin) : Buffer.from(bytes).toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function encodeTradeQuerySlug(queryObj: Record<string, unknown>): Promise<string> {
  const json = JSON.stringify(queryObj);
  if (typeof CompressionStream === "undefined") {
    throw new Error("CompressionStream is required to encode trade search slugs.");
  }
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
  const buf = new Uint8Array(await new Response(stream).arrayBuffer());
  return bytesToBase64Url(buf);
}

export async function buildPinnedItemSearchSlug(input: PinQueryInput): Promise<string> {
  const queryObj = buildPinnedItemQueryObject(input);
  return encodeTradeQuerySlug(queryObj);
}
