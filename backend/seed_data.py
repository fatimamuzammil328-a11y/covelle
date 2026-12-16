from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import uuid
from datetime import date, datetime, timedelta, timezone

from sqlalchemy.orm import Session

from models import Account, Item, Look, LookItem, WearEvent

CATEGORY_TO_ZONE = {
    "clothing": "dress",
    "seasonal": "dress",
    "footwear": "shoes",
    "jewellery": "jewellery",
    "bags": "bag",
    "makeup": "makeup",
}

SEASONS = ["Autumn", "Winter", "Spring", "Summer"]
OCCASIONS = ["Casual", "Office", "Wedding", "Festive", "Evening", "Formal", "Travel", "Everyday"]


def get_current_season(today: date | None = None) -> str:
    m = (today or date.today()).month
    if m in (12, 1, 2):
        return "Winter"
    if m in (3, 4, 5):
        return "Spring"
    if m in (6, 7, 8):
        return "Summer"
    return "Autumn"


def _img(photo_id: str, w: int = 600) -> str:
    return f"https://images.unsplash.com/photo-{photo_id}?auto=format&fit=crop&w={w}&q=80"


DEFAULT_IMAGES = {
    "clothing": _img("1591047139829-d91aecb6caea"),
    "seasonal": _img("1591047139829-d91aecb6caea"),
    "footwear": _img("1535043934128-cf0b28d52f95"),
    "jewellery": _img("1611591437281-460bfbe1220a"),
    "bags": _img("1584917865442-de89df76afd3"),
    "makeup": _img("1586495777744-4413f21062fa"),
}

DEMO_LOGIN = "owner@wardrobe.os"
DEMO_PASSWORD = "wardrobe123"


def hash_password(password: str, salt: str | None = None) -> str:
    salt_val = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt_val.encode("utf-8"), 120_000).hex()
    return f"{salt_val}${digest}"


def verify_password(password: str, stored_hash: str) -> bool:
    if "$" not in stored_hash:
        return False
    salt_val, expected = stored_hash.split("$", 1)
    candidate = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt_val.encode("utf-8"), 120_000).hex()
    return hmac.compare_digest(candidate, expected)


def _seed_spec(item_id, name, category, garment_type, hx, color, pattern, season, occasion, worn_days_ago, photo, extra=None):
    tags = {
        "name": name,
        "garment_type": garment_type,
        "color": color,
        "dominant_colors": [color],
        "hex": hx,
        "pattern": pattern,
        "season": season,
        "occasion": occasion,
        "confidence": 0.96,
        "uncertain_fields": [],
    }
    if extra:
        tags.update(extra)
    return {
        "id": item_id,
        "category": category,
        "zone": CATEGORY_TO_ZONE[category],
        "image_key": _img(photo),
        "tags": tags,
        "worn_days_ago": worn_days_ago,
    }


