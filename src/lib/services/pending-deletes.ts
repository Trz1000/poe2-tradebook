import type { PendingDeleteEntry, PendingDeleteKind } from "./types";
import {
  STORAGE_KEYS,
  getChromeStorage,
  hasChromeStorage,
  safeSendMessage,
  type StorageLike
} from "./storage-adapter";

export const UNDO_DURATION_MS = 3000;
export const FOLDER_UNDO_DURATION_MS = 10000;

export function getDefaultUndoDurationMs(kind: PendingDeleteKind): number {
  return kind === "bookmark-folder" ? FOLDER_UNDO_DURATION_MS : UNDO_DURATION_MS;
}

export interface PendingDeleteCommitResult {
  removedFolderIds?: string[];
}

export function computeInitialDepleteDelayMs(
  startedAt: number,
  durationMs: number,
  nowMs = Date.now()
): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  return Math.max(0, Math.min(durationMs, Math.round(nowMs - startedAt)));
}

export function depleteBar(
  node: HTMLElement,
  params: { startedAt: number; durationMs: number },
  nowFn: () => number = () => Date.now()
): { update: (next: { startedAt: number; durationMs: number }) => void } {
  let prevStartedAt = -1;
  let prevDurationMs = -1;

  const apply = (next: { startedAt: number; durationMs: number }) => {
    if (next.startedAt === prevStartedAt && next.durationMs === prevDurationMs) {
      return;
    }
    prevStartedAt = next.startedAt;
    prevDurationMs = next.durationMs;
    const initialElapsed = computeInitialDepleteDelayMs(
      next.startedAt,
      next.durationMs,
      nowFn()
    );
    node.style.animationName = "none";
    void node.offsetWidth;
    node.style.animationName = "";
    node.style.animationDuration = `${next.durationMs}ms`;
    node.style.animationDelay = `-${initialElapsed}ms`;
  };

  apply(params);
  return { update: apply };
}

export function makePendingDeleteId(kind: PendingDeleteKind, scopeId: string, itemId: string): string {
  return `${kind}:${scopeId}:${itemId}`;
}

export async function readPendingDeletes(store: StorageLike): Promise<PendingDeleteEntry[]> {
  const res = await store.get(STORAGE_KEYS.pendingDeletes);
  const raw = res[STORAGE_KEYS.pendingDeletes];
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is PendingDeleteEntry =>
      Boolean(entry) &&
      typeof entry === "object" &&
      typeof entry.id === "string" &&
      typeof entry.kind === "string" &&
      typeof entry.itemId === "string" &&
      typeof entry.expiresAt === "number"
  );
}

export async function writePendingDeletes(
  store: StorageLike,
  entries: PendingDeleteEntry[]
): Promise<void> {
  await store.set({ [STORAGE_KEYS.pendingDeletes]: entries });
}

export interface ScheduleDeleteInput {
  kind: PendingDeleteKind;
  scopeId: string;
  itemId: string;
  title: string;
  durationMs?: number;
}

/**
 * Reusable pure controller for durable pending deletes. Used by both
 * the background service worker (for timer commits) and unit tests.
 */
export class PendingDeleteQueue {
  private readonly store: StorageLike;
  private readonly commitHandler: (
    entry: PendingDeleteEntry
  ) => Promise<PendingDeleteCommitResult | void>;
  private readonly onSettled?: (remaining: PendingDeleteEntry[]) => void;
  private readonly now: () => number;
  private readonly scheduleTimerFn: (delayMs: number, cb: () => void) => ReturnType<typeof setTimeout>;
  private readonly clearTimerFn: (handle: ReturnType<typeof setTimeout>) => void;
  private activeTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private serialTail: Promise<void> = Promise.resolve();

