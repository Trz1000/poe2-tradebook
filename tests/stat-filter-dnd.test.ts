import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseHTML } from "linkedom";
import {
  computeStatDropTarget,
  getStatFilterGroupElements,
  getStatFilterRows,
  installStatFilterDragDrop,
  isStatFilterGroup,
  scanAndDecorateStatFilters
} from "@/lib/features/stat-filter-dnd";
import type { MoveStatFilterParams } from "@/lib/trade/vue-bridge";

interface RectSpec {
  left: number;
  top: number;
  width: number;
  height: number;
}

function setRect(el: Element, spec: RectSpec): void {
  const rect = {
    x: spec.left,
    y: spec.top,
    left: spec.left,
    top: spec.top,
    right: spec.left + spec.width,
    bottom: spec.top + spec.height,
    width: spec.width,
    height: spec.height,
    toJSON() {
      return this;
    }
  };
  el.getBoundingClientRect = () => rect as DOMRect;
}

function makePointerEvent(
  EventCtor: typeof Event,
  type: string,
  target: EventTarget | null,
  init?: { button?: number; clientX?: number; clientY?: number; pointerId?: number }
): Event {
  const ev = new EventCtor(type, { bubbles: true, cancelable: true }) as Event & {
    button: number;
    clientX: number;
    clientY: number;
    pointerId: number;
  };
  ev.button = init?.button ?? 0;
  ev.clientX = init?.clientX ?? 0;
  ev.clientY = init?.clientY ?? 0;
  ev.pointerId = init?.pointerId ?? 1;
  if (target) {
    Object.defineProperty(ev, "target", { value: target, configurable: true });
  }
  return ev;
}

function withDom(
  html: string,
  fn: (ctx: {
    document: Document;
    window: EventTarget & Record<string, unknown>;
    EventCtor: typeof Event;
    flushRaf: () => void;
  }) => void
): void {
  const parsed = parseHTML(html);
  const { document } = parsed;
  const EventCtor = parsed.Event as unknown as typeof Event;
  const winTarget = new parsed.EventTarget() as unknown as EventTarget & Record<string, unknown>;
  winTarget.innerHeight = 900;
  winTarget.scrollBy = () => {};
  winTarget.getSelection = () => ({ removeAllRanges: () => {} });

  const rafQueue = new Map<number, FrameRequestCallback>();
  let nextRafId = 1;
  const raf = (cb: FrameRequestCallback) => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };
  const caf = (id: number) => {
    rafQueue.delete(id);
  };
  const flushRaf = () => {
    const pending = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of pending) cb(0);
  };

  class MockMutationObserver {
    observe() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  }

  const prev = {
    document: (globalThis as Record<string, unknown>).document,
    window: (globalThis as Record<string, unknown>).window,
    Element: (globalThis as Record<string, unknown>).Element,
    HTMLElement: (globalThis as Record<string, unknown>).HTMLElement,
    MutationObserver: (globalThis as Record<string, unknown>).MutationObserver,
    requestAnimationFrame: (globalThis as Record<string, unknown>).requestAnimationFrame,
    cancelAnimationFrame: (globalThis as Record<string, unknown>).cancelAnimationFrame
  };

  Object.assign(globalThis, {
    document,
    window: winTarget,
    Element: parsed.Element,
    HTMLElement: parsed.HTMLElement,
    MutationObserver: MockMutationObserver,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf
  });

  try {
    fn({ document, window: winTarget, EventCtor, flushRaf });
  } finally {
    for (const [key, value] of Object.entries(prev)) {
      if (value === undefined) {
        delete (globalThis as Record<string, unknown>)[key];
      } else {
        (globalThis as Record<string, unknown>)[key] = value;
      }
    }
  }
}

