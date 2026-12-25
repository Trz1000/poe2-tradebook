import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { extractAffixMeta, installAffixControls } from "@/lib/features/affix-controls";
import type { StatGroup } from "@/lib/services/types";

interface MockStore {
  state: {
    persistent: {
      stats: StatGroup[];
    };
  };
  _mutations?: Record<string, unknown>;
  commit?: (type: string, payload?: unknown) => void;
}

function makeMouseEvent(
  EventCtor: typeof Event,
  type: string,
  init?: {
    button?: number;
    altKey?: boolean;
    shiftKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
    clientX?: number;
    clientY?: number;
  }
): Event {
  const ev = new EventCtor(type, { bubbles: true, cancelable: true }) as Event & {
    button: number;
    altKey: boolean;
    shiftKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
    clientX: number;
    clientY: number;
  };
  ev.button = init?.button ?? 0;
  ev.altKey = Boolean(init?.altKey);
  ev.shiftKey = Boolean(init?.shiftKey);
  ev.ctrlKey = Boolean(init?.ctrlKey);
  ev.metaKey = Boolean(init?.metaKey);
  ev.clientX = init?.clientX ?? 300;
  ev.clientY = init?.clientY ?? 200;
  return ev;
}

function makeKeyEvent(EventCtor: typeof Event, key: string): Event {
  const ev = new EventCtor("keydown", { bubbles: true, cancelable: true }) as Event & {
    key: string;
  };
  ev.key = key;
  return ev;
}

function withDom(
  html: string,
  fn: (ctx: {
    document: Document;
    window: EventTarget & Record<string, unknown>;
    EventCtor: typeof Event;
    CustomEventCtor: typeof CustomEvent;
    mountStore: (stats: StatGroup[]) => MockStore;
    setSelection: (sel: {
      isCollapsed: boolean;
      text: string;
      anchorNode: Node | null;
    } | null) => void;
  }) => void
): void {
  const parsed = parseHTML(html);
  const { document } = parsed;
  const EventCtor = parsed.Event as unknown as typeof Event;
  const CustomEventCtor = parsed.CustomEvent as unknown as typeof CustomEvent;
  const winTarget = new parsed.EventTarget() as unknown as EventTarget & Record<string, unknown>;
  winTarget.innerWidth = 1280;
  winTarget.innerHeight = 800;

  let selection: { isCollapsed: boolean; text: string; anchorNode: Node | null } | null = null;
  winTarget.getSelection = () =>
    selection
      ? {
          isCollapsed: selection.isCollapsed,
          anchorNode: selection.anchorNode,
          toString: () => selection!.text
        }
      : { isCollapsed: true, anchorNode: null, toString: () => "" };

  const mountStore = (stats: StatGroup[]): MockStore => {
    const store: MockStore = {
      state: { persistent: { stats } }
    };
    const tradeRoot = document.querySelector("#trade") as Element & {
      __vue_app__?: unknown;
    };
    assert.ok(tradeRoot, "Test HTML must include #trade root");
    tradeRoot.__vue_app__ = {
      config: { globalProperties: { $store: store } }
    };
    return store;
  };

  const prev = {
    document: (globalThis as Record<string, unknown>).document,
    window: (globalThis as Record<string, unknown>).window,
    Element: (globalThis as Record<string, unknown>).Element,
    HTMLElement: (globalThis as Record<string, unknown>).HTMLElement,
    CustomEvent: (globalThis as Record<string, unknown>).CustomEvent
  };

  Object.assign(globalThis, {
    document,
    window: winTarget,
    Element: parsed.Element,
    HTMLElement: parsed.HTMLElement,
    CustomEvent: CustomEventCtor
  });

  try {
    fn({
      document,
      window: winTarget,
      EventCtor,
      CustomEventCtor,
      mountStore,
      setSelection: (s) => {
        selection = s;
      }
    });
  } finally {
    Object.assign(globalThis, prev);
  }
}

