import {
  Copy,
  Database,
  Pin,
  PinOff,
  SlidersHorizontal
} from "lucide-static";
import type { AppSettings, ExchangeRates, PinnedItem } from "../services/types";
import { getSettings } from "../services/settings";
import {
  addPinnedItem,
  isListingPinned,
  removePinnedByListingId,
  subscribePinnedItems
} from "../services/pinned-items";
import { fetchExchangeRatesForLeague } from "../services/poe-ninja";
import { getActiveLeague } from "../services/trade-location";
import { showHostToast } from "../services/flash";
import { t } from "../i18n/en";
import {
  extractPriceFromRow,
  extractSellerFromRow,
  getResultRows,
  getRowPriceContainer
} from "../trade/dom";
import {
  copyTextToClipboard,
  detectRarity,
  formatPoE2ItemForPoB2,
  getDataField
} from "./copy-item-pob2";
import { decorateMagebloodLegacies, removeMagebloodLegacyHints } from "./mageblood-legacy";
import {
  computeEquivalentPricing,
  removeEquivalentPriceBadges,
  renderEquivalentPriceBadge
} from "./equivalent-pricing";
import { buildPinnedItemSearchSlug, stripQualityPrefix } from "./pinned-item-query";

function normalizeSvg(raw: string): string {
  return raw
    .replace(/width="[^"]*"/, 'width="15"')
    .replace(/height="[^"]*"/, 'height="15"')
    .replace(/stroke-width="[^"]*"/, 'stroke-width="2.1"');
}

const SVGS = {
  copy: normalizeSvg(Copy),
  searchBy: normalizeSvg(SlidersHorizontal),
  pin: normalizeSvg(Pin),
  pinOff: normalizeSvg(PinOff),
  poedb: normalizeSvg(Database)
};

