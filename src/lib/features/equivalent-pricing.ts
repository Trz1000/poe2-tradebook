import type { ExchangeRates } from "../services/types";
import { resolveExtensionAssetUrl } from "../services/item-icon-matcher";
import { hasChromeRuntime } from "../services/storage-adapter";

const BUNDLED_CURRENCY_PATHS: Record<EquivalentPricePart["currency"], string> = {
  exalted: "icons/poe2/currencies/exalted-orb.webp",
  chaos: "icons/poe2/currencies/chaos-orb.webp",
  divine: "icons/poe2/currencies/divine-orb.webp"
};

function resolveCurrencyIconSrc(part: EquivalentPricePart): string | null {
  if (hasChromeRuntime() && typeof chrome.runtime?.getURL === "function") {
    try {
      return resolveExtensionAssetUrl(BUNDLED_CURRENCY_PATHS[part.currency]);
    } catch {
      return part.iconUrl;
    }
  }
  return part.iconUrl;
}

export interface EquivalentPricePart {
  currency: "exalted" | "chaos" | "divine";
  formatted: string;
  iconUrl: string | null;
}

export function formatEquivalentAmount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 100) return Math.round(value).toLocaleString("en-US");
  if (value >= 10) return value.toFixed(1).replace(/\.0$/, "");
  if (value >= 1) return value.toFixed(2).replace(/\.?0+$/, "");
  if (value >= 0.01) return value.toFixed(3).replace(/\.?0+$/, "");
  // Preserve tiny positive divine values
  return value.toFixed(4).replace(/\.?0+$/, "");
}

/**
 * Always returns parts ordered: exalted -> chaos -> divine.
 * Omits unavailable currencies cleanly.
 */
export function computeEquivalentPricing(
  amount: number,
  currency: string,
  rates: ExchangeRates
): EquivalentPricePart[] {
  if (!Number.isFinite(amount) || amount <= 0) return [];
  const norm = currency.trim().toLowerCase();

  let amountInDivines: number | null = null;
  if (norm === "divine" || norm === "div") {
    amountInDivines = amount;
  } else if ((norm === "exalted" || norm === "ex") && rates.divineToExalted && rates.divineToExalted > 0) {
    amountInDivines = amount / rates.divineToExalted;
  } else if ((norm === "chaos" || norm === "c") && rates.divineToChaos && rates.divineToChaos > 0) {
    amountInDivines = amount / rates.divineToChaos;
  }

  if (amountInDivines === null || amountInDivines <= 0) return [];

  const parts: EquivalentPricePart[] = [];
  if (rates.divineToExalted && rates.divineToExalted > 0) {
    parts.push({
      currency: "exalted",
      formatted: formatEquivalentAmount(amountInDivines * rates.divineToExalted),
      iconUrl: rates.icons?.exalted ?? null
    });
  }
  if (rates.divineToChaos && rates.divineToChaos > 0) {
    parts.push({
      currency: "chaos",
      formatted: formatEquivalentAmount(amountInDivines * rates.divineToChaos),
      iconUrl: rates.icons?.chaos ?? null
    });
  }
  parts.push({
    currency: "divine",
    formatted: formatEquivalentAmount(amountInDivines),
    iconUrl: rates.icons?.divine ?? null
  });
  return parts;
}

export function renderEquivalentPriceBadge(
  priceContainer: HTMLElement,
  parts: EquivalentPricePart[]
): void {
  if (parts.length === 0) {
    priceContainer.querySelector(".el-equiv-price")?.remove();
    return;
  }
  const signature = parts.map((p) => `${p.currency}:${p.formatted}:${p.iconUrl ?? ""}`).join("|");
  const existing = priceContainer.querySelector<HTMLElement>(".el-equiv-price");
  // Signature diff prevents recreating <img> nodes on every MutationObserver tick
  if (existing && existing.dataset.elSig === signature) {
    return;
  }

  const badge = document.createElement("div");
  badge.className = "el-equiv-price";
  badge.dataset.elSig = signature;

  const label = document.createElement("span");
  label.className = "el-equiv-label";
  label.textContent = "equivalent:";
  badge.appendChild(label);

  parts.forEach((part, idx) => {
    if (idx > 0) {
      const eq = document.createElement("span");
      eq.textContent = "=";
      badge.appendChild(eq);
    }
    const span = document.createElement("span");
    span.className = "el-equiv-part";
    span.textContent = part.formatted;
    const iconSrc = resolveCurrencyIconSrc(part);
    if (iconSrc) {
      const img = document.createElement("img");
      img.src = iconSrc;
      img.alt = part.currency;
      img.width = 16;
      img.height = 16;
      img.loading = "lazy";
      span.appendChild(img);
    }
    badge.appendChild(span);
  });

  if (existing) {
    existing.replaceWith(badge);
  } else {
    priceContainer.appendChild(badge);
  }
}

export function removeEquivalentPriceBadges(root: ParentNode = document): void {
  for (const el of root.querySelectorAll(".el-equiv-price")) {
    el.remove();
  }
}
