import type { AffixSelection, StatFilterEntry, StatGroup, StatGroupType } from "../services/types";

export type AffixPlanStatus =
  | "complete"
  | "duplicate"
  | "opposite"
  | "invalid"
  | "stale"
  | "openFilters"
  | "runFirst"
  | "unavailable";

export interface TargetGroupOption {
  kind: "existing" | "new-and" | "new-weight";
  index: number; // -1 for new groups
  type: StatGroupType;
  label: string;
  filterCount: number;
}

export interface AffixPlanResult {
  status: AffixPlanStatus;
  groups?: StatGroup[];
  targetGroupIndex?: number;
}

function cloneStatGroups(groups: StatGroup[]): StatGroup[] {
  const parsed = JSON.parse(JSON.stringify(groups)) as StatGroup[];
  return parsed.map((g) => ({
    ...g,
    filters: Array.isArray(g.filters) ? g.filters : []
  }));
}

export function normalizeStatId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  // Trade2 data-field can look like "stat.explicit.stat_448592698|133" or "explicit.stat_448592698|133"
  const withoutPrefix = trimmed.replace(/^stat\./, "");
  if (!/^[a-z_]+\.stat_\d+(?:\|[\w.-]+)?$/i.test(withoutPrefix)) {
    return "";
  }
  return withoutPrefix;
}

export function getStatBaseAndOption(statId: string): {
  type: string;
  hash: string;
  option: string | null;
} {
  const [left, option] = statId.split("|");
  const dotIdx = left.indexOf(".");
  if (dotIdx === -1) {
    return { type: "", hash: left, option: option ?? null };
  }
  return {
    type: left.slice(0, dotIdx),
    hash: left.slice(dotIdx + 1),
    option: option ?? null
  };
}

export function buildTargetGroupOptions(groups: StatGroup[]): TargetGroupOption[] {
  const options: TargetGroupOption[] = [];
  groups.forEach((g, idx) => {
    if (g.disabled) return;
    if (g.type === "and" || g.type === "count" || g.type === "weight" || g.type === "weight2") {
      const name =
        g.type === "and"
          ? "AND"
          : g.type === "count"
            ? "Count"
            : g.type === "weight2"
              ? "Weighted Sum V2"
              : "Weighted Sum";
      const count = g.filters?.length ?? 0;
      options.push({
        kind: "existing",
        index: idx,
        type: g.type,
        label: `${name} group #${idx + 1} (${count})`,
        filterCount: count
      });
    }
  });
  options.push({
    kind: "new-and",
    index: -1,
    type: "and",
    label: "New AND group",
    filterCount: 0
  });
  options.push({
    kind: "new-weight",
    index: -1,
    type: "weight",
    label: "New Weighted Sum group",
    filterCount: 0
  });
  return options;
}

function isSameStat(a: StatFilterEntry, statId: string): boolean {
  const left = getStatBaseAndOption(a.id);
  const right = getStatBaseAndOption(statId);
  if (left.type !== right.type || left.hash !== right.hash) return false;
  const optA = left.option ?? (a.value?.option !== undefined ? String(a.value.option) : null);
  return optA === right.option;
}

function hasOppositeInGroups(
  groups: StatGroup[],
  targetType: StatGroupType,
  statId: string
): boolean {
  for (const g of groups) {
    if (g.disabled) continue;
    const filters = g.filters ?? [];
    if (
      targetType === "not" &&
      (g.type === "and" || g.type === "count" || g.type === "weight" || g.type === "weight2")
    ) {
      if (filters.some((f) => !f.disabled && isSameStat(f, statId))) return true;
    }
    if (targetType !== "not" && g.type === "not") {
      if (filters.some((f) => !f.disabled && isSameStat(f, statId))) return true;
    }
  }
  return false;
}

