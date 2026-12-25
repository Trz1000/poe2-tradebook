import {
  getAffixFilterState,
  normalizeStatId,
  planAffixExclusion,
  planAffixInclusion
} from "./affix-planner";
import { applyDraftStatGroups, readDraftStatGroups } from "../trade/vue-bridge";

const PILL_CLASS = "el-affix-pill";
const PILL_EVENT_ID = "el-affix-pill";
const TARGET_CLASS = "el-affix-target";
const FLASH_OK_CLASS = "el-affix-mod--flash-ok";
const FLASH_ERR_CLASS = "el-affix-mod--flash-err";
const FLASH_DURATION_MS = 550;
const VIEWPORT_PAD = 8;
const DEFAULT_PILL_WIDTH = 156;
const DEFAULT_PILL_HEIGHT = 34;

const IGNORE_CONTAINER_SELECTOR =
  "#poe2-tradebook-sidebar-root, .el-root, .el-portal-menu, .el-affix-pill, .el-toast-container";

export interface AffixMeta {
  statId: string;
  text: string;
  kind: string;
}

export function extractAffixMeta(modEl: HTMLElement): AffixMeta | null {
  const df =
    modEl.getAttribute("data-field") ||
    modEl.querySelector('[data-field^="stat."]')?.getAttribute("data-field") ||
    modEl.querySelector("[data-field]")?.getAttribute("data-field") ||
    "";
  const statId = normalizeStatId(df);
  if (!statId) return null;
  if (
    statId.startsWith("pseudo.") ||
    statId.startsWith("statgroup.") ||
    statId.startsWith("skill.")
  ) {
    return null;
  }

  const clone = modEl.cloneNode(true) as HTMLElement;
  clone
    .querySelectorAll(".el-affix-actions, .el-legacy-hint, .lc.l, .lc.r")
    .forEach((el) => el.remove());
  const text = (clone.textContent ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;

  const kind = statId.split(".")[0] || "explicit";
  return { statId, text, kind };
}

function findModFromTarget(target: EventTarget | null): HTMLElement | null {
  if (!target) return null;
  const el =
    target instanceof Element ? target : (target as Node).parentElement ?? null;
  if (!el) return null;
  if (el.closest(IGNORE_CONTAINER_SELECTOR)) return null;
  return el.closest<HTMLElement>(".item-mod");
}

function hasActiveSelectionInside(modEl: HTMLElement): boolean {
  const sel = window.getSelection?.();
  if (!sel || sel.isCollapsed || sel.toString().trim().length === 0) {
    return false;
  }
  if (typeof sel.containsNode === "function") {
    try {
      if (sel.containsNode(modEl, true)) return true;
    } catch {
      // ignore detached node errors
    }
  }
  return Boolean(
    (sel.anchorNode && modEl.contains(sel.anchorNode)) ||
      (sel.focusNode && modEl.contains(sel.focusNode))
  );
}

function createPillButton(params: {
  action: "add" | "exclude";
  active: boolean;
  oppositeActive: boolean;
  onClick: (ev: Event) => void;
}): HTMLButtonElement {
  const isAdd = params.action === "add";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.setAttribute("role", "menuitem");
  btn.className = [
    "el-affix-pill-btn",
    isAdd ? "el-affix-pill-btn--add" : "el-affix-pill-btn--exclude",
    params.active ? "is-in-search" : ""
  ]
    .filter(Boolean)
    .join(" ");
  btn.setAttribute(
    "aria-label",
    isAdd ? "Add affix (AND group)" : "Exclude affix (NOT group)"
  );
  btn.title = isAdd
    ? params.active && !params.oppositeActive
      ? "Already in AND group (Alt+Click)"
      : params.oppositeActive
        ? "Move affix from NOT to AND group (Alt+Click)"
        : "Add affix to AND group (Alt+Click)"
    : params.active && !params.oppositeActive
      ? "Already in NOT group (Alt+Shift+Click)"
      : params.oppositeActive
        ? "Move affix from AND to NOT group (Alt+Shift+Click)"
        : "Exclude affix in NOT group (Alt+Shift+Click)";

  const glyph = document.createElement("span");
  glyph.className = "el-affix-pill-glyph";
  glyph.setAttribute("aria-hidden", "true");
  glyph.textContent = isAdd ? "+" : "−";

  const label = document.createElement("span");
  label.className = "el-affix-pill-label";
  label.textContent = isAdd ? "Add" : "Exclude";

  btn.appendChild(glyph);
  btn.appendChild(label);
  btn.addEventListener("click", params.onClick);
  return btn;
}

export function installAffixControls(): () => void {
  const flashTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();

  interface OpenPillState {
    pill: HTMLDivElement;
    modEl: HTMLElement;
    addBtn: HTMLButtonElement;
    exBtn: HTMLButtonElement;
  }

  let openState: OpenPillState | null = null;

  const flashMod = (modEl: HTMLElement, kind: "ok" | "err") => {
    const prevTimer = flashTimers.get(modEl);
    if (prevTimer !== undefined) clearTimeout(prevTimer);
    modEl.classList.remove(FLASH_OK_CLASS, FLASH_ERR_CLASS);
    void modEl.offsetWidth;
    const cls = kind === "ok" ? FLASH_OK_CLASS : FLASH_ERR_CLASS;
    modEl.classList.add(cls);
    const timer = setTimeout(() => {
      modEl.classList.remove(cls);
      flashTimers.delete(modEl);
    }, FLASH_DURATION_MS);
    flashTimers.set(modEl, timer);
  };

  const runAffixAction = (
    action: "add" | "exclude",
    statId: string,
    modEl: HTMLElement
  ): void => {
    const draft = readDraftStatGroups();
    if (!draft.ok) {
      flashMod(modEl, "err");
      window.dispatchEvent(
        new CustomEvent("ptb:affix-action-result", {
          detail: { action, status: draft.reason ?? "unavailable" }
        })
      );
      return;
    }

    const plan =
      action === "add"
        ? planAffixInclusion(draft.groups, statId)
        : planAffixExclusion(draft.groups, statId);
    if (plan.status !== "complete" || !plan.groups) {
      flashMod(modEl, "err");
      window.dispatchEvent(
        new CustomEvent("ptb:affix-action-result", {
          detail: { action, status: plan.status }
        })
      );
      return;
    }

    const applied = applyDraftStatGroups(plan.groups);
    flashMod(modEl, applied.ok ? "ok" : "err");
    window.dispatchEvent(
      new CustomEvent("ptb:affix-action-result", {
        detail: {
          action,
          status: applied.ok ? "complete" : applied.reason ?? "unavailable",
          ...(applied.ok && plan.moved ? { moved: true } : {})
        }
      })
    );
  };

  const onOutsidePointer = (ev: Event) => {
    if (!openState) return;
    const target = ev.target as Node | null;
    if (target && openState.pill.contains(target)) return;
    closePill();
  };

  const onPillKeyDown = (ev: Event) => {
    if (!openState) return;
    const ke = ev as KeyboardEvent;
    if (ke.key === "Escape") {
      ke.stopPropagation();
      closePill();
      return;
    }
    if (ke.key === "ArrowLeft" || ke.key === "ArrowRight") {
      ke.preventDefault();
      ke.stopPropagation();
      const { addBtn, exBtn } = openState;
      const active = document.activeElement;
      if (active === addBtn) {
        exBtn.focus();
      } else if (active === exBtn) {
        addBtn.focus();
      } else {
        (ke.key === "ArrowLeft" ? exBtn : addBtn).focus();
      }
    }
  };

  const onPillCloseEvent = () => {
    closePill();
  };

  const onOtherPortalMenuOpen = (ev: Event) => {
    const ce = ev as CustomEvent<{ id?: string }>;
    if (ce.detail?.id !== PILL_EVENT_ID) {
      closePill();
    }
  };

  const detachPillListeners = () => {
    document.removeEventListener("pointerdown", onOutsidePointer, true);
    document.removeEventListener("mousedown", onOutsidePointer, true);
    document.removeEventListener("keydown", onPillKeyDown, true);
    window.removeEventListener("scroll", onPillCloseEvent, true);
    window.removeEventListener("resize", onPillCloseEvent);
    window.removeEventListener("blur", onPillCloseEvent);
    window.removeEventListener("ptb:portal-menu-open", onOtherPortalMenuOpen);
  };

  const closePill = () => {
    if (!openState) return;
    const { pill, modEl } = openState;
    openState = null;
    detachPillListeners();
    modEl.classList.remove(TARGET_CLASS);
    pill.remove();
  };

  const openPill = (
    modEl: HTMLElement,
    meta: AffixMeta,
    clientX: number,
    clientY: number
  ) => {
    closePill();

    // Close any open sidebar PortalMenu before attaching our own listener
    window.dispatchEvent(
      new CustomEvent("ptb:portal-menu-open", { detail: { id: PILL_EVENT_ID } })
    );

    const draft = readDraftStatGroups();
    const filterState = draft.ok
      ? getAffixFilterState(draft.groups, meta.statId)
      : { inAnd: false, inNot: false };

    const pill = document.createElement("div");
    pill.className = PILL_CLASS;
    pill.setAttribute("role", "menu");
    pill.setAttribute("aria-label", "Affix filter actions");

    const stopProp = (ev: Event) => {
      ev.stopPropagation();
    };
    pill.addEventListener("pointerdown", stopProp);
    pill.addEventListener("mousedown", stopProp);
    pill.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
    });

    const addBtn = createPillButton({
      action: "add",
      active: filterState.inAnd,
      oppositeActive: filterState.inNot,
      onClick: (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const targetMod = openState?.modEl ?? modEl;
        closePill();
        runAffixAction("add", meta.statId, targetMod);
      }
    });

    const sep = document.createElement("span");
    sep.className = "el-affix-pill-sep";
    sep.setAttribute("aria-hidden", "true");

    const exBtn = createPillButton({
      action: "exclude",
      active: filterState.inNot,
      oppositeActive: filterState.inAnd,
      onClick: (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const targetMod = openState?.modEl ?? modEl;
        closePill();
        runAffixAction("exclude", meta.statId, targetMod);
      }
    });

    pill.appendChild(addBtn);
    pill.appendChild(sep);
    pill.appendChild(exBtn);

    modEl.classList.add(TARGET_CLASS);
    document.body.appendChild(pill);

    const rect = pill.getBoundingClientRect();
    const width = rect.width > 0 ? rect.width : DEFAULT_PILL_WIDTH;
    const height = rect.height > 0 ? rect.height : DEFAULT_PILL_HEIGHT;
    const vw = window.innerWidth || 0;
    const vh = window.innerHeight || 0;
    const maxLeft = Math.max(
      VIEWPORT_PAD,
      vw > 0 ? vw - width - VIEWPORT_PAD : clientX - width / 2
    );
    const left = Math.min(Math.max(VIEWPORT_PAD, Math.round(clientX - width / 2)), maxLeft);

    let top = Math.round(clientY - height - 10);
    if (top < VIEWPORT_PAD) {
      top = Math.round(clientY + 12);
    }
    const maxTop = Math.max(VIEWPORT_PAD, vh > 0 ? vh - height - VIEWPORT_PAD : top);
    top = Math.min(Math.max(VIEWPORT_PAD, top), maxTop);

    pill.style.left = `${left}px`;
    pill.style.top = `${top}px`;

    openState = { pill, modEl, addBtn, exBtn };

    document.addEventListener("pointerdown", onOutsidePointer, true);
    document.addEventListener("mousedown", onOutsidePointer, true);
    document.addEventListener("keydown", onPillKeyDown, true);
    window.addEventListener("scroll", onPillCloseEvent, true);
    window.addEventListener("resize", onPillCloseEvent);
    window.addEventListener("blur", onPillCloseEvent);
    window.addEventListener("ptb:portal-menu-open", onOtherPortalMenuOpen);
  };

  const onContextMenu = (ev: Event) => {
    const me = ev as MouseEvent;
    if (me.shiftKey) {
      closePill();
      return;
    }

    const modEl = findModFromTarget(me.target);
    if (!modEl) {
      closePill();
      return;
    }

    if (hasActiveSelectionInside(modEl)) {
      closePill();
      return;
    }

    const meta = extractAffixMeta(modEl);
    if (!meta) {
      closePill();
      return;
    }

    me.preventDefault();
    me.stopPropagation();
    openPill(modEl, meta, me.clientX ?? 0, me.clientY ?? 0);
  };

  const onMouseDown = (ev: Event) => {
    const me = ev as MouseEvent;
    if (me.button !== 0 || !me.altKey || me.ctrlKey || me.metaKey) return;
    const modEl = findModFromTarget(me.target);
    if (!modEl || !extractAffixMeta(modEl)) return;
    me.preventDefault();
  };

  const onClick = (ev: Event) => {
    const me = ev as MouseEvent;
    if (me.button !== 0 || !me.altKey || me.ctrlKey || me.metaKey) return;
    const modEl = findModFromTarget(me.target);
    if (!modEl) return;
    const meta = extractAffixMeta(modEl);
    if (!meta) return;

    me.preventDefault();
    me.stopPropagation();
    me.stopImmediatePropagation();
    closePill();
    runAffixAction(me.shiftKey ? "exclude" : "add", meta.statId, modEl);
  };

  document.addEventListener("contextmenu", onContextMenu);
  document.addEventListener("mousedown", onMouseDown, true);
  document.addEventListener("click", onClick, true);

  return () => {
    document.removeEventListener("contextmenu", onContextMenu);
    document.removeEventListener("mousedown", onMouseDown, true);
    document.removeEventListener("click", onClick, true);
    closePill();
    for (const [el, timer] of flashTimers) {
      clearTimeout(timer);
      el.classList.remove(FLASH_OK_CLASS, FLASH_ERR_CLASS);
    }
    flashTimers.clear();
  };
}
