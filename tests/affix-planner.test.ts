import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildTargetGroupOptions,
  getAffixFilterState,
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

    // Excluding a stat present in AND moves it to a new NOT group
    const movedToNot = planAffixExclusion(baseGroups, "explicit.stat_1");
    assert.equal(movedToNot.status, "complete");
    assert.equal(movedToNot.moved, true);
    assert.equal(movedToNot.targetGroupIndex, 2);
    assert.deepEqual(movedToNot.groups?.[0], { type: "and", filters: [] });
    assert.deepEqual(movedToNot.groups?.[2], {
      type: "not",
      disabled: false,
      filters: [{ id: "explicit.stat_1", disabled: false }]
    });
    // Does not mutate input
    assert.equal(baseGroups[0].filters.length, 1);

    // Exclude new stat creates NOT group without setting moved
    const ex = planAffixExclusion(baseGroups, "explicit.stat_999");
    assert.equal(ex.status, "complete");
    assert.equal("moved" in ex, false);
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

  it("planAffixInclusion adds to first active AND, creates new AND when none active, detects duplicates, moves from NOT, and handles Proxy groups", () => {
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
    assert.equal("moved" in added, false);
    assert.equal(added.targetGroupIndex, 2);
    assert.equal(added.groups?.[2].filters.length, 2);
    assert.deepEqual(added.groups?.[2].filters[1], { id: "explicit.stat_20", disabled: false });
    assert.equal(withDisabledAnd[2].filters.length, 1);

    // Duplicate in first active AND
    const dup = planAffixInclusion(withDisabledAnd, "explicit.stat_12");
    assert.equal(dup.status, "duplicate");

    // Move from active NOT to first active AND
    const movedFromNot = planAffixInclusion(withDisabledAnd, "explicit.stat_14");
    assert.equal(movedFromNot.status, "complete");
    assert.equal(movedFromNot.moved, true);
    assert.equal(movedFromNot.targetGroupIndex, 2);
    assert.deepEqual(movedFromNot.groups?.[4], { type: "not", disabled: false, filters: [] });
    assert.deepEqual(movedFromNot.groups?.[2].filters[1], {
      id: "explicit.stat_14",
      disabled: false
    });
    assert.equal(withDisabledAnd[4].filters.length, 1);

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

  it("getAffixFilterState reports active AND/NOT membership, ignores disabled groups/filters, and handles option IDs", () => {
    const groups: StatGroup[] = [
      {
        type: "and",
        disabled: false,
        filters: [
          { id: "explicit.stat_10", disabled: false },
          { id: "explicit.stat_11", disabled: true },
          { id: "explicit.stat_20", value: { option: 133 }, disabled: false }
        ]
      },
      {
        type: "and",
        disabled: true,
        filters: [{ id: "explicit.stat_12", disabled: false }]
      },
      {
        type: "not",
        disabled: false,
        filters: [
          { id: "explicit.stat_30", disabled: false },
          { id: "explicit.stat_31", disabled: true }
        ]
      },
      {
        type: "not",
        disabled: true,
        filters: [{ id: "explicit.stat_32", disabled: false }]
      },
      {
        type: "count",
        disabled: false,
        filters: [{ id: "explicit.stat_40", disabled: false }]
      }
    ];

    assert.deepEqual(getAffixFilterState(groups, "stat.explicit.stat_10"), {
      inAnd: true,
      inNot: false
    });
    assert.deepEqual(getAffixFilterState(groups, "explicit.stat_11"), {
      inAnd: false,
      inNot: false
    });
    assert.deepEqual(getAffixFilterState(groups, "explicit.stat_12"), {
      inAnd: false,
      inNot: false
    });
    assert.deepEqual(getAffixFilterState(groups, "stat.explicit.stat_20|133"), {
      inAnd: true,
      inNot: false
    });
    assert.deepEqual(getAffixFilterState(groups, "explicit.stat_20|999"), {
      inAnd: false,
      inNot: false
    });
    assert.deepEqual(getAffixFilterState(groups, "explicit.stat_30"), {
      inAnd: false,
      inNot: true
    });
    assert.deepEqual(getAffixFilterState(groups, "explicit.stat_31"), {
      inAnd: false,
      inNot: false
    });
    assert.deepEqual(getAffixFilterState(groups, "explicit.stat_32"), {
      inAnd: false,
      inNot: false
    });
    assert.deepEqual(getAffixFilterState(groups, "explicit.stat_40"), {
      inAnd: false,
      inNot: false
    });
    assert.deepEqual(getAffixFilterState(groups, "not-a-stat"), {
      inAnd: false,
      inNot: false
    });
    assert.deepEqual(getAffixFilterState(groups, ""), {
      inAnd: false,
      inNot: false
    });

    // Stat present in both active AND and active NOT returns both true
    const bothGroups: StatGroup[] = [
      { type: "and", filters: [{ id: "explicit.stat_99" }] },
      { type: "not", filters: [{ id: "explicit.stat_99" }] }
    ];
    assert.deepEqual(getAffixFilterState(bothGroups, "stat.explicit.stat_99"), {
      inAnd: true,
      inNot: true
    });
  });

  it("handles bidirectional AND <-> NOT moves across existing/new groups, options, values, duplicates, disabled entries, and count/weight/weight2 protection", () => {
    // AND -> NOT using existing active NOT (keeps empty AND intact)
    const andToExistingNot: StatGroup[] = [
      { type: "and", disabled: false, filters: [{ id: "explicit.stat_1", value: { min: 50 }, disabled: false }] },
      { type: "not", disabled: false, filters: [{ id: "explicit.stat_2", disabled: false }] }
    ];
    const exExisting = planAffixExclusion(andToExistingNot, "explicit.stat_1");
    assert.equal(exExisting.status, "complete");
    assert.equal(exExisting.moved, true);
    assert.equal(exExisting.targetGroupIndex, 1);
    assert.deepEqual(exExisting.groups?.[0].filters, []);
    // Moving a filter with min: 50 produces clean { id, disabled: false } without stale min/max
    assert.deepEqual(exExisting.groups?.[1].filters[1], {
      id: "explicit.stat_1",
      disabled: false
    });

    // NOT -> AND creating a new AND group when none active (keeps empty NOT intact)
    const notOnly: StatGroup[] = [
      { type: "not", disabled: false, filters: [{ id: "explicit.stat_5", value: { max: 20 }, disabled: false }] }
    ];
    const addNewAnd = planAffixInclusion(notOnly, "explicit.stat_5");
    assert.equal(addNewAnd.status, "complete");
    assert.equal(addNewAnd.moved, true);
    assert.equal(addNewAnd.targetGroupIndex, 1);
    assert.deepEqual(addNewAnd.groups?.[0].filters, []);
    assert.deepEqual(addNewAnd.groups?.[1], {
      type: "and",
      disabled: false,
      filters: [{ id: "explicit.stat_5", disabled: false }]
    });

    // Option stats match value.option vs |option and preserve different options
    const withOptions: StatGroup[] = [
      {
        type: "and",
        disabled: false,
        filters: [
          { id: "explicit.stat_200", value: { option: 133 }, disabled: false },
          { id: "explicit.stat_200", value: { option: 999 }, disabled: false }
        ]
      }
    ];
    const moveOpt = planAffixExclusion(withOptions, "stat.explicit.stat_200|133");
    assert.equal(moveOpt.status, "complete");
    assert.equal(moveOpt.moved, true);
    assert.equal(moveOpt.targetGroupIndex, 1);
    assert.deepEqual(moveOpt.groups?.[0].filters, [
      { id: "explicit.stat_200", value: { option: 999 }, disabled: false }
    ]);
    assert.deepEqual(moveOpt.groups?.[1].filters, [
      { id: "explicit.stat_200|133", disabled: false }
    ]);

    // Multiple active AND groups / multiple active NOT groups: removes from all active opposite groups
    // and detects duplicate in non-first active group
    const multiGroups: StatGroup[] = [
      { type: "and", disabled: false, filters: [{ id: "explicit.stat_10", disabled: false }] },
      { type: "and", disabled: false, filters: [{ id: "explicit.stat_10", disabled: false }, { id: "explicit.stat_11", disabled: false }] },
      { type: "not", disabled: false, filters: [{ id: "explicit.stat_20", disabled: false }] },
      { type: "not", disabled: false, filters: [{ id: "explicit.stat_20", disabled: false }, { id: "explicit.stat_21", disabled: false }] }
    ];
    const dupNonFirstAnd = planAffixInclusion(multiGroups, "explicit.stat_11");
    assert.equal(dupNonFirstAnd.status, "duplicate");
    const dupNonFirstNot = planAffixExclusion(multiGroups, "explicit.stat_21");
    assert.equal(dupNonFirstNot.status, "duplicate");

    const moveAllAndToNot = planAffixExclusion(multiGroups, "explicit.stat_10");
    assert.equal(moveAllAndToNot.status, "complete");
    assert.equal(moveAllAndToNot.moved, true);
    assert.equal(moveAllAndToNot.targetGroupIndex, 2);
    assert.deepEqual(moveAllAndToNot.groups?.[0].filters, []);
    assert.deepEqual(moveAllAndToNot.groups?.[1].filters, [{ id: "explicit.stat_11", disabled: false }]);
    assert.deepEqual(moveAllAndToNot.groups?.[2].filters[1], { id: "explicit.stat_10", disabled: false });

    const moveAllNotToAnd = planAffixInclusion(multiGroups, "explicit.stat_20");
    assert.equal(moveAllNotToAnd.status, "complete");
    assert.equal(moveAllNotToAnd.moved, true);
    assert.equal(moveAllNotToAnd.targetGroupIndex, 0);
    assert.deepEqual(moveAllNotToAnd.groups?.[2].filters, []);
    assert.deepEqual(moveAllNotToAnd.groups?.[3].filters, [{ id: "explicit.stat_21", disabled: false }]);
    assert.deepEqual(moveAllNotToAnd.groups?.[0].filters[1], { id: "explicit.stat_20", disabled: false });

    // Stat present in BOTH active AND and active NOT
    const bothActive: StatGroup[] = [
      { type: "and", disabled: false, filters: [{ id: "explicit.stat_77", disabled: false }] },
      { type: "not", disabled: false, filters: [{ id: "explicit.stat_77", disabled: false }] }
    ];
    const exBoth = planAffixExclusion(bothActive, "explicit.stat_77");
    assert.equal(exBoth.status, "complete");
    assert.equal(exBoth.moved, true);
    assert.equal(exBoth.targetGroupIndex, 1);
    assert.deepEqual(exBoth.groups?.[0].filters, []);
    assert.equal(exBoth.groups?.[1].filters.length, 1);

    const addBoth = planAffixInclusion(bothActive, "explicit.stat_77");
    assert.equal(addBoth.status, "complete");
    assert.equal(addBoth.moved, true);
    assert.equal(addBoth.targetGroupIndex, 0);
    assert.equal(addBoth.groups?.[0].filters.length, 1);
    assert.deepEqual(addBoth.groups?.[1].filters, []);

    // Disabled groups and disabled filters are untouched and do not set moved
    const withDisabled: StatGroup[] = [
      {
        type: "and",
        disabled: false,
        filters: [{ id: "explicit.stat_30", disabled: true }]
      },
      {
        type: "and",
        disabled: true,
        filters: [{ id: "explicit.stat_30", disabled: false }]
      },
      {
        type: "not",
        disabled: false,
        filters: [{ id: "explicit.stat_31", disabled: true }]
      },
      {
        type: "not",
        disabled: true,
        filters: [{ id: "explicit.stat_31", disabled: false }]
      }
    ];
    const exDisabled = planAffixExclusion(withDisabled, "explicit.stat_30");
    assert.equal(exDisabled.status, "complete");
    assert.equal("moved" in exDisabled, false);
    assert.deepEqual(exDisabled.groups?.[0].filters, [{ id: "explicit.stat_30", disabled: true }]);
    assert.deepEqual(exDisabled.groups?.[1].filters, [{ id: "explicit.stat_30", disabled: false }]);

    const addDisabled = planAffixInclusion(withDisabled, "explicit.stat_31");
    assert.equal(addDisabled.status, "complete");
    assert.equal("moved" in addDisabled, false);
    assert.deepEqual(addDisabled.groups?.[2].filters, [{ id: "explicit.stat_31", disabled: true }]);
    assert.deepEqual(addDisabled.groups?.[3].filters, [{ id: "explicit.stat_31", disabled: false }]);

    // Stat in active count / weight / weight2 (including when also in AND) still returns opposite without mutating AND
    for (const protectedType of ["count", "weight", "weight2"] as const) {
      const protectedGroups: StatGroup[] = [
        { type: "and", disabled: false, filters: [{ id: "explicit.stat_88", disabled: false }] },
        { type: protectedType, disabled: false, filters: [{ id: "explicit.stat_88", disabled: false }] }
      ];
      const res = planAffixExclusion(protectedGroups, "explicit.stat_88");
      assert.deepEqual(res, { status: "opposite" });
      assert.equal(protectedGroups[0].filters.length, 1);
    }
  });
});
