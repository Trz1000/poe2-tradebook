import { DEFAULT_SETTINGS, type AppSettings, type TradeQuickAction } from "./types";
import {
  STORAGE_KEYS,
  clonePlain,
  getChromeStorage,
  hasChromeStorage,
  safeSendMessage
} from "./storage-adapter";

const VALID_ACTIONS: TradeQuickAction[] = ["complete", "replace", "rename", "copyUrl", "delete"];

export function sanitizeSettings(raw: unknown): AppSettings {
  const src = raw && typeof raw === "object" ? (raw as Partial<AppSettings>) : {};
  const width =
    typeof src.sidebarWidth === "number" && Number.isFinite(src.sidebarWidth)
      ? Math.max(320, Math.min(580, Math.round(src.sidebarWidth)))
      : DEFAULT_SETTINGS.sidebarWidth;
  const pillY =
    typeof src.restorePillY === "number" && Number.isFinite(src.restorePillY)
      ? Math.max(40, Math.round(src.restorePillY))
      : DEFAULT_SETTINGS.restorePillY;
  const actions = Array.isArray(src.visibleTradeActions)
    ? src.visibleTradeActions.filter((a): a is TradeQuickAction => VALID_ACTIONS.includes(a))
    : [...DEFAULT_SETTINGS.visibleTradeActions];

  return {
    sidebarSide: src.sidebarSide === "right" ? "right" : "left",
    sidebarWidth: width,
    sidebarMinimized: Boolean(src.sidebarMinimized ?? DEFAULT_SETTINGS.sidebarMinimized),
    restorePillY: pillY,
    textSize:
      src.textSize === "small" ||
      src.textSize === "medium" ||
      src.textSize === "large" ||
      src.textSize === "extraLarge"
        ? src.textSize
        : DEFAULT_SETTINGS.textSize,
    visibleTradeActions: actions,
    showBookmarkItemIcons:
      typeof src.showBookmarkItemIcons === "boolean"
        ? src.showBookmarkItemIcons
        : DEFAULT_SETTINGS.showBookmarkItemIcons,
    showPinnedItems:
      typeof src.showPinnedItems === "boolean"
        ? src.showPinnedItems
        : DEFAULT_SETTINGS.showPinnedItems,
    autoFuzzySearch:
      typeof src.autoFuzzySearch === "boolean"
        ? src.autoFuzzySearch
        : DEFAULT_SETTINGS.autoFuzzySearch,
    showResultActions:
      typeof src.showResultActions === "boolean"
        ? src.showResultActions
        : DEFAULT_SETTINGS.showResultActions,
    showPoe2CopyButton:
      typeof src.showPoe2CopyButton === "boolean"
        ? src.showPoe2CopyButton
        : DEFAULT_SETTINGS.showPoe2CopyButton,
    showMagebloodLegacyDescriptions:
      typeof src.showMagebloodLegacyDescriptions === "boolean"
        ? src.showMagebloodLegacyDescriptions
        : DEFAULT_SETTINGS.showMagebloodLegacyDescriptions,
    showEquivalentPricing:
      typeof src.showEquivalentPricing === "boolean"
        ? src.showEquivalentPricing
        : DEFAULT_SETTINGS.showEquivalentPricing,
    showPoedbButton:
      typeof src.showPoedbButton === "boolean"
        ? src.showPoedbButton
        : DEFAULT_SETTINGS.showPoedbButton,
    lastSeenVersion:
      typeof src.lastSeenVersion === "string"
        ? src.lastSeenVersion
        : DEFAULT_SETTINGS.lastSeenVersion
  };
}

export function settingsEqual(a: AppSettings, b: AppSettings): boolean {
  if (a === b) return true;
  if (a.visibleTradeActions.length !== b.visibleTradeActions.length) return false;
  for (let i = 0; i < a.visibleTradeActions.length; i += 1) {
    if (a.visibleTradeActions[i] !== b.visibleTradeActions[i]) return false;
  }
  return (
    a.sidebarSide === b.sidebarSide &&
    a.sidebarWidth === b.sidebarWidth &&
    a.sidebarMinimized === b.sidebarMinimized &&
    a.restorePillY === b.restorePillY &&
    a.textSize === b.textSize &&
    a.showBookmarkItemIcons === b.showBookmarkItemIcons &&
    a.showPinnedItems === b.showPinnedItems &&
    a.autoFuzzySearch === b.autoFuzzySearch &&
    a.showResultActions === b.showResultActions &&
    a.showPoe2CopyButton === b.showPoe2CopyButton &&
    a.showMagebloodLegacyDescriptions === b.showMagebloodLegacyDescriptions &&
    a.showEquivalentPricing === b.showEquivalentPricing &&
    a.showPoedbButton === b.showPoedbButton &&
    a.lastSeenVersion === b.lastSeenVersion
  );
}

