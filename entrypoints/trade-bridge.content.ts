import { defineContentScript } from "wxt/utils/define-content-script";
import "@/lib/styles/affix-controls.css";
import { installAutoFuzzyListener } from "@/lib/features/auto-fuzzy";
import { installAffixControls } from "@/lib/features/affix-controls";
import { installStatFilterDragDrop } from "@/lib/features/stat-filter-dnd";
import {
  readResultItemFromVue,
  readSearchMetaFromVue
} from "@/lib/trade/vue-bridge";

export default defineContentScript({
  matches: [
    "https://www.pathofexile.com/trade2*",
    "https://pathofexile.com/trade2*",
    "https://www.pathofexile2.com/trade*",
    "https://pathofexile2.com/trade*"
  ],
  world: "MAIN",
  runAt: "document_idle",
  main() {
    if ((window as unknown as { __ptbTradeBridgeLoaded?: boolean }).__ptbTradeBridgeLoaded) {
      return;
    }
    (window as unknown as { __ptbTradeBridgeLoaded?: boolean }).__ptbTradeBridgeLoaded = true;

    // 1) Patch history SPA navigation methods to emit ptb:location-change
    const emitNav = () => window.dispatchEvent(new CustomEvent("ptb:location-change"));
    const origPush = history.pushState.bind(history);
    const origReplace = history.replaceState.bind(history);
    history.pushState = (...args) => {
      origPush(...args);
      emitNav();
    };
    history.replaceState = (...args) => {
      origReplace(...args);
      emitNav();
    };
    window.addEventListener("popstate", emitNav);

    // 2) Synchronous DOM-event bridges for ISOLATED world
    window.addEventListener("ptb:read-search-meta", (ev) => {
      const ce = ev as CustomEvent<{ reqId?: string }>;
      const meta = readSearchMetaFromVue();
      window.dispatchEvent(
        new CustomEvent("ptb:read-search-meta-reply", {
          detail: { reqId: ce.detail?.reqId, meta }
        })
      );
    });

    window.addEventListener("ptb:read-result-item", (ev) => {
      const ce = ev as CustomEvent<{ reqId?: string; listingId?: string }>;
      const listingId = ce.detail?.listingId ?? "";
      const item = listingId ? readResultItemFromVue(listingId) : null;
      window.dispatchEvent(
        new CustomEvent("ptb:read-result-item-reply", {
          detail: { reqId: ce.detail?.reqId, item }
        })
      );
    });

    window.dispatchEvent(new CustomEvent("ptb:bridge-ready"));

    // 3) Auto Fuzzy ("~") multiselect input handler
    installAutoFuzzyListener();

    // 4) PoE 2 affix right-click mini pill & Alt+Click / Alt+Shift+Click shortcuts
    installAffixControls();

    // 5) Drag-and-drop stat filters between/within stat groups
    installStatFilterDragDrop();
  }
});