const STAT_GROUPS_HTML = `<!doctype html><html><body>
  <div id="trade">
    <div class="search-advanced-pane blue">
      <div class="filter-group" id="prop-group">
        <div class="filter-group-header"><div class="filter-group-title">Type Filters</div></div>
        <div class="filter-group-body">
          <div class="filter" id="prop-row"><div class="filter-title">Rarity</div></div>
        </div>
      </div>
    </div>
    <div class="search-advanced-pane brown">
      <div class="filter-group" id="group-0">
        <div class="filter-group-header">
          <div class="filter-select"><div class="multiselect">AND</div></div>
        </div>
        <div class="filter-group-body" id="body-0">
          <div class="filter" id="g0-r0"><div class="filter-title">+Life</div><input type="text" value="50" /><button class="remove-btn">x</button></div>
          <div class="filter" id="g0-r1"><div class="filter-title">+Mana</div><input type="text" value="30" /></div>
          <div class="filter filter-padded" id="g0-add"><div class="multiselect">+ Add Stat Filter</div></div>
        </div>
      </div>
      <div class="filter-group" id="group-1">
        <div class="filter-group-header">
          <div class="filter-group-select">NOT</div>
        </div>
        <div class="filter-group-body" id="body-1">
          <div class="filter" id="g1-r0"><div class="filter-title">+Fire Res</div></div>
          <div class="filter filter-padded" id="g1-add"></div>
        </div>
      </div>
      <div class="filter-group" id="group-2">
        <div class="filter-group-header"><div>Empty Group</div></div>
        <div class="filter-group-body" id="body-2">
          <div class="filter filter-padded" id="g2-add"></div>
        </div>
      </div>
    </div>
  </div>
</body></html>`;