function makeSlugForSite(name: string): string {
  return encodeURIComponent(
    name
      .trim()
      .replace(/['’]/g, "")
      .replace(/\s+/g, "_")
  );
}

export function resolvePoedbLookupName(row: HTMLElement): string {
  const popup = row.querySelector(".item-popup, .itemPopupContainer") ?? row;
  const { rarity } = detectRarity(popup);
  const titleMeta = getItemTitleFromRow(row);
  const raw =
    rarity.toLowerCase() === "unique"
      ? titleMeta.name || titleMeta.baseType || titleMeta.typeLine
      : titleMeta.baseType || titleMeta.typeLine || titleMeta.name;
  return stripQualityPrefix(raw);
}

export function buildPoedbUrl(name: string): string {
  return `https://poe2db.tw/us/${makeSlugForSite(name)}`;
}

function getItemTitleFromRow(row: HTMLElement): { name: string; baseType: string; typeLine: string } {
  const lines = Array.from(row.querySelectorAll<HTMLElement>(".item-popup__header-line, .itemHeader .itemName"))
    .map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (lines.length >= 2) {
    return { name: lines[0], baseType: lines[1], typeLine: lines[1] };
  }
  return { name: "", baseType: lines[0] ?? "", typeLine: lines[0] ?? "" };
}

function setActionTooltip(btn: HTMLButtonElement, label: string): void {
  if (btn.dataset.elTooltip !== label) {
    btn.dataset.elTooltip = label;
  }
  if (btn.getAttribute("aria-label") !== label) {
    btn.setAttribute("aria-label", label);
  }
  if (btn.hasAttribute("title")) {
    btn.removeAttribute("title");
  }
}

function restyleNativeButton(btn: HTMLButtonElement | null, svg: string, label: string): void {
  if (!btn) return;
  if (btn.dataset.elRestyled !== "1") {
    btn.dataset.elRestyled = "1";
    btn.innerHTML = svg;
  }
  setActionTooltip(btn, label);
}

function isExtensionOrFormMutation(m: MutationRecord): boolean {
  const el = m.target instanceof Element ? m.target : m.target.parentElement;
  if (!el) return true;
  return Boolean(
    el.closest(
      "#poe2-tradebook-sidebar-root, .el-root, .el-portal-menu, .el-toast-container, .el-row-action, .el-affix-actions, .el-equiv-price, .el-legacy-hint, .el-stat-drag-handle, .el-stat-drag-ghost, .el-stat-drop-indicator, .search-bar, .multiselect"
    )
  );
}

function computeRowSig(settings: AppSettings, pinned: boolean, ratesLeague: string, hasRates: boolean): string {
  return [
    pinned ? "1" : "0",
    settings.showPinnedItems ? "1" : "0",
    settings.showPoe2CopyButton ? "1" : "0",
    settings.showPoedbButton ? "1" : "0",
    settings.showMagebloodLegacyDescriptions ? "1" : "0",
    settings.showEquivalentPricing ? "1" : "0",
    hasRates ? ratesLeague : ""
  ].join("|");
}

function requestVueItemMetadata(listingId: string): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const reqId = `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const timer = setTimeout(() => {
      window.removeEventListener("ptb:read-result-item-reply", onReply);
      resolve(null);
    }, 300);
    const onReply = (ev: Event) => {
      const ce = ev as CustomEvent<{ reqId?: string; item?: Record<string, unknown> | null }>;
      if (ce.detail?.reqId !== reqId) return;
      clearTimeout(timer);
      window.removeEventListener("ptb:read-result-item-reply", onReply);
      resolve(ce.detail.item ?? null);
    };
    window.addEventListener("ptb:read-result-item-reply", onReply);
    window.dispatchEvent(
      new CustomEvent("ptb:read-result-item", { detail: { reqId, listingId } })
    );
  });
}

export interface DomExtractedPinMetadata {
  rarity: PinnedItem["rarity"];
  foil: boolean;
  ilvl: number | null;
  iconUrl: string | null;
  corrupted: boolean;
  mirrored: boolean;
  fractured: boolean;
  sanctified: boolean;
  unidentified: boolean;
  stats: Array<{ id: string; kind: string }>;
}

/** Full DOM fallback for pinning when Vue state is absent or incomplete. */
export function extractPinMetadataFromDom(row: Element): DomExtractedPinMetadata {
  const popup = row.querySelector(".item-popup, .itemPopupContainer") ?? row;
  const detected = detectRarity(popup);
  const rarityLower = detected.rarity.toLowerCase();
  const rarity: PinnedItem["rarity"] =
    rarityLower === "normal" ||
    rarityLower === "magic" ||
    rarityLower === "rare" ||
    rarityLower === "unique" ||
    rarityLower === "gem" ||
    rarityLower === "currency"
      ? rarityLower
      : "rare";

  // ilvl from [data-field="ilvl"] or "Item Level: N" property
  let ilvl: number | null = null;
  const ilvlNode = popup.querySelector('[data-field="ilvl"], .item-popup__ilvl');
  if (ilvlNode) {
    const m = (ilvlNode.textContent ?? "").match(/(\d+)/);
    if (m) ilvl = Number(m[1]);
  }
  if (ilvl === null) {
    for (const prop of Array.from(popup.querySelectorAll(".item-property, .property"))) {
      const m = (prop.textContent ?? "").match(/Item Level:\s*(\d+)/i);
      if (m) {
        ilvl = Number(m[1]);
        break;
      }
    }
  }

  // Item icon from .left .icon img ignoring socket icons inside .sockets
  let iconUrl: string | null = null;
  const iconImgs = Array.from(
    row.querySelectorAll<HTMLImageElement>(".left .icon img, .left .newItemContainer img, .item-icon img")
  );
  for (const img of iconImgs) {
    if (img.closest(".sockets")) continue;
    const src = img.getAttribute("src");
    if (src) {
      iconUrl = src;
      break;
    }
  }

  // Status flags from plain content divs + explicit status classes
  let corrupted = false;
  let mirrored = false;
  let fractured = Boolean(popup.querySelector(".item-mod--fractured, .fracturedMod"));
  let sanctified = false;
  let unidentified = false;

  for (const el of Array.from(
    popup.querySelectorAll(
      ".item-popup__content > div, .item-popup > div, .item-popup__corrupted, .item-popup__mirrored, .item-popup__sanctified, .item-popup__unidentified, .item-popup__status"
    )
  )) {
    const cls = el.className?.toString() ?? "";
    if (/\b(item-mod|item-property|item-popup__header|item-popup__flavour-text|item-popup__desc-text)\b/.test(cls)) {
      continue;
    }
    const text = (el.textContent ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    if (text === "corrupted" || text === "twice corrupted") corrupted = true;
    else if (text === "mirrored") mirrored = true;
    else if (text === "fractured item") fractured = true;
    else if (text === "sanctified") sanctified = true;
    else if (text === "unidentified") unidentified = true;
  }

  // Stats from inner .item-mod [data-field^="stat."] spans (or on .item-mod itself)
  const stats: Array<{ id: string; kind: string }> = [];
  const seenStats = new Set<string>();
  for (const modEl of Array.from(popup.querySelectorAll(".item-mod"))) {
    const rawDf = getDataField(modEl).trim();
    if (!rawDf.toLowerCase().startsWith("stat.")) continue;
    const id = rawDf.replace(/^stat\./i, "");
    const kind = id.split(".")[0]?.toLowerCase() ?? "";
    if (!id || kind === "pseudo" || kind === "statgroup" || kind === "skill") continue;
    if (seenStats.has(id)) continue;
    seenStats.add(id);
    stats.push({ id, kind });
  }

  return {
    rarity,
    foil: detected.isFoil,
    ilvl,
    iconUrl,
    corrupted,
    mirrored,
    fractured,
    sanctified,
    unidentified,
    stats
  };
}

async function handleTogglePin(row: HTMLElement, btn: HTMLButtonElement): Promise<void> {
  const listingId = row.dataset.id ?? "";
  if (!listingId) return;

  if (isListingPinned(listingId)) {
    await removePinnedByListingId(listingId);
    btn.dataset.elPinState = "0";
    btn.classList.remove("el-pinned");
    btn.innerHTML = SVGS.pin;
    setActionTooltip(btn, t("pins.actionPin"));
    showHostToast(t("pins.removed"), "info");
    return;
  }

  const vueItem = await requestVueItemMetadata(listingId);
  const domMeta = extractPinMetadataFromDom(row);
  const domTitle = getItemTitleFromRow(row);
  const domPrice = extractPriceFromRow(row);
  const domSeller = extractSellerFromRow(row);
  const league =
    (typeof vueItem?.league === "string" && vueItem.league) || getActiveLeague() || "Standard";

  const rarity =
    (vueItem?.rarity as PinnedItem["rarity"] | undefined) ?? domMeta.rarity;
  const name = (typeof vueItem?.name === "string" ? vueItem.name : "") || domTitle.name;
  const vueBaseType = typeof vueItem?.baseType === "string" ? vueItem.baseType.trim() : "";
  const baseType = vueBaseType || domTitle.baseType;
  const typeLine = (typeof vueItem?.typeLine === "string" ? vueItem.typeLine : "") || domTitle.typeLine;
  const seller = (typeof vueItem?.seller === "string" ? vueItem.seller : "") || domSeller;
  const ilvl = typeof vueItem?.ilvl === "number" ? vueItem.ilvl : domMeta.ilvl;
  const foil = Boolean(vueItem?.foil) || domMeta.foil;
  const iconUrl = (typeof vueItem?.iconUrl === "string" ? vueItem.iconUrl : null) ?? domMeta.iconUrl;
  const vueStats = Array.isArray(vueItem?.stats)
    ? (vueItem.stats as Array<{ id: string; kind: string }>)
    : [];
  const stats = vueStats.length > 0 ? vueStats : domMeta.stats;

  const searchSlug = await buildPinnedItemSearchSlug({
    listingId,
    league,
    name,
    baseType: vueBaseType || (rarity === "magic" ? "" : domTitle.baseType),
    typeLine,
    rarity,
    foil,
    ilvl,
    seller,
    corrupted: Boolean(vueItem?.corrupted) || domMeta.corrupted,
    mirrored: Boolean(vueItem?.mirrored) || domMeta.mirrored,
    fractured: Boolean(vueItem?.fractured) || domMeta.fractured,
    sanctified: Boolean(vueItem?.sanctified) || domMeta.sanctified,
    unidentified: Boolean(vueItem?.unidentified) || domMeta.unidentified,
    stats
  });

  const pin: PinnedItem = {
    id: `pin_${listingId}_${Date.now().toString(36)}`,
    game: "poe2",
    listingId,
    league,
    name,
    baseType,
    typeLine,
    rarity,
    foil,
    ilvl,
    seller,
    priceLabel: domPrice.label,
    priceIconUrl: domPrice.iconUrl,
    iconUrl,
    searchSlug,
    pinnedAt: Date.now()
  };

  const result = await addPinnedItem(pin);
  if (result.added) {
    btn.dataset.elPinState = "1";
    btn.classList.add("el-pinned");
    btn.innerHTML = SVGS.pinOff;
    setActionTooltip(btn, t("pins.actionUnpin"));
    showHostToast(t("pins.added"), "success");
  } else {
    showHostToast(t("pins.alreadyPinned"), "info");
  }
}

const RATES_FAILURE_COOLDOWN_MS = 60_000;

export class ResultActionsCoordinator {
  private observer: MutationObserver | null = null;
  private rafId = 0;
  private rates: ExchangeRates | null = null;
  private ratesLeague = "";
  private ratesInFlightLeague: string | null = null;
  private ratesFailedAt = new Map<string, number>();
  private ratesGeneration = 0;
  private unsubPins: (() => void) | null = null;

  start(): void {
    this.scheduleDecorate();
    this.observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (isExtensionOrFormMutation(m)) continue;
        this.scheduleDecorate();
        return;
      }
    });
    this.observer.observe(document.body, { childList: true, subtree: true });

    // Bidirectional pin state sync
    this.unsubPins = subscribePinnedItems(() => {
      this.syncAllPinButtons();
    });
  }

  stop(): void {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.observer?.disconnect();
    this.observer = null;
    this.unsubPins?.();
    this.unsubPins = null;
  }

  onSettingsOrLeagueChanged(settings: AppSettings): void {
    if (!settings.showEquivalentPricing) {
      this.rates = null;
      this.ratesLeague = "";
      this.ratesInFlightLeague = null;
      this.ratesFailedAt.clear();
      this.ratesGeneration += 1;
      removeEquivalentPriceBadges();
    } else {
      const leagueKey = getActiveLeague().trim().toLowerCase();
      this.ratesFailedAt.delete(leagueKey);
      void this.ensureRatesForActiveLeague();
    }
    if (!settings.showMagebloodLegacyDescriptions) {
      removeMagebloodLegacyHints();
    }
    this.scheduleDecorate();
  }

  private async ensureRatesForActiveLeague(): Promise<void> {
    const settings = getSettings();
    if (!settings.showEquivalentPricing) return; // Strict idle gate!
    const league = getActiveLeague();
    const leagueKey = league.trim().toLowerCase();
    if (this.rates && this.ratesLeague === league) return;
    if (this.ratesInFlightLeague === league) return;
    const failedAt = this.ratesFailedAt.get(leagueKey);
    if (failedAt && Date.now() - failedAt < RATES_FAILURE_COOLDOWN_MS) return;

    const gen = ++this.ratesGeneration;
    this.ratesInFlightLeague = league;
    this.ratesLeague = league;
    try {
      const fetched = await fetchExchangeRatesForLeague(league);
      if (gen !== this.ratesGeneration) return; // Stale league response discarded
      if (fetched) {
        this.rates = fetched;
        this.ratesFailedAt.delete(leagueKey);
      } else {
        this.rates = null;
        this.ratesFailedAt.set(leagueKey, Date.now());
      }
      this.scheduleDecorate();
    } catch {
      if (gen !== this.ratesGeneration) return;
      this.rates = null;
      this.ratesFailedAt.set(leagueKey, Date.now());
    } finally {
      if (this.ratesInFlightLeague === league && gen === this.ratesGeneration) {
        this.ratesInFlightLeague = null;
      }
    }
  }

  private scheduleDecorate(): void {
    if (this.rafId) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = 0;
      this.decorateAll();
    });
  }

  private syncAllPinButtons(): void {
    for (const row of getResultRows()) {
      const listingId = row.dataset.id ?? "";
      const btn = row.querySelector<HTMLButtonElement>(".el-row-action--pin");
      if (!btn || !listingId) continue;
      const pinned = isListingPinned(listingId);
      const nextState = pinned ? "1" : "0";
      if (btn.dataset.elPinState === nextState) continue;
      btn.dataset.elPinState = nextState;
      btn.classList.toggle("el-pinned", pinned);
      btn.innerHTML = pinned ? SVGS.pinOff : SVGS.pin;
      const label = pinned ? t("pins.actionUnpin") : t("pins.actionPin");
      setActionTooltip(btn, label);
      delete row.dataset.elRowSig;
    }
  }

  public decorateAll(): void {
    const settings = getSettings();
    if (settings.showEquivalentPricing && (!this.rates || this.ratesLeague !== getActiveLeague())) {
      void this.ensureRatesForActiveLeague();
    }

    for (const row of getResultRows()) {
      this.decorateRow(row, settings);
    }
  }

  public decorateRow(row: HTMLElement, settings: AppSettings): void {
    const left = row.querySelector<HTMLElement>(".left");
    if (!left) return;

    const listingId = row.dataset.id ?? "";
    const pinned = listingId ? isListingPinned(listingId) : false;
    const rowSig = computeRowSig(settings, pinned, this.ratesLeague, Boolean(this.rates));
    if (row.dataset.elRowSig === rowSig) {
      return;
    }
    row.dataset.elRowSig = rowSig;

    // 1) Restyle native buttons to unified 28x28 Lucide SVGs
    const copyBtn = left.querySelector<HTMLButtonElement>("button.copy");
    if (copyBtn) {
      // Track GGG's native hidden state before modifying visibility
      if (copyBtn.dataset.elNativeHidden === undefined) {
        const inlineHidden = copyBtn.style.display === "none";
        const wasHidden =
          copyBtn.hasAttribute("hidden") || copyBtn.classList.contains("hidden") || inlineHidden;
        copyBtn.dataset.elNativeHidden = wasHidden ? "1" : "0";
        copyBtn.dataset.elNativeInlineHidden = inlineHidden ? "1" : "0";
      }
      restyleNativeButton(
        copyBtn,
        SVGS.copy,
        settings.showPoe2CopyButton ? t("result.copyPob2") : t("result.copy")
      );
      if (settings.showPoe2CopyButton) {
        copyBtn.classList.add("el-copy-enabled");
        if (copyBtn.hasAttribute("hidden")) copyBtn.removeAttribute("hidden");
        copyBtn.classList.remove("hidden");
        if (copyBtn.dataset.elNativeInlineHidden === "1" && copyBtn.style.display === "none") {
          copyBtn.style.removeProperty("display");
        }
      } else {
        copyBtn.classList.remove("el-copy-enabled");
        if (copyBtn.dataset.elNativeHidden === "1") {
          if (copyBtn.dataset.elNativeInlineHidden === "1") {
            copyBtn.style.display = "none";
          }
          copyBtn.setAttribute("hidden", "");
          copyBtn.classList.add("hidden");
        }
      }
      if (copyBtn.dataset.elCopyBound !== "1") {
        copyBtn.dataset.elCopyBound = "1";
        copyBtn.addEventListener(
          "click",
          (ev) => {
            if (!getSettings().showPoe2CopyButton) return;
            ev.preventDefault();
            ev.stopPropagation();
            ev.stopImmediatePropagation();
            const text = formatPoE2ItemForPoB2(row);
            void copyTextToClipboard(text).then((ok) => {
              showHostToast(ok ? t("result.copiedItem") : t("result.copyFailed"), ok ? "success" : "alert");
            });
          },
          true
        );
      }
    }
    restyleNativeButton(
      left.querySelector<HTMLButtonElement>("button.searchBy"),
      SVGS.searchBy,
      t("result.searchBy")
    );

    // 2) Pin button — respects settings.showPinnedItems
    const existingPin = left.querySelector<HTMLButtonElement>(".el-row-action--pin");
    if (settings.showPinnedItems) {
      let pinBtn = existingPin;
      if (!pinBtn) {
        pinBtn = document.createElement("button");
        pinBtn.type = "button";
        pinBtn.className = "el-row-action el-row-action--pin";
        pinBtn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          void handleTogglePin(row, pinBtn!);
        });
        left.appendChild(pinBtn);
      }
      const nextPinState = pinned ? "1" : "0";
      if (pinBtn.dataset.elPinState !== nextPinState) {
        pinBtn.dataset.elPinState = nextPinState;
        pinBtn.classList.toggle("el-pinned", pinned);
        pinBtn.innerHTML = pinned ? SVGS.pinOff : SVGS.pin;
      }
      const pinLabel = pinned ? t("pins.actionUnpin") : t("pins.actionPin");
      setActionTooltip(pinBtn, pinLabel);
    } else if (existingPin) {
      existingPin.remove();
    }

    // 3) Clean up any stray Wiki button & manage optional PoeDB button
    left.querySelector<HTMLButtonElement>(".el-row-action--wiki")?.remove();

    const poedbLookupName = settings.showPoedbButton ? resolvePoedbLookupName(row) : "";
    const existingPoedb = left.querySelector<HTMLButtonElement>(".el-row-action--poedb");
    if (settings.showPoedbButton && poedbLookupName) {
      if (!existingPoedb) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "el-row-action el-row-action--poedb";
        btn.innerHTML = SVGS.poedb;
        setActionTooltip(btn, t("result.poedb"));
        btn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const currentName = resolvePoedbLookupName(row);
          if (!currentName) return;
          window.open(buildPoedbUrl(currentName), "_blank", "noopener,noreferrer");
        });
        left.appendChild(btn);
      }
    } else if (existingPoedb) {
      existingPoedb.remove();
    }

    // 4) Mageblood Legacy descriptions (ON by default, self-healing cleanup when OFF)
    if (settings.showMagebloodLegacyDescriptions) {
      decorateMagebloodLegacies(row);
    } else {
      removeMagebloodLegacyHints(row);
    }

    // 5) Optional lazy Equivalent Pricing (OFF by default, self-healing cleanup when OFF)
    if (!settings.showEquivalentPricing) {
      removeEquivalentPriceBadges(row);
    } else if (this.rates) {
      const priceEl = getRowPriceContainer(row);
      if (priceEl) {
        const parsed = extractPriceFromRow(row);
        if (parsed.amount !== null && parsed.currency) {
          const parts = computeEquivalentPricing(parsed.amount, parsed.currency, this.rates);
          renderEquivalentPriceBadge(priceEl, parts);
        } else {
          priceEl.querySelector(".el-equiv-price")?.remove();
        }
      }
    }
  }
}
