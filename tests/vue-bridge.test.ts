import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import {
  applyDraftStatGroups,
  moveStatFilterInVue,
  readDraftStatGroups,
  readResultItemFromVue,
  readSearchMetaFromVue
} from "@/lib/trade/vue-bridge";
import type { StatFilterEntry, StatGroup } from "@/lib/services/types";

const reactiveCache = new WeakMap<object, object>();

function makeReactive<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  const existing = reactiveCache.get(value as object);
  if (existing) return existing as T;
  const proxy = new Proxy(value as object, {
    get(target, prop, receiver) {
      const val = Reflect.get(target, prop, receiver);
      if (val !== null && typeof val === "object") {
        return makeReactive(val);
      }
      return val;
    }
  });
  reactiveCache.set(value as object, proxy);
  return proxy as T;
}

function withDom(html: string, winExtra: Record<string, unknown>, fn: (document: Document) => void): void {
  const { document } = parseHTML(html);
  const prevDoc = globalThis.document;
  const prevWin = (globalThis as unknown as { window?: unknown }).window;
  (globalThis as unknown as { document: Document }).document = document;
  (globalThis as unknown as { window: Record<string, unknown> }).window = winExtra;
  try {
    fn(document);
  } finally {
    (globalThis as unknown as { document: Document | undefined }).document = prevDoc;
    (globalThis as unknown as { window: unknown }).window = prevWin;
  }
}

interface CommitRecord {
  type: string;
  payload: unknown;
}

function createVuexMockStore(
  initialStats: StatGroup[],
  options?: {
    strict?: boolean;
    splitOption?: boolean;
    ignorePushFilters?: boolean;
    useQueryStats?: boolean;
  }
) {
  const commits: CommitRecord[] = [];
  let inCommit = false;
  const stats = initialStats;

  const guardStrict = <T>(fn: () => T): T => {
    if (options?.strict && !inCommit) {
      throw new Error("[vuex] do not mutate vuex store state outside mutation handlers.");
    }
    return fn();
  };

  const makeStrictArray = (arr: StatFilterEntry[]): StatFilterEntry[] => {
    if (!options?.strict) return arr;
    return new Proxy(arr, {
      get(target, prop, receiver) {
        const val = Reflect.get(target, prop, receiver);
        if (prop === "push" || prop === "splice" || prop === "pop") {
          return (...args: unknown[]) => guardStrict(() => (val as (...a: unknown[]) => unknown).apply(target, args));
        }
        return val;
      },
      set(target, prop, val, receiver) {
        return guardStrict(() => Reflect.set(target, prop, val, receiver));
      }
    });
  };

  const makeStrictGroup = (g: StatGroup): StatGroup => {
    const wrapped = { ...g, filters: makeStrictArray(g.filters ?? []) };
    if (!options?.strict) return wrapped;
    return new Proxy(wrapped, {
      set(target, prop, val, receiver) {
        return guardStrict(() => Reflect.set(target, prop, val, receiver));
      }
    });
  };

  const wrappedStats = options?.strict
    ? new Proxy(stats.map(makeStrictGroup), {
        get(target, prop, receiver) {
          const val = Reflect.get(target, prop, receiver);
          if (prop === "push" || prop === "splice") {
            return (...args: unknown[]) =>
              guardStrict(() =>
                (val as (...a: unknown[]) => unknown).apply(
                  target,
                  args.map((a) => makeStrictGroup(a as StatGroup))
                )
              );
          }
          return val;
        },
        set(target, prop, val, receiver) {
          return guardStrict(() => Reflect.set(target, prop, val, receiver));
        }
      })
    : stats;

  const normalizeForStore = (entry: StatFilterEntry): StatFilterEntry => {
    if (options?.splitOption && entry.id.includes("|")) {
      const [base, opt] = entry.id.split("|");
      return {
        ...entry,
        id: base,
        value: { ...(entry.value ?? {}), option: Number(opt) }
      };
    }
    return entry;
  };

  const rawState = options?.useQueryStats
    ? { query: { stats: wrappedStats } }
    : { persistent: { stats: wrappedStats } };

  const store = {
    state: makeReactive(rawState) as Record<string, unknown>,
    _mutations: {
      pushStatGroup: [() => {}],
      setStatFilter: [() => {}],
      setStatGroupValue: [() => {}],
      setSearchDirty: [() => {}]
    } as Record<string, unknown>,
    _withCommit(fn: () => void) {
      const prev = inCommit;
      inCommit = true;
      try {
        fn();
      } finally {
        inCommit = prev;
      }
    },
    commit(type: string, payload?: unknown) {
      commits.push({ type, payload });
      const targetStats = (options?.useQueryStats
        ? ((rawState as { query: { stats: StatGroup[] } }).query.stats)
        : ((rawState as { persistent: { stats: StatGroup[] } }).persistent.stats));
      store._withCommit(() => {
        if (type === "pushStatGroup") {
          const p = payload as { type: StatGroup["type"]; filters?: StatFilterEntry[] };
          const filters = options?.ignorePushFilters ? [] : (p.filters ?? []).map(normalizeForStore);
          targetStats.push({ type: p.type, filters, disabled: false });
        } else if (type === "setStatFilter") {
          const p = payload as { group: number; index?: number; value: StatFilterEntry };
          const group = targetStats[p.group];
          if (!group) return;
          const nextEntry = normalizeForStore(p.value);
          if (typeof p.index === "number" && p.index < group.filters.length) {
            group.filters[p.index] = nextEntry;
          } else {
            group.filters.push(nextEntry);
          }
        } else if (type === "setStatGroupValue") {
          const p = payload as { group: number; value: { min?: number; max?: number } };
          const group = targetStats[p.group];
          if (group) group.value = p.value;
        }
      });
    },
    getStats(): StatGroup[] {
      return options?.useQueryStats
        ? (rawState as { query: { stats: StatGroup[] } }).query.stats
        : (rawState as { persistent: { stats: StatGroup[] } }).persistent.stats;
    },
    commits
  };

  return store;
}