const FIXTURE_HTML = `
  <!doctype html>
  <html>
    <body>
      <div id="trade">
        <div class="item-popup">
          <div class="item-mod" id="mod-direct" data-field="stat.explicit.stat_100">+50 to Maximum Life</div>
          <div class="item-mod" id="mod-nested">
            <span data-field="stat.explicit.stat_200|133" class="s lc"><span>Adds 10 to 20 Fire Damage</span></span>
            <span class="lc l pr">P2</span>
            <span class="lc r">of the Furnace</span>
          </div>
          <div class="item-mod" id="mod-pseudo" data-field="stat.pseudo.stat_1">+40% total Resistance</div>
          <div class="item-mod" id="mod-statgroup" data-field="statgroup.1">Grouped mod</div>
          <div class="item-mod" id="mod-skill" data-field="stat.skill.stat_2">Grants Skill</div>
          <div class="item-mod" id="mod-empty" data-field="stat.explicit.stat_3"><span class="lc r">Tier only</span></div>
          <div class="item-mod" id="mod-nofield">Plain text mod</div>
          <div id="non-mod">Outside mod</div>
          <div id="poe2-tradebook-sidebar-root">
            <div class="item-mod" id="mod-in-sidebar" data-field="stat.explicit.stat_400">Sidebar mod</div>
          </div>
        </div>
      </div>
    </body>
  </html>
`;