INITIAL_ITEMS_SPEC = [
    _seed_spec("i1", "Camel wrap coat", "seasonal", "Coat", "#D9B79A", "Camel", "Solid", "Autumn", "Office", 4, "1591047139829-d91aecb6caea"),
    _seed_spec("i2", "Blush maxi abaya", "clothing", "Dress", "#E9C6C0", "Blush", "Solid", "Autumn", "Evening", 12, "1746366618640-9b0257c3cd64"),
    _seed_spec("i3", "Ivory linen tunic", "clothing", "Tunic", "#F2EBDF", "Ivory", "Solid", "Summer", "Casual", 47, "1765691893497-4b3d3989ddb9"),
    _seed_spec("i4", "Pleated maxi skirt", "clothing", "Skirt", "#CBB6A6", "Taupe", "Solid", "Autumn", "Office", 21, "1552874869-5c39ec9288dc"),
    _seed_spec("i5", "Navy floral stole", "seasonal", "Stole", "#334155", "Navy", "Floral", "Autumn", "Festive", 36, "1622780432053-767528938f34"),
    _seed_spec("i20", "Maroon embroidered tunic set", "clothing", "Tunic", "#7A2E38", "Maroon", "Embroidered", "Winter", "Festive", 20, "1733470381571-c3d082e68457"),
    _seed_spec("i21", "Lilac chiffon tunic", "clothing", "Tunic", "#C3A6C8", "Blush", "Embroidered", "Spring", "Wedding", 33, "1705920824583-0e783235394d"),
    _seed_spec("i22", "Lemon lawn suit", "clothing", "Suit", "#F3E5AB", "Cream", "Embroidered", "Summer", "Casual", 18, "1733470324488-d0e10d014d80"),
    _seed_spec("i23", "Plum velvet suit", "clothing", "Suit", "#5B2245", "Maroon", "Embroidered", "Winter", "Formal", 41, "1733731402869-57e0cce24aea"),
    _seed_spec("i24", "Powder blue embroidered suit", "clothing", "Suit", "#A9C3DE", "Silver", "Embroidered", "Spring", "Festive", 26, "1733470381436-bb5a2a441708"),
    _seed_spec("i25", "Ivory straight tunic", "clothing", "Tunic", "#F2EBDF", "Ivory", "Solid", "Summer", "Office", 8, "1733209590486-4ed0bfcbc52a"),
    _seed_spec("i26", "Navy embroidered maxi", "clothing", "Dress", "#303E54", "Navy", "Embroidered", "Autumn", "Evening", 15, "1756483492038-974f2a2ff341"),
    _seed_spec("i27", "Emerald flowing maxi", "clothing", "Dress", "#2E7D6B", "Sage", "Solid", "Spring", "Festive", 52, "1609357605129-26f69add5d6e"),
    _seed_spec("i28", "White printed maxi", "clothing", "Dress", "#F6F1E8", "Ivory", "Printed", "Summer", "Casual", 11, "1767469697056-a0c09cdbb392"),
    _seed_spec("i29", "Coral long-sleeve maxi", "clothing", "Dress", "#E0674A", "Terracotta", "Solid", "Summer", "Evening", 37, "1622080159549-11537bf939e6"),
    _seed_spec("i30", "Black embroidered abaya", "seasonal", "Abaya", "#2B2B2B", "Charcoal", "Embroidered", "Winter", "Formal", 5, "1724412665971-114bd351a42d"),
    _seed_spec("i31", "Stone open abaya", "seasonal", "Abaya", "#C9BFB3", "Taupe", "Solid", "Autumn", "Everyday", 23, "1752794673269-dc356838c5fd"),
    _seed_spec("i32", "Caramel wool coat", "seasonal", "Coat", "#B07A4F", "Tan", "Solid", "Winter", "Office", 9, "1681152299027-17efe7da7081"),
    _seed_spec("i33", "Fuchsia silk stole", "seasonal", "Stole", "#B8336A", "Rose", "Striped", "Winter", "Festive", 44, "1717586756136-d9a3eeb1fa6f"),
    _seed_spec("i8", "Nude block heels", "footwear", "Heels", "#E4C3A5", "Nude", "Solid", "Autumn", "Formal", 9, "1535043934128-cf0b28d52f95"),
    _seed_spec("i9", "Cream embroidered flats", "footwear", "Embroidered flats", "#F2EBDF", "Cream", "Embroidered", "Autumn", "Office", 3, "1777980336081-5c5c2fbd0441"),
    _seed_spec("i10", "Ivory low sneakers", "footwear", "Sneakers", "#F6F1E8", "Ivory", "Solid", "Summer", "Casual", 54, "1597350584914-55bb62285896"),
    _seed_spec("i11", "Pearl drop earrings", "jewellery", "Earrings", "#F6F1E8", "Pearl", "Solid", "Autumn", "Wedding", 42, "1611591437281-460bfbe1220a", {"metal_tone": "Gold"}),
    _seed_spec("i12", "Gold layered necklace", "jewellery", "Necklace", "#D9A98B", "Gold", "Solid", "Autumn", "Office", 7, "1599643478518-a784e5dc4c8f", {"metal_tone": "Gold"}),
    _seed_spec("i13", "Muted brass cuff", "jewellery", "Bracelet", "#C08D76", "Brass", "Solid", "Winter", "Formal", 63, "1602173574767-37ac01994b2a", {"metal_tone": "Rose Gold"}),
    _seed_spec("i14", "Tan structured tote", "bags", "Tote", "#C89B76", "Tan", "Solid", "Autumn", "Office", 6, "1584917865442-de89df76afd3"),
    _seed_spec("i15", "Blush crossbody", "bags", "Crossbody", "#E9C6C0", "Blush", "Solid", "Summer", "Casual", 74, "1566150905458-1bf1fc113f0d"),
    _seed_spec("i16", "Woven evening clutch", "bags", "Clutch", "#D9CBBB", "Straw", "Woven", "Autumn", "Wedding", 38, "1591561954557-26941169b49e"),
    _seed_spec("i17", "Rose nude lipstick", "makeup", "Lipstick", "#D99A91", "Rose", "Solid", "Autumn", "Everyday", 2, "1586495777744-4413f21062fa"),
    _seed_spec("i18", "Soft peach blush", "makeup", "Blush", "#F3C6AE", "Peach", "Solid", "Summer", "Everyday", 35, "1596462502278-27bfdc403348"),
    _seed_spec("i19", "Warm taupe palette", "makeup", "Eyeshadow", "#BFA48F", "Taupe", "Solid", "Autumn", "Formal", 16, "1512496015851-a90fb38ba796"),
]


