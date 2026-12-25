import type { StatFilterEntry, StatGroup } from "../services/types";
import { getStatBaseAndOption } from "../features/affix-planner";
import { formatSearchTitle } from "../services/search-title";

interface VueComponentLike {
  props?: Record<string, unknown>;
  proxy?: Record<string, unknown>;
  setupState?: Record<string, unknown>;
  data?: Record<string, unknown>;
  parent?: VueComponentLike | null;
  subTree?: { children?: unknown; component?: VueComponentLike | null } | null;
  type?: { name?: string };
}

interface VueStoreLike {
  state?: Record<string, unknown>;
  commit?: (type: string, payload?: unknown) => void;
  _mutations?: Record<string, unknown>;
  _withCommit?: (fn: () => void) => void;
}

interface VueAppLike {
  config?: {
    globalProperties?: Record<string, unknown>;
  };
  _context?: {
    provides?: Record<PropertyKey, unknown>;
  };
  _container?: {
    _vnode?: {
      component?: VueComponentLike | null;
    } | null;
  } | null;
  _instance?: VueComponentLike | null;
}

interface VueInstanceLike {
  $parent?: VueInstanceLike | null;
  $children?: VueInstanceLike[];
  $store?: VueStoreLike;
  $options?: { name?: string };
  result?: Record<string, unknown>;
  item?: Record<string, unknown>;
  group?: Record<string, unknown>;
  index?: number;
  selectFilter?: (filter: unknown, extra?: unknown) => void;
  updateFilter?: (index: number, value: unknown) => void;
  [key: string]: unknown;
}

interface VueElementLike extends Element {
  __vue_app__?: VueAppLike | null;
  __vueParentComponent?: VueComponentLike | null;
  __vue__?: VueInstanceLike;
  _vnode?: {
    component?: VueComponentLike | null;
  } | null;
}

function unrefValue(value: unknown): unknown {
  if (value && typeof value === "object" && "value" in value) {
    const maybeRef = value as { __v_isRef?: unknown; value: unknown };
    if (maybeRef.__v_isRef === true) return maybeRef.value;
  }
  return value;
}

