import { moveStatFilterInVue } from "../trade/vue-bridge";

const HANDLE_CLASS = "el-stat-drag-handle";
const DRAGGABLE_CLASS = "el-stat-draggable";
const DRAGGABLE_ATTR = "data-el-stat-draggable";
const SOURCE_CLASS = "el-stat-dragging-source";
const SOURCE_ATTR = "data-el-stat-dragging";
const GHOST_CLASS = "el-stat-drag-ghost";
const DROP_TARGET_CLASS = "el-stat-drop-target";
const DROP_TARGET_ATTR = "data-el-stat-drop-target";
const INDICATOR_CLASS = "el-stat-drop-indicator";
const ACTIVE_CLASS = "el-stat-dragging-active";

const DRAG_THRESHOLD_PX = 5;
const AUTO_SCROLL_EDGE_PX = 52;
const AUTO_SCROLL_MAX_SPEED = 14;

const IGNORE_MUTATION_SELECTOR =
  "#poe2-tradebook-sidebar-root, .el-root, .el-portal-menu, .el-affix-pill, .el-toast-container, .el-row-action, .el-affix-actions, .el-equiv-price, .el-legacy-hint, .el-stat-drag-handle, .el-stat-drag-ghost, .el-stat-drop-indicator, .multiselect";

const INTERACTIVE_SELECTOR =
  'input, textarea, select, option, button, a, label, [contenteditable="true"], .multiselect, .remove-btn, .toggle-btn';

const GRIP_SVG =
  '<svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true">' +
  '<circle cx="2.5" cy="2.5" r="1.2"/>' +
  '<circle cx="7.5" cy="2.5" r="1.2"/>' +
  '<circle cx="2.5" cy="7" r="1.2"/>' +
  '<circle cx="7.5" cy="7" r="1.2"/>' +
  '<circle cx="2.5" cy="11.5" r="1.2"/>' +
  '<circle cx="7.5" cy="11.5" r="1.2"/>' +
  "</svg>";

export interface StatDropTarget {
  toGroup: number;
  toIndex: number;
  groupEl: HTMLElement;
  indicatorTop: number;
  indicatorLeft: number;
  indicatorWidth: number;
}

export function isStatFilterGroup(groupEl: Element): boolean {
  const header = groupEl.querySelector(".filter-group-header");
  if (header?.querySelector(".filter-select, .multiselect, .filter-group-select")) {
    return true;
  }
  const body = groupEl.querySelector(".filter-group-body");
  if (!body) return false;
  return Array.from(body.children).some((child) => child.classList.contains("filter-padded"));
}

export function getStatFilterGroupElements(root: ParentNode = document): HTMLElement[] {
  const brown = Array.from(
    root.querySelectorAll<HTMLElement>(".search-advanced-pane.brown .filter-group")
  ).filter(isStatFilterGroup);
  if (brown.length > 0) return brown;
  return Array.from(
    root.querySelectorAll<HTMLElement>(".search-advanced-pane .filter-group")
  ).filter(isStatFilterGroup);
}

export function getStatFilterRows(groupEl: Element): HTMLElement[] {
  const body = groupEl.querySelector(".filter-group-body");
  if (!body) return [];
  const rows: HTMLElement[] = [];
  for (const child of Array.from(body.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.classList.contains("filter") && !child.classList.contains("filter-padded")) {
      rows.push(child);
    }
  }
  return rows;
}

