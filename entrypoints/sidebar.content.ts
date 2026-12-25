import { defineContentScript } from "wxt/utils/define-content-script";
import { mount } from "svelte";
import "@/lib/styles/tokens.css";
import "@/lib/styles/trade-results.css";
import App from "@/components/App.svelte";

const MOUNT_ID = "poe2-tradebook-sidebar-root";

export default defineContentScript({
  matches: [
    "https://www.pathofexile.com/trade2*",
    "https://pathofexile.com/trade2*",
    "https://www.pathofexile2.com/trade*",
    "https://pathofexile2.com/trade*"
  ],
  runAt: "document_idle",
  main() {
    if (document.getElementById(MOUNT_ID)) return;
    const host = document.createElement("div");
    host.id = MOUNT_ID;
    document.body.appendChild(host);
    mount(App, { target: host });
  }
});
