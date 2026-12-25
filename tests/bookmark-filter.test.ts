import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { filterBookmarks } from "@/lib/services/bookmark-filter";
import type { BookmarkFolder, BookmarkTrade, PinnedItem } from "@/lib/services/types";

describe("Bookmark Multi-Token Filter", () => {
  const folders: BookmarkFolder[] = [
    {
      id: "root",
      title: "Endgame Gear",
      version: "poe2",
      icon: null,
      parentId: null,
      order: 0,
      archivedAt: null,
      createdAt: 1,
      updatedAt: 1
    },
    {
      id: "sub1",
      title: "Jewellery",
      version: "poe2",
      icon: null,
      parentId: "root",
      order: 0,
      archivedAt: null,
      createdAt: 1,
      updatedAt: 1
    },
    {
      id: "sub2",
      title: "Resist Rings",
      version: "poe2",
      icon: null,
      parentId: "sub1",
      order: 0,
      archivedAt: null,
      createdAt: 1,
      updatedAt: 1
    }
  ];
  const trades: BookmarkTrade[] = [
    {
      id: "t1",
      folderId: "sub2",
      title: "Sapphire Ring Cold Res",
      location: { version: "poe2", type: "search", league: "Standard", slug: "s1" },
      order: 0,
      completedAt: null,
      archivedAt: null,
      createdAt: 1,
      updatedAt: 1
    }
  ];
  const pins: PinnedItem[] = [
    {
      id: "p1",
      game: "poe2",
      listingId: "l1",
      league: "Standard",
      name: "Astramentis",
      baseType: "Stellar Amulet",
      typeLine: "Stellar Amulet",
      rarity: "unique",
      foil: false,
      ilvl: 82,
      seller: "Bob",
      priceLabel: "100 div",
      priceIconUrl: null,
      iconUrl: null,
      searchSlug: "H4sI",
      pinnedAt: 1
    }
  ];

  it("matches multi-token queries across ancestor folders, subfolders, trades, and pins and auto-reveals ancestors", () => {
    const res = filterBookmarks(folders, trades, pins, "endgame resist sapphire", false);
    assert.equal(res.active, true);
    assert.ok(res.visibleTradeIds.has("t1"));
    assert.ok(res.visibleFolderIds.has("sub2"));
    assert.ok(res.visibleFolderIds.has("sub1"));
    assert.ok(res.visibleFolderIds.has("root"));
    assert.ok(res.autoExpandFolderIds.has("root"));
    assert.ok(res.autoExpandFolderIds.has("sub1"));
    assert.ok(res.autoExpandFolderIds.has("sub2"));
    assert.equal(res.visiblePinIds.size, 0);

    const pinRes = filterBookmarks(folders, trades, pins, "astramentis bob", false);
    assert.ok(pinRes.visiblePinIds.has("p1"));
    assert.equal(pinRes.visibleTradeIds.size, 0);
  });
});
