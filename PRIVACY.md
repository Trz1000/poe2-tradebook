# Privacy Policy

**Effective Date:** 2026-12-25  
**Scope:** PoE2 TradeBook browser extension

PoE2 TradeBook is a free, open-source companion extension for Path of Exile 2 Trade. Protecting your privacy is a core design principle: the extension runs entirely inside your browser and does not operate any developer-controlled backend servers.

## Data Collection & Tracking

- **Zero telemetry or analytics:** PoE2 TradeBook does not collect usage metrics, diagnostics, or browsing history.
- **Zero tracking or advertising:** There are no trackers, third-party analytics SDKs, or advertisements.
- **Zero sale or transfer of user data:** PoE2 TradeBook never sells, rents, or transmits your personal data or saved trade bookmarks to developer servers or third parties.

## Local & Synced Browser Storage

All extension state stays strictly within your Chrome profile:

- Saved trade searches, nested folders, categories, pinned items, the persistent pending-delete undo queue, and user preferences are stored locally in `chrome.storage.local`.
- When you are signed in to Chrome with Sync enabled, PoE2 TradeBook uses `chrome.storage.sync` to synchronize your bookmark folders and saved searches across your own Chrome profiles via Google's built-in Chrome Sync service.

You can export a local JSON backup, delete individual items, or remove all extension data at any time through Chrome's extension settings (`chrome://extensions`) or by uninstalling PoE2 TradeBook.

## External Network Requests

All Path of Exile 2 unique, currency, ascendancy, mechanic, tablet, and category icons are bundled locally inside the extension. The only optional external API request is read-only:

- `https://poe.ninja/poe2/api/economy/*` — optional; contacted only when you enable **Equivalent currency pricing**, to fetch public PoE 2 exchange rates.

Pinned items and pricing badges may also display official `web.poecdn.com`, `assets.poe.ninja`, or `poe.ninja` images already shown on Path of Exile 2 Trade (strictly allowlisted over HTTPS).

No cookies, credentials, saved bookmarks, or identifying profile information are sent with these requests.

## Permissions Summary

- **`storage`:** Saves bookmarks, folders, pinned items, the pending-delete undo queue, and preferences in `chrome.storage.local` and `chrome.storage.sync`.
- **`alarms`:** Schedules durable background commits for the persistent undo delete queue (3s for saved searches/pinned items, 10s for folders) and Chrome Sync recovery flushes while the Manifest V3 service worker is idle.
- **Site access:** Strictly limited to Path of Exile 2 Trade pages (`pathofexile.com/trade2` and `pathofexile2.com/trade`) and the single optional read-only API endpoint (`https://poe.ninja/poe2/api/economy/*`).

## Changes to This Policy

Updates to this Privacy Policy will be published in this file in the public repository with an updated effective date.

## Contact

For privacy questions or concerns, please open an issue at:  
https://github.com/Trz1000/poe2-tradebook/issues
