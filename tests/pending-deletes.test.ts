import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "@/lib/services/storage-adapter";
import {
  PendingDeleteQueue,
  computeInitialDepleteDelayMs,
  depleteBar,
  makePendingDeleteId,
  readPendingDeletes
} from "@/lib/services/pending-deletes";
import type { PendingDeleteEntry } from "@/lib/services/types";

describe("Persistent Pending Delete Queue", () => {
  it("schedules 5s undo, cancels cleanly on Undo, and prevents cancel while committing", async () => {
    const { area } = createMemoryStorage();
    let now = 1000;
    const committed: string[] = [];
    const queue = new PendingDeleteQueue({
      store: area,
      commit: async (e) => {
        committed.push(e.itemId);
      },
      now: () => now,
      setTimeoutFn: () => 0 as unknown as ReturnType<typeof setTimeout>,
      clearTimeoutFn: () => {}
    });

    const entry = await queue.schedule({
      kind: "bookmark-trade",
      scopeId: "fld_1",
      itemId: "trd_1",
      title: "Cold Jewels"
    });
    assert.equal(entry.expiresAt, 6000);
    assert.equal(entry.status, "pending");

    const cancelled = await queue.cancel(entry.id);
    assert.equal(cancelled, true);
    assert.equal((await readPendingDeletes(area)).length, 0);

    // Cancel must fail when status === "committing"
    const pinEntry = await queue.schedule({
      kind: "pinned-item",
      scopeId: "poe2",
      itemId: "pin_9",
      title: "Astramentis"
    });
    await area.set({
      "ptb:pending-deletes": [{ ...pinEntry, status: "committing" } satisfies PendingDeleteEntry]
    });
    assert.equal(await queue.cancel(pinEntry.id), false);
    queue.dispose();
  });

  it("cancels pending deletes when parent folder is deleted", async () => {
    const { area } = createMemoryStorage();
    const queue = new PendingDeleteQueue({
      store: area,
      commit: async () => {},
      now: () => 1000,
      setTimeoutFn: () => 0 as unknown as ReturnType<typeof setTimeout>,
      clearTimeoutFn: () => {}
    });

    await queue.schedule({ kind: "bookmark-trade", scopeId: "fld_a", itemId: "t1", title: "A" });
    await queue.schedule({ kind: "bookmark-trade", scopeId: "fld_b", itemId: "t2", title: "B" });
    const removed = await queue.cancelByScopes("bookmark-trade", ["fld_a"]);
    assert.equal(removed, 1);

    const remaining = await readPendingDeletes(area);
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].id, makePendingDeleteId("bookmark-trade", "fld_b", "t2"));
    queue.dispose();
  });

  it("survives navigation/reload and commits at expiresAt even with no UI tab open", async () => {
    const { area } = createMemoryStorage();
    let now = 10_000;
    const committed: string[] = [];

    // Tab 1 schedules delete
    const q1 = new PendingDeleteQueue({
      store: area,
      commit: async (e) => {
        committed.push(`${e.kind}:${e.itemId}`);
      },
      now: () => now,
      setTimeoutFn: () => 0 as unknown as ReturnType<typeof setTimeout>,
      clearTimeoutFn: () => {}
    });
    await q1.schedule({
      kind: "bookmark-trade",
      scopeId: "fld_1",
      itemId: "trd_nav",
      title: "Ring search"
    });
    q1.dispose(); // Simulates tab navigation / teardown mid-countdown

    // New page loads at t=12_000 (3s remaining)
    now = 12_000;
    const rehydrated = await readPendingDeletes(area);
    assert.equal(rehydrated.length, 1);
    assert.equal(rehydrated[0].expiresAt - now, 3000);

    // Background wakes at t=15_500 after expiry with no tab open
    now = 15_500;
    const bgQueue = new PendingDeleteQueue({
      store: area,
      commit: async (e) => {
        committed.push(`${e.kind}:${e.itemId}`);
      },
      now: () => now,
      setTimeoutFn: () => 0 as unknown as ReturnType<typeof setTimeout>,
      clearTimeoutFn: () => {}
    });
    const count = await bgQueue.sweepDue();
    assert.equal(count, 1);
    assert.deepEqual(committed, ["bookmark-trade:trd_nav"]);
    assert.equal((await readPendingDeletes(area)).length, 0);
    bgQueue.dispose();
  });

  it("recovers cleanly if commit throws transiently (never poisons queue)", async () => {
    const { area } = createMemoryStorage();
    let now = 1000;
    let shouldFail = true;
    const committed: string[] = [];
    const queue = new PendingDeleteQueue({
      store: area,
      commit: async (e) => {
        if (shouldFail) throw new Error("transient storage failure");
        committed.push(e.itemId);
      },
      now: () => now,
      setTimeoutFn: () => 0 as unknown as ReturnType<typeof setTimeout>,
      clearTimeoutFn: () => {}
    });

    await queue.schedule({ kind: "pinned-item", scopeId: "poe2", itemId: "p1", title: "Pin 1" });
    now = 7000;
    assert.equal(await queue.sweepDue(), 0);
    const afterFail = await readPendingDeletes(area);
    assert.equal(afterFail[0].status, "pending");

    shouldFail = false;
    assert.equal(await queue.sweepDue(), 1);
    assert.deepEqual(committed, ["p1"]);
    queue.dispose();
  });

  it("computeInitialDepleteDelayMs clamps to 0..durationMs and computes mid-flight reload offset", () => {
    assert.equal(computeInitialDepleteDelayMs(1000, 5000, 500), 0);
    assert.equal(computeInitialDepleteDelayMs(1000, 5000, 2234.6), 1235);
    assert.equal(computeInitialDepleteDelayMs(1000, 5000, 9000), 5000);
    assert.equal(computeInitialDepleteDelayMs(1000, 0, 1500), 0);
    assert.equal(computeInitialDepleteDelayMs(1000, Number.NaN, 1500), 0);
  });

  it("depleteBar sets timing once on mount, ignores same-entry ticks, and resets on new startedAt", () => {
    let now = 1200;
    let reflowReads = 0;
    const style = {
      animationName: "",
      animationDuration: "",
      animationDelay: ""
    };
    const mockNode = {
      style,
      get offsetWidth() {
        reflowReads += 1;
        return 100;
      }
    } as unknown as HTMLElement;

    const action = depleteBar(mockNode, { startedAt: 1000, durationMs: 5000 }, () => now);
    assert.equal(style.animationName, "");
    assert.equal(style.animationDuration, "5000ms");
    assert.equal(style.animationDelay, "-200ms");
    assert.equal(reflowReads, 1);

    // Same startedAt/durationMs as time advances must NOT mutate animationDelay
    now = 3200;
    action.update({ startedAt: 1000, durationMs: 5000 });
    assert.equal(style.animationDelay, "-200ms");
    assert.equal(style.animationDuration, "5000ms");
    assert.equal(reflowReads, 1);

    // New startedAt resets animation and reapplies elapsed offset cleanly
    now = 4500;
    action.update({ startedAt: 4000, durationMs: 5000 });
    assert.equal(style.animationDelay, "-500ms");
    assert.equal(style.animationDuration, "5000ms");
    assert.equal(style.animationName, "");
    assert.equal(reflowReads, 2);
  });
});
