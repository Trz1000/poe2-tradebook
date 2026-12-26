import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseHTML } from "linkedom";
import {
  loadSettings,
  resetSettings,
  sanitizeSettings,
  settingsEqual,
  subscribeSettings,
  updateSettings
} from "@/lib/services/settings";
import { DEFAULT_SETTINGS, type AppSettings } from "@/lib/services/types";
import { createMemoryStorage, STORAGE_KEYS } from "@/lib/services/storage-adapter";
import { shouldAutoFuzzyInput } from "@/lib/features/auto-fuzzy";
import {
  buildPoedbUrl,
  resolvePoedbLookupName,
  resolvePoedbUrl,
  ResultActionsCoordinator
} from "@/lib/features/result-actions";
import {
  decodeCompressedQueryHint,
  resetIconMatcherCacheForTests
} from "@/lib/services/item-icon-matcher";
import { encodeTradeQuerySlug } from "@/lib/features/pinned-item-query";
import { BookmarkSyncEngine } from "@/lib/services/bookmark-sync-engine";
import {
  createFolder,
  createTrade,
  forceSyncNow,
  loadBookmarks,
  updateTrade
} from "@/lib/services/bookmarks";

function wrapProxy<T extends object>(obj: T): T {
  return new Proxy(obj, {
    get(target, prop, receiver) {
      const val = Reflect.get(target, prop, receiver);
      return val && typeof val === "object" ? wrapProxy(val as object) : val;
    }
  });
}