describe("Affix right-click mini pill & shortcuts", () => {
  it("right-click on direct and nested eligible mods opens floating pill without injecting into .item-mod", () => {
    withDom(FIXTURE_HTML, ({ document, window, EventCtor, mountStore }) => {
      mountStore([{ type: "and", filters: [] }]);
      const portalEvents: Array<string | undefined> = [];
      window.addEventListener("ptb:portal-menu-open", (ev) => {
        portalEvents.push((ev as CustomEvent<{ id?: string }>).detail?.id);
      });

      const teardown = installAffixControls();
      try {
        const direct = document.querySelector<HTMLElement>("#mod-direct")!;
        const nested = document.querySelector<HTMLElement>("#mod-nested")!;
        const nestedInner = nested.querySelector("span[data-field]")!;
        const nestedChildCount = nested.children.length;

        const ev1 = makeMouseEvent(EventCtor, "contextmenu", { clientX: 400, clientY: 220 });
        direct.dispatchEvent(ev1);
        assert.equal(ev1.defaultPrevented, true);
        assert.equal(direct.classList.contains("el-affix-target"), true);
        assert.equal(direct.children.length, 0);
        assert.equal(document.querySelectorAll(".el-affix-pill").length, 1);

        const pill = document.querySelector<HTMLElement>(".el-affix-pill")!;
        assert.equal(pill.parentElement, document.body);
        assert.equal(pill.getAttribute("role"), "menu");
        assert.equal(pill.getAttribute("aria-label"), "Affix filter actions");
        assert.ok(pill.querySelector(".el-affix-pill-btn--add"));
        assert.ok(pill.querySelector(".el-affix-pill-sep"));
        assert.ok(pill.querySelector(".el-affix-pill-btn--exclude"));
        assert.deepEqual(portalEvents, ["el-affix-pill"]);

        // Right-clicking another eligible mod moves target class and keeps singleton pill
        const ev2 = makeMouseEvent(EventCtor, "contextmenu", { clientX: 10, clientY: 10 });
        nestedInner.dispatchEvent(ev2);
        assert.equal(ev2.defaultPrevented, true);
        assert.equal(direct.classList.contains("el-affix-target"), false);
        assert.equal(nested.classList.contains("el-affix-target"), true);
        assert.equal(nested.children.length, nestedChildCount);
        assert.equal(document.querySelectorAll(".el-affix-pill").length, 1);

        // Verify viewport clamping and flip-below when near top-left edge
        const clampedPill = document.querySelector<HTMLElement>(".el-affix-pill")!;
        assert.equal(clampedPill.style.left, "8px");
        assert.equal(clampedPill.style.top, "22px");
      } finally {
        teardown();
      }
    });
  });

  it("extractAffixMeta validates eligibility and strips badges cleanly", () => {
    withDom(FIXTURE_HTML, ({ document }) => {
      const nested = document.querySelector<HTMLElement>("#mod-nested")!;
      assert.deepEqual(extractAffixMeta(nested), {
        statId: "explicit.stat_200|133",
        text: "Adds 10 to 20 Fire Damage",
        kind: "explicit"
      });
      assert.equal(extractAffixMeta(document.querySelector<HTMLElement>("#mod-pseudo")!), null);
      assert.equal(extractAffixMeta(document.querySelector<HTMLElement>("#mod-statgroup")!), null);
      assert.equal(extractAffixMeta(document.querySelector<HTMLElement>("#mod-skill")!), null);
      assert.equal(extractAffixMeta(document.querySelector<HTMLElement>("#mod-empty")!), null);
      assert.equal(extractAffixMeta(document.querySelector<HTMLElement>("#mod-nofield")!), null);
    });
  });

  it("does not preventDefault or open pill on ineligible mods, non-mods, sidebar mods, Shift+Right-click, or active selection", () => {
    withDom(FIXTURE_HTML, ({ document, EventCtor, mountStore, setSelection }) => {
      mountStore([{ type: "and", filters: [] }]);
      const teardown = installAffixControls();
      try {
        const ineligibleSelectors = [
          "#mod-pseudo",
          "#mod-statgroup",
          "#mod-skill",
          "#mod-empty",
          "#mod-nofield",
          "#non-mod",
          "#mod-in-sidebar"
        ];
        for (const sel of ineligibleSelectors) {
          const ev = makeMouseEvent(EventCtor, "contextmenu");
          document.querySelector(sel)!.dispatchEvent(ev);
          assert.equal(ev.defaultPrevented, false, `Expected native menu for ${sel}`);
          assert.equal(document.querySelectorAll(".el-affix-pill").length, 0);
        }

        const direct = document.querySelector<HTMLElement>("#mod-direct")!;

        // Shift+Right-click escape hatch
        const evShift = makeMouseEvent(EventCtor, "contextmenu", { shiftKey: true });
        direct.dispatchEvent(evShift);
        assert.equal(evShift.defaultPrevented, false);
        assert.equal(document.querySelectorAll(".el-affix-pill").length, 0);

        // Active text selection inside the mod escape hatch
        setSelection({ isCollapsed: false, text: "Maximum Life", anchorNode: direct.firstChild });
        const evSel = makeMouseEvent(EventCtor, "contextmenu");
        direct.dispatchEvent(evSel);
        assert.equal(evSel.defaultPrevented, false);
        assert.equal(document.querySelectorAll(".el-affix-pill").length, 0);

        // Collapsed selection does NOT block pill
        setSelection({ isCollapsed: true, text: "", anchorNode: direct.firstChild });
        const evOk = makeMouseEvent(EventCtor, "contextmenu");
        direct.dispatchEvent(evOk);
        assert.equal(evOk.defaultPrevented, true);
        assert.equal(document.querySelectorAll(".el-affix-pill").length, 1);
      } finally {
        teardown();
      }
    });
  });

  it("marks .is-in-search on matching buttons and clicking + Add / - Exclude updates Vue store, flashes mod, and emits result", () => {
    withDom(FIXTURE_HTML, ({ document, window, EventCtor, mountStore }) => {
      const store = mountStore([
        { type: "and", disabled: false, filters: [{ id: "explicit.stat_100", disabled: false }] },
        { type: "not", disabled: false, filters: [{ id: "explicit.stat_200|133", disabled: false }] }
      ]);
      const results: Array<{ action: string; status: string; moved?: boolean }> = [];
      window.addEventListener("ptb:affix-action-result", (ev) => {
        results.push((ev as CustomEvent<{ action: string; status: string; moved?: boolean }>).detail);
      });

      const teardown = installAffixControls();
      try {
        const direct = document.querySelector<HTMLElement>("#mod-direct")!;
        const nested = document.querySelector<HTMLElement>("#mod-nested")!;

        // Already in AND -> Add button gets .is-in-search, Exclude button shows move tooltip
        direct.dispatchEvent(makeMouseEvent(EventCtor, "contextmenu"));
        const addBtn1 = document.querySelector<HTMLButtonElement>(".el-affix-pill-btn--add")!;
        const exBtn1 = document.querySelector<HTMLButtonElement>(".el-affix-pill-btn--exclude")!;
        assert.equal(addBtn1.classList.contains("is-in-search"), true);
        assert.equal(exBtn1.classList.contains("is-in-search"), false);
        assert.equal(addBtn1.title, "Already in AND group (Alt+Click)");
        assert.equal(exBtn1.title, "Move affix from AND to NOT group (Alt+Shift+Click)");

        // Clicking Add on duplicate closes pill, emits duplicate, and flashes err
        addBtn1.dispatchEvent(makeMouseEvent(EventCtor, "click"));
        assert.equal(document.querySelectorAll(".el-affix-pill").length, 0);
        assert.equal(direct.classList.contains("el-affix-target"), false);
        assert.equal(direct.classList.contains("el-affix-mod--flash-err"), true);
        assert.deepEqual(results.at(-1), { action: "add", status: "duplicate" });

        // Excluding a mod already in AND via pill click moves it to NOT
        direct.dispatchEvent(makeMouseEvent(EventCtor, "contextmenu"));
        document.querySelector<HTMLButtonElement>(".el-affix-pill-btn--exclude")!.dispatchEvent(
          makeMouseEvent(EventCtor, "click")
        );
        assert.deepEqual(store.state.persistent.stats[0].filters, []);
        assert.deepEqual(store.state.persistent.stats[1].filters.map((f) => f.id), [
          "explicit.stat_200|133",
          "explicit.stat_100"
        ]);
        assert.equal(direct.classList.contains("el-affix-mod--flash-ok"), true);
        assert.deepEqual(results.at(-1), { action: "exclude", status: "complete", moved: true });

        // Already in NOT -> Exclude button gets .is-in-search, Add button shows move tooltip
        nested.dispatchEvent(makeMouseEvent(EventCtor, "contextmenu"));
        const addBtn2 = document.querySelector<HTMLButtonElement>(".el-affix-pill-btn--add")!;
        const exBtn2 = document.querySelector<HTMLButtonElement>(".el-affix-pill-btn--exclude")!;
        assert.equal(addBtn2.classList.contains("is-in-search"), false);
        assert.equal(exBtn2.classList.contains("is-in-search"), true);
        assert.equal(exBtn2.title, "Already in NOT group (Alt+Shift+Click)");
        assert.equal(addBtn2.title, "Move affix from NOT to AND group (Alt+Click)");

        // Adding a mod already in NOT moves it from NOT to AND, flashes ok, and emits moved: true
        addBtn2.dispatchEvent(makeMouseEvent(EventCtor, "click"));
        assert.equal(nested.classList.contains("el-affix-mod--flash-ok"), true);
        assert.deepEqual(store.state.persistent.stats[0].filters, [
          { id: "explicit.stat_200|133", disabled: false }
        ]);
        assert.deepEqual(store.state.persistent.stats[1].filters, [
          { id: "explicit.stat_100", disabled: false }
        ]);
        assert.deepEqual(results.at(-1), { action: "add", status: "complete", moved: true });

        // Add a fresh stat by updating store groups first (no moved field)
        store.state.persistent.stats = [{ type: "and", disabled: false, filters: [] }];
        direct.dispatchEvent(makeMouseEvent(EventCtor, "contextmenu"));
        document.querySelector<HTMLButtonElement>(".el-affix-pill-btn--add")!.dispatchEvent(
          makeMouseEvent(EventCtor, "click")
        );
        assert.equal(store.state.persistent.stats[0].filters.length, 1);
        assert.equal(store.state.persistent.stats[0].filters[0].id, "explicit.stat_100");
        assert.equal(direct.classList.contains("el-affix-mod--flash-ok"), true);
        assert.deepEqual(results.at(-1), { action: "add", status: "complete" });

        // Exclude a fresh stat creates NOT group (no moved field)
        nested.dispatchEvent(makeMouseEvent(EventCtor, "contextmenu"));
        document.querySelector<HTMLButtonElement>(".el-affix-pill-btn--exclude")!.dispatchEvent(
          makeMouseEvent(EventCtor, "click")
        );
        assert.equal(store.state.persistent.stats.length, 2);
        assert.equal(store.state.persistent.stats[1].type, "not");
        assert.equal(store.state.persistent.stats[1].filters[0].id, "explicit.stat_200|133");
        assert.equal(nested.classList.contains("el-affix-mod--flash-ok"), true);
        assert.deepEqual(results.at(-1), { action: "exclude", status: "complete" });

        // Excluding a mod in a weight group still emits opposite and flashes err
        store.state.persistent.stats = [
          { type: "weight", disabled: false, filters: [{ id: "explicit.stat_100", value: { weight: 2 }, disabled: false }] }
        ];
        direct.dispatchEvent(makeMouseEvent(EventCtor, "contextmenu"));
        document.querySelector<HTMLButtonElement>(".el-affix-pill-btn--exclude")!.dispatchEvent(
          makeMouseEvent(EventCtor, "click")
        );
        assert.equal(direct.classList.contains("el-affix-mod--flash-err"), true);
        assert.deepEqual(results.at(-1), { action: "exclude", status: "opposite" });
        assert.equal(store.state.persistent.stats[0].filters.length, 1);
      } finally {
        teardown();
      }
    });
  });

  it("handles Alt+Click, Alt+Shift+Click, plain clicks, and Ctrl/Meta+Alt clicks correctly", () => {
    withDom(FIXTURE_HTML, ({ document, window, EventCtor, mountStore }) => {
      const store = mountStore([{ type: "and", disabled: false, filters: [] }]);
      const results: Array<{ action: string; status: string }> = [];
      window.addEventListener("ptb:affix-action-result", (ev) => {
        results.push((ev as CustomEvent<{ action: string; status: string }>).detail);
      });

      const teardown = installAffixControls();
      try {
        const direct = document.querySelector<HTMLElement>("#mod-direct")!;
        const nested = document.querySelector<HTMLElement>("#mod-nested")!;
        const pseudo = document.querySelector<HTMLElement>("#mod-pseudo")!;

        // Note: linkedom runs document capture listeners after target/parent bubble listeners,
        // so verify stopPropagation() / stopImmediatePropagation() directly and via a sibling document listener.
        let docAfterHits = 0;
        const onDocAfter = () => {
          docAfterHits += 1;
        };
        document.addEventListener("click", onDocAfter, true);

        let bubbleHits = 0;
        direct.parentElement!.addEventListener("click", () => {
          bubbleHits += 1;
        });

        const spyEvent = (ev: Event) => {
          let stopped = false;
          let stoppedImmediate = false;
          const origStop = ev.stopPropagation.bind(ev);
          const origStopImm = ev.stopImmediatePropagation.bind(ev);
          ev.stopPropagation = () => {
            stopped = true;
            origStop();
          };
          ev.stopImmediatePropagation = () => {
            stoppedImmediate = true;
            origStopImm();
          };
          return {
            wasStopped: () => stopped,
            wasStoppedImmediate: () => stoppedImmediate
          };
        };

        // Plain click passes through untouched (preserves GGG sort-by-stat)
        const plainDown = makeMouseEvent(EventCtor, "mousedown");
        const plainClick = makeMouseEvent(EventCtor, "click");
        const plainSpy = spyEvent(plainClick);
        direct.dispatchEvent(plainDown);
        direct.dispatchEvent(plainClick);
        assert.equal(plainDown.defaultPrevented, false);
        assert.equal(plainClick.defaultPrevented, false);
        assert.equal(plainSpy.wasStopped(), false);
        assert.equal(plainSpy.wasStoppedImmediate(), false);
        assert.equal(bubbleHits, 1);
        assert.equal(docAfterHits, 1);
        assert.equal(store.state.persistent.stats[0].filters.length, 0);

        // Ctrl+Alt+Click passes through untouched
        const ctrlClick = makeMouseEvent(EventCtor, "click", { altKey: true, ctrlKey: true });
        const ctrlSpy = spyEvent(ctrlClick);
        direct.dispatchEvent(ctrlClick);
        assert.equal(ctrlClick.defaultPrevented, false);
        assert.equal(ctrlSpy.wasStopped(), false);
        assert.equal(docAfterHits, 2);

        // Meta+Alt+Click passes through untouched
        const metaClick = makeMouseEvent(EventCtor, "click", { altKey: true, metaKey: true });
        const metaSpy = spyEvent(metaClick);
        direct.dispatchEvent(metaClick);
        assert.equal(metaClick.defaultPrevented, false);
        assert.equal(metaSpy.wasStopped(), false);
        assert.equal(docAfterHits, 3);

        // Alt+Click on ineligible mod passes through untouched
        const pseudoClick = makeMouseEvent(EventCtor, "click", { altKey: true });
        const pseudoSpy = spyEvent(pseudoClick);
        pseudo.dispatchEvent(pseudoClick);
        assert.equal(pseudoClick.defaultPrevented, false);
        assert.equal(pseudoSpy.wasStopped(), false);
        assert.equal(docAfterHits, 4);

        // Alt+Click on eligible mod prevents selection on mousedown and adds to AND on click
        const altDown = makeMouseEvent(EventCtor, "mousedown", { altKey: true });
        const altClick = makeMouseEvent(EventCtor, "click", { altKey: true });
        const altSpy = spyEvent(altClick);
        direct.dispatchEvent(altDown);
        direct.dispatchEvent(altClick);
        assert.equal(altDown.defaultPrevented, true);
        assert.equal(altClick.defaultPrevented, true);
        assert.equal(altSpy.wasStopped(), true, "Alt+Click must stop propagation");
        assert.equal(altSpy.wasStoppedImmediate(), true, "Alt+Click must stop immediate propagation");
        assert.equal(docAfterHits, 4, "Alt+Click must block subsequent document click listeners");
        assert.equal(store.state.persistent.stats[0].filters[0].id, "explicit.stat_100");
        assert.equal(direct.classList.contains("el-affix-mod--flash-ok"), true);
        assert.deepEqual(results.at(-1), { action: "add", status: "complete" });

        // Alt+Shift+Click excludes in NOT and stops propagation
        const altShiftDown = makeMouseEvent(EventCtor, "mousedown", { altKey: true, shiftKey: true });
        const altShiftClick = makeMouseEvent(EventCtor, "click", { altKey: true, shiftKey: true });
        const altShiftSpy = spyEvent(altShiftClick);
        nested.dispatchEvent(altShiftDown);
        nested.dispatchEvent(altShiftClick);
        assert.equal(altShiftDown.defaultPrevented, true);
        assert.equal(altShiftClick.defaultPrevented, true);
        assert.equal(altShiftSpy.wasStopped(), true, "Alt+Shift+Click must stop propagation");
        assert.equal(
          altShiftSpy.wasStoppedImmediate(),
          true,
          "Alt+Shift+Click must stop immediate propagation"
        );
        assert.equal(docAfterHits, 4, "Alt+Shift+Click must block subsequent document click listeners");
        assert.equal(store.state.persistent.stats[1].type, "not");
        assert.equal(store.state.persistent.stats[1].filters[0].id, "explicit.stat_200|133");
        assert.equal(nested.classList.contains("el-affix-mod--flash-ok"), true);
        assert.deepEqual(results.at(-1), { action: "exclude", status: "complete" });

        // Alt+Shift+Click moves direct from AND -> NOT
        const moveToNotClick = makeMouseEvent(EventCtor, "click", { altKey: true, shiftKey: true });
        direct.dispatchEvent(moveToNotClick);
        assert.equal(store.state.persistent.stats[0].filters.length, 0);
        assert.deepEqual(store.state.persistent.stats[1].filters.map((f) => f.id), [
          "explicit.stat_200|133",
          "explicit.stat_100"
        ]);
        assert.equal(direct.classList.contains("el-affix-mod--flash-ok"), true);
        assert.deepEqual(results.at(-1), { action: "exclude", status: "complete", moved: true });

        // Alt+Click moves direct back from NOT -> AND
        const moveToAndClick = makeMouseEvent(EventCtor, "click", { altKey: true });
        direct.dispatchEvent(moveToAndClick);
        assert.deepEqual(store.state.persistent.stats[0].filters.map((f) => f.id), [
          "explicit.stat_100"
        ]);
        assert.deepEqual(store.state.persistent.stats[1].filters.map((f) => f.id), [
          "explicit.stat_200|133"
        ]);
        assert.equal(direct.classList.contains("el-affix-mod--flash-ok"), true);
        assert.deepEqual(results.at(-1), { action: "add", status: "complete", moved: true });

        document.removeEventListener("click", onDocAfter, true);
      } finally {
        teardown();
      }
    });
  });

  it("flashes err and emits unavailable when Vue store is missing", () => {
    withDom(FIXTURE_HTML, ({ document, window, EventCtor }) => {
      const results: Array<{ action: string; status: string }> = [];
      window.addEventListener("ptb:affix-action-result", (ev) => {
        results.push((ev as CustomEvent<{ action: string; status: string }>).detail);
      });

      const teardown = installAffixControls();
      try {
        const direct = document.querySelector<HTMLElement>("#mod-direct")!;
        direct.dispatchEvent(makeMouseEvent(EventCtor, "click", { altKey: true }));
        assert.equal(direct.classList.contains("el-affix-mod--flash-err"), true);
        assert.deepEqual(results, [{ action: "add", status: "unavailable" }]);
      } finally {
        teardown();
      }
    });
  });

  it("dismisses pill on Escape, outside mousedown, scroll, other ptb:portal-menu-open, and teardown clears timers/listeners", () => {
    withDom(FIXTURE_HTML, ({ document, window, EventCtor, CustomEventCtor, mountStore }) => {
      mountStore([{ type: "and", disabled: false, filters: [] }]);
      const teardown = installAffixControls();

      const direct = document.querySelector<HTMLElement>("#mod-direct")!;
      const nonMod = document.querySelector<HTMLElement>("#non-mod")!;

      // Escape
      direct.dispatchEvent(makeMouseEvent(EventCtor, "contextmenu"));
      assert.equal(document.querySelectorAll(".el-affix-pill").length, 1);
      document.dispatchEvent(makeKeyEvent(EventCtor, "Escape"));
      assert.equal(document.querySelectorAll(".el-affix-pill").length, 0);
      assert.equal(direct.classList.contains("el-affix-target"), false);

      // Outside mousedown
      direct.dispatchEvent(makeMouseEvent(EventCtor, "contextmenu"));
      assert.equal(document.querySelectorAll(".el-affix-pill").length, 1);
      nonMod.dispatchEvent(makeMouseEvent(EventCtor, "mousedown"));
      assert.equal(document.querySelectorAll(".el-affix-pill").length, 0);

      // Scroll
      direct.dispatchEvent(makeMouseEvent(EventCtor, "contextmenu"));
      assert.equal(document.querySelectorAll(".el-affix-pill").length, 1);
      window.dispatchEvent(new EventCtor("scroll"));
      assert.equal(document.querySelectorAll(".el-affix-pill").length, 0);

      // Other ptb:portal-menu-open closes pill, same id does NOT close pill
      direct.dispatchEvent(makeMouseEvent(EventCtor, "contextmenu"));
      window.dispatchEvent(new CustomEventCtor("ptb:portal-menu-open", { detail: { id: "el-affix-pill" } }));
      assert.equal(document.querySelectorAll(".el-affix-pill").length, 1);
      window.dispatchEvent(new CustomEventCtor("ptb:portal-menu-open", { detail: { id: "pm-other" } }));
      assert.equal(document.querySelectorAll(".el-affix-pill").length, 0);

      // Flash timer + open pill cleaned up on teardown, and listeners removed
      direct.dispatchEvent(makeMouseEvent(EventCtor, "click", { altKey: true }));
      assert.equal(direct.classList.contains("el-affix-mod--flash-ok"), true);
      direct.dispatchEvent(makeMouseEvent(EventCtor, "contextmenu"));
      assert.equal(document.querySelectorAll(".el-affix-pill").length, 1);

      teardown();
      assert.equal(document.querySelectorAll(".el-affix-pill").length, 0);
      assert.equal(direct.classList.contains("el-affix-target"), false);
      assert.equal(direct.classList.contains("el-affix-mod--flash-ok"), false);

      // After teardown, right-click does nothing
      const afterEv = makeMouseEvent(EventCtor, "contextmenu");
      direct.dispatchEvent(afterEv);
      assert.equal(afterEv.defaultPrevented, false);
      assert.equal(document.querySelectorAll(".el-affix-pill").length, 0);
    });
  });
});
