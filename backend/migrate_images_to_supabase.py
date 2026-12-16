"""Copy photos that are saved on this computer into Supabase Storage.

Run once after you add SUPABASE_SERVICE_KEY to backend/.env:

    cd backend
    python migrate_images_to_supabase.py

What it does:
  1. Makes sure the storage bucket (SUPABASE_BUCKET, default "wardrobe-images") exists and is public.
  2. For every closet piece whose photo is a local file in backend/storage, uploads that file
     and points the piece at the new cloud URL.
  3. Leaves the local files in place (nothing is deleted), so you can always go back.

Pieces that already use an https:// link (for example the demo photos) are left as they are.
"""
from __future__ import annotations

import sys

import requests

from database import SessionLocal
from models import Item
from services.vision_pipeline import (
    STORAGE_DIR,
    SUPABASE_BUCKET,
    SUPABASE_SERVICE_KEY,
    SUPABASE_URL,
)


def _headers(extra: dict | None = None) -> dict:
    h = {"Authorization": f"Bearer {SUPABASE_SERVICE_KEY}", "apikey": SUPABASE_SERVICE_KEY}
    if extra:
        h.update(extra)
    return h


def ensure_bucket() -> None:
    r = requests.get(f"{SUPABASE_URL}/storage/v1/bucket/{SUPABASE_BUCKET}", headers=_headers(), timeout=15)
    if r.ok:
        if not r.json().get("public"):
            requests.put(
                f"{SUPABASE_URL}/storage/v1/bucket/{SUPABASE_BUCKET}",
                headers=_headers({"Content-Type": "application/json"}),
                json={"id": SUPABASE_BUCKET, "name": SUPABASE_BUCKET, "public": True},
                timeout=15,
            )
        return
    c = requests.post(
        f"{SUPABASE_URL}/storage/v1/bucket",
        headers=_headers({"Content-Type": "application/json"}),
        json={"id": SUPABASE_BUCKET, "name": SUPABASE_BUCKET, "public": True},
        timeout=15,
    )
    if not c.ok:
        sys.exit(f"Could not create bucket '{SUPABASE_BUCKET}': {c.status_code} {c.text}")
    print(f"Created public bucket '{SUPABASE_BUCKET}'.")


def main() -> None:
    if not (SUPABASE_URL and SUPABASE_SERVICE_KEY):
        sys.exit("SUPABASE_URL and SUPABASE_SERVICE_KEY must both be set in backend/.env first.")
    ensure_bucket()

    moved = skipped = failed = 0
    with SessionLocal() as db:
        for item in db.query(Item).filter(Item.state != "Removed").all():
            key = item.image_key or ""
            if not key or key.startswith("http"):
                skipped += 1
                continue
            fp = STORAGE_DIR / key
            if not fp.exists():
                print(f"  missing file for '{(item.tags or {}).get('name', item.id)}': {key}")
                failed += 1
                continue
            ctype = "image/svg+xml" if key.lower().endswith(".svg") else "image/jpeg"
            r = requests.post(
                f"{SUPABASE_URL}/storage/v1/object/{SUPABASE_BUCKET}/{key}",
                headers=_headers({"Content-Type": ctype, "x-upsert": "true"}),
                data=fp.read_bytes(),
                timeout=30,
            )
            if not r.ok:
                print(f"  upload failed for {key}: {r.status_code} {r.text[:120]}")
                failed += 1
                continue
            item.image_key = f"{SUPABASE_URL}/storage/v1/object/public/{SUPABASE_BUCKET}/{key}"
            item.version += 1
            moved += 1
            print(f"  uploaded {(item.tags or {}).get('name', item.id)}")
        db.commit()
    print(f"Done. Uploaded {moved}, already online {skipped}, problems {failed}.")


if __name__ == "__main__":
    main()
