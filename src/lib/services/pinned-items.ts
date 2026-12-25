import type { PinnedItem } from "./types";
import { STORAGE_KEYS, getChromeStorage, hasChromeStorage, type StorageLike } from "./storage-adapter";
import { repairPinnedSearchSlug } from "../features/pinned-item-query";
import { sanitizeIconUrl } from "./item-icon-matcher";

const HIGHLIGHT_STORAGE_KEY = "ptb:pending-pin-highlight";
const HIGHLIGHT_TTL_MS = 15_000;

export function sanitizePinnedItem(pin: PinnedItem): PinnedItem {
  const iconUrl = sanitizeIconUrl(pin.iconUrl);
  const priceIconUrl = sanitizeIconUrl(pin.priceIconUrl);
  if (iconUrl === pin.iconUrl && priceIconUrl === pin.priceIconUrl) return pin;
  return { ...pin, iconUrl, priceIconUrl };
}

async function repairPinsList(
  items: PinnedItem[]
): Promise<{ items: PinnedItem[]; changed: boolean }> {
  let changed = false;
  const next = await Promise.all(
    items.map(async (pin) => {
      if (!pin.searchSlug || !pin.searchSlug.startsWith("H4sI")) return pin;
      const repaired = await repairPinnedSearchSlug(pin.searchSlug);
      if (repaired !== pin.searchSlug) {
        changed = true;
        return { ...pin, searchSlug: repaired };
      }
      return pin;
    })
  );
  return { items: next, changed };
}

export async function readPinnedItems(store: StorageLike): Promise<PinnedItem[]> {
  const res = await store.get(STORAGE_KEYS.pinnedItemsPoe2);
  const raw = res[STORAGE_KEYS.pinnedItemsPoe2];
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (p): p is PinnedItem =>
        Boolean(p) && typeof p === "object" && typeof p.id === "string" && typeof p.listingId === "string"
    )
    .map(sanitizePinnedItem);
}

export async function writePinnedItems(store: StorageLike, items: PinnedItem[]): Promise<void> {
  await store.set({ [STORAGE_KEYS.pinnedItemsPoe2]: items });
}

export async function removePinnedItemFromStorage(store: StorageLike, pinId: string): Promise<void> {
  const items = await readPinnedItems(store);
  const next = items.filter((p) => p.id !== pinId);
  if (next.length !== items.length) {
    await writePinnedItems(store, next);
  }
}

// ---------- UI reactive store ----------

type Listener = (items: PinnedItem[]) => void;

let current: PinnedItem[] = [];
let listening = false;
let serialTail: Promise<void> = Promise.resolve();
const listeners = new Set<Listener>();

function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const run = serialTail.then(work);
  serialTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function emit() {
  const snap = current.map((p) => ({ ...p }));
  for (const fn of listeners) fn(snap);
}

function ensureListener() {
  if (listening || !hasChromeStorage() || !chrome.storage.onChanged) return;
  listening = true;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[STORAGE_KEYS.pinnedItemsPoe2]) return;
    const raw = changes[STORAGE_KEYS.pinnedItemsPoe2].newValue;
    current = Array.isArray(raw)
      ? raw
          .filter(
            (p): p is PinnedItem =>
              Boolean(p) && typeof p === "object" && typeof p.id === "string" && typeof p.listingId === "string"
          )
          .map(sanitizePinnedItem)
      : [];
    emit();
  });
}

export function loadPinnedItems(): Promise<PinnedItem[]> {
  ensureListener();
  if (!hasChromeStorage()) return Promise.resolve(current);
  return enqueue(async () => {
    const store = getChromeStorage("local");
    const loaded = await readPinnedItems(store);
    const { items: repaired, changed } = await repairPinsList(loaded);
    if (changed) {
      await writePinnedItems(store, repaired);
    }
    current = repaired;
    emit();
    return current;
  });
}

export function getPinnedItems(): PinnedItem[] {
  return current;
}

export function subscribePinnedItems(listener: Listener): () => void {
  ensureListener();
  listeners.add(listener);
  listener(current.map((p) => ({ ...p })));
  return () => listeners.delete(listener);
}

export function isListingPinned(listingId: string): boolean {
  return current.some((p) => p.listingId === listingId);
}

export function addPinnedItem(item: PinnedItem): Promise<{ added: boolean; item: PinnedItem }> {
  return enqueue(async () => {
    const store = hasChromeStorage() ? getChromeStorage("local") : null;
    const list = store ? await readPinnedItems(store) : [...current];
    const existing = list.find((p) => p.listingId === item.listingId);
    if (existing) {
      return { added: false, item: existing };
    }
    const cleanItem = sanitizePinnedItem(item);
    const next = [cleanItem, ...list];
    if (store) await writePinnedItems(store, next);
    current = next;
    emit();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("ptb:pin-added", { detail: { id: cleanItem.id } }));
    }
    return { added: true, item: cleanItem };
  });
}

export function removePinnedItem(pinId: string): Promise<void> {
  return enqueue(async () => {
    const store = hasChromeStorage() ? getChromeStorage("local") : null;
    const list = store ? await readPinnedItems(store) : [...current];
    const next = list.filter((p) => p.id !== pinId);
    if (store) await writePinnedItems(store, next);
    current = next;
    emit();
  });
}

export function removePinnedByListingId(listingId: string): Promise<void> {
  return enqueue(async () => {
    const store = hasChromeStorage() ? getChromeStorage("local") : null;
    const list = store ? await readPinnedItems(store) : [...current];
    const next = list.filter((p) => p.listingId !== listingId);
    if (store) await writePinnedItems(store, next);
    current = next;
    emit();
  });
}

export function bulkImportPinnedItems(items: PinnedItem[]): Promise<number> {
  return enqueue(async () => {
    const store = hasChromeStorage() ? getChromeStorage("local") : null;
    const list = store ? await readPinnedItems(store) : [...current];
    const existingListings = new Set(list.map((p) => p.listingId));
    const additions = items
      .filter((p) => p.listingId && !existingListings.has(p.listingId))
      .map(sanitizePinnedItem);
    if (additions.length === 0) return 0;
    const { items: repairedAdditions } = await repairPinsList(additions);
    const next = [...repairedAdditions, ...list];
    if (store) await writePinnedItems(store, next);
    current = next;
    emit();
    return repairedAdditions.length;
  });
}

// ---------- sessionStorage jump-back highlight coordinator ----------

export interface PendingPinHighlight {
  listingId: string;
  expiresAt: number;
}

export function setPendingPinHighlight(listingId: string, now = Date.now()): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    const payload: PendingPinHighlight = { listingId, expiresAt: now + HIGHLIGHT_TTL_MS };
    sessionStorage.setItem(HIGHLIGHT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function consumePendingPinHighlight(now = Date.now()): string | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(HIGHLIGHT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingPinHighlight>;
    if (!parsed.listingId || typeof parsed.expiresAt !== "number" || parsed.expiresAt < now) {
      sessionStorage.removeItem(HIGHLIGHT_STORAGE_KEY);
      return null;
    }
    return parsed.listingId;
  } catch {
    return null;
  }
}

export function clearPendingPinHighlight(): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.removeItem(HIGHLIGHT_STORAGE_KEY);
  } catch {
    // ignore
  }
}