describe("Settings store, result actions & sync guards", () => {
  it("sanitizeSettings strips unknown keys, clamps bounds, and settingsEqual compares actions order", () => {
    const clean = sanitizeSettings({
      sidebarWidth: 9999,
      restorePillY: -10,
      visibleTradeActions: ["delete", "invalid", "replace"],
      unknownFlag: true,
      extraOption: "minimal",
      showPoedbButton: true,
      lastSeenVersion: "2.3.4"
    });
    assert.equal(clean.sidebarWidth, 580);
    assert.equal(sanitizeSettings({ sidebarWidth: 100 }).sidebarWidth, 320);
    assert.equal(clean.restorePillY, 40);
    assert.deepEqual(clean.visibleTradeActions, ["delete", "replace"]);
    assert.equal(clean.showPoedbButton, true);
    assert.equal(clean.lastSeenVersion, "2.3.4");
    assert.equal("unknownFlag" in (clean as unknown as Record<string, unknown>), false);
    assert.equal("extraOption" in (clean as unknown as Record<string, unknown>), false);

    const a = sanitizeSettings(DEFAULT_SETTINGS);
    const b = sanitizeSettings({ ...DEFAULT_SETTINGS, visibleTradeActions: ["replace", "delete"] });
    const c = sanitizeSettings({ ...DEFAULT_SETTINGS, visibleTradeActions: ["delete", "replace"] });
    assert.equal(settingsEqual(a, b), true);
    assert.equal(settingsEqual(a, c), false);
  });

  it("syncs DOM dataset immediately, deduplicates emissions, clones Proxy patches, and resets preserving lastSeenVersion", async () => {
    const { document } = parseHTML("<!doctype html><html><body></body></html>");
    const prevDoc = globalThis.document;
    const prevChrome = (globalThis as { chrome?: unknown }).chrome;

    const local = createMemoryStorage();
    const listenerHolder: {
      cb: ((changes: Record<string, { newValue?: unknown }>, area: string) => void) | null;
    } = { cb: null };
    let resolveDeferredGet!: () => void;
    let deferNextGet = true;

    const mockChrome = {
      storage: {
        local: {
          async get(keys?: string | string[] | Record<string, unknown> | null) {
            if (deferNextGet) {
              deferNextGet = false;
              await new Promise<void>((r) => {
                resolveDeferredGet = r;
              });
            }
            return local.area.get(keys);
          },
          set: (items: Record<string, unknown>) => local.area.set(items),
          remove: (keys: string | string[]) => local.area.remove(keys)
        },
        sync: createMemoryStorage().area,
        onChanged: {
          addListener(fn: (changes: Record<string, { newValue?: unknown }>, area: string) => void) {
            listenerHolder.cb = fn;
          }
        }
      },
      runtime: {
        id: "test-ext",
        lastError: null,
        sendMessage(msg: Record<string, unknown>, cb: (res: unknown) => void) {
          if (msg.type === "settings:update") {
            // Verify patch is already plain (structuredClone must succeed)
            structuredClone(msg.patch);
            void local.area.get(STORAGE_KEYS.settings).then(async (res) => {
              const prev = (res[STORAGE_KEYS.settings] as Partial<AppSettings> | undefined) ?? {};
              const next = sanitizeSettings({ ...prev, ...(msg.patch as Partial<AppSettings>) });
              await local.area.set({ [STORAGE_KEYS.settings]: next });
              listenerHolder.cb?.({ [STORAGE_KEYS.settings]: { newValue: next } }, "local");
              cb({ ok: true, settings: next });
            });
            return;
          }
          cb(null);
        }
      }
    };

    (globalThis as unknown as { document: Document }).document = document;
    (globalThis as unknown as { chrome: unknown }).chrome = mockChrome;

    try {
      const seen: AppSettings[] = [];
      const unsub = subscribeSettings((s) => seen.push(s));

      // DOM dataset must be applied synchronously BEFORE chrome.storage.local.get resolves
      assert.equal(document.documentElement.dataset.elAutoFuzzy, "1");
      assert.equal(document.documentElement.classList.contains("el-always-show-actions"), true);
      assert.equal(seen.length, 1);

      resolveDeferredGet();
      await loadSettings();
      assert.equal(seen.length, 1, "Unchanged initial storage read must not double-emit");

      seen.length = 0;
      const proxiedActions = wrapProxy(["complete", "delete"] as AppSettings["visibleTradeActions"]);
      await updateSettings({
        visibleTradeActions: proxiedActions,
        sidebarWidth: 380,
        lastSeenVersion: "1.9.9",
        autoFuzzySearch: false
      });

      // Optimistic + storage.onChanged + sendMessage reply must collapse into a SINGLE emit
      assert.equal(seen.length, 1, "updateSettings must emit only once for identical optimistic/persisted state");
      assert.equal(document.documentElement.dataset.elAutoFuzzy, "0");
      assert.equal(seen[0].sidebarWidth, 380);
      assert.deepEqual(seen[0].visibleTradeActions, ["complete", "delete"]);

      // Duplicate storage.onChanged event with identical values must not emit
      listenerHolder.cb?.({ [STORAGE_KEYS.settings]: { newValue: seen[0] } }, "local");
      assert.equal(seen.length, 1);

      // resetSettings resets all fields while preserving lastSeenVersion
      const reset = await resetSettings();
      assert.equal(reset.sidebarWidth, DEFAULT_SETTINGS.sidebarWidth);
      assert.equal(reset.autoFuzzySearch, DEFAULT_SETTINGS.autoFuzzySearch);
      assert.deepEqual(reset.visibleTradeActions, DEFAULT_SETTINGS.visibleTradeActions);
      assert.equal(reset.lastSeenVersion, "1.9.9");
      assert.equal(document.documentElement.dataset.elAutoFuzzy, "1");
      unsub();
    } finally {
      (globalThis as unknown as { document: Document | undefined }).document = prevDoc;
      (globalThis as unknown as { chrome: unknown }).chrome = prevChrome;
    }
  });

  it("auto-fuzzy rejects readOnly, disabled, and non-text inputs", () => {
    const { document } = parseHTML(`
      <!doctype html>
      <html>
        <body>
          <div class="multiselect"><input class="multiselect__input" id="ok" type="text" value="life" /></div>
          <div class="multiselect"><input class="multiselect__input" id="search" type="search" value="res" /></div>
          <div class="multiselect"><input class="multiselect__input" id="ro" type="text" readonly value="life" /></div>
          <div class="multiselect"><input class="multiselect__input" id="dis" type="text" disabled value="life" /></div>
          <div class="multiselect"><input class="multiselect__input" id="num" type="number" value="42" /></div>
          <div class="multiselect"><input class="multiselect__input" id="chk" type="checkbox" value="on" /></div>
        </body>
      </html>
    `);
    const prevDoc = globalThis.document;
    (globalThis as unknown as { document: Document }).document = document;
    try {
      document.documentElement.dataset.elAutoFuzzy = "1";
      assert.equal(shouldAutoFuzzyInput(document.querySelector("#ok")!, { inputType: "insertText" }), true);
      assert.equal(shouldAutoFuzzyInput(document.querySelector("#search")!, { inputType: "insertText" }), true);
      assert.equal(shouldAutoFuzzyInput(document.querySelector("#ro")!, { inputType: "insertText" }), false);
      assert.equal(shouldAutoFuzzyInput(document.querySelector("#dis")!, { inputType: "insertText" }), false);
      assert.equal(shouldAutoFuzzyInput(document.querySelector("#num")!, { inputType: "insertText" }), false);
      assert.equal(shouldAutoFuzzyInput(document.querySelector("#chk")!, { inputType: "insertText" }), false);

      document.documentElement.dataset.elAutoFuzzy = "0";
      assert.equal(shouldAutoFuzzyInput(document.querySelector("#ok")!, { inputType: "insertText" }), false);
    } finally {
      (globalThis as unknown as { document: Document | undefined }).document = prevDoc;
    }
  });

  it("result-actions removes wiki, resolves PoeDB names correctly, restores inline hidden copy, and self-heals toggled-off hints", () => {
    const { document } = parseHTML(`
      <!doctype html>
      <html>
        <body>
          <div class="results">
            <div class="row" id="rare-row" data-id="r1">
              <div class="left">
                <button class="copy" style="display: none;"></button>
                <button class="el-row-action el-row-action--wiki"></button>
              </div>
              <div class="middle">
                <div class="item-popup item-popup--rare">
                  <div class="item-popup__header-line">Apocalypse Grip</div>
                  <div class="item-popup__header-line">Exceptional Heavy Belt</div>
                  <div class="item-mod">Legacy of Ruby</div>
                  <div class="el-legacy-hint">old hint</div>
                </div>
              </div>
              <div class="right">
                <div class="price"><div class="el-equiv-price">old badge</div></div>
              </div>
            </div>
            <div class="row" id="unique-row" data-id="u1">
              <div class="left">
                <button class="copy"></button>
              </div>
              <div class="middle">
                <div class="item-popup item-popup--unique">
                  <div class="item-popup__header-line">Mageblood</div>
                  <div class="item-popup__header-line">Utility Belt</div>
                </div>
              </div>
            </div>
          </div>
        </body>
      </html>
    `);
    const prevDoc = globalThis.document;
    const prevWindow = (globalThis as { window?: unknown }).window;
    const openedUrls: string[] = [];
    (globalThis as unknown as { document: Document }).document = document;
    (globalThis as unknown as { window: { open: (url: string) => void } }).window = {
      open: (url: string) => {
        openedUrls.push(url);
      }
    };
    try {
      const rareRow = document.querySelector<HTMLElement>("#rare-row")!;
      const uniqueRow = document.querySelector<HTMLElement>("#unique-row")!;
      assert.equal(resolvePoedbLookupName(rareRow), "Heavy Belt");
      assert.equal(resolvePoedbLookupName(uniqueRow), "Mageblood");
      assert.equal(resolvePoedbUrl(rareRow), "https://poe2db.tw/us/Belts#ModifiersCalc");
      assert.equal(resolvePoedbUrl(uniqueRow), "https://poe2db.tw/us/Mageblood");
      assert.equal(buildPoedbUrl("Heavy Belt"), "https://poe2db.tw/us/Heavy_Belt");
      assert.equal(buildPoedbUrl("Atziri's Disdain"), "https://poe2db.tw/us/Atziris_Disdain");

      const coordinator = new ResultActionsCoordinator();
      // Enable PoE 2 copy & PoeDB; turn off pricing and Mageblood hints
      coordinator.decorateRow(rareRow, {
        ...DEFAULT_SETTINGS,
        showPoe2CopyButton: true,
        showPoedbButton: true,
        showEquivalentPricing: false,
        showMagebloodLegacyDescriptions: false
      });

      assert.equal(rareRow.querySelector(".el-row-action--wiki"), null);
      const rarePoedbBtn = rareRow.querySelector<HTMLButtonElement>(".el-row-action--poedb");
      assert.ok(rarePoedbBtn);
      rarePoedbBtn.click();
      assert.deepEqual(openedUrls, ["https://poe2db.tw/us/Belts#ModifiersCalc"]);
      assert.equal(rareRow.querySelector(".el-equiv-price"), null);
      assert.equal(rareRow.querySelector(".el-legacy-hint"), null);

      const rareCopy = rareRow.querySelector<HTMLButtonElement>("button.copy")!;
      assert.equal(rareCopy.classList.contains("el-copy-enabled"), true);
      assert.equal(rareCopy.style.display, "");

      // Now turn PoE 2 copy OFF -> restores inline display: none
      coordinator.decorateRow(rareRow, {
        ...DEFAULT_SETTINGS,
        showPoe2CopyButton: false,
        showPoedbButton: false,
        showEquivalentPricing: false,
        showMagebloodLegacyDescriptions: false
      });
      assert.equal(rareCopy.classList.contains("el-copy-enabled"), false);
      assert.equal(rareCopy.style.display, "none");
      assert.equal(rareCopy.hasAttribute("hidden"), true);
      assert.equal(rareRow.querySelector(".el-row-action--poedb"), null);

      // Non-hidden native copy button remains visible when showPoe2CopyButton is OFF
      coordinator.decorateRow(uniqueRow, {
        ...DEFAULT_SETTINGS,
        showPoe2CopyButton: false,
        showPoedbButton: true
      });
      const uniquePoedbBtn = uniqueRow.querySelector<HTMLButtonElement>(".el-row-action--poedb");
      assert.ok(uniquePoedbBtn);
      uniquePoedbBtn.click();
      assert.deepEqual(openedUrls, [
        "https://poe2db.tw/us/Belts#ModifiersCalc",
        "https://poe2db.tw/us/Mageblood"
      ]);
      const uniqueCopy = uniqueRow.querySelector<HTMLButtonElement>("button.copy")!;
      assert.equal(uniqueCopy.classList.contains("el-copy-enabled"), false);
      assert.equal(uniqueCopy.hasAttribute("hidden"), false);
      assert.equal(uniqueCopy.classList.contains("hidden"), false);
      assert.equal(uniqueCopy.style.display, "");
    } finally {
      (globalThis as unknown as { document: Document | undefined }).document = prevDoc;
      (globalThis as unknown as { window: unknown }).window = prevWindow;
    }
  });

  it("decodeCompressedQueryHint decodes both wrapped and unwrapped PoE 2 H4sI slugs", async () => {
    resetIconMatcherCacheForTests();
    const unwrappedSlug = await encodeTradeQuerySlug({
      status: { option: "any" },
      name: "Astramentis",
      type: "Stellar Amulet",
      filters: { type_filters: { filters: { category: { option: "accessory.amulet" } } } }
    });
    const wrappedSlug = await encodeTradeQuerySlug({
      query: {
        name: "Headhunter",
        type: "Heavy Belt",
        filters: { type_filters: { filters: { category: { option: "accessory.belt" } } } }
      }
    });

    assert.deepEqual(await decodeCompressedQueryHint(unwrappedSlug), {
      name: "Astramentis",
      type: "Stellar Amulet",
      category: "amulet"
    });
    assert.deepEqual(await decodeCompressedQueryHint(wrappedSlug), {
      name: "Headhunter",
      type: "Heavy Belt",
      category: "belt"
    });
  });

  it("bookmarks accept Proxy-wrapped inputs without DataCloneError and forceSyncNow skips duplicate flush", async () => {
    const prevChrome = (globalThis as { chrome?: unknown }).chrome;
    const local = createMemoryStorage();
    const sync = createMemoryStorage();
    let flushMsgCount = 0;

    (globalThis as unknown as { chrome: unknown }).chrome = {
      storage: {
        local: local.area,
        sync: sync.area,
        onChanged: { addListener() {} }
      },
      runtime: {
        id: "test-ext",
        lastError: null,
        sendMessage(msg: Record<string, unknown>, cb: (res: unknown) => void) {
          if (msg.type === "sync:flush-now") {
            flushMsgCount += 1;
            cb({ ok: true, syncedAt: null });
            return;
          }
          cb({ ok: true });
        }
      }
    };

    try {
      await loadBookmarks();
      const folder = await createFolder({ title: "Proxy Tests" });
      assert.ok(folder);
      const proxiedLoc = wrapProxy({
        version: "poe2" as const,
        type: "search" as const,
        league: "Standard",
        slug: "abc"
      });
      assert.throws(() => structuredClone(proxiedLoc));

      const trade = await createTrade({
        folderId: folder!.id,
        title: "Saved",
        location: proxiedLoc
      });
      assert.ok(trade);
      const updated = await updateTrade(trade.id, wrapProxy({ title: "Updated", location: proxiedLoc }));
      assert.equal(updated?.title, "Updated");

      // forceSyncNow must NOT fall through to a second content-script sync when background returned ok: true
      const syncCallsBefore = await sync.area.get(null);
      await forceSyncNow();
      assert.equal(flushMsgCount, 1);
      const syncCallsAfter = await sync.area.get(null);
      assert.deepEqual(syncCallsAfter, syncCallsBefore);
    } finally {
      (globalThis as unknown as { chrome: unknown }).chrome = prevChrome;
    }
  });

  it("BookmarkSyncEngine.flushToSync persists merged remote ops and updates lastSyncAt when touchSyncTime is true", async () => {
    const local = createMemoryStorage();
    const sync = createMemoryStorage();
    let tick = 1000;
    const engine = new BookmarkSyncEngine({ local: local.area, sync: sync.area, now: () => (tick += 10) });

    const folder = {
      id: "fld_a",
      title: "Local",
      version: "poe2" as const,
      icon: null,
      parentId: null,
      order: 0,
      archivedAt: null,
      categories: [],
      createdAt: 1000,
      updatedAt: 1000
    };
    await engine.recordOps([{ entityType: "folder", entityId: folder.id, kind: "upsert", payload: folder }]);
    const first = await engine.flushToSync();
    assert.equal(first.flushed, true);

    // Inject remote op from another actor into sync storage while local journal is clean
    const remoteFolder = { ...folder, id: "fld_remote", title: "Remote" };
    await sync.area.set({
      [`${STORAGE_KEYS.oplogPrefix}remote:manifest`]: { actorId: "remote", chunkCount: 1, updatedAt: 2000 },
      [`${STORAGE_KEYS.oplogPrefix}remote:0`]: [
        {
          id: "remote:2001",
          actorId: "remote",
          clock: 2001,
          entityType: "folder",
          entityId: remoteFolder.id,
          kind: "upsert",
          payload: remoteFolder
        }
      ]
    });

    const second = await engine.flushToSync(undefined, { touchSyncTime: true });
    assert.equal(second.flushed, false);
    assert.equal(typeof second.syncedAt, "number");
    assert.equal(await engine.getLastSyncAt(), second.syncedAt);

    const localSnap = await engine.readLocalSnapshot();
    assert.equal(localSnap.folders.length, 2, "Remote op must be persisted into local journal");
    assert.ok(localSnap.folders.some((f) => f.id === "fld_remote"));
  });

  it("forceSyncNow throws when background returns ok: false without falling back to local sync", async () => {
    const local = createMemoryStorage();
    const sync = createMemoryStorage();
    let syncGetCalls = 0;
    let syncSetCalls = 0;
    const prevChrome = (globalThis as unknown as { chrome?: unknown }).chrome;

    (globalThis as unknown as { chrome: unknown }).chrome = {
      storage: {
        local: local.area,
        sync: {
          async get(keys?: string | string[] | Record<string, unknown> | null) {
            syncGetCalls += 1;
            return sync.area.get(keys);
          },
          async set(items: Record<string, unknown>) {
            syncSetCalls += 1;
            return sync.area.set(items);
          },
          remove: (keys: string | string[]) => sync.area.remove(keys)
        }
      },
      runtime: {
        id: "test-ext",
        lastError: null,
        sendMessage(msg: Record<string, unknown>, cb: (res: unknown) => void) {
          if (msg.type === "sync:flush-now") {
            cb({ ok: false });
            return;
          }
          cb({ ok: true });
        }
      }
    };

    try {
      await assert.rejects(() => forceSyncNow(), /Chrome Sync flush failed/);
      assert.equal(syncGetCalls, 0);
      assert.equal(syncSetCalls, 0);
    } finally {
      (globalThis as unknown as { chrome: unknown }).chrome = prevChrome;
    }
  });

  it("forces hidden attributes and the settings import file input to stay hidden against host page CSS", () => {
    const tokensCss = readFileSync(resolve(process.cwd(), "src/lib/styles/tokens.css"), "utf8");
    const settingsSvelte = readFileSync(
      resolve(process.cwd(), "src/components/settings/SettingsPage.svelte"),
      "utf8"
    );

    assert.match(
      tokensCss,
      /\.el-root\s+\[hidden\][\s\S]*?display:\s*none\s*!important;/,
      "tokens.css must protect [hidden] inside .el-root from host stylesheets"
    );
    assert.match(
      settingsSvelte,
      /<input[\s\S]*?class="el-file-input"[\s\S]*?type="file"[\s\S]*?hidden[\s\S]*?tabindex="-1"[\s\S]*?aria-hidden="true"/,
      "SettingsPage import file input must carry el-file-input, hidden, tabindex=-1, and aria-hidden=true"
    );
    assert.match(
      settingsSvelte,
      /\.el-backup-actions\s+\.el-file-input\s*\{\s*display:\s*none\s*!important;\s*\}/,
      "SettingsPage must explicitly hide .el-file-input with display: none !important"
    );
  });
});