describe("Stat Filter Drag and Drop", () => {
  it("isStatFilterGroup matches stat groups and rejects left-pane property filter groups", () => {
    withDom(STAT_GROUPS_HTML, ({ document }) => {
      assert.equal(isStatFilterGroup(document.getElementById("prop-group")!), false);
      assert.equal(isStatFilterGroup(document.getElementById("group-0")!), true);
      assert.equal(isStatFilterGroup(document.getElementById("group-1")!), true);
      // Matches via .filter-padded even without header selector
      assert.equal(isStatFilterGroup(document.getElementById("group-2")!), true);

      const groups = getStatFilterGroupElements(document);
      assert.deepEqual(
        groups.map((g) => g.id),
        ["group-0", "group-1", "group-2"]
      );
    });
  });

  it("preserves 1:1 stat group index alignment when an intermediate stat group is collapsed without a body", () => {
    const collapsedHtml = `<!doctype html><html><body>
      <div class="search-advanced-pane brown">
        <div class="filter-group" id="g0">
          <div class="filter-group-header"><div class="filter-select">AND</div></div>
          <div class="filter-group-body"><div class="filter" id="r0"></div></div>
        </div>
        <div class="filter-group collapsed" id="g1-collapsed">
          <div class="filter-group-header"><div class="filter-select">Count</div></div>
        </div>
        <div class="filter-group" id="g2">
          <div class="filter-group-header"><div class="filter-select">NOT</div></div>
          <div class="filter-group-body"><div class="filter" id="r2"></div></div>
        </div>
      </div>
    </body></html>`;
    withDom(collapsedHtml, ({ document }) => {
      const groups = getStatFilterGroupElements(document);
      assert.deepEqual(
        groups.map((g) => g.id),
        ["g0", "g1-collapsed", "g2"]
      );
    });
  });

  it("getStatFilterRows excludes .filter-padded and scanAndDecorateStatFilters is idempotent", () => {
    withDom(STAT_GROUPS_HTML, ({ document }) => {
      const g0 = document.getElementById("group-0")!;
      assert.deepEqual(
        getStatFilterRows(g0).map((r) => r.id),
        ["g0-r0", "g0-r1"]
      );
      assert.deepEqual(getStatFilterRows(document.getElementById("group-2")!), []);

      scanAndDecorateStatFilters(document);
      const r0 = document.getElementById("g0-r0")!;
      assert.equal(r0.classList.contains("el-stat-draggable"), true);
      assert.equal(r0.getAttribute("data-el-stat-draggable"), "true");
      assert.equal(r0.querySelectorAll(".el-stat-drag-handle").length, 1);
      assert.equal(r0.firstElementChild?.classList.contains("el-stat-drag-handle"), true);
      assert.ok(r0.querySelector(".el-stat-drag-handle svg"));
      // Left pane and .filter-padded must never get handles
      assert.equal(document.getElementById("prop-row")!.querySelector(".el-stat-drag-handle"), null);
      assert.equal(document.getElementById("g0-add")!.querySelector(".el-stat-drag-handle"), null);

      // Idempotent second scan
      scanAndDecorateStatFilters(document);
      assert.equal(r0.querySelectorAll(".el-stat-drag-handle").length, 1);
    });
  });

  it("preserves stat filter alignment hooks when Vue overwrites row className on toggle", () => {
    withDom(STAT_GROUPS_HTML, ({ document, window, EventCtor, flushRaf }) => {
      setRect(document.getElementById("group-0")!, { left: 100, top: 100, width: 400, height: 140 });
      setRect(document.getElementById("body-0")!, { left: 110, top: 130, width: 380, height: 100 });
      setRect(document.getElementById("g0-r0")!, { left: 110, top: 130, width: 380, height: 30 });
      setRect(document.getElementById("g0-r1")!, { left: 110, top: 162, width: 380, height: 30 });

      const calls: MoveStatFilterParams[] = [];
      const cleanup = installStatFilterDragDrop({
        moveFilter: (params) => {
          calls.push(params);
          return { ok: true, moved: true };
        }
      });
      flushRaf();

      const r0 = document.getElementById("g0-r0")!;
      assert.equal(r0.getAttribute("data-el-stat-draggable"), "true");

      // Simulate Vue 2 reactive :class patch when toggling a stat filter disabled and back on
      r0.className = "filter disabled";
      assert.equal(r0.classList.contains("el-stat-draggable"), false);
      assert.equal(r0.getAttribute("data-el-stat-draggable"), "true");
      assert.equal(r0.firstElementChild?.classList.contains("el-stat-drag-handle"), true);

      r0.className = "filter";
      assert.equal(r0.getAttribute("data-el-stat-draggable"), "true");
      assert.equal(r0.firstElementChild?.classList.contains("el-stat-drag-handle"), true);

      // Dragging the toggled row still works cleanly even without el-stat-draggable on className
      const handle = r0.querySelector(".el-stat-drag-handle")!;
      handle.dispatchEvent(makePointerEvent(EventCtor, "pointerdown", handle, { clientX: 115, clientY: 145 }));
      window.dispatchEvent(makePointerEvent(EventCtor, "pointermove", window, { clientX: 115, clientY: 190 }));
      assert.equal(r0.getAttribute("data-el-stat-dragging"), "true");
      window.dispatchEvent(makePointerEvent(EventCtor, "pointerup", window, { clientX: 115, clientY: 190 }));
      assert.equal(r0.hasAttribute("data-el-stat-dragging"), false);
      assert.deepEqual(calls, [{ fromGroup: 0, fromFilter: 0, toGroup: 0, toIndex: 2 }]);

      cleanup();
    });

    const css = readFileSync(resolve(process.cwd(), "src/lib/styles/affix-controls.css"), "utf8");
    assert.match(
      css,
      /\.filter:not\(\.el-stat-drag-ghost\):has\(>\s*\.el-stat-drag-handle\)/,
      "CSS must match stat filter padding via :has(> .el-stat-drag-handle)"
    );
    assert.match(
      css,
      /\.filter:not\(\.el-stat-drag-ghost\)\[data-el-stat-draggable="true"\]/,
      "CSS must match stat filter padding via data-el-stat-draggable attribute"
    );
    assert.match(css, /\.filter\[data-el-stat-dragging="true"\]/);
    assert.match(css, /\.filter-group\[data-el-stat-drop-target="true"\]/);
  });

  it("computeStatDropTarget computes exact insertion slots for midpoints, empty groups, adjacent groups, and outside bounds", () => {
    withDom(STAT_GROUPS_HTML, ({ document }) => {
      const groups = getStatFilterGroupElements(document);
      setRect(document.getElementById("group-0")!, { left: 100, top: 100, width: 400, height: 140 });
      setRect(document.getElementById("body-0")!, { left: 110, top: 130, width: 380, height: 100 });
      setRect(document.getElementById("g0-r0")!, { left: 110, top: 130, width: 380, height: 30 });
      setRect(document.getElementById("g0-r1")!, { left: 110, top: 162, width: 380, height: 30 });

      setRect(document.getElementById("group-1")!, { left: 100, top: 244, width: 400, height: 100 });
      setRect(document.getElementById("body-1")!, { left: 110, top: 274, width: 380, height: 60 });
      setRect(document.getElementById("g1-r0")!, { left: 110, top: 274, width: 380, height: 30 });

      setRect(document.getElementById("group-2")!, { left: 100, top: 360, width: 400, height: 80 });
      setRect(document.getElementById("body-2")!, { left: 110, top: 390, width: 380, height: 40 });
      setRect(document.getElementById("g2-add")!, { left: 110, top: 392, width: 380, height: 28 });

      // Above first row midpoint (130 + 15 = 145)
      const top0 = computeStatDropTarget(200, 140, groups);
      assert.equal(top0?.toGroup, 0);
      assert.equal(top0?.toIndex, 0);
      assert.equal(top0?.indicatorTop, 129);
      assert.equal(top0?.indicatorLeft, 110);
      assert.equal(top0?.indicatorWidth, 380);

      // Between row 0 and row 1 (below 145, above 162 + 15 = 177)
      const mid0 = computeStatDropTarget(200, 155, groups);
      assert.equal(mid0?.toGroup, 0);
      assert.equal(mid0?.toIndex, 1);
      assert.equal(mid0?.indicatorTop, 161);

      // Below last row midpoint
      const bot0 = computeStatDropTarget(200, 190, groups);
      assert.equal(bot0?.toGroup, 0);
      assert.equal(bot0?.toIndex, 2);
      assert.equal(bot0?.indicatorTop, 193);

      // Adjacent groups overlapping inside 8px vertical margin: inside group-1 wins over group-0 margin
      const inG1 = computeStatDropTarget(200, 246, groups);
      assert.equal(inG1?.toGroup, 1);
      assert.equal(inG1?.toIndex, 0);

      // Empty group drop uses .filter-padded top - 1
      const empty = computeStatDropTarget(200, 405, groups);
      assert.equal(empty?.toGroup, 2);
      assert.equal(empty?.toIndex, 0);
      assert.equal(empty?.indicatorTop, 391);

      // Outside bounds returns null
      assert.equal(computeStatDropTarget(600, 150, groups), null);
      assert.equal(computeStatDropTarget(200, 50, groups), null);
    });
  });

  it("handles full pointer drag lifecycle without moving Vue DOM nodes, respects threshold, Escape cancel, and interactive exclusions", () => {
    withDom(STAT_GROUPS_HTML, ({ document, window, EventCtor, flushRaf }) => {
      setRect(document.getElementById("group-0")!, { left: 100, top: 100, width: 400, height: 140 });
      setRect(document.getElementById("body-0")!, { left: 110, top: 130, width: 380, height: 100 });
      setRect(document.getElementById("g0-r0")!, { left: 110, top: 130, width: 380, height: 30 });
      setRect(document.getElementById("g0-r1")!, { left: 110, top: 162, width: 380, height: 30 });

      setRect(document.getElementById("group-1")!, { left: 100, top: 260, width: 400, height: 100 });
      setRect(document.getElementById("body-1")!, { left: 110, top: 290, width: 380, height: 60 });
      setRect(document.getElementById("g1-r0")!, { left: 110, top: 290, width: 380, height: 30 });

      const calls: MoveStatFilterParams[] = [];
      const cleanup = installStatFilterDragDrop({
        moveFilter: (params) => {
          calls.push(params);
          return { ok: true, moved: true };
        }
      });
      flushRaf();

      const g0Body = document.getElementById("body-0")!;
      const r0 = document.getElementById("g0-r0")!;
      const r0Handle = r0.querySelector(".el-stat-drag-handle")!;
      const r0Input = r0.querySelector("input")!;
      const r0Remove = r0.querySelector(".remove-btn")!;

      // 1) Interactive elements (<input> and .remove-btn) must NOT initiate drag
      for (const interactive of [r0Input, r0Remove]) {
        interactive.dispatchEvent(makePointerEvent(EventCtor, "pointerdown", interactive, { clientX: 200, clientY: 145 }));
        window.dispatchEvent(makePointerEvent(EventCtor, "pointermove", window, { clientX: 200, clientY: 315 }));
        assert.equal(document.querySelector(".el-stat-drag-ghost"), null);
        window.dispatchEvent(makePointerEvent(EventCtor, "pointerup", window, { clientX: 200, clientY: 315 }));
      }
      assert.equal(calls.length, 0);

      // 2) Movement < 5px does not start drag or call moveFilter
      r0Handle.dispatchEvent(makePointerEvent(EventCtor, "pointerdown", r0Handle, { clientX: 115, clientY: 145 }));
      window.dispatchEvent(makePointerEvent(EventCtor, "pointermove", window, { clientX: 117, clientY: 148 }));
      assert.equal(document.querySelector(".el-stat-drag-ghost"), null);
      window.dispatchEvent(makePointerEvent(EventCtor, "pointerup", window, { clientX: 117, clientY: 148 }));
      assert.equal(calls.length, 0);

      // 3) Movement >= 5px creates ghost + indicator without moving Vue DOM node, then pointerup invokes moveFilter
      r0Handle.dispatchEvent(makePointerEvent(EventCtor, "pointerdown", r0Handle, { clientX: 115, clientY: 145 }));
      window.dispatchEvent(makePointerEvent(EventCtor, "pointermove", window, { clientX: 200, clientY: 318 }));

      const ghost = document.querySelector<HTMLElement>(".el-stat-drag-ghost");
      const indicator = document.querySelector<HTMLElement>(".el-stat-drop-indicator");
      assert.ok(ghost, "Expected floating ghost clone");
      assert.ok(indicator, "Expected fixed drop indicator");
      assert.equal(ghost.getAttribute("aria-hidden"), "true");
      assert.equal(ghost.hasAttribute("id"), false, "Ghost must strip element id");
      assert.equal(ghost.classList.contains("el-stat-draggable"), false, "Ghost must strip draggable class");
      assert.equal(ghost.hasAttribute("data-el-stat-draggable"), false, "Ghost must strip draggable attr");
      assert.equal(ghost.querySelector("input")?.value, "50", "Ghost must copy input value");
      assert.equal(r0.classList.contains("el-stat-dragging-source"), true);
      assert.equal(r0.getAttribute("data-el-stat-dragging"), "true");
      assert.equal(document.documentElement.classList.contains("el-stat-dragging-active"), true);
      assert.equal(document.getElementById("group-1")!.classList.contains("el-stat-drop-target"), true);
      assert.equal(document.getElementById("group-1")!.getAttribute("data-el-stat-drop-target"), "true");
      assert.equal(indicator.style.display, "block");
      // Vue DOM safety: source row never leaves its original parent
      assert.strictEqual(r0.parentElement, g0Body);

      window.dispatchEvent(makePointerEvent(EventCtor, "pointerup", window, { clientX: 200, clientY: 318 }));

      assert.equal(document.querySelector(".el-stat-drag-ghost"), null);
      assert.equal(document.querySelector(".el-stat-drop-indicator"), null);
      assert.equal(r0.classList.contains("el-stat-dragging-source"), false);
      assert.equal(r0.hasAttribute("data-el-stat-dragging"), false);
      assert.equal(document.documentElement.classList.contains("el-stat-dragging-active"), false);
      assert.equal(document.getElementById("group-1")!.classList.contains("el-stat-drop-target"), false);
      assert.equal(document.getElementById("group-1")!.hasAttribute("data-el-stat-drop-target"), false);
      assert.deepEqual(calls, [{ fromGroup: 0, fromFilter: 0, toGroup: 1, toIndex: 1 }]);

      // 4) Escape cancels cleanly without calling moveFilter
      r0Handle.dispatchEvent(makePointerEvent(EventCtor, "pointerdown", r0Handle, { clientX: 115, clientY: 145 }));
      window.dispatchEvent(makePointerEvent(EventCtor, "pointermove", window, { clientX: 200, clientY: 318 }));
      assert.ok(document.querySelector(".el-stat-drag-ghost"));

      const esc = new EventCtor("keydown", { bubbles: true, cancelable: true }) as Event & { key: string };
      esc.key = "Escape";
      window.dispatchEvent(esc);
      assert.equal(document.querySelector(".el-stat-drag-ghost"), null);
      assert.equal(document.querySelector(".el-stat-drop-indicator"), null);
      window.dispatchEvent(makePointerEvent(EventCtor, "pointerup", window, { clientX: 200, clientY: 318 }));
      assert.equal(calls.length, 1, "Escape-cancelled drag must not invoke moveFilter");

      cleanup();
    });
  });
});
