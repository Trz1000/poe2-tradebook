import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildBackupPayload,
  exportPortableFolder,
  parseImportPayload
} from "@/lib/services/backup-service";
import { DEFAULT_SETTINGS } from "@/lib/services/types";

describe("Backup Export & Import", () => {
  it("round-trips native PoE2 TradeBook schema 1 backups and dedupes on re-import", () => {
    const payload = buildBackupPayload({
      folders: [
        {
          id: "fld_1",
          title: "Jewels",
          version: "poe2",
          icon: "icons/poe2/categories/jewel.webp",
          parentId: null,
          order: 0,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000
        }
      ],
      trades: [
        {
          id: "trd_1",
          folderId: "fld_1",
          title: "Time-Lost Emerald",
          location: { version: "poe2", type: "search", league: "Standard", slug: "abc123" },
          order: 0,
          completedAt: null,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000
        }
      ],
      pinnedItems: [],
      settings: DEFAULT_SETTINGS
    });

    assert.equal(payload.schema, 1);
    assert.equal(payload.app, "PoE2 TradeBook");

    const first = parseImportPayload(JSON.stringify(payload));
    assert.equal(first.folderCount, 1);
    assert.equal(first.tradeCount, 1);

    const second = parseImportPayload(
      JSON.stringify(payload),
      first.folders,
      first.trades
    );
    assert.equal(second.folderCount, 0);
    assert.equal(second.tradeCount, 0);
  });

  it("auto-converts legacy schema 1 backup categories into child subfolders and flattens at max depth", () => {
    const legacyBackup = {
      app: "PoE2 TradeBook",
      schema: 1,
      exportedAt: "2026-01-01T00:00:00.000Z",
      data: {
        folders: [
          {
            id: "fld_root",
            title: "Endgame",
            version: "poe2",
            icon: null,
            parentId: null,
            order: 0,
            archivedAt: null,
            categories: [
              { id: "c_ring", title: "Rings", order: 1, updatedAt: 500 },
              { id: "c_belt", title: "Belts", order: 0, updatedAt: 400 }
            ],
            createdAt: 1000,
            updatedAt: 1000
          },
          {
            id: "fld_mid",
            title: "Jewellery",
            version: "poe2",
            icon: null,
            parentId: "fld_root",
            order: 0,
            archivedAt: null,
            categories: [],
            createdAt: 1000,
            updatedAt: 1000
          },
          {
            id: "fld_deep",
            title: "Max Depth",
            version: "poe2",
            icon: null,
            parentId: "fld_mid",
            order: 0,
            archivedAt: null,
            categories: [{ id: "c_too_deep", title: "Too Deep", order: 0, updatedAt: 600 }],
            createdAt: 1000,
            updatedAt: 1000
          }
        ],
        trades: [
          {
            id: "t_ring",
            folderId: "fld_root",
            categoryId: "c_ring",
            title: "Sapphire Ring",
            location: { version: "poe2", type: "search", league: "Standard", slug: "s_ring" },
            order: 0,
            completedAt: null,
            archivedAt: null,
            createdAt: 1000,
            updatedAt: 1000
          },
          {
            id: "t_deep",
            folderId: "fld_deep",
            categoryId: "c_too_deep",
            title: "Deep Trade",
            location: { version: "poe2", type: "search", league: "Standard", slug: "s_deep" },
            order: 0,
            completedAt: null,
            archivedAt: null,
            createdAt: 1000,
            updatedAt: 1000
          }
        ],
        pinnedItems: [],
        settings: DEFAULT_SETTINGS
      }
    };

    const parsed = parseImportPayload(JSON.stringify(legacyBackup));
    assert.equal(parsed.folderCount, 5); // 3 original + 2 migrated from fld_root; fld_deep flattened
    assert.equal(parsed.tradeCount, 2);

    const ringSub = parsed.folders.find((f) => f.id === "fld_cat_c_ring");
    const beltSub = parsed.folders.find((f) => f.id === "fld_cat_c_belt");
    assert.ok(ringSub);
    assert.ok(beltSub);
    assert.equal(ringSub.parentId, "fld_root");
    assert.equal(beltSub.parentId, "fld_root");
    assert.ok(beltSub.order < ringSub.order);
    assert.equal(parsed.folders.find((f) => f.id === "fld_cat_c_too_deep"), undefined);

    for (const f of parsed.folders) {
      assert.equal("categories" in f, false);
    }
    for (const tr of parsed.trades) {
      assert.equal("categoryId" in tr, false);
    }

    assert.equal(parsed.trades.find((t) => t.id === "t_ring")?.folderId, "fld_cat_c_ring");
    assert.equal(parsed.trades.find((t) => t.id === "t_deep")?.folderId, "fld_deep");

    // Re-import dedupes cleanly
    const reimport = parseImportPayload(
      JSON.stringify(legacyBackup),
      parsed.folders,
      parsed.trades
    );
    assert.equal(reimport.folderCount, 0);
    assert.equal(reimport.tradeCount, 0);
  });

  it("auto-converts legacy portable folder export categories into child subfolders", () => {
    const legacyPortable = {
      app: "PoE2 TradeBook",
      type: "folder",
      folder: {
        title: "Tablets",
        version: "poe2",
        icon: null,
        categories: [{ id: "c1", title: "Breach", order: 0 }]
      },
      trades: [
        {
          title: "Breach Precursor",
          categoryId: "c1",
          location: { version: "poe2", type: "search", league: "Standard", slug: "tab1" }
        },
        {
          title: "General Tablet",
          categoryId: null,
          location: { version: "poe2", type: "search", league: "Standard", slug: "tab2" }
        }
      ]
    };
    const encoded = Buffer.from(JSON.stringify(legacyPortable), "utf-8")
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    const parsed = parseImportPayload(encoded);
    assert.equal(parsed.folderCount, 2);
    assert.equal(parsed.tradeCount, 2);

    const rootFolder = parsed.folders.find((f) => f.parentId === null)!;
    const subFolder = parsed.folders.find((f) => f.parentId === rootFolder.id)!;
    assert.equal(rootFolder.title, "Tablets");
    assert.equal(subFolder.title, "Breach");

    assert.equal(parsed.trades.find((t) => t.title === "Breach Precursor")?.folderId, subFolder.id);
    assert.equal(parsed.trades.find((t) => t.title === "General Tablet")?.folderId, rootFolder.id);
  });

  it("round-trips portable base64 folder export with nested subfolders and excludes archived items", () => {
    const rootFolder = {
      id: "f_root",
      title: "Gear",
      version: "poe2" as const,
      icon: "icons/poe2/categories/ring.webp",
      parentId: null,
      order: 0,
      archivedAt: null,
      createdAt: 1000,
      updatedAt: 1000
    };
    const childFolder = {
      id: "f_child",
      title: "Jewellery",
      version: "poe2" as const,
      icon: "https://evil.example/bad.png",
      parentId: "f_root",
      order: 0,
      archivedAt: null,
      createdAt: 1000,
      updatedAt: 1000
    };
    const grandFolder = {
      id: "f_grand",
      title: "Resist Rings",
      version: "poe2" as const,
      icon: null,
      parentId: "f_child",
      order: 0,
      archivedAt: null,
      createdAt: 1000,
      updatedAt: 1000
    };
    const archivedSub = {
      id: "f_arch",
      title: "Old",
      version: "poe2" as const,
      icon: null,
      parentId: "f_root",
      order: 1,
      archivedAt: 2000,
      createdAt: 1000,
      updatedAt: 2000
    };
    const code = exportPortableFolder(
      rootFolder,
      [
        {
          id: "t_root",
          folderId: "f_root",
          title: "Root Search",
          location: { version: "poe2", type: "search", league: "Standard", slug: "r1" },
          order: 0,
          completedAt: null,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000
        },
        {
          id: "t_grand",
          folderId: "f_grand",
          title: "Sapphire Ring",
          location: { version: "poe2", type: "search", league: "Standard", slug: "g1" },
          order: 0,
          completedAt: null,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000
        },
        {
          id: "t_arch",
          folderId: "f_root",
          title: "Archived Search",
          location: { version: "poe2", type: "search", league: "Standard", slug: "a1" },
          order: 1,
          completedAt: null,
          archivedAt: 2000,
          createdAt: 1000,
          updatedAt: 2000
        },
        {
          id: "t_in_arch_sub",
          folderId: "f_arch",
          title: "Hidden Search",
          location: { version: "poe2", type: "search", league: "Standard", slug: "h1" },
          order: 0,
          completedAt: null,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000
        }
      ],
      [rootFolder, childFolder, grandFolder, archivedSub]
    );
    const parsed = parseImportPayload(code);
    assert.equal(parsed.folderCount, 3);
    assert.equal(parsed.tradeCount, 2);

    const importedRoot = parsed.folders.find((f) => f.title === "Gear")!;
    const importedChild = parsed.folders.find((f) => f.title === "Jewellery")!;
    const importedGrand = parsed.folders.find((f) => f.title === "Resist Rings")!;
    assert.equal(importedRoot.parentId, null);
    assert.equal(importedChild.parentId, importedRoot.id);
    assert.equal(importedGrand.parentId, importedChild.id);
    assert.equal(importedChild.icon, null);
    assert.notEqual(importedRoot.id, "f_root");
    assert.equal(parsed.trades.find((t) => t.title === "Root Search")?.folderId, importedRoot.id);
    assert.equal(parsed.trades.find((t) => t.title === "Sapphire Ring")?.folderId, importedGrand.id);
  });

  it("buildBackupPayload clones Proxy-wrapped state without throwing DataCloneError", () => {
    const wrapProxy = <T extends object>(obj: T): T =>
      new Proxy(obj, {
        get(target, prop, receiver) {
          const val = Reflect.get(target, prop, receiver);
          return val && typeof val === "object" ? wrapProxy(val as object) : val;
        }
      });

    const folders = wrapProxy([
      {
        id: "fld_p",
        title: "Proxy Folder",
        version: "poe2" as const,
        icon: null,
        parentId: null,
        order: 0,
        archivedAt: null,
        createdAt: 1,
        updatedAt: 1
      }
    ]);
    const trades = wrapProxy([
      {
        id: "trd_p",
        folderId: "fld_p",
        title: "Proxy Search",
        location: { version: "poe2" as const, type: "search" as const, league: "Standard", slug: "s1" },
        order: 0,
        completedAt: null,
        archivedAt: null,
        createdAt: 1,
        updatedAt: 1
      }
    ]);
    const pins = wrapProxy([
      {
        id: "pin_p",
        game: "poe2" as const,
        listingId: "L1",
        league: "Standard",
        name: "Headhunter",
        baseType: "Heavy Belt",
        typeLine: "Heavy Belt",
        rarity: "unique" as const,
        foil: false,
        ilvl: 82,
        seller: "seller1",
        priceLabel: "100 div",
        priceIconUrl: null,
        iconUrl: null,
        searchSlug: "H4sI",
        pinnedAt: 1
      }
    ]);
    const settings = wrapProxy({ ...DEFAULT_SETTINGS, visibleTradeActions: [...DEFAULT_SETTINGS.visibleTradeActions] });

    // Sanity check: native structuredClone throws on Proxy
    assert.throws(() => structuredClone(settings));

    const payload = buildBackupPayload({ folders, trades, pinnedItems: pins, settings });
    assert.equal(payload.schema, 1);
    assert.equal(payload.data.folders[0].title, "Proxy Folder");
    assert.equal(payload.data.trades[0].title, "Proxy Search");
    assert.equal(payload.data.pinnedItems[0].name, "Headhunter");
    assert.deepEqual(payload.data.settings.visibleTradeActions, DEFAULT_SETTINGS.visibleTradeActions);
    assert.doesNotThrow(() => structuredClone(payload));
  });

  it("rejects unsupported schema versions and malformed payloads", () => {
    assert.throws(() =>
      parseImportPayload(JSON.stringify({ app: "PoE2 TradeBook", schema: 2, data: {} }))
    );
    assert.throws(() =>
      parseImportPayload(JSON.stringify({ app: "Other App", schema: 1, data: {} }))
    );
    assert.throws(() => parseImportPayload("not-valid-base64-or-json!!!"));
    assert.throws(() => parseImportPayload("   "));
  });

  it("strips untrusted icon URLs from native schema 1 backups while preserving trusted ones", () => {
    const badIcons = [
      "http://web.poecdn.com/a.png",
      "javascript:alert(1)",
      "data:image/png;base64,AAA",
      "https://evil.example/pixel.png",
      "../icons/poe2/categories/ring.webp"
    ];

    const folders = [
      ...badIcons.map((icon, i) => ({
        id: `fld_bad_${i}`,
        title: "Breach",
        version: "poe2" as const,
        icon,
        parentId: null,
        order: i,
        archivedAt: null,
        createdAt: 1000,
        updatedAt: 1000
      })),
      {
        id: "fld_good_bundled",
        title: "Bundled",
        version: "poe2" as const,
        icon: "icons/poe2/categories/ring.webp",
        parentId: null,
        order: 10,
        archivedAt: null,
        createdAt: 1000,
        updatedAt: 1000
      },
      {
        id: "fld_good_cdn",
        title: "CDN",
        version: "poe2" as const,
        icon: "https://web.poecdn.com/gen/image/ok.png",
        parentId: null,
        order: 11,
        archivedAt: null,
        createdAt: 1000,
        updatedAt: 1000
      }
    ];

    const pinnedItems = [
      ...badIcons.map((url, i) => ({
        id: `pin_bad_${i}`,
        game: "poe2" as const,
        listingId: `L_bad_${i}`,
        league: "Standard",
        name: "Item",
        baseType: "Ring",
        typeLine: "Ring",
        rarity: "rare" as const,
        foil: false,
        ilvl: 80,
        seller: "s",
        priceLabel: "1 div",
        priceIconUrl: url,
        iconUrl: url,
        searchSlug: "abc",
        pinnedAt: 1000
      })),
      {
        id: "pin_good",
        game: "poe2" as const,
        listingId: "L_good",
        league: "Standard",
        name: "Mageblood",
        baseType: "Utility Belt",
        typeLine: "Utility Belt",
        rarity: "unique" as const,
        foil: false,
        ilvl: 82,
        seller: "s",
        priceLabel: "100 div",
        priceIconUrl: "https://web.poecdn.com/gen/image/div.png",
        iconUrl: "icons/poe2/uniques/mageblood.webp",
        searchSlug: "abc",
        pinnedAt: 1000
      }
    ];

    const payload = buildBackupPayload({
      folders,
      trades: [],
      pinnedItems,
      settings: DEFAULT_SETTINGS
    });
    const parsed = parseImportPayload(JSON.stringify(payload));

    for (let i = 0; i < badIcons.length; i += 1) {
      assert.equal(parsed.folders[i].icon, null, `folder icon should strip ${badIcons[i]}`);
      assert.equal(parsed.pinnedItems[i].iconUrl, null, `pin iconUrl should strip ${badIcons[i]}`);
      assert.equal(
        parsed.pinnedItems[i].priceIconUrl,
        null,
        `pin priceIconUrl should strip ${badIcons[i]}`
      );
    }

    assert.equal(parsed.folders[badIcons.length].icon, "icons/poe2/categories/ring.webp");
    assert.equal(parsed.folders[badIcons.length + 1].icon, "https://web.poecdn.com/gen/image/ok.png");
    assert.equal(parsed.pinnedItems[badIcons.length].iconUrl, "icons/poe2/uniques/mageblood.webp");
    assert.equal(
      parsed.pinnedItems[badIcons.length].priceIconUrl,
      "https://web.poecdn.com/gen/image/div.png"
    );
  });

  it("strips untrusted icons from portable folder share codes while preserving valid ones", () => {
    const badIcons = [
      "http://web.poecdn.com/a.png",
      "javascript:alert(1)",
      "data:image/png;base64,AAA",
      "https://evil.example/pixel.png",
      "../icons/poe2/categories/ring.webp"
    ];

    for (const icon of badIcons) {
      const code = exportPortableFolder(
        {
          id: "f_bad",
          title: "Breach",
          version: "poe2",
          icon,
          parentId: null,
          order: 0,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000
        },
        []
      );
      const parsed = parseImportPayload(code);
      assert.equal(parsed.folders[0].icon, null, `portable folder should strip ${icon}`);
    }

    for (const goodIcon of [
      "icons/poe2/categories/ring.webp",
      "https://web.poecdn.com/gen/image/ok.png"
    ]) {
      const code = exportPortableFolder(
        {
          id: "f_ok",
          title: "Valid",
          version: "poe2",
          icon: goodIcon,
          parentId: null,
          order: 0,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000
        },
        []
      );
      const parsed = parseImportPayload(code);
      assert.equal(parsed.folders[0].icon, goodIcon);
    }
  });
});
