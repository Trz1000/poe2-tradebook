"""Fetch deduplicated PoE 2 icons from official GGG Trade2 API and poe2db.tw.

Populates:
  public/icons/poe2/currencies/*.webp
  public/icons/poe2/ascendancies/*.webp
  public/icons/poe2/weapons/*.webp
  public/icons/poe2/armours/*.webp
  public/icons/poe2/mechanics/*.webp
  public/icons/poe2/tablets/*.webp
  public/icons/poe2/misc/*.webp
  public/icons/poe2/uniques/*.webp
  public/icons/poe2/catalog.json   (grouped picker metadata)
  public/icons/poe2/uniques.json   (exact unique name -> local icons/poe2/uniques/<slug>.webp)

Uses only public endpoints (never poe2wiki.net). Safe to re-run.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import shutil
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "public" / "icons" / "poe2"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
POE_ORIGIN = "https://www.pathofexile.com"
POE2DB_IMG_HEADERS = {
    "Referer": "https://poe2db.tw/",
    "Accept": "image/webp,image/*,*/*;q=0.8",
}

WEAPON_PAGES: list[tuple[str, str, str]] = [
    ("claw", "Claw", "https://poe2db.tw/us/Claws"),
    ("dagger", "Dagger", "https://poe2db.tw/us/Daggers"),
    ("one-hand-sword", "One-Hand Sword", "https://poe2db.tw/us/One_Hand_Swords"),
    ("one-hand-axe", "One-Hand Axe", "https://poe2db.tw/us/One_Hand_Axes"),
    ("one-hand-mace", "One-Hand Mace", "https://poe2db.tw/us/One_Hand_Maces"),
    ("spear", "Spear", "https://poe2db.tw/us/Spears"),
    ("flail", "Flail", "https://poe2db.tw/us/Flails"),
    ("two-hand-sword", "Two-Hand Sword", "https://poe2db.tw/us/Two_Hand_Swords"),
    ("two-hand-axe", "Two-Hand Axe", "https://poe2db.tw/us/Two_Hand_Axes"),
    ("two-hand-mace", "Two-Hand Mace", "https://poe2db.tw/us/Two_Hand_Maces"),
    ("quarterstaff", "Quarterstaff", "https://poe2db.tw/us/Quarterstaves"),
    ("talisman", "Talisman", "https://poe2db.tw/us/Talismans"),
    ("bow", "Bow", "https://poe2db.tw/us/Bows"),
    ("crossbow", "Crossbow", "https://poe2db.tw/us/Crossbows"),
    ("wand", "Wand", "https://poe2db.tw/us/Wands"),
    ("sceptre", "Sceptre", "https://poe2db.tw/us/Sceptres"),
    ("staff", "Staff", "https://poe2db.tw/us/Staves"),
    ("trap", "Trap", "https://poe2db.tw/us/Traps"),
]

ARMOUR_PAGES: list[tuple[str, str, str]] = [
    ("helmet", "Helmet", "https://poe2db.tw/us/Helmets"),
    ("body-armour", "Body Armour", "https://poe2db.tw/us/Body_Armours"),
    ("gloves", "Gloves", "https://poe2db.tw/us/Gloves"),
    ("boots", "Boots", "https://poe2db.tw/us/Boots"),
    ("tower-shield", "Tower Shield", "https://poe2db.tw/us/Tower_Shields"),
    ("targe", "Targe", "https://poe2db.tw/us/Targes"),
    ("crest-shield", "Crest Shield", "https://poe2db.tw/us/Crest_Shields"),
    ("buckler", "Buckler", "https://poe2db.tw/us/Bucklers"),
    ("focus", "Focus", "https://poe2db.tw/us/Foci"),
    ("quiver", "Quiver", "https://poe2db.tw/us/Quivers"),
]

MISC_STATIC_GROUPS: list[tuple[str, str, str]] = [
    ("UncutGems", "gems", "Gems"),
    ("Waystones", "waystones", "Waystones"),
    ("Fragments", "fragments", "Fragments"),
]

MISC_PAGES: list[tuple[str, str, str]] = [
    ("ring", "Ring", "https://poe2db.tw/us/Rings"),
    ("amulet", "Amulet", "https://poe2db.tw/us/Amulets"),
    ("belt", "Belt", "https://poe2db.tw/us/Belts"),
    ("jewel", "Jewel", "https://poe2db.tw/us/Jewels"),
    ("life-flask", "Life Flask", "https://poe2db.tw/us/Life_Flasks"),
    ("mana-flask", "Mana Flask", "https://poe2db.tw/us/Mana_Flasks"),
    ("charm", "Charm", "https://poe2db.tw/us/Charms"),
]


def http_get(
    url: str,
    timeout: int = 20,
    retries: int = 2,
    headers: dict[str, str] | None = None,
) -> bytes:
    last_err: Exception | None = None
    req_headers = {"User-Agent": UA}
    if headers:
        req_headers.update(headers)
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers=req_headers)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except Exception as err:
            last_err = err
            if attempt < retries:
                time.sleep(0.5 * (attempt + 1))
    assert last_err is not None
    raise last_err


def slugify(value: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return s or "icon"


def save_webp(
    raw: bytes,
    dest: Path,
    max_dim: int = 64,
    quality: int = 86,
    method: int = 4,
) -> bool:
    dest.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(io.BytesIO(raw)) as img:
        rgba = img.convert("RGBA")
        if max(rgba.size) > max_dim:
            rgba.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
        rgba.save(dest, "WEBP", quality=quality, method=method)
    return True


def abs_poe_url(image_path: str) -> str:
    if image_path.startswith("http"):
        return image_path
    return urllib.parse.urljoin(POE_ORIGIN, image_path)


def prune_stale_webp(folder: str, entries: list[dict[str, str]]) -> int:
    if not entries:
        return 0
    target_dir = ICONS_DIR / folder
    if not target_dir.is_dir():
        return 0
    keep_names = {Path(entry["path"]).name for entry in entries}
    removed = 0
    for existing in target_dir.glob("*.webp"):
        if existing.name not in keep_names:
            existing.unlink()
            removed += 1
    return removed


def download_batch(
    folder: str,
    tasks: list[tuple[str, str, str]],
    dedupe_hash: bool = True,
    headers: dict[str, str] | None = None,
) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    seen_hashes: set[str] = set()
    with ThreadPoolExecutor(max_workers=8) as pool:
        futs = {
            pool.submit(http_get, url, 20, 2, headers): (slug, label, url)
            for slug, label, url in tasks
        }
        for fut in as_completed(futs):
            slug, label, _url = futs[fut]
            try:
                raw = fut.result()
                if dedupe_hash:
                    digest = hashlib.sha1(raw).hexdigest()
                    if digest in seen_hashes:
                        continue
                    seen_hashes.add(digest)
                rel = f"icons/poe2/{folder}/{slug}.webp"
                save_webp(raw, ROOT / "public" / rel, max_dim=64)
                out.append({"id": f"{folder}/{slug}", "label": label, "path": rel})
            except Exception as exc:
                print(f"  WARN {folder}/{slug}: {exc}")
    order = {t[0]: i for i, t in enumerate(tasks)}
    out.sort(key=lambda x: order.get(x["id"].split("/")[-1], 999))
    return out


def fetch_static_groups(
    static_groups: list[dict[str, Any]],
) -> tuple[list[dict[str, str]], list[dict[str, str]], list[dict[str, str]]]:
    want_currencies = [
        ("exalted", "Exalted Orb"),
        ("chaos", "Chaos Orb"),
        ("divine", "Divine Orb"),
        ("mirror", "Mirror of Kalandra"),
        ("annul", "Orb of Annulment"),
        ("alch", "Orb of Alchemy"),
        ("regal", "Regal Orb"),
        ("vaal", "Vaal Orb"),
        ("chance", "Orb of Chance"),
        ("fracturing-orb", "Fracturing Orb"),
        ("greater-exalted-orb", "Greater Exalted Orb"),
        ("perfect-exalted-orb", "Perfect Exalted Orb"),
        ("greater-chaos-orb", "Greater Chaos Orb"),
        ("perfect-chaos-orb", "Perfect Chaos Orb"),
        ("transmute", "Orb of Transmutation"),
        ("aug", "Orb of Augmentation"),
        ("artificers-orb", "Artificer's Orb"),
        ("gemcutters-prism", "Gemcutter's Prism"),
        ("glassblowers-bauble", "Glassblower's Bauble"),
        ("armourers-scrap", "Armourer's Scrap"),
        ("blacksmiths-whetstone", "Blacksmith's Whetstone"),
        ("arcanists-etcher", "Arcanist's Etcher"),
        ("wisdom", "Scroll of Wisdom"),
        ("hinekora", "Hinekora's Lock"),
    ]
    by_id: dict[str, dict[str, Any]] = {}
    by_group: dict[str, list[dict[str, Any]]] = {}
    for g in static_groups:
        gid = g.get("id", "")
        entries = g.get("entries", []) or []
        by_group[gid] = entries
        for e in entries:
            eid = str(e.get("id", "")).lower()
            if eid:
                by_id[eid] = e

    currency_tasks: list[tuple[str, str, str]] = []
    seen_ids: set[str] = set()
    for cid, label in want_currencies:
        entry = by_id.get(cid)
        if not entry or not entry.get("image"):
            for e in by_group.get("Currency", []):
                if label.lower() in str(e.get("text", "")).lower() and e.get("image"):
                    entry = e
                    break
        if entry and entry.get("image") and entry["id"] not in seen_ids:
            seen_ids.add(entry["id"])
            currency_tasks.append((slugify(label), label, abs_poe_url(entry["image"])))

    # Additional currency-adjacent static groups moved out of mechanics
    for gid, slug, label in [
        ("Runes", "runes", "Runes"),
        ("Forgemarks", "forgemarks", "Forgemarks"),
        ("Verisium", "verisium", "Verisium"),
    ]:
        entries = by_group.get(gid, [])
        picked = next((e for e in entries if e.get("image")), None)
        if picked:
            currency_tasks.append((slug, label, abs_poe_url(picked["image"])))

    # Only the 7 true PoE 2 league mechanics
    mechanic_groups = [
        ("Breach", "Breach"),
        ("Delirium", "Delirium"),
        ("Ritual", "Ritual"),
        ("Expedition", "Expedition"),
        ("Abyss", "Abyss"),
        ("Essences", "Essence"),
        ("Vaal", "Vaal"),
    ]
    mechanic_tasks: list[tuple[str, str, str]] = []
    for gid, label in mechanic_groups:
        entries = by_group.get(gid, [])
        picked = next((e for e in entries if e.get("image")), None)
        if picked:
            mechanic_tasks.append((slugify(label), label, abs_poe_url(picked["image"])))

    # Static portion of misc (Gems, Waystones, Fragments)
    misc_static_tasks: list[tuple[str, str, str]] = []
    for gid, slug, label in MISC_STATIC_GROUPS:
        entries = by_group.get(gid, [])
        picked = next((e for e in entries if e.get("image")), None)
        if picked:
            misc_static_tasks.append((slug, label, abs_poe_url(picked["image"])))

    currencies = download_batch("currencies", currency_tasks)
    mechanics = download_batch("mechanics", mechanic_tasks)
    misc_static = download_batch("misc", misc_static_tasks)
    return currencies, mechanics, misc_static


def pick_base_item_icon(html: str, slug: str) -> str | None:
    raw_urls = re.findall(
        r"https://cdn\.poe2db\.tw/image/Art/2DItems/[^\s\"'<>]+\.webp",
        html,
    )
    if not raw_urls:
        return None

    distinct: list[str] = []
    seen: set[str] = set()
    for url in raw_urls:
        if url not in seen:
            seen.add(url)
            distinct.append(url)

    def is_excluded(url: str) -> bool:
        low = url.lower()
        return (
            "/unique" in low
            or "unique" in low
            or "demigod" in low
            or "demibelt" in low
            or "currency/" in low
        )

    clean = [u for u in distinct if not is_excluded(u)]

    if slug == "jewel":
        basic_jewel = next(
            (
                u
                for u in clean
                if any(tok in u.lower() for tok in ("basic", "ruby", "sapphire", "emerald"))
            ),
            None,
        )
        if basic_jewel:
            return basic_jewel
        basetype_jewel = next((u for u in clean if "/basetypes/" in u.lower()), None)
        if basetype_jewel:
            return basetype_jewel
        jewel_dir = next((u for u in clean if "/jewels/" in u.lower()), None)
        if jewel_dir:
            return jewel_dir

    if slug == "ring":
        for preferred in ("prismaticring", "goldring", "rubyring", "sapphirering"):
            hit = next((u for u in clean if preferred in u.lower()), None)
            if hit:
                return hit

    def pick_mid_tier(urls: list[str]) -> str | None:
        """Prefer crisp mid-to-high tier base art over Act 1 wooden/starter tier 01."""
        if not urls:
            return None
        # Stay strictly within the first matched directory (avoid unrelated sidebar links)
        base_dir = urls[0].rsplit("/", 1)[0].lower()
        same_dir = [u for u in urls if u.rsplit("/", 1)[0].lower() == base_dir]
        # Keep the first tier family (e.g. HelmetStr01..11, 1HSword01..14)
        numbered_urls = [u for u in same_dir if re.search(r"([A-Za-z]+)(\d+)\.webp$", u)]
        if numbered_urls:
            m0 = re.search(r"([A-Za-z]+)(\d+)\.webp$", numbered_urls[0])
            assert m0 is not None
            prefix = m0.group(1).lower()
            family: list[tuple[int, str]] = []
            for u in numbered_urls:
                m = re.search(r"([A-Za-z]+)(\d+)\.webp$", u)
                if m and m.group(1).lower() == prefix:
                    family.append((int(m.group(2)), u))
            if family:
                family.sort(key=lambda pair: pair[0])
                # Pick ~65% up the tier ladder (clean ornate metal/steel silhouette)
                idx = min(len(family) - 1, max(0, int(round((len(family) - 1) * 0.65))))
                return family[idx][1]
        return same_dir[0] if same_dir else urls[0]

    # 1. Prefer /basetypes/ URLs (mid-high tier when numbered)
    basetypes = [u for u in clean if "/basetypes/" in u.lower()]
    if basetypes:
        picked = pick_mid_tier(basetypes)
        if picked:
            return picked

    # 2. Prefer numbered base item filenames matching [0-9]+\.webp$ (mid-high tier)
    numbered = [u for u in clean if re.search(r"[0-9]+\.webp$", u)]
    if numbered:
        picked = pick_mid_tier(numbered)
        if picked:
            return picked

    # 3. First non-unique, non-demigod, non-currency image
    if clean:
        return clean[0]

    # 4. Fallback to first 2DItems image
    return distinct[0]


def fetch_poe2db_item_group(
    folder: str,
    pages: list[tuple[str, str, str]],
) -> list[dict[str, str]]:
    """Fetch representative base item icons from poe2db listing pages in logical order."""
    out: list[dict[str, str]] = []

    def one(slug: str, label: str, page_url: str) -> dict[str, str] | None:
        html = http_get(page_url, timeout=25, retries=2).decode("utf-8", errors="replace")
        img_url = pick_base_item_icon(html, slug)
        if not img_url:
            print(f"  WARN {folder}/{slug}: no 2DItems webp found on {page_url}")
            return None
        raw = http_get(img_url, timeout=20, retries=2, headers=POE2DB_IMG_HEADERS)
        rel = f"icons/poe2/{folder}/{slug}.webp"
        save_webp(raw, ROOT / "public" / rel, max_dim=64)
        print(f"  OK {folder}/{slug}: {img_url}")
        return {"id": f"{folder}/{slug}", "label": label, "path": rel}

    with ThreadPoolExecutor(max_workers=6) as pool:
        futs = {pool.submit(one, s, l, u): (s, l) for s, l, u in pages}
        for fut in as_completed(futs):
            slug, _label = futs[fut]
            try:
                res = fut.result()
                if res:
                    out.append(res)
            except Exception as exc:
                print(f"  WARN {folder}/{slug}: {exc}")

    order = {slug: idx for idx, (slug, _label, _url) in enumerate(pages)}
    out.sort(key=lambda x: order.get(x["id"].split("/")[-1], 999))
    return out


def fetch_poe2db_tablets() -> list[dict[str, str]]:
    html = http_get("https://poe2db.tw/us/Tablet", timeout=25).decode("utf-8", errors="replace")
    urls = re.findall(
        r"https://cdn\.poe2db\.tw/image/Art/2DItems/Currency/PrecursorTablets/([A-Za-z0-9_]+\.webp)",
        html,
    )
    seen: set[str] = set()
    tasks: list[tuple[str, str, str]] = []
    for fname in urls:
        if fname in seen:
            continue
        seen.add(fname)
        stem = fname[:-5]
        label = re.sub(r"^PrecursorTablet", "", stem)
        label = re.sub(r"([a-z])([A-Z0-9])", r"\1 \2", label).strip() or stem
        url = f"https://cdn.poe2db.tw/image/Art/2DItems/Currency/PrecursorTablets/{fname}"
        tasks.append((slugify(stem), label, url))
        if len(tasks) >= 16:
            break

    out = download_batch("tablets", tasks, dedupe_hash=True, headers=POE2DB_IMG_HEADERS)
    out.sort(key=lambda x: x["label"])
    return out


def fetch_poe2db_ascendancies() -> list[dict[str, str]]:
    html = http_get("https://poe2db.tw/us/Ascendancy_class", timeout=25).decode("utf-8", errors="replace")
    matches = re.finditer(
        r"https://cdn\.poe2db\.tw/image/Art/2DArt/UIImages/Common/(Icon[A-Za-z0-9]+_([A-Za-z]+)\d+[a-z]?\.webp)(.{0,450}?</figcaption>)",
        html,
        re.S,
    )
    seen: set[str] = set()
    tasks: list[tuple[str, str, str, str]] = []
    for m in matches:
        fname = m.group(1)
        if fname in seen:
            continue
        seen.add(fname)
        stem = fname[:-5]
        short = stem.split("_", 1)[1]
        class_group = m.group(2)
        tail = m.group(3)
        anchor = re.search(r"<a[^>]*>([^<]{2,40})</a>", tail)
        label = anchor.group(1).strip() if anchor else re.sub(r"([a-z])([A-Z0-9])", r"\1 \2", short)
        label = re.sub(r"\s+", " ", label).strip() or class_group
        url = f"https://cdn.poe2db.tw/image/Art/2DArt/UIImages/Common/{fname}"
        tasks.append((slugify(short), label, class_group, url))
        if len(tasks) >= 40:
            break

    if not tasks:
        for fname in re.findall(
            r"https://cdn\.poe2db\.tw/image/Art/2DArt/UIImages/Common/(Icon[A-Za-z0-9_]+\.webp)",
            html,
        ):
            if fname in seen or "_" not in fname:
                continue
            seen.add(fname)
            short = fname[:-5].split("_", 1)[1]
            cg = re.match(r"([A-Za-z]+)", short)
            class_group = cg.group(1) if cg else "Other"
            label = re.sub(r"([a-z])([A-Z0-9])", r"\1 \2", short)
            url = f"https://cdn.poe2db.tw/image/Art/2DArt/UIImages/Common/{fname}"
            tasks.append((slugify(short), label, class_group, url))

    out: list[dict[str, str]] = []
    seen_hashes: set[str] = set()
    with ThreadPoolExecutor(max_workers=8) as pool:
        futs = {
            pool.submit(http_get, u, 20, 2, POE2DB_IMG_HEADERS): (slug, label, class_group)
            for slug, label, class_group, u in tasks
        }
        for fut in as_completed(futs):
            slug, label, class_group = futs[fut]
            try:
                raw = fut.result()
                digest = hashlib.sha1(raw).hexdigest()
                if digest in seen_hashes:
                    continue
                seen_hashes.add(digest)
                rel = f"icons/poe2/ascendancies/{slug}.webp"
                save_webp(raw, ROOT / "public" / rel, max_dim=64)
                out.append({
                    "id": f"ascendancies/{slug}",
                    "label": label,
                    "classGroup": class_group,
                    "path": rel,
                })
            except Exception as exc:
                print(f"  WARN ascendancies/{slug}: {exc}")
    out.sort(key=lambda x: (x["classGroup"], x["label"]))
    return out


def fetch_uniques_map(items_groups: list[dict[str, Any]]) -> dict[str, str]:
    """Build exact unique name -> cdn.poe2db.tw .webp URL map."""
    def norm(s: str) -> str:
        return re.sub(r"[^a-z0-9]+", "", s.lower())

    known_by_norm: dict[str, str] = {}
    for g in items_groups:
        for e in (g.get("entries") or []):
            if e.get("name") and (e.get("flags") or {}).get("unique"):
                name = str(e["name"]).strip()
                known_by_norm[norm(name)] = name

    html = http_get("https://poe2db.tw/us/Unique_item", timeout=30).decode("utf-8", errors="replace")
    uniques: dict[str, str] = {}

    for m in re.finditer(
        r'<img[^>]+src="(https://cdn\.poe2db\.tw/image/Art/2DItems/[^"]+\.webp)"[^>]+alt="([^"]+)"',
        html,
    ):
        img_url, raw_name = m.group(1), m.group(2).strip()
        canon = known_by_norm.get(norm(raw_name))
        if canon and canon not in uniques:
            uniques[canon] = img_url

    for m in re.finditer(
        r'class="UniqueItems UniqueItem"[^>]+href="([^"#?]+)"[^>]*>\s*<img[^>]+src="(https://cdn\.poe2db\.tw/image/Art/2DItems/[^"]+\.webp)"',
        html,
    ):
        href, img_url = urllib.parse.unquote(m.group(1)), m.group(2)
        canon = known_by_norm.get(norm(href))
        if canon and canon not in uniques:
            uniques[canon] = img_url

    for m in re.finditer(
        r'<img[^>]+alt="([^"]+)"[^>]+src="(https://cdn\.poe2db\.tw/image/Art/2DItems/[^"]+\.webp)"',
        html,
    ):
        raw_name, img_url = m.group(1).strip(), m.group(2)
        canon = known_by_norm.get(norm(raw_name))
        if canon and canon not in uniques:
            uniques[canon] = img_url

    return dict(sorted(uniques.items(), key=lambda kv: kv[0].lower()))


def download_uniques_webp(unique_urls: dict[str, str]) -> dict[str, str]:
    """Download unique item icons locally as deduplicated 36x36 WebP files."""
    uniques_dir = ICONS_DIR / "uniques"
    uniques_dir.mkdir(parents=True, exist_ok=True)

    sorted_items = sorted(unique_urls.items(), key=lambda kv: kv[0].lower())
    distinct_urls = sorted({url for _, url in sorted_items})

    downloaded: dict[str, bytes] = {}
    failed_urls: dict[str, Exception] = {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        futs = {
            pool.submit(http_get, url, 20, 2, POE2DB_IMG_HEADERS): url
            for url in distinct_urls
        }
        for fut in as_completed(futs):
            url = futs[fut]
            try:
                downloaded[url] = fut.result()
            except Exception as exc:
                failed_urls[url] = exc

    out: dict[str, str] = {}
    hash_to_rel: dict[str, str] = {}
    used_slugs: set[str] = set()
    skipped = 0

    for name, url in sorted_items:
        raw = downloaded.get(url)
        if raw is None:
            skipped += 1
            err = failed_urls.get(url)
            print(f"  WARN uniques/{name}: {err or 'download failed'}")
            continue
        digest = hashlib.sha1(raw).hexdigest()
        existing_rel = hash_to_rel.get(digest)
        if existing_rel is not None:
            out[name] = existing_rel
            continue
        base_slug = slugify(name)
        slug = base_slug
        suffix = 2
        while slug in used_slugs:
            slug = f"{base_slug}-{suffix}"
            suffix += 1
        rel = f"icons/poe2/uniques/{slug}.webp"
        try:
            save_webp(raw, ROOT / "public" / rel, max_dim=36, quality=76, method=6)
        except Exception as exc:
            skipped += 1
            print(f"  WARN uniques/{name}: failed to encode WebP ({exc})")
            continue
        used_slugs.add(slug)
        hash_to_rel[digest] = rel
        out[name] = rel

    keep_names = {Path(rel).name for rel in out.values()}
    removed = 0
    for existing in uniques_dir.glob("*.webp"):
        if existing.name not in keep_names:
            existing.unlink()
            removed += 1

    print(
        f"  Uniques: mapped={len(out)} files={len(used_slugs)} "
        f"skipped={skipped} stale_removed={removed} urls={len(distinct_urls)}"
    )
    return dict(sorted(out.items(), key=lambda kv: kv[0].lower()))


def refresh_catalog() -> dict[str, list[dict[str, str]]]:
    print("Fetching /api/trade2/data/static ...")
    static_data = json.loads(http_get(f"{POE_ORIGIN}/api/trade2/data/static").decode("utf-8"))
    static_groups = static_data.get("result", [])

    print("Downloading currencies, mechanics, static misc ...")
    currencies, mechanics, misc_static = fetch_static_groups(static_groups)

    print("Downloading poe2db weapons (18) ...")
    weapons = fetch_poe2db_item_group("weapons", WEAPON_PAGES)

    print("Downloading poe2db armours (10) ...")
    armours = fetch_poe2db_item_group("armours", ARMOUR_PAGES)

    print("Downloading poe2db misc (7) ...")
    misc_pages = fetch_poe2db_item_group("misc", MISC_PAGES)
    misc = misc_static + misc_pages

    print("Downloading poe2db tablets ...")
    tablets = fetch_poe2db_tablets()

    print("Downloading poe2db ascendancies ...")
    ascendancies = fetch_poe2db_ascendancies()

    catalog = {
        "currencies": currencies,
        "ascendancies": ascendancies,
        "weapons": weapons,
        "armours": armours,
        "mechanics": mechanics,
        "tablets": tablets,
        "misc": misc,
    }

    for folder, entries in catalog.items():
        removed = prune_stale_webp(folder, entries)
        if removed:
            print(f"  Pruned {removed} stale file(s) from {folder}/")

    obsolete_categories_dir = ICONS_DIR / "categories"
    if obsolete_categories_dir.exists():
        shutil.rmtree(obsolete_categories_dir)
        print("  Removed obsolete public/icons/poe2/categories/")

    catalog_path = ICONS_DIR / "catalog.json"
    catalog_path.write_text(json.dumps(catalog, indent=2) + "\n", encoding="utf-8")
    return catalog


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch local PoE 2 icons and manifests.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--uniques-only",
        action="store_true",
        help="Only refresh public/icons/poe2/uniques/ and uniques.json.",
    )
    mode.add_argument(
        "--catalog-only",
        action="store_true",
        help="Only refresh catalog icon folders and catalog.json without touching uniques.",
    )
    args = parser.parse_args()

    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    uniques_path = ICONS_DIR / "uniques.json"

    if args.uniques_only:
        print("Fetching /api/trade2/data/items ...")
        items_data = json.loads(http_get(f"{POE_ORIGIN}/api/trade2/data/items").decode("utf-8"))
        items_groups = items_data.get("result", [])
        print("Downloading unique item icons locally ...")
        unique_urls = fetch_uniques_map(items_groups)
        uniques = download_uniques_webp(unique_urls)
        uniques_path.write_text(json.dumps(uniques, indent=2) + "\n", encoding="utf-8")
        print(f"Done! uniques={len(uniques)}")
        return

    catalog = refresh_catalog()

    if args.catalog_only:
        print(
            f"Done! currencies={len(catalog['currencies'])} "
            f"ascendancies={len(catalog['ascendancies'])} "
            f"weapons={len(catalog['weapons'])} "
            f"armours={len(catalog['armours'])} "
            f"mechanics={len(catalog['mechanics'])} "
            f"tablets={len(catalog['tablets'])} "
            f"misc={len(catalog['misc'])}"
        )
        return

    print("Fetching /api/trade2/data/items ...")
    items_data = json.loads(http_get(f"{POE_ORIGIN}/api/trade2/data/items").decode("utf-8"))
    items_groups = items_data.get("result", [])

    print("Downloading unique item icons locally ...")
    unique_urls = fetch_uniques_map(items_groups)
    uniques = download_uniques_webp(unique_urls)
    uniques_path.write_text(json.dumps(uniques, indent=2) + "\n", encoding="utf-8")

    print(
        f"Done! currencies={len(catalog['currencies'])} "
        f"ascendancies={len(catalog['ascendancies'])} "
        f"weapons={len(catalog['weapons'])} "
        f"armours={len(catalog['armours'])} "
        f"mechanics={len(catalog['mechanics'])} "
        f"tablets={len(catalog['tablets'])} "
        f"misc={len(catalog['misc'])} "
        f"uniques={len(uniques)}"
    )


if __name__ == "__main__":
    main()