type Listener = (settings: AppSettings) => void;

let current: AppSettings = sanitizeSettings(DEFAULT_SETTINGS);
let loaded = false;
let listening = false;
const listeners = new Set<Listener>();

function snapshotSettings(s: AppSettings): AppSettings {
  return { ...s, visibleTradeActions: [...s.visibleTradeActions] };
}

function emit() {
  const snap = snapshotSettings(current);
  for (const fn of listeners) fn(snap);
}

function syncDomDataset(s: AppSettings) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.elAutoFuzzy = s.autoFuzzySearch ? "1" : "0";
  document.documentElement.classList.toggle("el-always-show-actions", s.showResultActions);
}

function ensureStorageListener() {
  if (listening || !hasChromeStorage() || !chrome.storage.onChanged) return;
  listening = true;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[STORAGE_KEYS.settings]) return;
    const prev = current;
    const next = sanitizeSettings(changes[STORAGE_KEYS.settings].newValue);
    current = next;
    syncDomDataset(next);
    if (!settingsEqual(prev, next)) {
      emit();
    }
  });
}

export async function loadSettings(): Promise<AppSettings> {
  ensureStorageListener();
  syncDomDataset(current);
  if (!hasChromeStorage()) {
    loaded = true;
    return current;
  }
  const res = await getChromeStorage("local").get(STORAGE_KEYS.settings);
  const prev = current;
  const next = sanitizeSettings(res[STORAGE_KEYS.settings]);
  current = next;
  loaded = true;
  syncDomDataset(next);
  if (!settingsEqual(prev, next)) {
    emit();
  }
  return current;
}

export function getSettings(): AppSettings {
  return current;
}

/** Single writer: merges patch via background service worker to prevent cross-tab races. */
export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const cleanPatch = clonePlain(patch);
  const prev = current;
  const optimistic = sanitizeSettings({ ...prev, ...cleanPatch });
  current = optimistic;
  syncDomDataset(optimistic);
  if (!settingsEqual(prev, optimistic)) {
    emit();
  }

  if (!hasChromeStorage()) return optimistic;

  const response = await safeSendMessage<{ ok?: boolean; settings?: AppSettings }>({
    type: "settings:update",
    patch: cleanPatch
  });
  if (response?.ok && response.settings) {
    const beforeResp = current;
    const next = sanitizeSettings(response.settings);
    current = next;
    syncDomDataset(next);
    if (!settingsEqual(beforeResp, next)) {
      emit();
    }
    return current;
  }

  // Fallback direct write (e.g., popup or tests without background listener)
  const store = getChromeStorage("local");
  const existing = await store.get(STORAGE_KEYS.settings);
  const merged = sanitizeSettings({
    ...(existing[STORAGE_KEYS.settings] && typeof existing[STORAGE_KEYS.settings] === "object"
      ? (existing[STORAGE_KEYS.settings] as Partial<AppSettings>)
      : {}),
    ...cleanPatch
  });
  await store.set({ [STORAGE_KEYS.settings]: merged });
  const beforeMerged = current;
  current = merged;
  syncDomDataset(merged);
  if (!settingsEqual(beforeMerged, merged)) {
    emit();
  }
  return merged;
}

export function resetSettings(): Promise<AppSettings> {
  return updateSettings({
    ...DEFAULT_SETTINGS,
    visibleTradeActions: [...DEFAULT_SETTINGS.visibleTradeActions],
    lastSeenVersion: current.lastSeenVersion
  });
}

export function subscribeSettings(listener: Listener): () => void {
  ensureStorageListener();
  syncDomDataset(current);
  listeners.add(listener);
  listener(snapshotSettings(current));
  if (!loaded && hasChromeStorage()) {
    void loadSettings();
  }
  return () => listeners.delete(listener);
}