function isStoreLike(value: unknown): value is VueStoreLike {
  if (!value || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  return Boolean(obj.state && typeof obj.state === "object");
}

function isStoreWithCommit(value: unknown): value is VueStoreLike {
  return isStoreLike(value) && typeof value.commit === "function";
}

function extractStoreFromVueApp(el: VueElementLike): VueStoreLike | null {
  const app = el.__vue_app__;
  if (!app || typeof app !== "object") return null;

  const globalStore = app.config?.globalProperties?.$store;
  if (isStoreLike(globalStore)) return globalStore;

  const provides = app._context?.provides;
  if (provides && typeof provides === "object") {
    const namedStore = unrefValue(provides.store);
    if (isStoreLike(namedStore)) return namedStore;

    for (const key of Reflect.ownKeys(provides)) {
      const candidate = unrefValue(provides[key]);
      if (isStoreWithCommit(candidate)) return candidate;
    }
  }

  const rootComp =
    app._container?._vnode?.component ?? el._vnode?.component ?? app._instance ?? null;
  if (rootComp) {
    const proxyStore = unrefValue(rootComp.proxy?.$store);
    if (isStoreLike(proxyStore)) return proxyStore;
    const setupStore = unrefValue(rootComp.setupState?.store);
    if (isStoreLike(setupStore)) return setupStore;
  }

  return null;
}

function clonePlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeStatGroups(groups: StatGroup[]): StatGroup[] {
  return groups.map((g) => ({
    ...g,
    filters: Array.isArray(g?.filters) ? g.filters : []
  }));
}

function getWindowApp(): VueInstanceLike | null {
  if (typeof window === "undefined") return null;
  const app = (window as unknown as { app?: VueInstanceLike }).app;
  return app && typeof app === "object" ? app : null;
}

function getVueStoreFromDom(): VueStoreLike | null {
  const winApp = getWindowApp();
  if (isStoreLike(winApp?.$store)) return winApp.$store;

  const roots: Array<Element | null> = [
    document.querySelector("#trade"),
    document.querySelector("#app"),
    ...Array.from(document.querySelectorAll("[data-v-app]")),
    document.querySelector(".search-bar"),
    document.body?.firstElementChild ?? null
  ];
  const seen = new Set<Element>();
  for (const el of roots) {
    if (!el || seen.has(el)) continue;
    seen.add(el);
    const ve = el as VueElementLike;
    const appStore = extractStoreFromVueApp(ve);
    if (appStore) return appStore;
    if (isStoreLike(ve.__vue__?.$store)) return ve.__vue__.$store;
    let comp = ve.__vueParentComponent;
    let depth = 0;
    while (comp && depth < 16) {
      const store = unrefValue(comp.proxy?.$store ?? comp.setupState?.store);
      if (isStoreLike(store)) return store;
      comp = comp.parent ?? null;
      depth += 1;
    }
  }

  const containers: Array<Element | null> = [
    document.body,
    document.querySelector(".content"),
    document.querySelector(".wrapper")
  ];
  let scanned = 0;
  for (const container of containers) {
    if (!container) continue;
    for (const child of Array.from(container.children)) {
      if (scanned >= 40) break;
      scanned += 1;
      if (seen.has(child)) continue;
      seen.add(child);
      const appStore = extractStoreFromVueApp(child as VueElementLike);
      if (appStore) return appStore;
    }
    if (scanned >= 40) break;
  }

  return null;
}

function findStatGroupComponent(groupIndex: number): {
  selectFilter?: (filter: unknown, extra?: unknown) => void;
  updateFilter?: (index: number, value: unknown) => void;
} | null {
  // 1) Check mounted DOM filter groups first
  const groupEls = Array.from(document.querySelectorAll<Element>(".filter-group"));
  const candidateEl = groupEls[groupIndex];
  if (candidateEl) {
    const ve = candidateEl as VueElementLike;
    if (ve.__vue__ && typeof ve.__vue__.selectFilter === "function") {
      return {
        selectFilter: ve.__vue__.selectFilter.bind(ve.__vue__),
        updateFilter:
          typeof ve.__vue__.updateFilter === "function"
            ? ve.__vue__.updateFilter.bind(ve.__vue__)
            : undefined
      };
    }
    const comp = ve.__vueParentComponent;
    const proxy = comp?.proxy as VueInstanceLike | undefined;
    if (proxy && typeof proxy.selectFilter === "function") {
      return {
        selectFilter: proxy.selectFilter.bind(proxy),
        updateFilter:
          typeof proxy.updateFilter === "function" ? proxy.updateFilter.bind(proxy) : undefined
      };
    }
  }

  // 2) Walk Vue 2 $children from window.app
  const rootApp = getWindowApp();
  if (rootApp?.$children) {
    const stack: VueInstanceLike[] = [...rootApp.$children];
    const visited = new Set<VueInstanceLike>();
    let matchedCount = 0;
    while (stack.length > 0 && visited.size < 250) {
      const inst = stack.pop()!;
      if (visited.has(inst)) continue;
      visited.add(inst);
      const name = (inst.$options?.name ?? "").toLowerCase();
      const looksLikeGroup =
        name.includes("stat-filter-group") ||
        name.includes("statfiltergroup") ||
        (typeof inst.selectFilter === "function" && inst.index !== undefined);
      if (looksLikeGroup) {
        if (inst.index === groupIndex || matchedCount === groupIndex) {
          return {
            selectFilter:
              typeof inst.selectFilter === "function" ? inst.selectFilter.bind(inst) : undefined,
            updateFilter:
              typeof inst.updateFilter === "function" ? inst.updateFilter.bind(inst) : undefined
          };
        }
        matchedCount += 1;
      }
      if (Array.isArray(inst.$children)) {
        stack.push(...inst.$children);
      }
    }
  }

  // 3) Walk Vue 3 subTree from #trade / #app
  const rootEl = (document.querySelector("#trade") ?? document.querySelector("#app")) as VueElementLike | null;
  if (rootEl?.__vueParentComponent) {
    const stack: VueComponentLike[] = [rootEl.__vueParentComponent];
    const visited = new Set<VueComponentLike>();
    let matchedCount = 0;
    while (stack.length > 0 && visited.size < 300) {
      const comp = stack.pop()!;
      if (visited.has(comp)) continue;
      visited.add(comp);
      const proxy = comp.proxy as VueInstanceLike | undefined;
      const name = (comp.type?.name ?? "").toLowerCase();
      const looksLikeGroup =
        name.includes("stat-filter-group") ||
        name.includes("statfiltergroup") ||
        (proxy && typeof proxy.selectFilter === "function" && (comp.props?.index !== undefined || proxy.index !== undefined));
      if (looksLikeGroup && proxy) {
        const idx = typeof comp.props?.index === "number" ? comp.props.index : proxy.index;
        if (idx === groupIndex || matchedCount === groupIndex) {
          return {
            selectFilter:
              typeof proxy.selectFilter === "function" ? proxy.selectFilter.bind(proxy) : undefined,
            updateFilter:
              typeof proxy.updateFilter === "function" ? proxy.updateFilter.bind(proxy) : undefined
          };
        }
        matchedCount += 1;
      }
      const sub = comp.subTree;
      if (sub?.component) stack.push(sub.component);
      if (Array.isArray(sub?.children)) {
        for (const ch of sub.children) {
          if (ch && typeof ch === "object" && "component" in ch && (ch as { component?: VueComponentLike }).component) {
            stack.push((ch as { component: VueComponentLike }).component);
          }
        }
      }
    }
  }

  return null;
}

function hasMutation(store: VueStoreLike, name: string): boolean {
  if (!store._mutations) return false;
  const entry = store._mutations[name];
  return Array.isArray(entry) ? entry.length > 0 : Boolean(entry);
}

function canCommit(store: VueStoreLike, name: string): boolean {
  return typeof store.commit === "function" && hasMutation(store, name);
}

function mutateWithCommit(store: VueStoreLike, fn: () => void): void {
  if (typeof store._withCommit === "function") {
    store._withCommit(fn);
  } else {
    fn();
  }
}

function isSameStatFilter(a: StatFilterEntry | undefined, b: StatFilterEntry | undefined): boolean {
  if (!a?.id || !b?.id) return false;
  const left = getStatBaseAndOption(a.id);
  const right = getStatBaseAndOption(b.id);
  if (left.type !== right.type || left.hash !== right.hash) return false;
  const optA = left.option ?? (a.value?.option !== undefined ? String(a.value.option) : null);
  const optB = right.option ?? (b.value?.option !== undefined ? String(b.value.option) : null);
  return optA === optB;
}

function hasMatchingActiveFilter(
  filters: StatFilterEntry[] | undefined,
  entry: StatFilterEntry
): boolean {
  if (!Array.isArray(filters)) return false;
  return filters.some((f) => !f?.disabled && isSameStatFilter(f, entry));
}

function getStatGroupsRef(store: VueStoreLike): StatGroup[] | null {
  const state = store.state as
    | {
        persistent?: {
          stats?: StatGroup[];
          query?: { stats?: StatGroup[] };
        };
        query?: {
          stats?: StatGroup[];
        };
        current?: {
          stats?: StatGroup[];
        };
      }
    | undefined;
  const groups =
    state?.persistent?.stats ??
    state?.persistent?.query?.stats ??
    state?.query?.stats ??
    state?.current?.stats;
  return Array.isArray(groups) ? groups : null;
}

export function readDraftStatGroups(): { ok: boolean; groups: StatGroup[]; reason?: string } {
  const store = getVueStoreFromDom();
  if (!store) return { ok: false, groups: [], reason: "unavailable" };
  const groups = getStatGroupsRef(store);
  if (!groups) {
    return { ok: false, groups: [], reason: "unavailable" };
  }
  try {
    const cloned = clonePlain(groups);
    if (!Array.isArray(cloned)) {
      return { ok: false, groups: [], reason: "unavailable" };
    }
    return { ok: true, groups: normalizeStatGroups(cloned) };
  } catch {
    return { ok: false, groups: [], reason: "unavailable" };
  }
}

export function applyDraftStatGroups(nextGroups: StatGroup[]): { ok: boolean; reason?: string } {
  const store = getVueStoreFromDom();
  if (!store?.state) {
    return { ok: false, reason: "unavailable" };
  }

  const current = getStatGroupsRef(store);
  if (!current) {
    return { ok: false, reason: "runFirst" };
  }

  try {
    let mutated = false;

    for (let gi = 0; gi < nextGroups.length; gi += 1) {
      const nextGroup = nextGroups[gi];
      if (gi >= current.length) {
        if (canCommit(store, "pushStatGroup")) {
          store.commit!("pushStatGroup", {
            type: nextGroup.type,
            filters: clonePlain(nextGroup.filters ?? [])
          });
          if (nextGroup.value && canCommit(store, "setStatGroupValue")) {
            store.commit!("setStatGroupValue", {
              group: gi,
              value: clonePlain(nextGroup.value)
            });
          }
        } else {
          mutateWithCommit(store, () => {
            current.push({
              type: nextGroup.type,
              filters: [],
              disabled: false,
              ...(nextGroup.value ? { value: clonePlain(nextGroup.value) } : {})
            });
          });
        }
        mutated = true;
      }

      const targetGroup = current[gi];
      if (!targetGroup) continue;
      if (!Array.isArray(targetGroup.filters)) {
        mutateWithCommit(store, () => {
          targetGroup.filters = [];
        });
      }

      let groupComp: ReturnType<typeof findStatGroupComponent> | undefined;
      const nextFilters = nextGroup.filters ?? [];

      for (let fi = targetGroup.filters.length - 1; fi >= 0; fi -= 1) {
        if (fi >= targetGroup.filters.length) continue;
        const existing = targetGroup.filters[fi];
        if (!existing?.id || existing.disabled) continue;
        if (hasMatchingActiveFilter(nextFilters, existing)) continue;

        const beforeLen = targetGroup.filters.length;
        let removed = false;
        if (canCommit(store, "removeStatFilter")) {
          try {
            store.commit!("removeStatFilter", { group: gi, index: fi });
            removed =
              targetGroup.filters.length < beforeLen ||
              !targetGroup.filters[fi] ||
              Boolean(targetGroup.filters[fi].disabled) ||
              !isSameStatFilter(targetGroup.filters[fi], existing);
          } catch {
            removed = false;
          }
        }

        if (!removed) {
          mutateWithCommit(store, () => {
            if (fi < targetGroup.filters.length) {
              targetGroup.filters.splice(fi, 1);
            }
          });
        }
        mutated = true;
      }

      for (let fi = 0; fi < nextFilters.length; fi += 1) {
        const entry = nextFilters[fi];
        if (!entry?.id || entry.disabled) continue;
        if (hasMatchingActiveFilter(targetGroup.filters, entry)) continue;

        let added = false;
        const disabledIdx = targetGroup.filters.findIndex(
          (f) => Boolean(f?.disabled) && isSameStatFilter(f, entry)
        );
        if (disabledIdx !== -1 && canCommit(store, "setStatFilter")) {
          store.commit!("setStatFilter", {
            group: gi,
            index: disabledIdx,
            value: clonePlain(entry)
          });
          added = hasMatchingActiveFilter(targetGroup.filters, entry);
        }

        if (!added && canCommit(store, "setStatFilter")) {
          store.commit!("setStatFilter", {
            group: gi,
            value: clonePlain(entry)
          });
          added = hasMatchingActiveFilter(targetGroup.filters, entry);
          if (!added) {
            store.commit!("setStatFilter", {
              group: gi,
              index: targetGroup.filters.length,
              value: clonePlain(entry)
            });
            added = hasMatchingActiveFilter(targetGroup.filters, entry);
          }
        }

        if (!added) {
          if (groupComp === undefined) {
            groupComp = findStatGroupComponent(gi);
          }
          if (groupComp?.selectFilter) {
            groupComp.selectFilter(
              { id: entry.id, text: entry.id, value: entry.value },
              entry.value
            );
            if (entry.value && groupComp.updateFilter) {
              groupComp.updateFilter(targetGroup.filters.length - 1, entry.value);
            }
            added = hasMatchingActiveFilter(targetGroup.filters, entry);
          }
        }

        if (!added && canCommit(store, "selectFilter")) {
          store.commit!("selectFilter", {
            group: gi,
            filter: entry.id,
            value: entry.value
          });
          if (entry.value && canCommit(store, "updateFilter")) {
            store.commit!("updateFilter", {
              group: gi,
              index: targetGroup.filters.length - 1,
              value: entry.value
            });
          }
          added = hasMatchingActiveFilter(targetGroup.filters, entry);
        }

        if (!added) {
          mutateWithCommit(store, () => {
            targetGroup.filters.push(clonePlain(entry));
          });
        }
        mutated = true;
      }
    }

    if (mutated && hasMutation(store, "setSearchDirty") && typeof store.commit === "function") {
      store.commit("setSearchDirty", undefined);
    }

    // Verify resulting state actually reflects every active expected filter in its target group (never auto-submits)
    const verify = readDraftStatGroups();
    if (!verify.ok) return { ok: false, reason: "unavailable" };
    for (let gi = 0; gi < nextGroups.length; gi += 1) {
      const nextGroup = nextGroups[gi];
      const verifiedGroup = verify.groups[gi];
      if (!verifiedGroup) return { ok: false, reason: "unavailable" };
      const nextFilters = nextGroup.filters ?? [];
      for (const entry of nextFilters) {
        if (!entry?.id || entry.disabled) continue;
        if (!hasMatchingActiveFilter(verifiedGroup.filters, entry)) {
          return { ok: false, reason: "unavailable" };
        }
      }
      for (const existing of verifiedGroup.filters ?? []) {
        if (!existing?.id || existing.disabled) continue;
        if (!hasMatchingActiveFilter(nextFilters, existing)) {
          return { ok: false, reason: "unavailable" };
        }
      }
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

export interface MoveStatFilterParams {
  fromGroup: number;
  fromFilter: number;
  toGroup: number;
  toIndex: number; // insertion slot in target group BEFORE removal (0..toFilters.length)
}

function isWeightedGroupType(type: StatGroup["type"]): boolean {
  return type === "weight" || type === "weight2";
}

function stripWeightFromEntry(entry: StatFilterEntry): void {
  if (!entry.value || typeof entry.value !== "object") return;
  if ("weight" in entry.value) {
    delete entry.value.weight;
  }
  const hasRemainingDefinedKey = Object.values(entry.value).some((v) => v !== undefined);
  if (!hasRemainingDefinedKey) {
    delete entry.value;
  }
}

export function moveStatFilterInVue(params: MoveStatFilterParams): {
  ok: boolean;
  moved: boolean;
  reason?: string;
} {
  const store = getVueStoreFromDom();
  const stats = store ? getStatGroupsRef(store) : null;
  if (!store || !stats) {
    return { ok: false, moved: false, reason: "unavailable" };
  }

  const { fromGroup, fromFilter, toGroup, toIndex } = params;
  if (
    !Number.isInteger(fromGroup) ||
    !Number.isInteger(fromFilter) ||
    !Number.isInteger(toGroup) ||
    !Number.isInteger(toIndex)
  ) {
    return { ok: false, moved: false, reason: "unavailable" };
  }
  if (fromGroup < 0 || fromGroup >= stats.length || toGroup < 0 || toGroup >= stats.length) {
    return { ok: false, moved: false, reason: "unavailable" };
  }

  const srcGroup = stats[fromGroup];
  const dstGroup = stats[toGroup];
  if (!srcGroup || !dstGroup || !Array.isArray(srcGroup.filters)) {
    return { ok: false, moved: false, reason: "unavailable" };
  }
  if (fromFilter < 0 || fromFilter >= srcGroup.filters.length) {
    return { ok: false, moved: false, reason: "unavailable" };
  }

  const dstLen = Array.isArray(dstGroup.filters) ? dstGroup.filters.length : 0;
  const slot = Math.max(0, Math.min(toIndex, dstLen));
  if (fromGroup === toGroup && (slot === fromFilter || slot === fromFilter + 1)) {
    return { ok: true, moved: false };
  }

  const insertIndex = fromGroup === toGroup && slot > fromFilter ? slot - 1 : slot;
  const shouldStripWeight =
    isWeightedGroupType(srcGroup.type) && !isWeightedGroupType(dstGroup.type);

  try {
    let didMove = false;
    if (
      typeof store._withCommit !== "function" &&
      canCommit(store, "removeStatFilter") &&
      canCommit(store, "setStatFilter")
    ) {
      const clonedEntry = clonePlain(srcGroup.filters[fromFilter]);
      if (shouldStripWeight) stripWeightFromEntry(clonedEntry);
      store.commit!("removeStatFilter", { group: fromGroup, index: fromFilter });
      store.commit!("setStatFilter", { group: toGroup, index: insertIndex, value: clonedEntry });
      didMove = true;
    } else {
      mutateWithCommit(store, () => {
        if (!Array.isArray(dstGroup.filters)) {
          dstGroup.filters = [];
        }
        const [movedFilter] = srcGroup.filters.splice(fromFilter, 1);
        if (!movedFilter) return;
        if (shouldStripWeight) stripWeightFromEntry(movedFilter);
        if (insertIndex >= dstGroup.filters.length) {
          dstGroup.filters.push(movedFilter);
        } else {
          dstGroup.filters.splice(insertIndex, 0, movedFilter);
        }
        didMove = true;
      });
    }

    if (!didMove) {
      return { ok: false, moved: false, reason: "unavailable" };
    }

    if (hasMutation(store, "setSearchDirty") && typeof store.commit === "function") {
      store.commit("setSearchDirty", undefined);
    }

    return { ok: true, moved: true };
  } catch {
    return { ok: false, moved: false, reason: "unavailable" };
  }
}

function findOptionTextInStore(
  state: Record<string, unknown> | undefined,
  filterId: "category" | "rarity",
  optionId: string
): string {
  if (!state || !optionId) return "";
  const target = optionId.trim().toLowerCase();
  if (!target) return "";
  const staticState = state.static as Record<string, unknown> | undefined;
  const dataState = state.data as Record<string, unknown> | undefined;
  const sources = [state.filters, staticState?.filters, dataState?.filters];
  for (const groups of sources) {
    if (!Array.isArray(groups)) continue;
    for (const group of groups) {
      if (!group || typeof group !== "object") continue;
      const g = group as { id?: unknown; filters?: unknown };
      if (g.id !== "type_filters" || !Array.isArray(g.filters)) continue;
      for (const def of g.filters) {
        if (!def || typeof def !== "object") continue;
        const f = def as { id?: unknown; option?: { options?: unknown } };
        if (f.id !== filterId || !Array.isArray(f.option?.options)) continue;
        for (const opt of f.option.options) {
          if (!opt || typeof opt !== "object") continue;
          const o = opt as { id?: unknown; text?: unknown };
          if (typeof o.id !== "string" || typeof o.text !== "string") continue;
          if (o.id.trim().toLowerCase() === target) {
            return o.text.trim();
          }
        }
      }
    }
  }
  return "";
}

export function readSearchMetaFromVue(): {
  title: string;
  name: string;
  type: string;
  category: string;
  rarity: string;
} {
  const store = getVueStoreFromDom();
  const state = store?.state as
    | (Record<string, unknown> & {
        persistent?: Record<string, unknown>;
        query?: Record<string, unknown>;
      })
    | undefined;
  const hasQueryFields = (obj: Record<string, unknown> | undefined): boolean => {
    if (!obj || typeof obj !== "object") return false;
    return (
      obj.name !== undefined ||
      obj.type !== undefined ||
      obj.term !== undefined ||
      obj.filters !== undefined
    );
  };
  const persistent = state?.persistent;
  const q: Record<string, unknown> = persistent && hasQueryFields(persistent)
    ? persistent
    : persistent && typeof persistent.query === "object" && persistent.query !== null
      ? (persistent.query as Record<string, unknown>)
      : state?.query && typeof state.query === "object"
        ? state.query
        : {};
  const str = (v: unknown) => {
    if (typeof v === "string") return v.trim();
    if (
      v &&
      typeof v === "object" &&
      "option" in v &&
      typeof (v as { option?: unknown }).option === "string"
    ) {
      return (v as { option: string }).option.trim();
    }
    return "";
  };
  const normalizeOpt = (v: string) => (v.toLowerCase() === "any" ? "" : v);
  const name = str(q.name);
  const type = str(q.type);
  const term = str(q.term);
  const filters = (q.filters && typeof q.filters === "object" ? q.filters : {}) as Record<
    string,
    {
      disabled?: boolean;
      filters?: Record<string, { option?: unknown; disabled?: boolean }>;
    }
  >;
  const typeGroup = filters.type_filters;
  const category =
    typeGroup?.disabled === true || typeGroup?.filters?.category?.disabled === true
      ? ""
      : normalizeOpt(str(typeGroup?.filters?.category?.option));
  const rarity =
    typeGroup?.disabled === true || typeGroup?.filters?.rarity?.disabled === true
      ? ""
      : normalizeOpt(str(typeGroup?.filters?.rarity?.option));
  const categoryLabel = category ? findOptionTextInStore(state, "category", category) : "";
  const rarityLabel = rarity ? findOptionTextInStore(state, "rarity", rarity) : "";
  const title = formatSearchTitle({
    name,
    type,
    term,
    category,
    rarity,
    categoryLabel,
    rarityLabel
  });
  return { title, name, type, category, rarity };
}

export interface VueExtractedItem {
  listingId: string;
  league: string;
  name: string;
  baseType: string;
  typeLine: string;
  rarity: "normal" | "magic" | "rare" | "unique" | "gem" | "currency";
  foil: boolean;
  ilvl: number | null;
  seller: string;
  iconUrl: string | null;
  corrupted: boolean;
  mirrored: boolean;
  fractured: boolean;
  sanctified: boolean;
  unidentified: boolean;
  stats: Array<{ id: string; kind: string; value?: number }>;
}

function mapFrameTypeToRarity(frameType: number | undefined): VueExtractedItem["rarity"] {
  switch (frameType) {
    case 0:
      return "normal";
    case 1:
      return "magic";
    case 2:
      return "rare";
    case 3:
    case 9:
    case 10:
      return "unique";
    case 4:
      return "gem";
    case 5:
      return "currency";
    default:
      return "rare";
  }
}

function findResultObjectOnElement(el: Element): Record<string, unknown> | null {
  const ve = el as VueElementLike;

  // Vue 2 instance + children
  if (ve.__vue__) {
    const queue: VueInstanceLike[] = [ve.__vue__];
    const seen = new Set<VueInstanceLike>();
    while (queue.length > 0 && seen.size < 20) {
      const inst = queue.shift()!;
      if (seen.has(inst)) continue;
      seen.add(inst);
      const candidate = (inst.result ?? inst.item) as Record<string, unknown> | undefined;
      if (candidate && typeof candidate === "object" && ("item" in candidate || "baseType" in candidate || "typeLine" in candidate)) {
        return candidate;
      }
      if (Array.isArray(inst.$children)) queue.push(...inst.$children);
    }
  }

  // Vue 3 parent chain + immediate subTree
  let comp = ve.__vueParentComponent ?? null;
  let depth = 0;
  while (comp && depth < 10) {
    const props = comp.props ?? {};
    const proxy = comp.proxy ?? {};
    const candidate = (props.result ?? proxy.result ?? props.item ?? proxy.item) as
      | Record<string, unknown>
      | undefined;
    if (candidate && typeof candidate === "object" && ("item" in candidate || "baseType" in candidate || "typeLine" in candidate)) {
      return candidate;
    }
    comp = comp.parent ?? null;
    depth += 1;
  }

  return null;
}

function findResultObjectInStore(listingId: string): Record<string, unknown> | null {
  const store = getVueStoreFromDom();
  const state = store?.state as
    | {
        transient?: {
          search?: {
            active?: {
              results?: Array<{ items?: Record<string, Record<string, unknown>> }>;
            };
          };
        };
      }
    | undefined;
  const batches = state?.transient?.search?.active?.results;
  if (!Array.isArray(batches)) return null;
  for (const batch of batches) {
    const candidate = batch?.items?.[listingId];
    if (candidate && typeof candidate === "object") {
      return candidate;
    }
  }
  return null;
}

export function readResultItemFromVue(listingId: string): VueExtractedItem | null {
  const escapedId =
    typeof CSS !== "undefined" && typeof CSS.escape === "function"
      ? CSS.escape(listingId)
      : listingId.replace(/["\\]/g, "\\$&");
  const row = document.querySelector<HTMLElement>(`.row[data-id="${escapedId}"]`);
  const popup = row?.querySelector(".item-popup, .itemPopupContainer") ?? null;
  const resultObj =
    (row ? findResultObjectOnElement(row) : null) ??
    (popup ? findResultObjectOnElement(popup) : null) ??
    findResultObjectInStore(listingId);

  if (!resultObj) return null;
  const item = (resultObj.item && typeof resultObj.item === "object"
    ? resultObj.item
    : resultObj) as Record<string, unknown>;
  const listing = (resultObj.listing && typeof resultObj.listing === "object"
    ? resultObj.listing
    : {}) as Record<string, unknown>;
  const account = (listing.account && typeof listing.account === "object"
    ? listing.account
    : {}) as Record<string, unknown>;
  const extended = (item.extended && typeof item.extended === "object"
    ? item.extended
    : {}) as Record<string, unknown>;
  const hashes = (extended.hashes && typeof extended.hashes === "object"
    ? extended.hashes
    : {}) as Record<string, Array<[string, number[] | null]>>;

  const stats: VueExtractedItem["stats"] = [];
  for (const [kind, entries] of Object.entries(hashes)) {
    if (!Array.isArray(entries)) continue;
    for (const pair of entries) {
      if (!Array.isArray(pair) || typeof pair[0] !== "string") continue;
      stats.push({ id: pair[0], kind });
    }
  }

  const rarity = mapFrameTypeToRarity(typeof item.frameType === "number" ? item.frameType : undefined);
  return {
    listingId,
    league: typeof item.league === "string" ? item.league : "",
    name: typeof item.name === "string" ? item.name : "",
    baseType: typeof item.baseType === "string" ? item.baseType : "",
    typeLine: typeof item.typeLine === "string" ? item.typeLine : "",
    rarity,
    foil: Boolean(item.foilVariation || item.isRelic),
    ilvl: typeof item.ilvl === "number" ? item.ilvl : null,
    seller: typeof account.name === "string" ? account.name : "",
    iconUrl: typeof item.icon === "string" ? item.icon : null,
    corrupted: Boolean(item.corrupted),
    mirrored: Boolean(item.duplicated),
    fractured: Boolean(item.fractured),
    sanctified: Boolean(item.sanctified),
    unidentified: item.identified === false,
    stats
  };
}