export function computeStatDropTarget(
  clientX: number,
  clientY: number,
  groups: HTMLElement[]
): StatDropTarget | null {
  interface Candidate {
    toGroup: number;
    groupEl: HTMLElement;
    rect: DOMRect;
    insideY: boolean;
    distY: number;
  }

  let best: Candidate | null = null;
  for (let i = 0; i < groups.length; i += 1) {
    const groupEl = groups[i];
    const rect = groupEl.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) continue;
    const withinX = clientX >= rect.left - 16 && clientX <= rect.right + 16;
    const withinY = clientY >= rect.top - 8 && clientY <= rect.bottom + 8;
    if (!withinX || !withinY) continue;

    const insideY = clientY >= rect.top && clientY <= rect.bottom;
    const distY = Math.abs(clientY - (rect.top + rect.height / 2));
    if (
      !best ||
      (insideY && !best.insideY) ||
      (insideY === best.insideY && distY < best.distY)
    ) {
      best = { toGroup: i, groupEl, rect, insideY, distY };
    }
  }

  if (!best) return null;

  const { toGroup, groupEl, rect: groupRect } = best;
  const body = groupEl.querySelector(".filter-group-body");
  const bodyRect = body ? body.getBoundingClientRect() : groupRect;
  const rows = getStatFilterRows(groupEl);

  let toIndex = rows.length;
  let indicatorTop: number | null = null;

  for (let i = 0; i < rows.length; i += 1) {
    const rowRect = rows[i].getBoundingClientRect();
    if (rowRect.height > 0 && clientY < rowRect.top + rowRect.height / 2) {
      toIndex = i;
      indicatorTop = rowRect.top - 1;
      break;
    }
  }

  if (indicatorTop === null) {
    if (rows.length > 0) {
      const lastRect = rows[rows.length - 1].getBoundingClientRect();
      indicatorTop = lastRect.bottom + 1;
    } else {
      const padded = body?.querySelector(".filter-padded") ?? null;
      const paddedRect = padded ? padded.getBoundingClientRect() : null;
      if (paddedRect && paddedRect.height > 0) {
        indicatorTop = paddedRect.top - 1;
      } else {
        indicatorTop = bodyRect.top + 4;
      }
    }
  }

  const indicatorLeft = bodyRect.width > 0 ? bodyRect.left : groupRect.left;
  const indicatorWidth = bodyRect.width > 0 ? bodyRect.width : groupRect.width;

  return {
    toGroup,
    toIndex,
    groupEl,
    indicatorTop,
    indicatorLeft,
    indicatorWidth
  };
}

export function scanAndDecorateStatFilters(root: ParentNode = document): void {
  const groups = getStatFilterGroupElements(root);
  for (const groupEl of groups) {
    const rows = getStatFilterRows(groupEl);
    for (const row of rows) {
      if (row.getAttribute(DRAGGABLE_ATTR) !== "true") {
        row.setAttribute(DRAGGABLE_ATTR, "true");
      }
      row.classList.add(DRAGGABLE_CLASS);
      const hasHandle = Array.from(row.children).some((child) =>
        child.classList.contains(HANDLE_CLASS)
      );
      if (hasHandle) continue;

      const handle = document.createElement("span");
      handle.className = HANDLE_CLASS;
      handle.setAttribute("aria-label", "Drag stat filter");
      handle.setAttribute("title", "Drag to reorder or move between stat groups");
      handle.innerHTML = GRIP_SVG;
      row.insertBefore(handle, row.firstChild);
    }
  }
}

function createGhostElement(filterRow: HTMLElement, width: number): HTMLElement {
  const ghost = filterRow.cloneNode(true) as HTMLElement;
  if (ghost.hasAttribute("id")) ghost.removeAttribute("id");
  ghost.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));

  const origInputs = Array.from(filterRow.querySelectorAll<HTMLInputElement>("input"));
  const cloneInputs = Array.from(ghost.querySelectorAll<HTMLInputElement>("input"));
  for (let i = 0; i < Math.min(origInputs.length, cloneInputs.length); i += 1) {
    cloneInputs[i].value = origInputs[i].value;
    if (origInputs[i].type === "checkbox" || origInputs[i].type === "radio") {
      cloneInputs[i].checked = origInputs[i].checked;
    }
  }

  ghost.classList.remove(DRAGGABLE_CLASS, SOURCE_CLASS, DROP_TARGET_CLASS);
  ghost.removeAttribute(DRAGGABLE_ATTR);
  ghost.removeAttribute(SOURCE_ATTR);
  ghost.removeAttribute(DROP_TARGET_ATTR);
  ghost.classList.add(GHOST_CLASS);
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.position = "fixed";
  ghost.style.left = "0px";
  ghost.style.top = "0px";
  if (width > 0) {
    ghost.style.width = `${width}px`;
  }
  ghost.style.pointerEvents = "none";
  return ghost;
}