def seed_owner_wardrobe(db: Session, owner_id: str) -> None:
    today = date.today()
    now = datetime.now(timezone.utc)
    created_items: dict[str, Item] = {}

    for spec in INITIAL_ITEMS_SPEC:
        item_id = f"{owner_id[:8]}-{spec['id']}"
        worn_days = spec["worn_days_ago"]
        item = Item(
            id=item_id,
            owner_id=owner_id,
            image_key=spec["image_key"],
            category=spec["category"],
            zone=spec["zone"],
            tags=dict(spec["tags"]),
            state="Ready",
            version=1,
            created_at=now - timedelta(days=max(45, worn_days + 10)),
        )
        db.add(item)
        created_items[spec["id"]] = item

        worn_date = today - timedelta(days=worn_days)
        db.add(
            WearEvent(
                id=str(uuid.uuid4()),
                owner_id=owner_id,
                item_id=item_id,
                worn_on=worn_date,
                request_key=f"seed-{item_id}",
            )
        )

    look_office = Look(
        id=str(uuid.uuid4()),
        owner_id=owner_id,
        name="Office, polished",
        occasion="Office",
        notes="Camel coat paired with cream flats and gold accents.",
        score=91.5,
    )
    db.add(look_office)
    db.flush()

    for short_id, zone in [("i1", "dress"), ("i9", "shoes"), ("i12", "jewellery"), ("i14", "bag"), ("i19", "makeup")]:
        if short_id in created_items:
            db.add(LookItem(id=str(uuid.uuid4()), look_id=look_office.id, item_id=created_items[short_id].id, zone=zone))

    db.commit()


def ensure_demo_account(db: Session) -> Account:
    account = db.query(Account).filter(Account.login == DEMO_LOGIN).first()
    if account:
        return account

    account = Account(
        id=str(uuid.uuid4()),
        login=DEMO_LOGIN,
        display_name="Wardrobe Owner",
        password_hash=hash_password(DEMO_PASSWORD),
        threshold_days=30,
    )
    db.add(account)
    db.commit()
    db.refresh(account)
    seed_owner_wardrobe(db, account.id)
    return account
