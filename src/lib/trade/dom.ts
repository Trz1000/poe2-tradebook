import { SELECTORS } from "./selectors";
import { decodeLeagueSegment, isLiveSearchUrl } from "../services/trade-location";

export function getResultRows(root: ParentNode = document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(SELECTORS.resultRow));
}

export function getItemPopup(row: HTMLElement): HTMLElement | null {
  return row.querySelector<HTMLElement>(SELECTORS.itemPopup);
}

export function getRowPriceContainer(row: HTMLElement): HTMLElement | null {
  return row.querySelector<HTMLElement>(".right .price") ?? row.querySelector<HTMLElement>(".price");
}

export function extractPriceFromRow(row: HTMLElement): {
  amount: number | null;
  currency: string;
  label: string;
  iconUrl: string | null;
} {
  const priceEl = getRowPriceContainer(row);
  if (!priceEl) return { amount: null, currency: "", label: "", iconUrl: null };

  // Prefer [data-field="price"] so sibling [data-field="fee"] is never mixed into price text/amount.
  const priceField = priceEl.querySelector<HTMLElement>('[data-field="price"]');
  let sourceEl: HTMLElement;
  if (priceField) {
    if (priceField.querySelector(".el-equiv-price")) {
      const clone = priceField.cloneNode(true) as HTMLElement;
      clone.querySelectorAll(".el-equiv-price").forEach((n) => n.remove());
      sourceEl = clone;
    } else {
      sourceEl = priceField;
    }
  } else if (priceEl.querySelector('.el-equiv-price, [data-field="fee"]')) {
    // Strip our injected .el-equiv-price badge and any merchant fee node on repeat/fallback parses
    const clone = priceEl.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.el-equiv-price, [data-field="fee"]').forEach((n) => n.remove());
    sourceEl = clone;
  } else {
    sourceEl = priceEl;
  }

  const rawText = (sourceEl.textContent ?? "").replace(/\s+/g, " ").trim();
  const img = sourceEl.querySelector<HTMLImageElement>("img");
  const iconUrl = img?.getAttribute("src") || null;

  const numMatch = rawText.match(/([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)/);
  const amount = numMatch ? Number(numMatch[1].replace(/,/g, "")) : null;

  // Preserve `x` inside currency names like "Exalted" / "ex" while stripping multiplier `x` / `×`
  const candidates = [
    img?.getAttribute("alt"),
    img?.getAttribute("title"),
    rawText.replace(/(?<=\d)\s*x\b|\bx\b|[0-9.,~×\s]+/gi, " ")
  ]
    .map((s) => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase())
    .filter(Boolean);

  // PoE 2 tiered currencies (Greater / Perfect / Lesser Orbs) are distinct from base orbs
  const tieredCandidate = candidates.find((c) => /\b(greater|perfect|lesser)\b/.test(c));
  const tierMatch = tieredCandidate?.match(/\b(greater|perfect|lesser)\b/);
  const tierPrefix = tierMatch ? tierMatch[1] : "";

  let currency = "";
  let short = "";
  if (tierPrefix && tieredCandidate) {
    const baseName =
      tieredCandidate
        .replace(/\b(greater|perfect|lesser|orb|of|asking|exact|negotiable|fixed|buyout|price)\b/g, " ")
        .replace(/[^a-z\s-]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .split(/\s+/)[0] || "";
    currency = baseName ? `${tierPrefix}-${baseName}` : tierPrefix;
    short = baseName ? `${tierPrefix[0]}.${baseName.slice(0, 5)}` : tierPrefix.slice(0, 6);
  } else {
    for (const candidate of candidates) {
      if (candidate.includes("divine") || candidate === "div") {
        currency = "divine";
        short = "div";
        break;
      }
      if (candidate.includes("exalted") || candidate === "ex") {
        currency = "exalted";
        short = "ex";
        break;
      }
      if (candidate.includes("chaos") || candidate === "c") {
        currency = "chaos";
        short = "c";
        break;
      }
      if (candidate.includes("mirror")) {
        currency = "mirror";
        short = "mir";
        break;
      }
      if (candidate.includes("annul")) {
        currency = "annul";
        short = "annul";
        break;
      }
      if (candidate.includes("regal")) {
        currency = "regal";
        short = "regal";
        break;
      }
      if (candidate.includes("alch")) {
        currency = "alch";
        short = "alch";
        break;
      }
      if (candidate.includes("vaal")) {
        currency = "vaal";
        short = "vaal";
        break;
      }
    }
    if (!currency && candidates.length > 0) {
      currency = candidates[0].split(/\s+/)[0] || "";
      short = currency.slice(0, 6);
    }
  }

  const label =
    amount !== null && Number.isFinite(amount) && short
      ? `${amount} ${short}`
      : rawText.replace(/^[~×x\s]+/, "").trim();

  return { amount, currency, label, iconUrl };
}

export function extractSellerFromRow(row: HTMLElement): string {
  const el = row.querySelector<HTMLElement>(
    ".profile-link a, .account a, .character-name, .right .info a, .status a"
  );
  return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
}

export function extractLeagueFromDomOrUrl(): string {
  const m = window.location.pathname.match(/\/trade2\/(?:search|exchange)\/poe2\/([^/]+)/i);
  if (m?.[1]) return decodeLeagueSegment(m[1]) || "Standard";
  const m2 = window.location.pathname.match(/\/trade\/(?:search|exchange)\/([^/]+)/i);
  if (m2?.[1]) return decodeLeagueSegment(m2[1]) || "Standard";
  return "Standard";
}

export function detectLiveSearchStatus(
  doc: Document = document,
  rawUrl?: string
): "connected" | "disconnected" | "none" {
  const effectiveUrl =
    rawUrl ??
    doc.defaultView?.location?.href ??
    (typeof window !== "undefined" ? window.location?.href ?? "" : "");
  const isLiveUrl = effectiveUrl ? isLiveSearchUrl(effectiveUrl) : false;

  // Step 1: Check only compact toast/alert/status nodes — NEVER read .search-bar.textContent (10k+ options!)
  const candidates = doc.querySelectorAll<HTMLElement>(
    ".toast-message, .toast, .alert, .livesearch-status, .results .status, .resultset .status"
  );
  for (const el of candidates) {
    if (el.hasAttribute("hidden") || el.classList.contains("hidden") || el.style?.display === "none") {
      continue;
    }
    if (el.childElementCount > 25) continue;
    const raw = el.textContent ?? "";
    if (raw.length > 500) continue;
    const alertText = raw.toLowerCase();
    const cls = (typeof el.className === "string" ? el.className : "").toLowerCase();
    const isLiveStatusEl = el.classList.contains("livesearch-status");
    if (
      alertText.includes("live search disconnected") ||
      alertText.includes("disconnected from live search") ||
      alertText.includes("live search: disconnected") ||
      alertText.includes("live search error") ||
      alertText.includes("too many live searches") ||
      alertText.includes("disconnected from server") ||
      alertText.includes("you must be logged in to use live search") ||
      (alertText.includes("live search") &&
        (alertText.includes("disconnect") ||
          alertText.includes("failed to connect") ||
          alertText.includes("connection lost") ||
          alertText.includes("rate limit"))) ||
      (isLiveStatusEl &&
        (alertText.includes("disconnect") ||
          alertText.includes("error") ||
          cls.includes("error") ||
          cls.includes("disconnect")))
    ) {
      return "disconnected";
    }
  }

  // Step 2: Live search button (with compact fallback scan inside .controls)
  let btn = doc.querySelector<HTMLElement>(SELECTORS.liveSearchStatusBtn);
  if (!btn) {
    const controlBtns = doc.querySelectorAll<HTMLElement>(".controls button, .controls a.btn");
    for (const candidate of controlBtns) {
      if (
        candidate.hasAttribute("hidden") ||
        candidate.classList.contains("hidden") ||
        candidate.style?.display === "none"
      ) {
        continue;
      }
      if (candidate.childElementCount > 10) continue;
      const raw = candidate.textContent ?? "";
      if (raw.length > 80) continue;
      if (raw.toLowerCase().includes("live search")) {
        btn = candidate;
        break;
      }
    }
  }
  if (btn) {
    const label = (btn.textContent ?? "").toLowerCase();
    const cls = (typeof btn.className === "string" ? btn.className : "").toLowerCase();
    if (
      label.includes("disconnect") ||
      label.includes("reconnect") ||
      cls.includes("error") ||
      cls.includes("disconnect")
    ) {
      return "disconnected";
    }
    if (
      label.includes("deactivate") ||
      label.includes("stop live") ||
      label.includes("listening") ||
      label.includes("connecting") ||
      cls.includes("active") ||
      cls.includes("connected")
    ) {
      return "connected";
    }
  }

  // Step 3: /live URL fallback when no explicit disconnect/error was found
  if (isLiveUrl) {
    return "connected";
  }

  return "none";
}

export function extractDomFallbackSearchTitle(doc: Document = document): string {
  // Prefer the search bar's item selector without ever reading .search-bar.textContent
  const searchInput = doc.querySelector<HTMLInputElement>(
    ".search-panel .search-bar .search-left input, .search-bar .search-left input"
  );
  if (searchInput && doc.activeElement !== searchInput) {
    const val = (searchInput.value ?? "").replace(/\s+/g, " ").trim();
    if (val && !/^any$/i.test(val) && !/^search items/i.test(val)) {
      return val;
    }
  }

  const multiselectSingle = doc.querySelector<HTMLElement>(
    ".search-panel .search-bar .search-left .multiselect__single, .search-bar .search-left .multiselect__single"
  );
  if (multiselectSingle && multiselectSingle.childElementCount <= 5) {
    const raw = multiselectSingle.textContent ?? "";
    if (raw.length <= 120) {
      const val = raw.replace(/\s+/g, " ").trim();
      if (val && !/^any$/i.test(val) && !/^search items/i.test(val)) {
        return val;
      }
    }
  }

  const headers = Array.from(doc.querySelectorAll<HTMLElement>(".item-popup__header-line, .itemHeader .itemName"))
    .slice(0, 6)
    .map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (headers.length === 0) return "";
  const counts = new Map<string, number>();
  for (const h of headers) counts.set(h, (counts.get(h) ?? 0) + 1);
  let best = "";
  let bestCount = 0;
  for (const [k, v] of counts.entries()) {
    if (v > bestCount) {
      best = k;
      bestCount = v;
    }
  }
  return bestCount >= 2 ? best : headers[0];
}