function isSameGroupNoOp(
  fromGroup: number,
  fromFilter: number,
  target: StatDropTarget | null
): boolean {
  if (!target) return false;
  return (
    target.toGroup === fromGroup &&
    (target.toIndex === fromFilter || target.toIndex === fromFilter + 1)
  );
}

function isRelevantStatMutation(m: MutationRecord): boolean {
  const el = m.target instanceof Element ? m.target : m.target.parentElement;
  if (!el) return false;
  if (el.closest(IGNORE_MUTATION_SELECTOR)) return false;
  if (el.closest(".search-advanced-pane, .search-bar, .filter-group")) {
    return true;
  }
  for (const node of Array.from(m.addedNodes)) {
    if (!(node instanceof Element)) continue;
    if (node.matches(".search-advanced-pane, .search-bar, .filter-group")) return true;
    if (node.querySelector(".search-advanced-pane, .search-bar, .filter-group")) return true;
  }
  return false;
}

function locateLiveFilterIndices(filterRow: HTMLElement): {
  groupIndex: number;
  filterIndex: number;
} {
  const groups = getStatFilterGroupElements(document);
  for (let gi = 0; gi < groups.length; gi += 1) {
    const rows = getStatFilterRows(groups[gi]);
    const fi = rows.indexOf(filterRow);
    if (fi !== -1) return { groupIndex: gi, filterIndex: fi };
  }
  return { groupIndex: -1, filterIndex: -1 };
}

