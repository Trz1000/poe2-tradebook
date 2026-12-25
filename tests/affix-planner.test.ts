import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildTargetGroupOptions,
  normalizeStatId,
  planAffixAddition,
  planAffixExclusion,
  planAffixInclusion
} from "@/lib/features/affix-planner";
import type { StatGroup } from "@/lib/services/types";

const proxyCache = new WeakMap<object, object>();

function makeProxy<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  const existing = proxyCache.get(value as object);
  if (existing) return existing as T;
  const proxy = new Proxy(value as object, {
    get(target, prop, receiver) {
      const val = Reflect.get(target, prop, receiver);
      if (val !== null && typeof val === "object") {
        return makeProxy(val);
      }
      return val;
    }
  });
  proxyCache.set(value as object, proxy);
  return proxy as T;
}

describe("PoE 2 Affix Planner", () => {
  const baseGroups: StatGroup[] = [
    { type: "and", filters: [{ id: "explicit.stat_1" }] },
    { type: "count", filters: [{ id: "explicit.stat_2" }], value: { min: 1 } }
  ];

  it("adds affix to AND, new Weighted Sum, and detects duplicates & opposites", () => {
    const options = buildTargetGroupOptions(baseGroups);
    assert.equal(options.length, 4);

    // Duplicate check
    const dup = planAffixAddition({
      groups: baseGroups,
      affix: { statId: "stat.explicit.stat_1", text: "Test", kind: "explicit", hasOption: false },
      target: options[0]
    });
    assert.equal(dup.status, "duplicate");

    // Add to new weighted sum
    const newWeightOpt = options.find((o) => o.kind === "new-weight")!;
    const weighted = planAffixAddition({
      groups: baseGroups,
      affix: { statId: "explicit.stat_448592698|133", text: "Opt", kind: "explicit", hasOption: true },
      target: newWeightOpt,
      weight: 2.5
    });
    assert.equal(weighted.status, "complete");
    assert.equal(weighted.groups?.length, 3);
    assert.equal(weighted.groups?.[2].type, "weight");
    assert.equal(weighted.groups?.[2].filters[0].value?.weight, 2.5);

    // Opposite check when excluding a stat present in AND
    const opp = planAffixExclusion(baseGroups, "explicit.stat_1");
    assert.equal(opp.status, "opposite");

    // Exclude new stat creates NOT group
    const ex = planAffixExclusion(baseGroups, "explicit.stat_999");
    assert.equal(ex.status, "complete");
    assert.equal(ex.groups?.[2].type, "not");
  });

  it("handles Svelte 5-style Proxy-wrapped groups without throwing DataCloneError", () => {
    const proxied = makeProxy(structuredClone(baseGroups));
    assert.throws(() => structuredClone(proxied), /DataCloneError|could not be cloned/i);

    const options = buildTargetGroupOptions(proxied);
    const added = planAffixAddition({
      groups: proxied,
      affix: { statId: "explicit.stat_777", text: "+10 Life", kind: "explicit", hasOption: false },
      target: options[0]
    });
    assert.equal(added.status, "complete");
    assert.equal(added.groups?.[0].filters.length, 2);
    assert.equal(baseGroups[0].filters.length, 1);

    const excluded = planAffixExclusion(proxied, "explicit.stat_888");
    assert.equal(excluded.status, "complete");
    assert.equal(excluded.groups?.[2].type, "not");
    assert.equal(excluded.groups?.[2].filters[0].id, "explicit.stat_888");
  });

  it("supports weight2 groups, missing filters arrays, and extended stat IDs", () => {
    assert.equal(normalizeStatId("stat.desecrated_mod.stat_123|opt.4-a"), "desecrated_mod.stat_123|opt.4-a");

    const groups: StatGroup[] = [
      { type: "weight2", filters: [{ id: "explicit.stat_50", value: { weight: 1 } }] },
      { type: "and" } as unknown as StatGroup
    ];
    const options = buildTargetGroupOptions(groups);
    assert.equal(options[0].type, "weight2");
    assert.equal(options[0].label, "Weighted Sum V2 group #1 (1)");
    assert.equal(options[1].label, "AND group #2 (0)");

    // weight2 requires finite weight
    const missingWeight = planAffixAddition({
      groups,
      affix: { statId: "explicit.stat_51", text: "Test", kind: "explicit", hasOption: false },
      target: options[0]
    });
    assert.equal(missingWeight.status, "invalid");

    const addedWeight2 = planAffixAddition({
      groups,
      affix: { statId: "explicit.stat_51", text: "Test", kind: "explicit", hasOption: false },
      target: options[0],
      weight: 3
    });
    assert.equal(addedWeight2.status, "complete");
    assert.equal(addedWeight2.groups?.[0].filters[1].value?.weight, 3);

    // Opposite check against weight2
    const opp = planAffixExclusion(groups, "explicit.stat_50");
    assert.equal(opp.status, "opposite");

    // Adding to group with missing filters array initializes it cleanly
    const addedMissing = planAffixAddition({
      groups,
      affix: { statId: "explicit.stat_52", text: "Test", kind: "explicit", hasOption: false },
      target: options[1]
    });
    assert.equal(addedMissing.status, "complete");
    assert.equal(addedMissing.groups?.[1].filters.length, 1);
  });

  it("planAffixInclusion adds to first active AND, creates new AND when none active, detects duplicates/opposites, and handles Proxy groups", () => {
    // Adds to first active AND (skipping disabled AND)
    const withDisabledAnd: StatGroup[] = [
      { type: "and", disabled: true, filters: [{ id: "explicit.stat_10" }] },
      { type: "count", filters: [{ id: "explicit.stat_11" }], value: { min: 1 } },
      { type: "and", disabled: false, filters: [{ id: "explicit.stat_12" }] },
      { type: "and", disabled: false, filters: [{ id: "explicit.stat_13" }] },
      { type: "not", disabled: false, filters: [{ id: "explicit.stat_14" }] }
    ];
    const added = planAffixInclusion(withDisabledAnd, "stat.explicit.stat_20");
    assert.equal(added.status, "complete");
    assert.equal(added.targetGroupIndex, 2);
    assert.equal(added.groups?.[2].filters.length, 2);
    assert.deepEqual(added.groups?.[2].filters[1], { id: "explicit.stat_20", disabled: false });
    assert.equal(withDisabledAnd[2].filters.length, 1);

    // Duplicate in first active AND
    const dup = planAffixInclusion(withDisabledAnd, "explicit.stat_12");
    assert.equal(dup.status, "duplicate");

    // Opposite in active NOT
    const opp = planAffixInclusion(withDisabledAnd, "explicit.stat_14");
    assert.equal(opp.status, "opposite");

    // Invalid stat ID
    const invalid = planAffixInclusion(withDisabledAnd, "not-a-stat");
    assert.equal(invalid.status, "invalid");

    // Creates new AND when no active AND exists (only disabled AND + NOT)
    const onlyDisabledAnd: StatGroup[] = [
      { type: "and", disabled: true, filters: [{ id: "explicit.stat_1" }] },
      { type: "not", disabled: false, filters: [{ id: "explicit.stat_2" }] }
    ];
    const created = planAffixInclusion(onlyDisabledAnd, "explicit.stat_30|7");
    assert.equal(created.status, "complete");
    assert.equal(created.targetGroupIndex, 2);
    assert.deepEqual(created.groups?.[2], {
      type: "and",
      disabled: false,
      filters: [{ id: "explicit.stat_30|7", disabled: false }]
    });

    // Empty groups creates first AND group
    const fromEmpty = planAffixInclusion([], "explicit.stat_40");
    assert.equal(fromEmpty.status, "complete");
    assert.equal(fromEmpty.targetGroupIndex, 0);
    assert.equal(fromEmpty.groups?.[0].type, "and");

    // Proxy-wrapped groups work without throwing DataCloneError
    const proxied = makeProxy(structuredClone(withDisabledAnd));
    assert.throws(() => structuredClone(proxied), /DataCloneError|could not be cloned/i);
    const proxiedResult = planAffixInclusion(proxied, "explicit.stat_99");
    assert.equal(proxiedResult.status, "complete");
    assert.equal(proxiedResult.targetGroupIndex, 2);
    assert.equal(proxiedResult.groups?.[2].filters[1].id, "explicit.stat_99");
  });
});