  constructor(options: {
    store: StorageLike;
    commit: (entry: PendingDeleteEntry) => Promise<PendingDeleteCommitResult | void>;
    onSettled?: (remaining: PendingDeleteEntry[]) => void;
    now?: () => number;
    setTimeoutFn?: (delayMs: number, cb: () => void) => ReturnType<typeof setTimeout>;
    clearTimeoutFn?: (handle: ReturnType<typeof setTimeout>) => void;
  }) {
    this.store = options.store;
    this.commitHandler = options.commit;
    this.onSettled = options.onSettled;
    this.now = options.now ?? (() => Date.now());
    this.scheduleTimerFn = options.setTimeoutFn ?? ((ms, cb) => setTimeout(cb, ms));
    this.clearTimerFn = options.clearTimeoutFn ?? ((h) => clearTimeout(h));
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.serialTail.then(work);
    this.serialTail = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  schedule(input: ScheduleDeleteInput): Promise<PendingDeleteEntry> {
    return this.enqueue(async () => {
      const entries = await readPendingDeletes(this.store);
      const id = makePendingDeleteId(input.kind, input.scopeId, input.itemId);
      const existing = entries.find((e) => e.id === id);
      if (existing) {
        this.armNextTimer(entries);
        return existing;
      }
      const startedAt = this.now();
      const durationMs = input.durationMs ?? getDefaultUndoDurationMs(input.kind);
      const entry: PendingDeleteEntry = {
        id,
        kind: input.kind,
        scopeId: input.scopeId,
        itemId: input.itemId,
        title: input.title,
        startedAt,
        expiresAt: startedAt + durationMs,
        durationMs,
        status: "pending"
      };
      const next = [...entries, entry];
      await writePendingDeletes(this.store, next);
      this.armNextTimer(next);
      return entry;
    });
  }

  cancel(id: string): Promise<boolean> {
    return this.enqueue(async () => {
      const entries = await readPendingDeletes(this.store);
      const target = entries.find((e) => e.id === id);
      if (!target || target.status === "committing") return false;
      const next = entries.filter((e) => e.id !== id);
      await writePendingDeletes(this.store, next);
      this.armNextTimer(next);
      return true;
    });
  }

  cancelByScopes(kind: PendingDeleteKind, scopeIds: string[]): Promise<number> {
    const set = new Set(scopeIds);
    return this.enqueue(async () => {
      const entries = await readPendingDeletes(this.store);
      const next = entries.filter(
        (e) => !(e.kind === kind && set.has(e.scopeId) && e.status === "pending")
      );
      const removed = entries.length - next.length;
      if (removed > 0) {
        await writePendingDeletes(this.store, next);
        this.armNextTimer(next);
      }
      return removed;
    });
  }

  /** Sweep any expired entries, marking `status: "committing"` before executing commit. */
  sweepDue(): Promise<number> {
    if (this.running) return Promise.resolve(0);
    return this.enqueue(async () => {
      this.running = true;
      let committed = 0;
      try {
        const nowMs = this.now();
        let entries = await readPendingDeletes(this.store);
        const due = entries.filter((e) => e.expiresAt <= nowMs || e.status === "committing");
        if (due.length === 0) {
          this.armNextTimer(entries);
          return 0;
        }
        const dueIds = new Set(due.map((d) => d.id));
        entries = entries.map((e) => (dueIds.has(e.id) ? { ...e, status: "committing" } : e));
        await writePendingDeletes(this.store, entries);

        for (const item of due) {
          try {
            const result = await this.commitHandler(item);
            committed += 1;
            const removedFolders =
              result?.removedFolderIds && result.removedFolderIds.length > 0
                ? new Set(result.removedFolderIds)
                : null;
            const latest = await readPendingDeletes(this.store);
            await writePendingDeletes(
              this.store,
              latest.filter((e) => {
                if (e.id === item.id) return false;
                if (!removedFolders || e.status !== "pending") return true;
                if (e.kind === "bookmark-trade" && removedFolders.has(e.scopeId)) return false;
                if (e.kind === "bookmark-folder" && removedFolders.has(e.itemId)) return false;
                return true;
              })
            );
          } catch (err) {
            // Reset to pending so transient error does not poison queue permanently
            console.warn("[PoE2 TradeBook] pending delete commit failed, will retry:", err);
            const latest = await readPendingDeletes(this.store);
            await writePendingDeletes(
              this.store,
              latest.map((e) => (e.id === item.id ? { ...e, status: "pending" } : e))
            );
          }
        }
        const remaining = await readPendingDeletes(this.store);
        this.armNextTimer(remaining);
        this.onSettled?.(remaining);
        return committed;
      } finally {
        this.running = false;
      }
    });
  }

  getEarliestExpiry(entries: PendingDeleteEntry[]): number | null {
    if (entries.length === 0) return null;
    return entries.reduce((min, e) => Math.min(min, e.expiresAt), Infinity);
  }

  armNextTimer(entries: PendingDeleteEntry[]): void {
    if (this.activeTimer !== null) {
      this.clearTimerFn(this.activeTimer);
      this.activeTimer = null;
    }
    const earliest = this.getEarliestExpiry(entries);
    if (earliest === null) return;
    const delay = Math.max(0, earliest - this.now());
    this.activeTimer = this.scheduleTimerFn(delay, () => {
      this.activeTimer = null;
      void this.sweepDue();
    });
  }

  dispose(): void {
    if (this.activeTimer !== null) {
      this.clearTimerFn(this.activeTimer);
      this.activeTimer = null;
    }
  }
}

// ---------- UI-side reactive client (rehydrates across navigation/reload) ----------

type PendingListener = (entries: PendingDeleteEntry[]) => void;

let uiEntries: PendingDeleteEntry[] = [];
let uiListening = false;
const uiListeners = new Set<PendingListener>();

function emitUi() {
  const copy = uiEntries.map((e) => ({ ...e }));
  for (const fn of uiListeners) fn(copy);
}

function ensureUiListener() {
  if (uiListening || !hasChromeStorage() || !chrome.storage.onChanged) return;
  uiListening = true;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[STORAGE_KEYS.pendingDeletes]) return;
    const next = changes[STORAGE_KEYS.pendingDeletes].newValue;
    uiEntries = Array.isArray(next) ? (next as PendingDeleteEntry[]) : [];
    emitUi();
  });
}

