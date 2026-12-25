import { SELECTORS } from "./selectors";

export function getResultRows(root: ParentNode = document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(SELECTORS.resultRow));
}

export function getItemPopup(row: HTMLElement): HTMLElement | null {
  return row.querySelector<HTMLElement>(SELECTORS.itemPopup);
}

export function getRowPriceContainer(row: HTMLElement): HTMLElement | null {
  return row.querySelector<HTMLElement>(".right .price, .price");
}

export function extractPriceFromRow(row: HTMLElement): {
  amount: number | null;
  currency: string;
  label: string;
  iconUrl: string | null;
} {
  const priceEl = getRowPriceContainer(row);
  if (!priceEl) return { amount: null, currency: "", label: "", iconUrl: null };

  // Strip our injected .el-equiv-price node so repeat parses never read our own badge
  let rawText = "";
  let img: HTMLImageElement | null = null;
  if (priceEl.querySelector(".el-equiv-price")) {
    const clone = priceEl.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(".el-equiv-price").forEach((n) => n.remove());
    rawText = (clone.textContent ?? "").replace(/\s+/g, " ").trim();
    img = clone.querySelector<HTMLImageElement>("img");
  } else {
    rawText = (priceEl.textContent ?? "").replace(/\s+/g, " ").trim();
    img = priceEl.querySelector<HTMLImageElement>("img");
  }
  const iconUrl = img?.getAttribute("src") || null;

  const numMatch = rawText.match(/([0-9]+(?:[.,][0-9]+)?)/);
  const amount = numMatch ? Number(numMatch[1].replace(/,/g, "")) : null;

  const currencyHint = (
    img?.getAttribute("alt") ||
    img?.getAttribute("title") ||
    rawText.replace(/[0-9.,~×x\s]+/g, " ")
  )
    .trim()
    .toLowerCase();

  // PoE 2 tiered currencies (Greater / Perfect / Lesser Orbs) are distinct from base orbs
  const tierMatch = currencyHint.match(/\b(greater|perfect|lesser)\b/);
  const tierPrefix = tierMatch ? tierMatch[1] : "";

  let currency = "";
  let short = "";
  if (tierPrefix) {
    const baseName = currencyHint
      .replace(/\b(greater|perfect|lesser|orb|of|asking|price)\b/g, " ")
      .replace(/[^a-z\s-]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .split(/\s+/)[0] || "";
    currency = baseName ? `${tierPrefix}-${baseName}` : tierPrefix;
    short = baseName ? `${tierPrefix[0]}.${baseName.slice(0, 5)}` : tierPrefix.slice(0, 6);
  } else if (currencyHint.includes("divine") || currencyHint === "div") {
    currency = "divine";
    short = "div";
  } else if (currencyHint.includes("exalted") || currencyHint === "ex") {
    currency = "exalted";
    short = "ex";
  } else if (currencyHint.includes("chaos") || currencyHint === "c") {
    currency = "chaos";
    short = "c";
  } else if (currencyHint.includes("mirror")) {
    currency = "mirror";
    short = "mir";
  } else if (currencyHint.includes("annul")) {
    currency = "annul";
    short = "annul";
  } else if (currencyHint.includes("regal")) {
    currency = "regal";
    short = "regal";
  } else if (currencyHint.includes("alch")) {
    currency = "alch";
    short = "alch";
  } else if (currencyHint.includes("vaal")) {
    currency = "vaal";
    short = "vaal";
  } else {
    currency = currencyHint.split(/\s+/)[0] || "";
    short = currency.slice(0, 6);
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
  if (m?.[1]) return decodeURIComponent(m[1]);
  const m2 = window.location.pathname.match(/\/trade\/(?:search|exchange)\/([^/]+)/i);
  if (m2?.[1]) return decodeURIComponent(m2[1]);
  return "Standard";
}

export function detectLiveSearchStatus(doc: Document = document): "connected" | "disconnected" | "none" {
  // Check only compact toast/alert/status nodes — NEVER read .search-bar.textContent (10k+ options!)
  const candidates = doc.querySelectorAll<HTMLElement>(
    ".toast-message, .toast, .alert, .livesearch-status"
  );
  for (const el of candidates) {
    if (el.childElementCount > 25) continue;
    const raw = el.textContent ?? "";
    if (raw.length > 500) continue;
    const alertText = raw.toLowerCase();
    if (
      alertText.includes("live search disconnected") ||
      alertText.includes("disconnected from live search")
    ) {
      return "disconnected";
    }
  }

  const btn = doc.querySelector<HTMLElement>(SELECTORS.liveSearchStatusBtn);
  if (btn) {
    const label = (btn.textContent ?? "").toLowerCase();
    const cls = (btn.className ?? "").toLowerCase();
    if (label.includes("deactivate") || cls.includes("active") || cls.includes("connected")) {
      return "connected";
    }
    if (label.includes("disconnect") || cls.includes("error")) {
      return "disconnected";
    }
  }
  return "none";
}

export function extractDomFallbackSearchTitle(doc: Document = document): string {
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
