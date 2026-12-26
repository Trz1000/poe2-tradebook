import type { ExchangeRates } from "./types";
import { STORAGE_KEYS, getChromeStorage, hasChromeStorage, safeSendMessage } from "./storage-adapter";
import { sanitizeIconUrl } from "./item-icon-matcher";

export const NINJA_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const memoryCache = new Map<string, ExchangeRates>();

export function isValidExchangeRates(value: unknown): value is ExchangeRates {
  if (!value || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  if (typeof obj.league !== "string") return false;
  if (typeof obj.fetchedAt !== "number" || !Number.isFinite(obj.fetchedAt)) return false;
  if (!obj.icons || typeof obj.icons !== "object") return false;
  const hasDivToEx =
    typeof obj.divineToExalted === "number" &&
    Number.isFinite(obj.divineToExalted) &&
    obj.divineToExalted > 0;
  const hasDivToChaos =
    typeof obj.divineToChaos === "number" &&
    Number.isFinite(obj.divineToChaos) &&
    obj.divineToChaos > 0;
  return hasDivToEx || hasDivToChaos;
}

export function buildNinjaLeagueCandidates(league: string): string[] {
  const normalized = league.replace(/\+/g, " ").replace(/\s+/g, " ").trim();
  if (!normalized) return [];

  const out: string[] = [];
  const seen = new Set<string>();
  const add = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(trimmed);
  };

  add(normalized);

  const hcSsfMatch =
    normalized.match(/^Hardcore\s+SSF\s+(.+)$/i) ??
    normalized.match(/^HC\s+SSF\s+(.+)$/i) ??
    normalized.match(/^SSF\s+Hardcore\s+(.+)$/i) ??
    normalized.match(/^SSF\s+HC\s+(.+)$/i);
  if (hcSsfMatch?.[1]) {
    const base = hcSsfMatch[1].trim();
    add(`HC ${base}`);
    add(base);
    return out;
  }

  const hcMatch = normalized.match(/^Hardcore\s+(.+)$/i);
  if (hcMatch?.[1]) {
    add(`HC ${hcMatch[1].trim()}`);
    return out;
  }

  const ssfMatch = normalized.match(/^SSF\s+(.+)$/i);
  if (ssfMatch?.[1]) {
    add(ssfMatch[1].trim());
    return out;
  }

  return out;
}

function normalizeNinjaIconUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("//")) return null;
  const candidate = trimmed.startsWith("/") ? `https://web.poecdn.com${trimmed}` : trimmed;
  return sanitizeIconUrl(candidate);
}

export function parseNinjaExchangeOverview(league: string, data: unknown, now = Date.now()): ExchangeRates | null {
  if (!data || typeof data !== "object") return null;
  const root = data as {
    core?: {
      items?: Array<{ id?: string; image?: string }>;
      rates?: Record<string, number>;
      primary?: string;
    };
    lines?: Array<{ id?: string; primaryValue?: number }>;
  };

  const icons: ExchangeRates["icons"] = { exalted: null, chaos: null, divine: null };
  for (const item of root.core?.items ?? []) {
    if (item.id === "exalted") icons.exalted = normalizeNinjaIconUrl(item.image);
    if (item.id === "chaos") icons.chaos = normalizeNinjaIconUrl(item.image);
    if (item.id === "divine") icons.divine = normalizeNinjaIconUrl(item.image);
  }

  let divineToExalted: number | null = null;
  let divineToChaos: number | null = null;
  const primary = (root.core?.primary ?? "divine").toLowerCase();

  if (root.core?.rates) {
    const rates = root.core.rates;
    if (primary === "divine") {
      if (typeof rates.exalted === "number" && rates.exalted > 0) divineToExalted = rates.exalted;
      if (typeof rates.chaos === "number" && rates.chaos > 0) divineToChaos = rates.chaos;
    } else if (primary === "exalted" && typeof rates.divine === "number" && rates.divine > 0) {
      divineToExalted = 1 / rates.divine;
      if (typeof rates.chaos === "number" && rates.chaos > 0) {
        divineToChaos = rates.chaos / rates.divine;
      }
    } else if (primary === "chaos" && typeof rates.divine === "number" && rates.divine > 0) {
      divineToChaos = 1 / rates.divine;
      if (typeof rates.exalted === "number" && rates.exalted > 0) {
        divineToExalted = rates.exalted / rates.divine;
      }
    }
  }

  // Fallback derive from lines[].primaryValue regardless of whether core.primary is divine/exalted/chaos
  if ((divineToExalted === null || divineToChaos === null) && Array.isArray(root.lines)) {
    const pv = new Map<string, number>();
    for (const line of root.lines) {
      if (line.id && typeof line.primaryValue === "number" && line.primaryValue > 0) {
        pv.set(line.id, line.primaryValue);
      }
    }
    const divineInPrimary = primary === "divine" ? 1 : pv.get("divine") ?? null;
    const exaltedInPrimary = primary === "exalted" ? 1 : pv.get("exalted") ?? null;
    const chaosInPrimary = primary === "chaos" ? 1 : pv.get("chaos") ?? null;

    if (divineInPrimary && divineInPrimary > 0) {
      if (divineToExalted === null && exaltedInPrimary && exaltedInPrimary > 0) {
        divineToExalted = divineInPrimary / exaltedInPrimary;
      }
      if (divineToChaos === null && chaosInPrimary && chaosInPrimary > 0) {
        divineToChaos = divineInPrimary / chaosInPrimary;
      }
    }
  }

  if (divineToExalted === null && divineToChaos === null) return null;

  return {
    league,
    fetchedAt: now,
    divineToExalted,
    divineToChaos,
    icons
  };
}

export async function fetchExchangeRatesForLeague(league: string): Promise<ExchangeRates | null> {
  const key = league.replace(/\+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  if (!key) return null;
  const cached = memoryCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < NINJA_CACHE_TTL_MS) {
    return cached;
  }

  if (hasChromeStorage()) {
    const storeKey = `${STORAGE_KEYS.ninjaRatesPrefix}${key}`;
    const stored = await getChromeStorage("local").get(storeKey);
    const hit = stored[storeKey];
    if (isValidExchangeRates(hit) && Date.now() - hit.fetchedAt < NINJA_CACHE_TTL_MS) {
      memoryCache.set(key, hit);
      return hit;
    }

    const res = await safeSendMessage<{ ok?: boolean; rates?: ExchangeRates | null }>({
      type: "ninja:get-rates",
      league
    });
    if (res?.ok && isValidExchangeRates(res.rates)) {
      memoryCache.set(key, res.rates);
      return res.rates;
    }
  }

  return null;
}

export function clearNinjaMemoryCache(): void {
  memoryCache.clear();
}
