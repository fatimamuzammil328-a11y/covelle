from __future__ import annotations

import colorsys
import itertools
import os
import time
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import requests
from sqlalchemy.orm import Session

from models import Account, ColourProfile, Item, Look, LookItem, Reminder, Suggestion, WearEvent
from seed_data import get_current_season
from services.vision_pipeline import COLOR_HEX_MAP

OPENWEATHER_API_KEY = os.getenv("OPENWEATHER_API_KEY", "").strip()
ZONES = ["dress", "shoes", "jewellery", "bag", "makeup"]
NEUTRAL_COLORS = {"ivory", "cream", "pearl", "taupe", "sage", "charcoal", "espresso", "navy", "black", "neutral"}


def _hex_to_hsl(hex_code: str) -> tuple[float, float, float]:
    hx = (hex_code or "#D9B79A").lstrip("#")
    if len(hx) != 6:
        return 0.1, 0.3, 0.7
    r, g, b = (int(hx[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    return h * 360.0, s, l


def _season_from_temp(temp: float) -> str:
    if temp < 14:
        return "Winter"
    if temp < 22:
        return "Autumn"
    if temp < 28:
        return "Spring"
    return "Summer"


_WMO_CONDITIONS = {
    0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Cloudy",
    45: "Fog", 48: "Fog", 51: "Drizzle", 53: "Drizzle", 55: "Drizzle",
    61: "Rain", 63: "Rain", 65: "Heavy rain", 71: "Snow", 73: "Snow", 75: "Snow",
    80: "Showers", 81: "Showers", 82: "Showers", 95: "Thunderstorm", 96: "Thunderstorm", 99: "Thunderstorm",
}

_weather_cache: Dict[str, tuple[float, Dict[str, Any]]] = {}


def _fetch_open_meteo(location: str) -> Dict[str, Any] | None:
    """Free, key-less weather lookup (Open-Meteo geocoding + current forecast)."""
    geo = requests.get(
        "https://geocoding-api.open-meteo.com/v1/search",
        params={"name": location, "count": 1, "language": "en", "format": "json"},
        timeout=4,
    )
    if not geo.ok:
        return None
    results = (geo.json() or {}).get("results") or []
    if not results:
        return None
    place = results[0]
    wx = requests.get(
        "https://api.open-meteo.com/v1/forecast",
        params={
            "latitude": place["latitude"],
            "longitude": place["longitude"],
            "current": "temperature_2m,weather_code",
        },
        timeout=4,
    )
    if not wx.ok:
        return None
    cur = (wx.json() or {}).get("current") or {}
    if "temperature_2m" not in cur:
        return None
    temp = float(cur["temperature_2m"])
    return {
        "source": "open-meteo",
        "location": place.get("name", location),
        "temp_c": round(temp, 1),
        "condition": _WMO_CONDITIONS.get(int(cur.get("weather_code", 0)), "Mixed"),
        "season": _season_from_temp(temp),
    }


def fetch_weather_context(location: str | None, fallback_season: str | None = None) -> Dict[str, Any]:
    resolved_fallback = fallback_season or get_current_season()
    loc = (location or "").strip()
    if loc:
        cache_key = loc.lower()
        cached = _weather_cache.get(cache_key)
        if cached and time.time() - cached[0] < 900:
            return cached[1]
        result: Dict[str, Any] | None = None
        if OPENWEATHER_API_KEY:
            try:
                resp = requests.get(
                    "https://api.openweathermap.org/data/2.5/weather",
                    params={"q": loc, "appid": OPENWEATHER_API_KEY, "units": "metric"},
                    timeout=3.5,
                )
                if resp.ok:
                    data = resp.json()
                    temp = float(data["main"]["temp"])
                    result = {
                        "source": "openweathermap",
                        "location": data.get("name", loc),
                        "temp_c": round(temp, 1),
                        "condition": data["weather"][0]["main"],
                        "season": _season_from_temp(temp),
                    }
            except Exception:
                result = None
        if result is None:
            try:
                result = _fetch_open_meteo(loc)
            except Exception:
                result = None
        if result is not None:
            _weather_cache[cache_key] = (time.time(), result)
            return result

    return {
        "source": "manual-season-fallback",
        "location": loc or "Local",
        "temp_c": None,
        "condition": "Manual season",
        "season": resolved_fallback,
    }


def score_combination(
    selected_items: List[Item],
    occasion: str = "",
    season: str = "Autumn",
    colour_profile: Optional[ColourProfile] = None,
    co_wear_counts: Optional[Dict[tuple[str, str], int]] = None,
) -> Dict[str, Any]:
    if not selected_items:
        return {
            "score": 0.0,
            "breakdown": [],
            "warnings": [],
        }

    hues = []
    neutral_count = 0
    patterns = []
    occ_hits = 0
    season_hits = 0
    warnings: List[str] = []

    for it in selected_items:
        tags = it.tags or {}
        cname = str(tags.get("color", "")).lower()
        hx = str(tags.get("hex") or COLOR_HEX_MAP.get(cname, "#D9B79A"))
        h, s, _ = _hex_to_hsl(hx)
        if cname in NEUTRAL_COLORS or s < 0.18:
            neutral_count += 1
        else:
            hues.append(h)

        pat = str(tags.get("pattern", "Solid"))
        if pat != "Solid":
            patterns.append(pat)

        item_occ = str(tags.get("occasion", "Casual"))
        if not occasion or item_occ.lower() == occasion.lower() or item_occ == "Everyday":
            occ_hits += 1

        item_season = str(tags.get("season", "Autumn"))
        if getattr(it, "category", "") == "jewellery" or item_season == season:  # jewellery is worn all year
            season_hits += 1
        else:
            warnings.append(f"{tags.get('name', 'Item')} is tagged for {item_season} (active: {season})")

    # 1. Colour Harmony (weight = 2.0)
    if len(hues) <= 1:
        colour_crit = 0.92 if neutral_count >= 1 else 0.85
    else:
        diffs = [abs(hues[i] - hues[j]) for i in range(len(hues)) for j in range(i + 1, len(hues))]
        diffs = [min(d, 360.0 - d) for d in diffs]
        avg_diff = sum(diffs) / len(diffs)
        if avg_diff <= 45 or abs(avg_diff - 180) <= 35:
            colour_crit = 0.90
        elif avg_diff <= 90:
            colour_crit = 0.78
        else:
            colour_crit = 0.62

    # 2. Pattern Coordination (weight = 1.0)
    if len(patterns) <= 1:
        pattern_crit = 0.96
    elif len(patterns) == 2:
        pattern_crit = 0.64
        warnings.append("Two non-solid patterns detected; consider pairing one plain piece.")
    else:
        pattern_crit = 0.42
        warnings.append("Competing prints across multiple zones.")

    # 3. Occasion & Season Suitability (weight = 1.5)
    occ_ratio = occ_hits / len(selected_items)
    season_ratio = season_hits / len(selected_items)
    occasion_crit = 0.6 * occ_ratio + 0.4 * season_ratio

    criteria: List[tuple[str, float, float]] = [
        ("Colour Harmony", 2.0, colour_crit),
        ("Pattern Coordination", 1.0, pattern_crit),
        ("Occasion & Weather Fit", 1.5, occasion_crit),
    ]

    # 4. Optional Skin-Tone Colour Profile (weight = 1.0; omitted & normalized when unset — BR-08)
    if colour_profile and colour_profile.palette:
        prof_set = {p.lower() for p in colour_profile.palette}
        prof_hits = sum(
            1 for it in selected_items if str((it.tags or {}).get("color", "")).lower() in prof_set
        )
        profile_crit = 0.55 + 0.45 * (prof_hits / len(selected_items))
        criteria.append(("Colour Profile Match", 1.0, min(1.0, profile_crit)))

    # 5. Co-wear preference boost (weight = 0.5)
    if co_wear_counts and len(selected_items) > 1:
        pair_hits = 0
        total_pairs = 0
        for i in range(len(selected_items)):
            for j in range(i + 1, len(selected_items)):
                total_pairs += 1
                pair = tuple(sorted((selected_items[i].id, selected_items[j].id)))
                if co_wear_counts.get(pair, 0) > 0:
                    pair_hits += 1
        cowear_crit = 0.60 + 0.40 * (pair_hits / max(1, total_pairs))
        criteria.append(("Co-Wear History", 0.5, cowear_crit))

    total_weight = sum(w for _, w, _ in criteria)
    weighted_sum = sum(w * c for _, w, c in criteria)
    final_score = round(100.0 * weighted_sum / total_weight, 1)

    breakdown = [
        {
            "criterion": name,
            "raw_score": round(val * 100, 1),
            "weight": weight,
            "contribution": round(100.0 * (weight * val) / total_weight, 1),
        }
        for name, weight, val in criteria
    ]

    return {
        "score": final_score,
        "breakdown": breakdown,
        "warnings": warnings,
    }


def _build_cowear_map(db: Session, owner_id: str) -> Dict[tuple[str, str], int]:
    events = db.query(WearEvent).filter(WearEvent.owner_id == owner_id).all()
    by_date: Dict[date, List[str]] = {}
    for ev in events:
        by_date.setdefault(ev.worn_on, []).append(ev.item_id)
    counts: Dict[tuple[str, str], int] = {}
    for ids in by_date.values():
        unique_ids = sorted(set(ids))
        for i in range(len(unique_ids)):
            for j in range(i + 1, len(unique_ids)):
                pair = (unique_ids[i], unique_ids[j])
                counts[pair] = counts.get(pair, 0) + 1
    return counts


def rank_recommendations(
    db: Session,
    owner_id: str,
    occasion: str = "",
    location: str = "",
    manual_season: str = "Autumn",
    anchor_item_id: Optional[str] = None,
    record_suggestions: bool = True,
    limit: int = 3,
    daily: bool = False,
) -> Dict[str, Any]:
    weather = fetch_weather_context(location, manual_season)
    target_season = weather["season"]

    ready_items = (
        db.query(Item)
        .filter(Item.owner_id == owner_id, Item.state == "Ready")
        .all()
    )
    colour_profile = db.query(ColourProfile).filter(ColourProfile.owner_id == owner_id).first()
    co_wear = _build_cowear_map(db, owner_id)

    by_zone: Dict[str, List[Item]] = {z: [] for z in ZONES}
    for it in ready_items:
        if it.zone in by_zone:
            by_zone[it.zone].append(it)

    missing_zones = [z for z in ZONES if not by_zone[z]]

    anchor_item = next((it for it in ready_items if it.id == anchor_item_id), None) if anchor_item_id else None

    candidates: List[Dict[str, Any]] = []
    dresses = [anchor_item] if (anchor_item and anchor_item.zone == "dress") else (by_zone["dress"] or [None])
    shoes_list = [anchor_item] if (anchor_item and anchor_item.zone == "shoes") else (by_zone["shoes"] or [None])
    jewel_list = [anchor_item] if (anchor_item and anchor_item.zone == "jewellery") else (by_zone["jewellery"] or [None])
    bag_list = [anchor_item] if (anchor_item and anchor_item.zone == "bag") else (by_zone["bag"] or [None])
    makeup_list = [anchor_item] if (anchor_item and anchor_item.zone == "makeup") else (by_zone["makeup"] or [None])

    seen_combos = set()
    for d, s, b, j, m in itertools.product(
        dresses[:12], shoes_list[:6], bag_list[:4], jewel_list[:3], makeup_list[:3]
    ):
        combo = [x for x in (d, s, j, b, m) if x is not None]
        if not combo:
            continue
        if anchor_item and anchor_item.id not in [x.id for x in combo]:
            combo.append(anchor_item)
        key = tuple(sorted(x.id for x in combo))
        if key in seen_combos:
            continue
        seen_combos.add(key)

        scored = score_combination(combo, occasion, target_season, colour_profile, co_wear)
        candidates.append(
            {
                "items": combo,
                "tie_key": key,
                "score": scored["score"],
                "breakdown": scored["breakdown"],
                "warnings": scored["warnings"],
            }
        )

    candidates.sort(key=lambda c: (-c["score"], c["tie_key"]))

    if daily:
        # "Look of the day": avoid pieces worn in the last 2 days, then rotate
        # through the best-scoring outfits so the suggestion changes every day.
        recent_cutoff = date.today() - timedelta(days=2)
        recent_ids = {
            ev.item_id
            for ev in db.query(WearEvent)
            .filter(WearEvent.owner_id == owner_id, WearEvent.worn_on >= recent_cutoff)
            .all()
        }
        for cand in candidates:
            penalty = 5.0 * sum(1 for x in cand["items"] if x.id in recent_ids)
            cand["rank_score"] = cand["score"] - penalty
        candidates.sort(key=lambda c: (-c["rank_score"], c["tie_key"]))

    # Prefer variety: different main outfit piece for each suggested look when possible.
    pool_size = max(limit, 6) if daily else limit
    top: List[Dict[str, Any]] = []
    used_dress: set = set()
    for cand in candidates:
        dress_ids = [x.id for x in cand["items"] if x.zone == "dress"]
        dkey = dress_ids[0] if dress_ids else None
        if dkey in used_dress and not anchor_item:
            continue
        used_dress.add(dkey)
        top.append(cand)
        if len(top) >= pool_size:
            break
    if len(top) < pool_size:
        for cand in candidates:
            if cand not in top:
                top.append(cand)
            if len(top) >= pool_size:
                break

    if daily and top:
        # Same look all day, a different one tomorrow (seeded by date + occasion).
        seed = date.today().toordinal() + sum(ord(ch) for ch in (occasion or ""))
        start = seed % len(top)
        top = (top[start:] + top[:start])[:limit]

    if record_suggestions:
        now = datetime.now(timezone.utc)
        for cand in top:
            for it in cand["items"]:
                db.add(Suggestion(id=str(uuid.uuid4()), owner_id=owner_id, item_id=it.id, shown_at=now))
        db.commit()

    return {
        "weather": weather,
        "missing_zones": missing_zones,
        "profile_applied": bool(colour_profile),
        "recommendations": [
            {
                "score": c["score"],
                "breakdown": c["breakdown"],
                "warnings": c["warnings"],
                "zones": {it.zone: it.id for it in c["items"]},
                "pieces": [
                    {
                        "id": it.id,
                        "zone": it.zone,
                        "name": (it.tags or {}).get("name", "Item"),
                        "color": (it.tags or {}).get("color", "Neutral"),
                        "hex": (it.tags or {}).get("hex", "#D9B79A"),
                        "season": (it.tags or {}).get("season", "Autumn"),
                        "occasion": (it.tags or {}).get("occasion", "Casual"),
                        "image_key": it.image_key,
                    }
                    for it in c["items"]
                ],
            }
            for c in top
        ],
    }


def compute_wear_analytics(db: Session, owner_id: str, active_season: str = "Autumn") -> Dict[str, Any]:
    items = db.query(Item).filter(Item.owner_id == owner_id, Item.state != "Removed").all()
    events = db.query(WearEvent).filter(WearEvent.owner_id == owner_id).all()

    wear_counts: Dict[str, int] = {}
    last_worn_map: Dict[str, date] = {}
    for ev in events:
        wear_counts[ev.item_id] = wear_counts.get(ev.item_id, 0) + 1
        if ev.item_id not in last_worn_map or ev.worn_on > last_worn_map[ev.item_id]:
            last_worn_map[ev.item_id] = ev.worn_on

    cat_map = [
        ("clothing", "Clothing", "#C08D76"),
        ("seasonal", "Seasonal", "#A9745E"),
        ("footwear", "Footwear", "#E3B7AF"),
        ("jewellery", "Jewellery", "#CBD0C2"),
        ("bags", "Bags", "#D9A98B"),
        ("makeup", "Makeup", "#CBB6A6"),
    ]
    total_events = max(1, len(events))
    gauges = []
    for cat_key, label, col in cat_map:
        cat_items = [it for it in items if it.category == cat_key]
        cat_wears = sum(wear_counts.get(it.id, 0) for it in cat_items)
        val = int(min(96, max(18, round((cat_wears / total_events) * 180 + len(cat_items) * 8)))) if cat_items else 15
        gauges.append({"label": label, "val": val, "color": col, "confirmed_wears": cat_wears})

    color_freq: Dict[str, int] = {}
    for it in items:
        cname = str((it.tags or {}).get("color", "Neutral"))
        color_freq[cname] = color_freq.get(cname, 0) + max(1, wear_counts.get(it.id, 0))
    total_c = max(1, sum(color_freq.values()))
    top_colors = sorted(color_freq.items(), key=lambda x: -x[1])[:5]
    max_c = top_colors[0][1] if top_colors else 1
    colors = []
    for cname, cnt in top_colors:
        hx = COLOR_HEX_MAP.get(cname.lower(), "#D9B79A")
        colors.append(
            {
                "name": cname,
                "pct": f"{int(round((cnt / total_c) * 100))}%",
                "dot": hx,
                "w": max(16, int(round((cnt / max_c) * 84))),
                "grad": f"linear-gradient(90deg,{hx}99,{hx})",
            }
        )

    season_grads = {
        "Autumn": "linear-gradient(90deg,#E3B7AF,#C08D76)",
        "Winter": "linear-gradient(90deg,#D9CBBB,#A9978A)",
        "Spring": "linear-gradient(90deg,#DCE0D4,#A9B39C)",
        "Summer": "linear-gradient(90deg,#F6E6D6,#E5C4A4)",
    }
    seasons = []
    total_items = max(1, len(items))
    for sname, grad in season_grads.items():
        cnt = sum(1 for it in items if (it.tags or {}).get("season") == sname)
        pct = min(96, max(18, int(round((cnt / total_items) * 100 + (18 if sname == active_season else 8)))))
        seasons.append({"season": sname, "pct": f"{pct}%", "w": pct, "grad": grad})

    occ_targets = ["Casual", "Office", "Wedding", "Festive", "Formal", "Travel"]
    occasions = []
    for occ in occ_targets:
        direct = sum(1 for it in items if (it.tags or {}).get("occasion") == occ)
        everyday = sum(1 for it in items if (it.tags or {}).get("occasion") == "Everyday")
        occasions.append({"label": occ, "count": min(98, 22 + direct * 16 + everyday * 7)})

    return {
        "confirmed_wear_events": len(events),
        "gauges": gauges,
        "colors": colors,
        "seasons": seasons,
        "occasions": occasions,
    }


def run_dormancy_check(db: Session, account: Account) -> List[Reminder]:
    today = date.today()
    cutoff = today - timedelta(days=account.threshold_days)

    ready_items = db.query(Item).filter(Item.owner_id == account.id, Item.state == "Ready").all()
    open_item_ids = {
        r.item_id
        for r in db.query(Reminder).filter(Reminder.owner_id == account.id, Reminder.status == "open").all()
    }

    for it in ready_items:
        if it.id in open_item_ids:
            continue

        last_wear = (
            db.query(WearEvent)
            .filter(WearEvent.item_id == it.id)
            .order_by(WearEvent.worn_on.desc())
            .first()
        )
        last_sugg = (
            db.query(Suggestion)
            .filter(Suggestion.item_id == it.id)
            .order_by(Suggestion.shown_at.desc())
            .first()
        )

        candidates = [it.created_at.date() if it.created_at else today]
        if last_wear:
            candidates.append(last_wear.worn_on)
        if last_sugg and last_sugg.shown_at:
            candidates.append(last_sugg.shown_at.date())

        last_activity = max(candidates)
        if last_activity < cutoff:
            rec = rank_recommendations(
                db,
                account.id,
                occasion=(it.tags or {}).get("occasion", "Casual"),
                manual_season=(it.tags or {}).get("season", "Autumn"),
                anchor_item_id=it.id,
                record_suggestions=False,
            )
            best = rec["recommendations"][0] if rec["recommendations"] else None
            if best:
                db.add(
                    Reminder(
                        id=str(uuid.uuid4()),
                        owner_id=account.id,
                        item_id=it.id,
                        suggested_look={
                            "anchor_name": (it.tags or {}).get("name", "Wardrobe piece"),
                            "days_inactive": (today - last_activity).days,
                            "score": best["score"],
                            "zones": best["zones"],
                            "pieces": best["pieces"],
                        },
                        status="open",
                    )
                )
    db.commit()
    return (
        db.query(Reminder)
        .filter(Reminder.owner_id == account.id, Reminder.status == "open")
        .order_by(Reminder.created_at.desc())
        .all()
    )