export function installStatFilterDragDrop(options?: {
  moveFilter?: typeof moveStatFilterInVue;
}): () => void {
  const moveFilter = options?.moveFilter ?? moveStatFilterInVue;

  let scanRafId = 0;
  let scrollRafId = 0;
  let clickClearTimer: ReturnType<typeof setTimeout> | null = null;
  let clickSuppressor: ((ev: MouseEvent) => void) | null = null;

  interface DragState {
    pointerId: number;
    filterRow: HTMLElement;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    grabOffsetX: number;
    grabOffsetY: number;
    active: boolean;
    fromGroup: number;
    fromFilter: number;
    ghost: HTMLElement | null;
    indicator: HTMLElement | null;
    targetGroupEl: HTMLElement | null;
    currentTarget: StatDropTarget | null;
  }

  let drag: DragState | null = null;

  const scheduleScan = () => {
    if (scanRafId) return;
    scanRafId = requestAnimationFrame(() => {
      scanRafId = 0;
      scanAndDecorateStatFilters(document);
    });
  };

  const removeClickSuppressor = () => {
    if (clickClearTimer !== null) {
      clearTimeout(clickClearTimer);
      clickClearTimer = null;
    }
    if (clickSuppressor) {
      document.removeEventListener("click", clickSuppressor, true);
      clickSuppressor = null;
    }
  };

  const stopAutoScroll = () => {
    if (scrollRafId) {
      cancelAnimationFrame(scrollRafId);
      scrollRafId = 0;
    }
  };

  const updateTargetHighlightAndIndicator = (state: DragState) => {
    const groups = getStatFilterGroupElements(document);
    const target = computeStatDropTarget(state.lastX, state.lastY, groups);
    state.currentTarget = target;

    const nextGroupEl = target?.groupEl ?? null;
    if (state.targetGroupEl && state.targetGroupEl !== nextGroupEl) {
      state.targetGroupEl.classList.remove(DROP_TARGET_CLASS);
      state.targetGroupEl.removeAttribute(DROP_TARGET_ATTR);
    }
    if (nextGroupEl) {
      nextGroupEl.classList.add(DROP_TARGET_CLASS);
      nextGroupEl.setAttribute(DROP_TARGET_ATTR, "true");
    }
    state.targetGroupEl = nextGroupEl;

    if (!state.indicator) return;
    if (!target || isSameGroupNoOp(state.fromGroup, state.fromFilter, target)) {
      state.indicator.style.display = "none";
      return;
    }
    state.indicator.style.display = "block";
    state.indicator.style.top = `${target.indicatorTop}px`;
    state.indicator.style.left = `${target.indicatorLeft}px`;
    state.indicator.style.width = `${target.indicatorWidth}px`;
  };

  const updateGhostPosition = (state: DragState) => {
    if (!state.ghost) return;
    const x = state.lastX - state.grabOffsetX;
    const y = state.lastY - state.grabOffsetY;
    state.ghost.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  };

  const stepAutoScroll = () => {
    scrollRafId = 0;
    if (!drag || !drag.active) return;

    const vh = window.innerHeight || 0;
    let deltaY = 0;
    if (vh > 0) {
      if (drag.lastY < AUTO_SCROLL_EDGE_PX) {
        const ratio = Math.max(0, (AUTO_SCROLL_EDGE_PX - drag.lastY) / AUTO_SCROLL_EDGE_PX);
        deltaY = -Math.ceil(ratio * AUTO_SCROLL_MAX_SPEED);
      } else if (drag.lastY > vh - AUTO_SCROLL_EDGE_PX) {
        const ratio = Math.max(0, (drag.lastY - (vh - AUTO_SCROLL_EDGE_PX)) / AUTO_SCROLL_EDGE_PX);
        deltaY = Math.ceil(ratio * AUTO_SCROLL_MAX_SPEED);
      }
    }

    if (deltaY !== 0) {
      if (typeof window.scrollBy === "function") {
        window.scrollBy(0, deltaY);
      }
      updateTargetHighlightAndIndicator(drag);
    }

    scrollRafId = requestAnimationFrame(stepAutoScroll);
  };

  const detachDragListeners = () => {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerCancel);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("blur", onWindowBlur);
  };

  const teardownDrag = (keepClickSuppressionTick: boolean) => {
    stopAutoScroll();
    detachDragListeners();

    const state = drag;
    drag = null;
    if (!state) {
      if (!keepClickSuppressionTick) removeClickSuppressor();
      return;
    }

    if (state.targetGroupEl) {
      state.targetGroupEl.classList.remove(DROP_TARGET_CLASS);
      state.targetGroupEl.removeAttribute(DROP_TARGET_ATTR);
    }
    state.filterRow.classList.remove(SOURCE_CLASS);
    state.filterRow.removeAttribute(SOURCE_ATTR);
    document.documentElement.classList.remove(ACTIVE_CLASS);
    state.ghost?.remove();
    state.indicator?.remove();

    if (keepClickSuppressionTick && state.active) {
      if (clickClearTimer !== null) clearTimeout(clickClearTimer);
      clickClearTimer = setTimeout(() => {
        removeClickSuppressor();
      }, 0);
    } else {
      removeClickSuppressor();
    }
  };

  const activateDrag = (state: DragState): boolean => {
    const live = locateLiveFilterIndices(state.filterRow);
    if (live.groupIndex === -1 || live.filterIndex === -1) {
      return false;
    }
    state.fromGroup = live.groupIndex;
    state.fromFilter = live.filterIndex;

    const rowRect = state.filterRow.getBoundingClientRect();
    state.grabOffsetX = rowRect.width > 0 ? state.startX - rowRect.left : 0;
    state.grabOffsetY = rowRect.height > 0 ? state.startY - rowRect.top : 0;

    const ghost = createGhostElement(state.filterRow, rowRect.width);
    const indicator = document.createElement("div");
    indicator.className = INDICATOR_CLASS;
    indicator.setAttribute("aria-hidden", "true");
    indicator.style.position = "fixed";
    indicator.style.display = "none";
    indicator.style.pointerEvents = "none";

    document.body.appendChild(ghost);
    document.body.appendChild(indicator);

    state.ghost = ghost;
    state.indicator = indicator;
    state.active = true;

    state.filterRow.classList.add(SOURCE_CLASS);
    state.filterRow.setAttribute(SOURCE_ATTR, "true");
    document.documentElement.classList.add(ACTIVE_CLASS);
    window.getSelection?.()?.removeAllRanges();

    removeClickSuppressor();
    clickSuppressor = (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      removeClickSuppressor();
    };
    document.addEventListener("click", clickSuppressor, true);

    updateGhostPosition(state);
    updateTargetHighlightAndIndicator(state);
    scrollRafId = requestAnimationFrame(stepAutoScroll);
    return true;
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!drag) return;
    if (typeof e.pointerId === "number" && e.pointerId !== drag.pointerId) return;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;

    if (!drag.active) {
      const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      if (dist < DRAG_THRESHOLD_PX) return;
      if (!activateDrag(drag)) {
        teardownDrag(false);
        return;
      }
      e.preventDefault();
      return;
    }

    e.preventDefault();
    updateGhostPosition(drag);
    updateTargetHighlightAndIndicator(drag);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!drag) return;
    if (typeof e.pointerId === "number" && e.pointerId !== drag.pointerId) return;

    const state = drag;
    state.lastX = e.clientX;
    state.lastY = e.clientY;

    let dropTarget: StatDropTarget | null = null;
    if (state.active) {
      updateTargetHighlightAndIndicator(state);
      dropTarget = state.currentTarget;
    }

    const shouldMove =
      state.active &&
      dropTarget !== null &&
      !isSameGroupNoOp(state.fromGroup, state.fromFilter, dropTarget);

    const fromGroup = state.fromGroup;
    const fromFilter = state.fromFilter;

    teardownDrag(state.active);

    if (shouldMove && dropTarget) {
      moveFilter({
        fromGroup,
        fromFilter,
        toGroup: dropTarget.toGroup,
        toIndex: dropTarget.toIndex
      });
      scheduleScan();
    }
  };

  const onPointerCancel = (e: PointerEvent) => {
    if (!drag) return;
    if (typeof e.pointerId === "number" && e.pointerId !== drag.pointerId) return;
    teardownDrag(false);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!drag) return;
    if (e.key === "Escape") {
      e.preventDefault();
      teardownDrag(false);
    }
  };

  const onWindowBlur = () => {
    if (!drag) return;
    teardownDrag(false);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    if (drag) teardownDrag(false);

    const rawTarget = e.target;
    const targetEl =
      rawTarget instanceof Element
        ? rawTarget
        : (rawTarget as Node | null)?.parentElement ?? null;
    if (!targetEl) return;

    const filterRow = targetEl.closest<HTMLElement>(".filter:not(.filter-padded)");
    if (!filterRow) return;

    const indices = locateLiveFilterIndices(filterRow);
    if (indices.groupIndex === -1 || indices.filterIndex === -1) return;

    const inHandle = Boolean(targetEl.closest(`.${HANDLE_CLASS}`));
    if (!inHandle && targetEl.closest(INTERACTIVE_SELECTOR)) {
      return;
    }

    if (inHandle) {
      e.preventDefault();
    }

    drag = {
      pointerId: typeof e.pointerId === "number" ? e.pointerId : 0,
      filterRow,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      grabOffsetX: 0,
      grabOffsetY: 0,
      active: false,
      fromGroup: indices.groupIndex,
      fromFilter: indices.filterIndex,
      ghost: null,
      indicator: null,
      targetGroupEl: null,
      currentTarget: null
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onWindowBlur);
  };

  scheduleScan();

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (!isRelevantStatMutation(m)) continue;
      scheduleScan();
      return;
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  document.addEventListener("pointerdown", onPointerDown);

  return () => {
    if (scanRafId) {
      cancelAnimationFrame(scanRafId);
      scanRafId = 0;
    }
    teardownDrag(false);
    observer.disconnect();
    document.removeEventListener("pointerdown", onPointerDown);
  };
}
