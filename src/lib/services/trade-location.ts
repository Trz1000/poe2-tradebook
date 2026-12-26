import type { GameVersion, TradeLocation } from "./types";

const ALLOWED_TRADE_HOSTS = new Set([
  "www.pathofexile.com",
  "pathofexile.com",
  "www.pathofexile2.com",
  "pathofexile2.com"
]);

export const DEFAULT_POE2_LEAGUE = "Standard";
export const OPEN_ALL_CONFIRM_THRESHOLD = 5;
export const OPEN_ALL_STAGGER_MS = 250;

export function shouldConfirmOpenAll(count: number): boolean {
  return count > OPEN_ALL_CONFIRM_THRESHOLD;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function openUrlsStaggered(
  urls: string[],
  openOne: (url: string) => Promise<void> | void,
  delayMs = OPEN_ALL_STAGGER_MS,
  sleepFn: (ms: number) => Promise<void> = defaultSleep
): Promise<void> {
  const waitMs = Number.isFinite(delayMs) ? Math.max(0, delayMs) : OPEN_ALL_STAGGER_MS;
  for (let i = 0; i < urls.length; i += 1) {
    if (i > 0 && waitMs > 0) {
      await sleepFn(waitMs);
    }
    await openOne(urls[i]);
  }
}

interface ParsedTradePath {
  version: GameVersion;
  rest: string[];
}

function parseTradePath(rawUrl: string): ParsedTradePath | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !ALLOWED_TRADE_HOSTS.has(url.hostname.toLowerCase())) {
    return null;
  }
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length === 0) return null;

  // www.pathofexile.com/trade2/{search|exchange}/poe2/{league}/{slug?}/{live?}
  // pathofexile2.com/trade/{search|exchange}/{league}/{slug?}/{live?}
  if (parts[0] === "trade2") {
    return { version: "poe2", rest: parts.slice(1) };
  }
  if (parts[0] === "trade" && url.hostname.toLowerCase().includes("pathofexile2")) {
    return { version: "poe2", rest: parts.slice(1) };
  }
  if (parts[0] === "trade") {
    return { version: "poe1", rest: parts.slice(1) };
  }
  return null;
}

export function decodeLeagueSegment(raw: string): string {
  const plusAsSpace = raw.replace(/\+/g, " ");
  let decoded = plusAsSpace;
  try {
    decoded = decodeURIComponent(plusAsSpace);
  } catch {
    decoded = plusAsSpace;
  }
  return decoded.replace(/\s+/g, " ").trim();
}

export function parseTradeLocation(rawUrl: string): TradeLocation | null {
  const parsed = parseTradePath(rawUrl);
  if (!parsed) return null;
  const { version, rest } = parsed;

  const type = rest[0] === "exchange" ? "exchange" : "search";
  if (rest[0] !== "search" && rest[0] !== "exchange") {
    return {
      version,
      type: "search",
      league: DEFAULT_POE2_LEAGUE,
      slug: ""
    };
  }

  let idx = 1;
  if (version === "poe2" && rest[idx]?.toLowerCase() === "poe2") {
    idx += 1;
  }
  const league = (rest[idx] ? decodeLeagueSegment(rest[idx]) : "") || DEFAULT_POE2_LEAGUE;
  const slug = rest[idx + 1] ? rest[idx + 1] : "";

  return {
    version,
    type,
    league,
    slug
  };
}

export function isLiveSearchUrl(rawUrl: string): boolean {
  const parsed = parseTradePath(rawUrl);
  if (!parsed) return false;
  const { version, rest } = parsed;
  if (rest[0] !== "search" && rest[0] !== "exchange") return false;

  let idx = 1;
  if (version === "poe2" && rest[idx]?.toLowerCase() === "poe2") {
    idx += 1;
  }
  const league = rest[idx];
  const slug = rest[idx + 1];
  return Boolean(league && slug && rest[idx + 2]?.toLowerCase() === "live");
}

export function buildTradeUrl(location: TradeLocation, activeLeagueOverride?: string): string {
  const league = (activeLeagueOverride || location.league || DEFAULT_POE2_LEAGUE).trim();
  const encodedLeague = encodeURIComponent(league);
  const tail = location.slug ? `/${location.slug}` : "";
  if (location.version === "poe2") {
    return `https://www.pathofexile.com/trade2/${location.type}/poe2/${encodedLeague}${tail}`;
  }
  return `https://www.pathofexile.com/trade/${location.type}/${encodedLeague}${tail}`;
}

export function isSameTradeSlug(a: TradeLocation | null, b: TradeLocation | null): boolean {
  if (!a || !b) return false;
  if (a.version !== b.version || a.type !== b.type) return false;
  if (!a.slug || !b.slug) return false;
  return a.slug === b.slug;
}

export function isPoE2TradePage(rawUrl: string): boolean {
  const loc = parseTradeLocation(rawUrl);
  return loc !== null && loc.version === "poe2";
}

export function getActiveTradeLocation(): TradeLocation | null {
  if (typeof window === "undefined") return null;
  return parseTradeLocation(window.location.href);
}

export function getActiveLeague(): string {
  return getActiveTradeLocation()?.league || DEFAULT_POE2_LEAGUE;
}

export function subscribeLocationChange(cb: (loc: TradeLocation | null, url: string) => void): () => void {
  if (typeof window === "undefined") return () => {};
  let lastUrl = window.location.href;
  const notify = () => {
    const nextUrl = window.location.href;
    if (nextUrl === lastUrl) return;
    lastUrl = nextUrl;
    cb(parseTradeLocation(nextUrl), nextUrl);
  };
  const onEvent = () => notify();
  const onVisibilityChange = () => {
    if (typeof document === "undefined" || !document.hidden) {
      notify();
    }
  };
  window.addEventListener("ptb:location-change", onEvent);
  window.addEventListener("popstate", onEvent);
  window.addEventListener("hashchange", onEvent);
  window.addEventListener("focus", onEvent);
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  const nav = (window as unknown as { navigation?: EventTarget }).navigation;
  if (nav && typeof nav.addEventListener === "function") {
    nav.addEventListener("currententrychange", onEvent);
  }
  return () => {
    window.removeEventListener("ptb:location-change", onEvent);
    window.removeEventListener("popstate", onEvent);
    window.removeEventListener("hashchange", onEvent);
    window.removeEventListener("focus", onEvent);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
    if (nav && typeof nav.removeEventListener === "function") {
      nav.removeEventListener("currententrychange", onEvent);
    }
  };
}
