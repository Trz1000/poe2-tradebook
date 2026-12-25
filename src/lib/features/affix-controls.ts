import { normalizeStatId, planAffixExclusion, planAffixInclusion } from "./affix-planner";
import { applyDraftStatGroups, readDraftStatGroups } from "../trade/vue-bridge";

const CONTROLS_CLASS = "el-affix-actions";
const BOUND_ATTR = "data-el-affix-bound";
const HAS_AFFIX_CLASS = "el-has-affix";
const FLASH_OK_CLASS = "el-affix-btn--flash-ok";
const FLASH_ERR_CLASS = "el-affix-btn--flash-err";
const FLASH_DURATION_MS = 550;

const flashTimers = new WeakMap<HTMLButtonElement, ReturnType<typeof setTimeout>>();

function flashAffixButton(btn: HTMLButtonElement, kind: "ok" | "err"): void {
  const prevTimer = flashTimers.get(btn);
  if (prevTimer !== undefined) clearTimeout(prevTimer);
  btn.classList.remove(FLASH_OK_CLASS, FLASH_ERR_CLASS);
  void btn.offsetWidth;
  const cls = kind === "ok" ? FLASH_OK_CLASS : FLASH_ERR_CLASS;
  btn.classList.add(cls);
  const timer = setTimeout(() => {
    btn.classList.remove(cls);
    flashTimers.delete(btn);
  }, FLASH_DURATION_MS);
  flashTimers.set(btn, timer);
}

function runAffixAction(
  action: "add" | "exclude",
  statId: string,
  btn: HTMLButtonElement
): void {
  const draft = readDraftStatGroups();
  if (!draft.ok) {
    flashAffixButton(btn, "err");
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
    flashAffixButton(btn, "err");
    window.dispatchEvent(
      new CustomEvent("ptb:affix-action-result", {
        detail: { action, status: plan.status }
      })
    );
    return;
  }

  const applied = applyDraftStatGroups(plan.groups);
  flashAffixButton(btn, applied.ok ? "ok" : "err");
  window.dispatchEvent(
    new CustomEvent("ptb:affix-action-result", {
      detail: { action, status: applied.ok ? "complete" : applied.reason ?? "unavailable" }
    })
  );
}

function extractAffixMeta(modEl: HTMLElement): { statId: string; text: string; kind: string } | null {
  const df =
    modEl.getAttribute("data-field") ||
    modEl.querySelector('[data-field^="stat."]')?.getAttribute("data-field") ||
    modEl.querySelector("[data-field]")?.getAttribute("data-field") ||
    "";
  const statId = normalizeStatId(df);
  if (!statId) return null;
  if (statId.startsWith("pseudo.") || statId.startsWith("statgroup.") || statId.startsWith("skill.")) {
    return null;
  }

  const clone = modEl.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".el-affix-actions, .el-legacy-hint, .lc.l, .lc.r").forEach((el) => el.remove());
  const text = (clone.textContent ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;

  const kind = statId.split(".")[0] || "explicit";
  return { statId, text, kind };
}

function injectButtonsIntoMod(modEl: HTMLElement): void {
  if (modEl.hasAttribute(BOUND_ATTR)) return;
  // Stamp BEFORE early returns so ineligible mods (pseudo/skill/empty) are never re-cloned
  modEl.setAttribute(BOUND_ATTR, "1");
  if (modEl.querySelector(`.${CONTROLS_CLASS}`)) {
    modEl.classList.add(HAS_AFFIX_CLASS);
    return;
  }

  const meta = extractAffixMeta(modEl);
  if (!meta) return;

  const wrap = document.createElement("span");
  wrap.className = CONTROLS_CLASS;
  const stopPointerPropagation = (ev: Event) => {
    ev.stopPropagation();
  };
  wrap.addEventListener("pointerdown", stopPointerPropagation);
  wrap.addEventListener("mousedown", stopPointerPropagation);

  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "el-affix-btn el-affix-btn--add";
  addBtn.textContent = "+";
  addBtn.title = "Add affix (AND group)";
  addBtn.setAttribute("aria-label", "Add affix (AND group)");
  addBtn.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    runAffixAction("add", meta.statId, addBtn);
  });

  const exBtn = document.createElement("button");
  exBtn.type = "button";
  exBtn.className = "el-affix-btn el-affix-btn--exclude";
  exBtn.textContent = "−";
  exBtn.title = "Exclude affix (NOT group)";
  exBtn.setAttribute("aria-label", "Exclude affix (NOT group)");
  exBtn.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    runAffixAction("exclude", meta.statId, exBtn);
  });

  wrap.appendChild(addBtn);
  wrap.appendChild(exBtn);
  modEl.classList.add(HAS_AFFIX_CLASS);
  modEl.appendChild(wrap);
}

export function scanAndInjectAffixControls(root: ParentNode = document): void {
  const mods = root.querySelectorAll<HTMLElement>(`.item-mod:not([${BOUND_ATTR}])`);
  for (const mod of mods) {
    injectButtonsIntoMod(mod);
  }
}

function shouldIgnoreAffixMutation(target: Node): boolean {
  const el = target instanceof Element ? target : target.parentElement;
  if (!el) return true;
  return Boolean(
    el.closest(
      `#poe2-tradebook-sidebar-root, .el-root, .el-portal-menu, .el-toast-container, .el-row-action, .${CONTROLS_CLASS}, .el-equiv-price, .el-legacy-hint, .el-stat-drag-handle, .el-stat-drag-ghost, .el-stat-drop-indicator, .search-bar, .multiselect`
    )
  );
}

export function installAffixControlsObserver(): () => void {
  let rafId = 0;
  const scheduleScan = () => {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      scanAndInjectAffixControls(document);
    });
  };

  scheduleScan();

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (shouldIgnoreAffixMutation(m.target)) continue;
      scheduleScan();
      return;
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    observer.disconnect();
  };
}