export function planAffixAddition(params: {
  groups: StatGroup[];
  affix: AffixSelection;
  target: TargetGroupOption;
  weight?: number;
}): AffixPlanResult {
  const statId = normalizeStatId(params.affix.statId);
  if (!statId) return { status: "invalid" };

  const cloned = cloneStatGroups(params.groups);
  const targetType: StatGroupType =
    params.target.kind === "new-and"
      ? "and"
      : params.target.kind === "new-weight"
        ? "weight"
        : params.target.type;
  const isWeight = targetType === "weight" || targetType === "weight2";

  if (isWeight) {
    if (params.weight === undefined || !Number.isFinite(params.weight)) {
      return { status: "invalid" };
    }
  }

  if (hasOppositeInGroups(cloned, targetType, statId)) {
    return { status: "opposite" };
  }

  const entry: StatFilterEntry = {
    id: statId,
    disabled: false,
    ...(isWeight && params.weight !== undefined
      ? { value: { weight: params.weight } }
      : {})
  };

  if (params.target.kind === "new-and") {
    cloned.push({ type: "and", filters: [entry], disabled: false });
    return { status: "complete", groups: cloned, targetGroupIndex: cloned.length - 1 };
  }

  if (params.target.kind === "new-weight") {
    cloned.push({ type: "weight", filters: [entry], disabled: false });
    return { status: "complete", groups: cloned, targetGroupIndex: cloned.length - 1 };
  }

  const group = cloned[params.target.index];
  if (!group || group.disabled) return { status: "invalid" };
  const filters = group.filters ?? (group.filters = []);
  if (filters.some((f) => !f.disabled && isSameStat(f, statId))) {
    return { status: "duplicate" };
  }
  filters.push(entry);
  return { status: "complete", groups: cloned, targetGroupIndex: params.target.index };
}

export function planAffixInclusion(groups: StatGroup[], statIdRaw: string): AffixPlanResult {
  const statId = normalizeStatId(statIdRaw);
  if (!statId) return { status: "invalid" };

  const cloned = cloneStatGroups(groups);
  if (hasOppositeInGroups(cloned, "and", statId)) {
    return { status: "opposite" };
  }

  const andIdx = cloned.findIndex((g) => g.type === "and" && !g.disabled);
  const entry: StatFilterEntry = { id: statId, disabled: false };

  if (andIdx === -1) {
    cloned.push({ type: "and", filters: [entry], disabled: false });
    return { status: "complete", groups: cloned, targetGroupIndex: cloned.length - 1 };
  }

  const group = cloned[andIdx];
  const filters = group.filters ?? (group.filters = []);
  if (filters.some((f) => !f.disabled && isSameStat(f, statId))) {
    return { status: "duplicate" };
  }
  filters.push(entry);
  return { status: "complete", groups: cloned, targetGroupIndex: andIdx };
}

export function planAffixExclusion(groups: StatGroup[], statIdRaw: string): AffixPlanResult {
  const statId = normalizeStatId(statIdRaw);
  if (!statId) return { status: "invalid" };

  const cloned = cloneStatGroups(groups);
  if (hasOppositeInGroups(cloned, "not", statId)) {
    return { status: "opposite" };
  }

  const notIdx = cloned.findIndex((g) => g.type === "not" && !g.disabled);
  const entry: StatFilterEntry = { id: statId, disabled: false };

  if (notIdx === -1) {
    cloned.push({ type: "not", filters: [entry], disabled: false });
    return { status: "complete", groups: cloned, targetGroupIndex: cloned.length - 1 };
  }

  const group = cloned[notIdx];
  const filters = group.filters ?? (group.filters = []);
  if (filters.some((f) => !f.disabled && isSameStat(f, statId))) {
    return { status: "duplicate" };
  }
  filters.push(entry);
  return { status: "complete", groups: cloned, targetGroupIndex: notIdx };
}

export function computeGroupsSignature(groups: StatGroup[]): string {
  return JSON.stringify(
    groups.map((g) => ({
      t: g.type,
      d: Boolean(g.disabled),
      f: (g.filters ?? []).map((f) => ({ id: f.id, d: Boolean(f.disabled), w: f.value?.weight }))
    }))
  );
}
