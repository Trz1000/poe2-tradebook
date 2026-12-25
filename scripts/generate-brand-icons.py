"""Generate bespoke PoE2 TradeBook brand icons (16, 32, 48, 128 px PNGs).

Design: dark obsidian (#0c0d10) beveled square with an antique-gold
(#e6be74 / #d2ba92) framed ledger book & diamond clasp crest that reads
crisply down to 16x16.
"""
from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw

OUT_DIR = Path(__file__).resolve().parent.parent / "public"
SIZES = [16, 32, 48, 128]
SCALE = 4

BG = (12, 13, 16, 255)
BG_INNER = (22, 20, 17, 255)
GOLD_BRIGHT = (240, 207, 142, 255)
GOLD = (230, 190, 116, 255)
GOLD_MID = (196, 164, 108, 255)
GOLD_DIM = (130, 108, 72, 220)
GOLD_SOFT = (212, 180, 124, 90)
DARK_CUT = (12, 13, 16, 255)


def render(size: int) -> Image.Image:
    s = size * SCALE
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    pad = int(s * 0.04)
    radius = int(s * 0.18)

    # Outer obsidian badge with subtle gold hairline border
    d.rounded_rectangle(
        [pad, pad, s - pad - 1, s - pad - 1],
        radius=radius,
        fill=BG,
        outline=GOLD_MID,
        width=max(2, int(s * 0.045)),
    )

    # Subtle inner radial-like top bevel highlight
    inner_pad = int(s * 0.10)
    d.rounded_rectangle(
        [inner_pad, inner_pad, s - inner_pad - 1, s - inner_pad - 1],
        radius=max(2, int(s * 0.12)),
        fill=BG_INNER,
        outline=GOLD_SOFT,
        width=max(1, int(s * 0.015)),
    )

    cx = s / 2.0
    cy = s / 2.0

    # Open Ledger / Crest silhouette (two angled golden pages + central spine)
    lw = max(2, int(s * 0.06))
    top_y = int(s * 0.25)
    bot_y = int(s * 0.76)
    mid_top = int(s * 0.30)
    mid_bot = int(s * 0.72)
    left_x = int(s * 0.21)
    right_x = int(s * 0.79)
    spine_gap = int(s * 0.015)

    # Left page polygon
    left_page = [
        (left_x, top_y),
        (cx - spine_gap, mid_top),
        (cx - spine_gap, mid_bot),
        (left_x, bot_y),
    ]
    # Right page polygon
    right_page = [
        (cx + spine_gap, mid_top),
        (right_x, top_y),
        (right_x, bot_y),
        (cx + spine_gap, mid_bot),
    ]

    # Page fills with crisp gold outlines
    d.polygon(left_page, fill=(38, 33, 25, 255), outline=GOLD, width=lw)
    d.polygon(right_page, fill=(30, 26, 20, 255), outline=GOLD_MID, width=lw)

    # Clean ledger horizontal rule lines (skip tiny 16px noise)
    if size >= 32:
        rule_w = max(1, int(s * 0.028))
        for frac in (0.43, 0.56):
            y_out = int(top_y + (bot_y - top_y) * frac)
            y_in = int(mid_top + (mid_bot - mid_top) * frac)
            d.line(
                [(left_x + int(s * 0.07), y_out), (cx - int(s * 0.07), y_in)],
                fill=GOLD_DIM,
                width=rule_w,
            )
            d.line(
                [(cx + int(s * 0.07), y_in), (right_x - int(s * 0.07), y_out)],
                fill=GOLD_DIM,
                width=rule_w,
            )

    # Central antique-gold diamond clasp emblem along the spine
    dr_x = s * 0.115
    dr_y = s * 0.145
    diamond = [
        (cx, cy - dr_y),
        (cx + dr_x, cy),
        (cx, cy + dr_y),
        (cx - dr_x, cy),
    ]
    d.polygon(diamond, fill=GOLD_BRIGHT, outline=DARK_CUT, width=max(1, int(s * 0.022)))

    # Inner diamond jewel facet
    ir_x = dr_x * 0.44
    ir_y = dr_y * 0.44
    inner_diamond = [
        (cx, cy - ir_y),
        (cx + ir_x, cy),
        (cx, cy + ir_y),
        (cx - ir_x, cy),
    ]
    d.polygon(inner_diamond, fill=DARK_CUT)

    # Spine bookmark ribbon tail peeking at bottom center
    rib_w = int(s * 0.036)
    d.polygon(
        [
            (cx - rib_w, mid_bot - int(s * 0.01)),
            (cx + rib_w, mid_bot - int(s * 0.01)),
            (cx + rib_w, int(s * 0.85)),
            (cx, int(s * 0.79)),
            (cx - rib_w, int(s * 0.85)),
        ],
        fill=GOLD_BRIGHT,
    )

    return img.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        out = OUT_DIR / f"icon-{size}.png"
        render(size).save(out, "PNG", optimize=True)
        print(f"Wrote {out} ({out.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
