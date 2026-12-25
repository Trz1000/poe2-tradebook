import { defineConfig } from "wxt";
import pkg from "./package.json";

export default defineConfig({
  modules: ["@wxt-dev/module-svelte"],
  srcDir: "src",
  entrypointsDir: "../entrypoints",
  outDir: "build",
  manifestVersion: 3,
  manifest: {
    name: "PoE2 TradeBook",
    short_name: "PoE2 TradeBook",
    description:
      "A refined dark-obsidian companion sidebar for Path of Exile 2 Trade: bookmarks, pinned items, PoB2 item copy, affix tools, and live search tracking.",
    version: pkg.version,
    icons: {
      16: "icon-16.png",
      32: "icon-32.png",
      48: "icon-48.png",
      128: "icon-128.png"
    },
    permissions: ["storage", "alarms"],
    host_permissions: [
      "https://poe.ninja/poe2/api/economy/*"
    ],
    web_accessible_resources: [
      {
        resources: ["icons/**"],
        matches: [
          "https://www.pathofexile.com/*",
          "https://pathofexile.com/*",
          "https://www.pathofexile2.com/*",
          "https://pathofexile2.com/*"
        ]
      }
    ],
    action: {
      default_title: "PoE2 TradeBook",
      default_popup: "popup.html",
      default_icon: {
        16: "icon-16.png",
        32: "icon-32.png",
        48: "icon-48.png",
        128: "icon-128.png"
      }
    }
  },
  vite: () => ({
    build: {
      target: "chrome116",
      sourcemap: false
    }
  })
});