export async function loadPendingDeletes(): Promise<PendingDeleteEntry[]> {
  ensureUiListener();
  if (!hasChromeStorage()) return uiEntries;
  uiEntries = await readPendingDeletes(getChromeStorage("local"));
  emitUi();
  // Wake background worker in case anything expired while no tab was open
  if (uiEntries.length > 0) {
    void safeSendMessage({ type: "pending-deletes:schedule" });
  }
  return uiEntries;
}

export function subscribePendingDeletes(listener: PendingListener): () => void {
  ensureUiListener();
  uiListeners.add(listener);
  listener(uiEntries.map((e) => ({ ...e })));
  return () => uiListeners.delete(listener);
}

export async function schedulePendingDelete(input: ScheduleDeleteInput): Promise<PendingDeleteEntry> {
  const id = makePendingDeleteId(input.kind, input.scopeId, input.itemId);
  const existing = uiEntries.find((e) => e.id === id);
  if (existing) return existing;

  const startedAt = Date.now();
  const durationMs = input.durationMs ?? getDefaultUndoDurationMs(input.kind);
  const entry: PendingDeleteEntry = {
    id,
    kind: input.kind,
    scopeId: input.scopeId,
    itemId: input.itemId,
    title: input.title,
    startedAt,
    expiresAt: startedAt + durationMs,
    durationMs,
    status: "pending"
  };

  if (!hasChromeStorage()) {
    uiEntries = [...uiEntries, entry];
    emitUi();
    return entry;
  }

  const store = getChromeStorage("local");
  const current = await readPendingDeletes(store);
  if (!current.some((e) => e.id === id)) {
    const next = [...current, entry];
    await writePendingDeletes(store, next);
    uiEntries = next;
    emitUi();
  }
  await safeSendMessage({ type: "pending-deletes:schedule" });
  return entry;
}

export async function cancelPendingDelete(id: string): Promise<boolean> {
  const target = uiEntries.find((e) => e.id === id);
  if (target?.status === "committing") return false;

  if (!hasChromeStorage()) {
    const prev = uiEntries.length;
    uiEntries = uiEntries.filter((e) => e.id !== id);
    emitUi();
    return uiEntries.length !== prev;
  }

  const res = await safeSendMessage<{ ok?: boolean; cancelled?: boolean }>({
    type: "pending-deletes:cancel",
    id
  });
  if (res?.ok) {
    return Boolean(res.cancelled);
  }

  const store = getChromeStorage("local");
  const current = await readPendingDeletes(store);
  const found = current.find((e) => e.id === id);
  if (!found || found.status === "committing") return false;
  const next = current.filter((e) => e.id !== id);
  await writePendingDeletes(store, next);
  uiEntries = next;
  emitUi();
  return true;
}

export async function cancelPendingDeletesForFolders(folderIds: string[]): Promise<void> {
  if (!hasChromeStorage() || folderIds.length === 0) return;
  await safeSendMessage({
    type: "pending-deletes:cancel-scopes",
    kind: "bookmark-trade",
    scopeIds: folderIds
  });
}