describe("PoE 2 Vue Bridge (Vue 3 & Vue 2)", () => {
  it("discovers Vue 3 store on #trade and #app even when window.app is a DOM element", () => {
    for (const mountId of ["trade", "app"]) {
      const store = createVuexMockStore([{ type: "and", filters: [{ id: "explicit.stat_1" }] }]);
      withDom(
        `<!doctype html><html><body><div id="${mountId}"><div class="search-bar search-advanced-hidden"></div></div></body></html>`,
        {},
        (document) => {
          const root = document.getElementById(mountId)! as Element & {
            __vue_app__?: unknown;
          };
          // Simulate browser global named after element id="app"
          (globalThis as unknown as { window: Record<string, unknown> }).window.app = root;
          root.__vue_app__ = { config: { globalProperties: { $store: store } } };

          const draft = readDraftStatGroups();
          assert.equal(draft.ok, true);
          assert.deepEqual(draft.groups, [{ type: "and", filters: [{ id: "explicit.stat_1" }] }]);
        }
      );
    }
  });

  it("discovers Vue 3 store via _context.provides string Ref and Symbol-keyed Vuex 4 provide", () => {
    const refStore = createVuexMockStore([{ type: "and", filters: [{ id: "explicit.stat_10" }] }]);
    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
      const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
      root.__vue_app__ = {
        _context: {
          provides: {
            store: { __v_isRef: true, value: refStore }
          }
        }
      };
      const draft = readDraftStatGroups();
      assert.equal(draft.ok, true);
      assert.equal(draft.groups[0].filters[0].id, "explicit.stat_10");
    });

    const symStore = createVuexMockStore([{ type: "and", filters: [{ id: "explicit.stat_20" }] }]);
    const symKey = Symbol("vuex");
    withDom(`<!doctype html><html><body><div id="app" data-v-app></div></body></html>`, {}, (document) => {
      const root = document.getElementById("app")! as Element & { __vue_app__?: unknown };
      root.__vue_app__ = {
        _context: {
          provides: {
            [symKey]: symStore
          }
        }
      };
      const draft = readDraftStatGroups();
      assert.equal(draft.ok, true);
      assert.equal(draft.groups[0].filters[0].id, "explicit.stat_20");
    });
  });

  it("reads and applies Proxy-wrapped Vue 3 state while the filter panel is collapsed", () => {
    const store = createVuexMockStore([{ type: "and", filters: [{ id: "explicit.stat_1" }] }], {
      ignorePushFilters: true,
      splitOption: true
    });
    assert.throws(() => structuredClone(store.state), /DataCloneError|could not be cloned/i);

    withDom(
      `<!doctype html><html><body><div id="trade"><div class="search-bar search-advanced-hidden"></div></div></body></html>`,
      {},
      (document) => {
        const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
        root.__vue_app__ = { config: { globalProperties: { $store: store } } };

        const draft = readDraftStatGroups();
        assert.equal(draft.ok, true);

        const next: StatGroup[] = [
          {
            type: "and",
            filters: [{ id: "explicit.stat_1" }, { id: "explicit.stat_448592698|133", disabled: false }]
          },
          {
            type: "weight",
            value: { min: 5 },
            filters: [{ id: "explicit.stat_77", value: { weight: 2 }, disabled: false }]
          }
        ];

        const applied = applyDraftStatGroups(next);
        assert.equal(applied.ok, true);

        const commitTypes = store.commits.map((c) => c.type);
        assert.ok(commitTypes.includes("setStatFilter"));
        assert.ok(commitTypes.includes("pushStatGroup"));
        assert.ok(commitTypes.includes("setStatGroupValue"));
        assert.equal(commitTypes[commitTypes.length - 1], "setSearchDirty");
        assert.equal(store.commits[store.commits.length - 1].payload, undefined);

        const stats = store.getStats();
        assert.deepEqual(stats[0].filters[1], {
          id: "explicit.stat_448592698",
          value: { option: 133 },
          disabled: false
        });
        assert.deepEqual(stats[1].value, { min: 5 });
        assert.equal(stats[1].filters[0].value?.weight, 2);
      }
    );
  });

  it("re-enables a disabled matching filter in place using setStatFilter with index", () => {
    const store = createVuexMockStore([
      {
        type: "and",
        filters: [
          { id: "explicit.stat_1", disabled: false },
          { id: "explicit.stat_448592698", value: { option: 133 }, disabled: true }
        ]
      }
    ]);

    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
      const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
      root.__vue_app__ = { config: { globalProperties: { $store: store } } };

      const applied = applyDraftStatGroups([
        {
          type: "and",
          filters: [
            { id: "explicit.stat_1", disabled: false },
            { id: "explicit.stat_448592698|133", disabled: false }
          ]
        }
      ]);
      assert.equal(applied.ok, true);
      assert.equal(store.getStats()[0].filters.length, 2);
      assert.equal(store.getStats()[0].filters[1].disabled, false);
      assert.deepEqual(store.commits[0], {
        type: "setStatFilter",
        payload: { group: 0, index: 1, value: { id: "explicit.stat_448592698|133", disabled: false } }
      });
      assert.equal(store.commits[1].type, "setSearchDirty");
    });
  });

  it("uses _withCommit for fallback mutations in Vuex strict mode", () => {
    const store = createVuexMockStore([{ type: "and", filters: [{ id: "explicit.stat_1" }] }], {
      strict: true
    });
    // Force fallback direct mutation path by clearing _mutations
    store._mutations = {};

    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
      const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
      root.__vue_app__ = { config: { globalProperties: { $store: store } } };

      const applied = applyDraftStatGroups([
        { type: "and", filters: [{ id: "explicit.stat_1" }, { id: "explicit.stat_2", disabled: false }] },
        { type: "not", filters: [{ id: "explicit.stat_3", disabled: false }] }
      ]);
      assert.equal(applied.ok, true);
      assert.equal(store.getStats()[0].filters.length, 2);
      assert.equal(store.getStats()[1].type, "not");
      assert.equal(store.getStats()[1].filters[0].id, "explicit.stat_3");
    });
  });

  it("supports Vue 2 legacy window.app.$store and el.__vue__.$store fallback", () => {
    const winStore = createVuexMockStore([{ type: "and", filters: [{ id: "explicit.stat_100" }] }]);
    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, { app: { $store: winStore } }, () => {
      const draft = readDraftStatGroups();
      assert.equal(draft.ok, true);
      assert.equal(draft.groups[0].filters[0].id, "explicit.stat_100");
    });

    const elStore = createVuexMockStore([{ type: "and", filters: [{ id: "explicit.stat_200" }] }], {
      useQueryStats: true
    });
    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
      const trade = document.getElementById("trade")! as Element & { __vue__?: unknown };
      trade.__vue__ = { $store: elStore };
      const draft = readDraftStatGroups();
      assert.equal(draft.ok, true);
      assert.equal(draft.groups[0].filters[0].id, "explicit.stat_200");
    });
  });

  it("reads search meta with string and { option } shapes", () => {
    const store = {
      state: {
        persistent: {
          name: { option: "Mageblood" },
          type: "Utility Belt",
          filters: {
            type_filters: {
              filters: {
                category: { option: "accessory.belt" },
                rarity: { option: "unique" }
              }
            }
          }
        }
      }
    };
    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
      const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
      root.__vue_app__ = { config: { globalProperties: { $store: store } } };

      const meta = readSearchMetaFromVue();
      assert.deepEqual(meta, {
        title: "Mageblood Utility Belt",
        name: "Mageblood",
        type: "Utility Belt",
        category: "accessory.belt",
        rarity: "unique"
      });
    });
  });

  it("formats category, rarity, type, term, foil, disabled, any, store-label, and nested query search meta cleanly", () => {
    const readWithState = (state: Record<string, unknown>) => {
      let result: ReturnType<typeof readSearchMetaFromVue> | undefined;
      withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
        const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
        root.__vue_app__ = { config: { globalProperties: { $store: { state } } } };
        result = readSearchMetaFromVue();
      });
      return result!;
    };

    const categoryCases: Array<[string, string | undefined, string]> = [
      ["armour.boots", "nonunique", "Boots · Non-Unique"],
      ["weapon.dagger", "nonunique", "Dagger · Non-Unique"],
      ["accessory.ring", "nonunique", "Ring · Non-Unique"],
      ["armour.boots", undefined, "Boots"],
      ["armour.chest", "rare", "Body Armour · Rare"],
      ["weapon.warstaff", "nonunique", "Quarterstaff · Non-Unique"],
      ["armour.shield", undefined, "Shield"],
      ["jewel", undefined, "Jewel"],
      ["currency.socketable", undefined, "Augment"],
      ["map.bosskey", undefined, "Pinnacle Key"],
      ["map.fragment", undefined, "Map Fragment"]
    ];

    for (const [category, rarity, expectedTitle] of categoryCases) {
      const filters: Record<string, { option: string }> = { category: { option: category } };
      if (rarity) filters.rarity = { option: rarity };
      const meta = readWithState({
        persistent: { filters: { type_filters: { filters } } }
      });
      assert.deepEqual(meta, {
        title: expectedTitle,
        name: "",
        type: "",
        category,
        rarity: rarity ?? ""
      });
    }

    // type + rarity / type only
    assert.equal(
      readWithState({
        persistent: {
          type: "Portent Amulet",
          filters: { type_filters: { filters: { rarity: { option: "nonunique" } } } }
        }
      }).title,
      "Portent Amulet · Non-Unique"
    );
    assert.equal(
      readWithState({ persistent: { type: "Portent Amulet" } }).title,
      "Portent Amulet"
    );

    // name + type + uniquefoil
    assert.deepEqual(
      readWithState({
        persistent: {
          name: { option: "Mageblood" },
          type: "Utility Belt",
          filters: {
            type_filters: {
              filters: {
                category: { option: "accessory.belt" },
                rarity: { option: "uniquefoil" }
              }
            }
          }
        }
      }),
      {
        title: "Mageblood Utility Belt · Foil",
        name: "Mageblood",
        type: "Utility Belt",
        category: "accessory.belt",
        rarity: "uniquefoil"
      }
    );

    // term fallback with and without rarity
    assert.equal(
      readWithState({
        persistent: {
          term: "Astramentis",
          filters: { type_filters: { filters: { rarity: { option: "unique" } } } }
        }
      }).title,
      "Astramentis · Unique"
    );
    assert.equal(readWithState({ persistent: { term: "Astramentis" } }).title, "Astramentis");

    // rarity only
    for (const [rarity, expectedTitle] of [
      ["unique", "Unique"],
      ["nonunique", "Non-Unique"],
      ["uniquefoil", "Unique (Foil)"]
    ] as const) {
      assert.equal(
        readWithState({
          persistent: { filters: { type_filters: { filters: { rarity: { option: rarity } } } } }
        }).title,
        expectedTitle
      );
    }

    // type_filters.disabled: true ignores both category and rarity
    assert.deepEqual(
      readWithState({
        persistent: {
          filters: {
            type_filters: {
              disabled: true,
              filters: {
                category: { option: "armour.boots" },
                rarity: { option: "nonunique" }
              }
            }
          }
        }
      }),
      { title: "", name: "", type: "", category: "", rarity: "" }
    );

    // per-filter disabled: true and "any" ignored cleanly
    assert.deepEqual(
      readWithState({
        persistent: {
          filters: {
            type_filters: {
              filters: {
                category: { option: "armour.boots", disabled: true },
                rarity: { option: "rare" }
              }
            }
          }
        }
      }),
      { title: "Rare", name: "", type: "", category: "", rarity: "rare" }
    );
    assert.deepEqual(
      readWithState({
        persistent: {
          filters: {
            type_filters: {
              filters: {
                category: { option: "armour.boots" },
                rarity: { option: "Any", disabled: false }
              }
            }
          }
        }
      }),
      { title: "Boots", name: "", type: "", category: "armour.boots", rarity: "" }
    );
    assert.deepEqual(
      readWithState({
        persistent: {
          filters: {
            type_filters: {
              filters: {
                category: { option: "any" },
                rarity: { option: "any" }
              }
            }
          }
        }
      }),
      { title: "", name: "", type: "", category: "", rarity: "" }
    );

    // Unknown option ID resolved from live store.state.filters & store.state.static.filters
    assert.equal(
      readWithState({
        persistent: {
          filters: {
            type_filters: {
              filters: {
                category: { option: "armour.cloak" },
                rarity: { option: "relic" }
              }
            }
          }
        },
        filters: [
          {
            id: "type_filters",
            filters: [
              {
                id: "category",
                option: { options: [{ id: "armour.cloak", text: "Any Cloak" }] }
              }
            ]
          }
        ],
        static: {
          filters: [
            {
              id: "type_filters",
              filters: [
                {
                  id: "rarity",
                  option: { options: [{ id: "relic", text: "Any Foil Relic" }] }
                }
              ]
            }
          ]
        }
      }).title,
      "Cloak · Foil Relic"
    );

    // Humanized fallback when unknown ID is not present in store
    assert.equal(
      readWithState({
        persistent: { filters: { type_filters: { filters: { category: { option: "armour.cloak" } } } } }
      }).title,
      "Cloak"
    );
    assert.equal(
      readWithState({
        persistent: { filters: { type_filters: { filters: { category: { option: "jewel.time_lost" } } } } }
      }).title,
      "Time Lost"
    );

    // Nested state.persistent.query support
    assert.deepEqual(
      readWithState({
        persistent: {
          query: {
            filters: {
              type_filters: {
                filters: {
                  category: { option: "armour.boots" },
                  rarity: { option: "nonunique" }
                }
              }
            }
          }
        }
      }),
      {
        title: "Boots · Non-Unique",
        name: "",
        type: "",
        category: "armour.boots",
        rarity: "nonunique"
      }
    );
  });

  it("falls back to store.state.transient.search.active.results for readResultItemFromVue", () => {
    const store = {
      state: {
        transient: {
          search: {
            active: {
              results: [
                {
                  items: {
                    abc123: {
                      item: {
                        league: "Standard",
                        name: "Test Ring",
                        baseType: "Ruby Ring",
                        typeLine: "Test Ring Ruby Ring",
                        frameType: 2,
                        ilvl: 82,
                        corrupted: true,
                        icon: "https://web.poecdn.com/ring.png",
                        extended: {
                          hashes: {
                            explicit: [["explicit.stat_1", [10]]]
                          }
                        }
                      },
                      listing: {
                        account: { name: "ExileSeller" }
                      }
                    }
                  }
                }
              ]
            }
          }
        }
      }
    };
    withDom(
      `<!doctype html><html><body><div id="trade"><div class="row" data-id="abc123"></div></div></body></html>`,
      {},
      (document) => {
        const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
        root.__vue_app__ = { config: { globalProperties: { $store: store } } };

        const item = readResultItemFromVue("abc123");
        assert.deepEqual(item, {
          listingId: "abc123",
          league: "Standard",
          name: "Test Ring",
          baseType: "Ruby Ring",
          typeLine: "Test Ring Ruby Ring",
          rarity: "rare",
          foil: false,
          ilvl: 82,
          seller: "ExileSeller",
          iconUrl: "https://web.poecdn.com/ring.png",
          corrupted: true,
          mirrored: false,
          fractured: false,
          sanctified: false,
          unidentified: false,
          stats: [{ id: "explicit.stat_1", kind: "explicit" }]
        });
      }
    );
  });

  it("moveStatFilterInVue reorders within the same group with exact index math and skips no-op slots", () => {
    const store = createVuexMockStore([
      {
        type: "and",
        filters: [
          { id: "explicit.stat_0" },
          { id: "explicit.stat_1" },
          { id: "explicit.stat_2" },
          { id: "explicit.stat_3" }
        ]
      }
    ]);

    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
      const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
      root.__vue_app__ = { config: { globalProperties: { $store: store } } };

      // No-op: before self (slot === fromFilter) and after self (slot === fromFilter + 1)
      const noopBefore = moveStatFilterInVue({ fromGroup: 0, fromFilter: 1, toGroup: 0, toIndex: 1 });
      assert.deepEqual(noopBefore, { ok: true, moved: false });
      const noopAfter = moveStatFilterInVue({ fromGroup: 0, fromFilter: 1, toGroup: 0, toIndex: 2 });
      assert.deepEqual(noopAfter, { ok: true, moved: false });
      assert.equal(store.commits.length, 0, "No-op must not commit setSearchDirty");

      // Move down: index 0 -> slot 3 (before stat_3 => lands at index 2)
      const down = moveStatFilterInVue({ fromGroup: 0, fromFilter: 0, toGroup: 0, toIndex: 3 });
      assert.deepEqual(down, { ok: true, moved: true });
      assert.deepEqual(
        store.getStats()[0].filters.map((f) => f.id),
        ["explicit.stat_1", "explicit.stat_2", "explicit.stat_0", "explicit.stat_3"]
      );
      assert.equal(store.commits[store.commits.length - 1].type, "setSearchDirty");

      // Move up: index 3 -> slot 1 (before stat_2 => lands at index 1)
      const up = moveStatFilterInVue({ fromGroup: 0, fromFilter: 3, toGroup: 0, toIndex: 1 });
      assert.deepEqual(up, { ok: true, moved: true });
      assert.deepEqual(
        store.getStats()[0].filters.map((f) => f.id),
        ["explicit.stat_1", "explicit.stat_3", "explicit.stat_2", "explicit.stat_0"]
      );

      // Move to end (clamped if > length)
      const toEnd = moveStatFilterInVue({ fromGroup: 0, fromFilter: 0, toGroup: 0, toIndex: 99 });
      assert.deepEqual(toEnd, { ok: true, moved: true });
      assert.deepEqual(
        store.getStats()[0].filters.map((f) => f.id),
        ["explicit.stat_3", "explicit.stat_2", "explicit.stat_0", "explicit.stat_1"]
      );
    });
  });

  it("moveStatFilterInVue moves filters across groups, initializes missing filters, and strips weight only when leaving weighted groups", () => {
    const store = createVuexMockStore([
      {
        type: "and",
        filters: [{ id: "explicit.stat_1" }, { id: "explicit.stat_2" }]
      },
      {
        type: "not",
        filters: [{ id: "explicit.stat_3" }]
      },
      {
        type: "count",
        filters: undefined as unknown as StatFilterEntry[],
        value: { min: 1 }
      },
      {
        type: "weight",
        filters: [
          { id: "explicit.stat_w1", value: { weight: 2.5, min: 10, max: 50, option: 7 } },
          { id: "explicit.stat_w2", value: { weight: 1 } }
        ]
      },
      {
        type: "weight2",
        filters: [{ id: "explicit.stat_w3", value: { weight: 4 } }]
      }
    ]);

    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
      const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
      root.__vue_app__ = { config: { globalProperties: { $store: store } } };

      // AND -> NOT
      const toNot = moveStatFilterInVue({ fromGroup: 0, fromFilter: 0, toGroup: 1, toIndex: 0 });
      assert.deepEqual(toNot, { ok: true, moved: true });
      assert.deepEqual(store.getStats()[0].filters.map((f) => f.id), ["explicit.stat_2"]);
      assert.deepEqual(store.getStats()[1].filters.map((f) => f.id), ["explicit.stat_1", "explicit.stat_3"]);

      // AND -> Count (initially missing filters)
      store.getStats()[2].filters = undefined as unknown as StatFilterEntry[];
      const toCount = moveStatFilterInVue({ fromGroup: 0, fromFilter: 0, toGroup: 2, toIndex: 0 });
      assert.deepEqual(toCount, { ok: true, moved: true });
      assert.deepEqual(store.getStats()[2].filters.map((f) => f.id), ["explicit.stat_2"]);

      // weight -> AND strips weight while preserving min/max/option
      const wToAnd = moveStatFilterInVue({ fromGroup: 3, fromFilter: 0, toGroup: 0, toIndex: 0 });
      assert.deepEqual(wToAnd, { ok: true, moved: true });
      assert.deepEqual(store.getStats()[0].filters[0], {
        id: "explicit.stat_w1",
        value: { min: 10, max: 50, option: 7 }
      });

      // weight -> NOT strips weight and deletes empty value object
      const wOnlyToNot = moveStatFilterInVue({ fromGroup: 3, fromFilter: 0, toGroup: 1, toIndex: 2 });
      assert.deepEqual(wOnlyToNot, { ok: true, moved: true });
      assert.deepEqual(store.getStats()[1].filters[2], { id: "explicit.stat_w2" });
      assert.equal("value" in store.getStats()[1].filters[2], false);

      // weight2 -> weight keeps weight intact!
      const w2ToW = moveStatFilterInVue({ fromGroup: 4, fromFilter: 0, toGroup: 3, toIndex: 0 });
      assert.deepEqual(w2ToW, { ok: true, moved: true });
      assert.deepEqual(store.getStats()[3].filters[0], {
        id: "explicit.stat_w3",
        value: { weight: 4 }
      });
    });
  });

  it("moveStatFilterInVue respects Vuex strict mode via _withCommit and supports removeStatFilter+setStatFilter fallback", () => {
    // 1) Strict mode with _withCommit
    const strictStore = createVuexMockStore(
      [
        { type: "weight", filters: [{ id: "explicit.stat_1", value: { weight: 3 } }] },
        { type: "and", filters: [{ id: "explicit.stat_2" }] }
      ],
      { strict: true }
    );
    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
      const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
      root.__vue_app__ = { config: { globalProperties: { $store: strictStore } } };

      const res = moveStatFilterInVue({ fromGroup: 0, fromFilter: 0, toGroup: 1, toIndex: 0 });
      assert.deepEqual(res, { ok: true, moved: true });
      assert.equal(strictStore.getStats()[0].filters.length, 0);
      assert.deepEqual(strictStore.getStats()[1].filters[0], { id: "explicit.stat_1" });
      assert.equal(strictStore.commits[strictStore.commits.length - 1].type, "setSearchDirty");
    });

    // 2) Fallback without _withCommit using removeStatFilter + setStatFilter
    const commits: CommitRecord[] = [];
    const fallbackStats: StatGroup[] = [
      { type: "weight2", filters: [{ id: "explicit.stat_10", value: { weight: 5, min: 2 } }] },
      { type: "not", filters: [{ id: "explicit.stat_20" }] }
    ];
    const fallbackStore = {
      state: { persistent: { stats: fallbackStats } },
      _mutations: {
        removeStatFilter: [() => {}],
        setStatFilter: [() => {}],
        setSearchDirty: [() => {}]
      },
      commit(type: string, payload?: unknown) {
        commits.push({ type, payload });
        if (type === "removeStatFilter") {
          const p = payload as { group: number; index: number };
          fallbackStats[p.group].filters.splice(p.index, 1);
        } else if (type === "setStatFilter") {
          const p = payload as { group: number; index: number; value: StatFilterEntry };
          fallbackStats[p.group].filters.splice(p.index, 0, p.value);
        }
      }
    };
    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
      const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
      root.__vue_app__ = { config: { globalProperties: { $store: fallbackStore } } };

      const res = moveStatFilterInVue({ fromGroup: 0, fromFilter: 0, toGroup: 1, toIndex: 1 });
      assert.deepEqual(res, { ok: true, moved: true });
      assert.deepEqual(
        commits.map((c) => c.type),
        ["removeStatFilter", "setStatFilter", "setSearchDirty"]
      );
      assert.deepEqual(commits[0].payload, { group: 0, index: 0 });
      assert.deepEqual(commits[1].payload, {
        group: 1,
        index: 1,
        value: { id: "explicit.stat_10", value: { min: 2 } }
      });
      assert.deepEqual(fallbackStats[1].filters[1], { id: "explicit.stat_10", value: { min: 2 } });
    });

    // 3) Out-of-bounds validation
    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
      const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
      root.__vue_app__ = { config: { globalProperties: { $store: strictStore } } };

      assert.equal(moveStatFilterInVue({ fromGroup: -1, fromFilter: 0, toGroup: 0, toIndex: 0 }).ok, false);
      assert.equal(moveStatFilterInVue({ fromGroup: 0, fromFilter: 5, toGroup: 0, toIndex: 0 }).ok, false);
      assert.equal(moveStatFilterInVue({ fromGroup: 0, fromFilter: 0, toGroup: 9, toIndex: 0 }).ok, false);
      assert.equal(moveStatFilterInVue({ fromGroup: 0.5, fromFilter: 0, toGroup: 0, toIndex: 0 }).ok, false);
    });
  });

  it("applyDraftStatGroups moves active filters AND <-> NOT with splitOption and ignorePushFilters", () => {
    const store = createVuexMockStore(
      [
        {
          type: "and",
          disabled: false,
          filters: [
            { id: "explicit.stat_100", disabled: false },
            { id: "explicit.stat_200", value: { option: 133 }, disabled: false }
          ]
        }
      ],
      { splitOption: true, ignorePushFilters: true }
    );

    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
      const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
      root.__vue_app__ = { config: { globalProperties: { $store: store } } };

      // Move option stat AND -> NOT (creates NOT group via pushStatGroup + setStatFilter because ignorePushFilters is true)
      const toNot = applyDraftStatGroups([
        {
          type: "and",
          disabled: false,
          filters: [{ id: "explicit.stat_100", disabled: false }]
        },
        {
          type: "not",
          disabled: false,
          filters: [{ id: "explicit.stat_200|133", disabled: false }]
        }
      ]);
      assert.equal(toNot.ok, true);
      assert.deepEqual(store.getStats()[0].filters, [{ id: "explicit.stat_100", disabled: false }]);
      assert.equal(store.getStats()[1].type, "not");
      assert.deepEqual(store.getStats()[1].filters, [
        { id: "explicit.stat_200", value: { option: 133 }, disabled: false }
      ]);
      assert.equal(store.commits[store.commits.length - 1].type, "setSearchDirty");

      // Move NOT -> AND
      const toAnd = applyDraftStatGroups([
        {
          type: "and",
          disabled: false,
          filters: [
            { id: "explicit.stat_100", disabled: false },
            { id: "explicit.stat_200|133", disabled: false }
          ]
        },
        {
          type: "not",
          disabled: false,
          filters: []
        }
      ]);
      assert.equal(toAnd.ok, true);
      assert.equal(store.getStats()[0].filters.length, 2);
      assert.deepEqual(store.getStats()[0].filters[1], {
        id: "explicit.stat_200",
        value: { option: 133 },
        disabled: false
      });
      assert.deepEqual(store.getStats()[1].filters, []);
    });
  });

  it("applyDraftStatGroups removes via removeStatFilter, falls back to _withCommit splice, preserves disabled filters, and fails verify if removal fails", () => {
    // 1) Uses removeStatFilter Vuex mutation when available and preserves disabled filters
    const store = createVuexMockStore([
      {
        type: "and",
        disabled: false,
        filters: [
          { id: "explicit.stat_1", disabled: false },
          { id: "explicit.stat_2", disabled: true },
          { id: "explicit.stat_3", disabled: false }
        ]
      }
    ]);
    store._mutations.removeStatFilter = [() => {}];
    const origCommit = store.commit.bind(store);
    store.commit = (type: string, payload?: unknown) => {
      if (type === "removeStatFilter") {
        store.commits.push({ type, payload });
        const p = payload as { group: number; index: number };
        store._withCommit(() => {
          store.getStats()[p.group].filters.splice(p.index, 1);
        });
        return;
      }
      origCommit(type, payload);
    };

    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
      const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
      root.__vue_app__ = { config: { globalProperties: { $store: store } } };

      const res = applyDraftStatGroups([
        {
          type: "and",
          disabled: false,
          filters: [
            { id: "explicit.stat_2", disabled: true },
            { id: "explicit.stat_3", disabled: false }
          ]
        }
      ]);
      assert.equal(res.ok, true);
      assert.deepEqual(store.commits[0], {
        type: "removeStatFilter",
        payload: { group: 0, index: 0 }
      });
      assert.equal(store.commits[1].type, "setSearchDirty");
      assert.deepEqual(store.getStats()[0].filters, [
        { id: "explicit.stat_2", disabled: true },
        { id: "explicit.stat_3", disabled: false }
      ]);
    });

    // 2) Fallback to _withCommit splice in strict mode when removeStatFilter is absent
    const strictNoMut = createVuexMockStore(
      [
        {
          type: "and",
          disabled: false,
          filters: [
            { id: "explicit.stat_10", disabled: false },
            { id: "explicit.stat_11", disabled: true }
          ]
        }
      ],
      { strict: true }
    );
    strictNoMut._mutations = {};
    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
      const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
      root.__vue_app__ = { config: { globalProperties: { $store: strictNoMut } } };

      const res = applyDraftStatGroups([{ type: "and", disabled: false, filters: [] }]);
      assert.equal(res.ok, true);
      assert.deepEqual(strictNoMut.getStats()[0].filters, [
        { id: "explicit.stat_11", disabled: true }
      ]);
    });

    // 3) Fallback to _withCommit splice in strict mode when removeStatFilter throws or no-ops
    for (const mode of ["throw", "noop"] as const) {
      const strictBadMut = createVuexMockStore(
        [
          {
            type: "and",
            disabled: false,
            filters: [{ id: "explicit.stat_20", disabled: false }]
          }
        ],
        { strict: true }
      );
      strictBadMut._mutations.removeStatFilter = [() => {}];
      strictBadMut.commit = (type: string, payload?: unknown) => {
        strictBadMut.commits.push({ type, payload });
        if (type === "removeStatFilter" && mode === "throw") {
          throw new Error("boom");
        }
        // noop does nothing
      };
      withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
        const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
        root.__vue_app__ = { config: { globalProperties: { $store: strictBadMut } } };

        const res = applyDraftStatGroups([{ type: "and", disabled: false, filters: [] }]);
        assert.equal(res.ok, true);
        assert.deepEqual(strictBadMut.getStats()[0].filters, []);
      });
    }

    // 4) Verification fails if an unexpected active filter remains after apply
    const stickyStats: StatGroup[] = [
      {
        type: "and",
        disabled: false,
        filters: [{ id: "explicit.stat_99", disabled: false }]
      }
    ];
    stickyStats[0].filters.splice = () => [];
    const stickyStore = {
      state: { persistent: { stats: stickyStats } },
      _mutations: {}
    };
    withDom(`<!doctype html><html><body><div id="trade"></div></body></html>`, {}, (document) => {
      const root = document.getElementById("trade")! as Element & { __vue_app__?: unknown };
      root.__vue_app__ = { config: { globalProperties: { $store: stickyStore } } };

      const res = applyDraftStatGroups([{ type: "and", disabled: false, filters: [] }]);
      assert.deepEqual(res, { ok: false, reason: "unavailable" });
    });
  });
});
