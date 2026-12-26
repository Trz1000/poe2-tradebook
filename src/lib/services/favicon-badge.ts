import type { ActiveLiveSearchStatus, LiveSearchState } from "./types";

const BADGE_ATTR = "data-ptb-favicon";

interface SavedFaviconNode {
  el: HTMLLinkElement;
  parent: ParentNode;
  nextSibling: ChildNode | null;
}

function buildFallbackSvgDataUrl(status: ActiveLiveSearchStatus): string {
  const dotColor = status === "connected" ? "#2ee88a" : "#f2623a";
  const glowColor = status === "connected" ? "rgba(46,232,138,0.34)" : "rgba(242,98,58,0.36)";
  const innerGlyph =
    status === "connected"
      ? `<circle cx="16" cy="16" r="10.5" fill="${glowColor}"/>` +
        `<circle cx="16" cy="16" r="7.5" fill="${dotColor}"/>` +
        `<circle cx="13.5" cy="13.5" r="2.2" fill="rgba(255,255,255,0.55)"/>`
      : `<circle cx="16" cy="16" r="10.5" fill="${glowColor}"/>` +
        `<circle cx="16" cy="16" r="8" fill="${dotColor}"/>` +
        `<rect x="14.6" y="10.5" width="2.8" height="6.8" rx="1.4" fill="#101116"/>` +
        `<circle cx="16" cy="20.4" r="1.6" fill="#101116"/>`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    `<rect x="1" y="1" width="30" height="30" rx="6" fill="#101116" stroke="#d4b47c" stroke-width="2"/>` +
    innerGlyph +
    `</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function queryOriginalIconLinks(doc: Document): HTMLLinkElement[] {
  const links = doc.querySelectorAll<HTMLLinkElement>("link[rel]");
  const out: HTMLLinkElement[] = [];
  for (const link of links) {
    if (link.getAttribute(BADGE_ATTR) === "1") continue;
    const tokens = (link.getAttribute("rel") ?? "").trim().toLowerCase().split(/\s+/);
    if (tokens.includes("icon")) {
      out.push(link);
    }
  }
  return out;
}

export class FaviconBadgeSync {
  private lastStatus: LiveSearchState = "none";
  private generation = 0;
  private savedIcons: SavedFaviconNode[] = [];
  private origHref: string | null = null;
  private badgedLink: HTMLLinkElement | null = null;
  private readonly canvasCache = new Map<string, string>();

  setStatus(status: LiveSearchState): void {
    if (status === this.lastStatus) return;
    if (status === "none") {
      this.restore();
      return;
    }
    if (typeof document === "undefined" || !document.head) return;

    const gen = ++this.generation;
    this.lastStatus = status;

    if (this.savedIcons.length === 0) {
      const existing = queryOriginalIconLinks(document);
      for (const el of existing) {
        const rawHref = el.getAttribute("href") || el.href || "";
        if (
          rawHref &&
          (!this.origHref || (this.origHref.startsWith("data:") && !rawHref.startsWith("data:")))
        ) {
          this.origHref = rawHref;
        }
        const parent = el.parentNode;
        if (parent) {
          this.savedIcons.push({ el, parent, nextSibling: el.nextSibling });
          el.remove();
        }
      }
    }

    const fallbackUrl = buildFallbackSvgDataUrl(status);
    if (!this.badgedLink || !this.badgedLink.isConnected) {
      const link = document.createElement("link");
      link.setAttribute("rel", "icon");
      link.setAttribute("type", "image/svg+xml");
      link.setAttribute(BADGE_ATTR, "1");
      link.setAttribute("href", fallbackUrl);
      document.head.appendChild(link);
      this.badgedLink = link;
    } else {
      this.badgedLink.setAttribute("type", "image/svg+xml");
      this.badgedLink.setAttribute("href", fallbackUrl);
    }

    const origHref = this.origHref;
    if (!origHref) return;

    const cacheKey = `${origHref}|${status}`;
    const cached = this.canvasCache.get(cacheKey);
    if (cached) {
      this.badgedLink.setAttribute("type", "image/png");
      this.badgedLink.setAttribute("href", cached);
      return;
    }

    if (typeof HTMLCanvasElement === "undefined" || typeof Image === "undefined") {
      return;
    }

    const targetLink = this.badgedLink;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (gen !== this.generation || this.lastStatus !== status || this.badgedLink !== targetLink) {
        return;
      }
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 32;
        canvas.height = 32;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        ctx.drawImage(img, 0, 0, 32, 32);

        // Dark outer ring for contrast on any favicon silhouette
        ctx.beginPath();
        ctx.arc(23.5, 23.5, 8.5, 0, Math.PI * 2);
        ctx.fillStyle = "#09090b";
        ctx.fill();

        // Vibrant status fill
        ctx.beginPath();
        ctx.arc(23.5, 23.5, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = status === "connected" ? "#2ee88a" : "#f2623a";
        ctx.fill();

        // Subtle specular dot
        ctx.beginPath();
        ctx.arc(21.6, 21.6, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255, 255, 255, 0.58)";
        ctx.fill();

        const dataUrl = canvas.toDataURL("image/png");
        this.canvasCache.set(cacheKey, dataUrl);
        if (gen === this.generation && this.lastStatus === status && this.badgedLink === targetLink) {
          targetLink.setAttribute("type", "image/png");
          targetLink.setAttribute("href", dataUrl);
        }
      } catch {
        // Keep crisp SVG fallback on CORS SecurityError or canvas failures
      }
    };
    img.src = origHref;
  }

  restore(): void {
    this.generation += 1;
    this.lastStatus = "none";

    if (this.badgedLink) {
      this.badgedLink.remove();
      this.badgedLink = null;
    }

    if (typeof document !== "undefined") {
      const stray = document.querySelectorAll(`link[${BADGE_ATTR}="1"]`);
      for (const el of stray) {
        el.remove();
      }

      for (let i = this.savedIcons.length - 1; i >= 0; i -= 1) {
        const saved = this.savedIcons[i];
        const ref = saved.nextSibling && saved.nextSibling.parentNode === saved.parent
          ? saved.nextSibling
          : null;
        if (saved.parent.isConnected) {
          saved.parent.insertBefore(saved.el, ref);
        } else if (document.head) {
          document.head.appendChild(saved.el);
        }
      }
    }

    this.savedIcons = [];
    this.origHref = null;
  }

  stop(): void {
    this.restore();
  }
}
