from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
import uuid
from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import (
    BackgroundTasks,
    Depends,
    FastAPI,
    File,
    Form,
    Header,
    HTTPException,
    Query,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel
from sqlalchemy import func, text
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session, joinedload

from database import DB_BACKEND, DB_ERROR, Base, SessionLocal, engine, get_db
from models import (
    Account,
    CatalogJob,
    ColourProfile,
    ContactMessage,
    EmailCode,
    Item,
    Look,
    LookItem,
    Reminder,
    WearEvent,
)
from seed_data import (
    CATEGORY_TO_ZONE,
    DEFAULT_IMAGES,
    DEMO_LOGIN,
    SEASONS,
    ensure_demo_account,
    get_current_season,
    hash_password,
    verify_password,
)
from services.mailer import mail_enabled, send_code
from services.stylist_engine import (
    _build_cowear_map,
    compute_wear_analytics,
    rank_recommendations,
    run_dormancy_check,
    score_combination,
)
from services.sync_hub import realtime_config, sync_hub
from services.vision_pipeline import (
    COLOR_HEX_MAP,
    STORAGE_DIR,
    SUPABASE_SERVICE_KEY,
    SUPABASE_URL,
    delete_stored_image,
    estimate_skin_tone_profile,
    analyze_garment_colors,
    detail_level,
    extract_palette_kmeans,
    recognize_garment,
    store_bytes,
    validate_and_store_image,
)

AUTH_SECRET = os.getenv("AUTH_SECRET", "wardrobe-srs-dev-secret-key").encode("utf-8")
_EMAIL_RE = re.compile(r"[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;.]{2,}")
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")

try:
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as _init_db:
        _demo_acc = ensure_demo_account(_init_db)
        run_dormancy_check(_init_db, _demo_acc)
except OperationalError as _init_exc:
    if not os.getenv("VERCEL"):
        raise
    # A busy database must not take the whole serverless copy down; later requests reconnect.
    print(f"[startup] database not reachable: {type(_init_exc.orig).__name__}")

app = FastAPI(title="Intelligent Virtual Wardrobe System — SRS/SDD API", version="1.0.0")

# CORS: localhost for development, any *.vercel.app deployment, plus extra
# origins from ALLOWED_ORIGINS (comma-separated, e.g. a custom domain).
_DEFAULT_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
]
_EXTRA_ORIGINS = [o.strip().rstrip("/") for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_DEFAULT_ORIGINS + _EXTRA_ORIGINS,
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(OperationalError)
def _database_unavailable(_request, exc: OperationalError):
    print(f"[db] request failed: {type(exc.orig).__name__}")
    return JSONResponse(
        status_code=503, content={"detail": "The wardrobe database is busy. Please try again in a moment."}
    )


def _sign_token(account_id: str) -> str:
    payload = json.dumps({"sub": account_id, "iat": int(time.time())}, separators=(",", ":")).encode("utf-8")
    b64 = base64.urlsafe_b64encode(payload).decode("utf-8").rstrip("=")
    sig = hmac.new(AUTH_SECRET, b64.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def _verify_token(token: str) -> Optional[str]:
    if not token or "." not in token:
        return None
    b64, sig = token.split(".", 1)
    expected = hmac.new(AUTH_SECRET, b64.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        padded = b64 + "=" * (-len(b64) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded.encode("utf-8")).decode("utf-8"))
        return data.get("sub")
    except Exception:
        return None


def get_current_account(
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Account:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Authentication required.")
    token = authorization.split(" ", 1)[1].strip()
    owner_id = _verify_token(token)
    if not owner_id:
        raise HTTPException(status_code=401, detail="Invalid or expired session.")
    account = db.query(Account).filter(Account.id == owner_id).first()
    if not account:
        raise HTTPException(status_code=401, detail="Invalid or expired session.")
    return account


def _get_wear_stats(db: Session, owner_id: str) -> Dict[str, tuple[Optional[date], int]]:
    rows = (
        db.query(WearEvent.item_id, func.max(WearEvent.worn_on), func.count(WearEvent.id))
        .filter(WearEvent.owner_id == owner_id)
        .group_by(WearEvent.item_id)
        .all()
    )
    return {item_id: (last_dt, int(cnt)) for item_id, last_dt, cnt in rows}


def _serialize_item(
    it: Item,
    db: Session,
    wear_stats: Optional[Dict[str, tuple[Optional[date], int]]] = None,
) -> Dict[str, Any]:
    tags = dict(it.tags or {})
    if wear_stats is not None:
        last_dt, wear_count = wear_stats.get(it.id, (None, 0))
    else:
        last_wear = (
            db.query(WearEvent)
            .filter(WearEvent.item_id == it.id)
            .order_by(WearEvent.worn_on.desc())
            .first()
        )
        last_dt = last_wear.worn_on if last_wear else None
        wear_count = db.query(WearEvent).filter(WearEvent.item_id == it.id).count()

    if last_dt:
        worn_days_ago = (date.today() - last_dt).days
    elif it.created_at:
        created_aware = it.created_at.replace(tzinfo=timezone.utc) if it.created_at.tzinfo is None else it.created_at
        worn_days_ago = (datetime.now(timezone.utc) - created_aware).days
    else:
        worn_days_ago = 0

    img_url = (
        it.image_key
        if it.image_key.startswith("http")
        else f"/api/images/{it.image_key}"
    )

    return {
        "id": it.id,
        "owner_id": it.owner_id,
        "category": it.category,
        "zone": it.zone,
        "state": it.state,
        "version": it.version,
        "image": img_url,
        "image_key": it.image_key,
        "name": tags.get("name", "Untitled piece"),
        "garment_type": tags.get("garment_type", ""),
        "color": tags.get("color", "Neutral"),
        "dominant_colors": tags.get("dominant_colors", [tags.get("color", "Neutral")]),
        "hex": tags.get("hex", "#D9B79A"),
        "pattern": tags.get("pattern", "Solid"),
        "season": "All seasons" if it.category == "jewellery" else tags.get("season", "Autumn"),
        "occasion": tags.get("occasion", "Casual"),
        "metal_tone": tags.get("metal_tone", ""),
        "confidence": tags.get("confidence", 1.0),
        "uncertain_fields": tags.get("uncertain_fields", []),
        "worn_days_ago": max(0, worn_days_ago),
        "wear_count": wear_count,
        "created_at": it.created_at.isoformat() if it.created_at else None,
    }


def _serialize_look(
    lk: Look,
    db: Session,
    wear_stats: Optional[Dict[str, tuple[Optional[date], int]]] = None,
) -> Dict[str, Any]:
    zones: Dict[str, Optional[str]] = {
        "dress": None,
        "shoes": None,
        "jewellery": None,
        "bag": None,
        "makeup": None,
    }
    pieces = []
    for li in lk.look_items:
        if not li.item or li.item.state == "Removed":
            continue
        zones[li.zone] = li.item_id
        pieces.append(_serialize_item(li.item, db, wear_stats))
    return {
        "id": lk.id,
        "name": lk.name,
        "occasion": lk.occasion,
        "scheduled_for": lk.scheduled_for.isoformat() if lk.scheduled_for else None,
        "notes": lk.notes,
        "score": lk.score,
        "zones": zones,
        "pieces": pieces,
        "created_at": lk.created_at.isoformat() if lk.created_at else None,
    }


class AuthPayload(BaseModel):
    login: str
    password: str
    display_name: Optional[str] = None


class TicketPayload(BaseModel):
    ticket: str


class CodePayload(BaseModel):
    ticket: str
    code: str


class ForgotPasswordPayload(BaseModel):
    login: str


class ResetPasswordPayload(BaseModel):
    ticket: str
    code: str
    new_password: str


class ItemCreatePayload(BaseModel):
    name: str
    category: str
    season: str = get_current_season()
    color: str = "Neutral"
    pattern: str = "Solid"
    occasion: str = "Casual"
    garment_type: Optional[str] = None


class ItemUpdatePayload(BaseModel):
    expected_version: Optional[int] = None
    name: Optional[str] = None
    category: Optional[str] = None
    garment_type: Optional[str] = None
    color: Optional[str] = None
    pattern: Optional[str] = None
    season: Optional[str] = None
    occasion: Optional[str] = None
    metal_tone: Optional[str] = None
    confirm_ready: bool = True


class RecommendPayload(BaseModel):
    occasion: str = ""
    location: str = ""
    manual_season: str = get_current_season()
    anchor_item_id: Optional[str] = None
    preview: bool = False
    daily: bool = False


class ScoreDraftPayload(BaseModel):
    zones: Dict[str, Optional[str]]
    occasion: str = ""
    season: str = get_current_season()


class LookSavePayload(BaseModel):
    name: str = "Saved Look"
    occasion: str = "Casual"
    scheduled_for: Optional[date] = None
    notes: str = ""
    season: Optional[str] = None
    zones: Dict[str, Optional[str]]


class WearLogPayload(BaseModel):
    item_ids: List[str]
    worn_on: Optional[date] = None
    request_key: Optional[str] = None


class ThresholdPayload(BaseModel):
    threshold_days: int


class ScheduleReminderPayload(BaseModel):
    scheduled_for: Optional[date] = None


class ContactPayload(BaseModel):
    name: str = ""
    email: str = ""
    subject: str = ""
    message: str = ""
    contact_ref: str = ""  # honeypot: hidden on the page, so only bots fill it in


@app.get("/api/health")
def health(db: Session = Depends(get_db)):
    if os.getenv("VERCEL"):
        db.execute(text("SELECT 1"))  # report the real state; a failure becomes a 503
    payload = {
        "status": "ok",
        "database": DB_BACKEND,
        "storage": "supabase-bucket" if (SUPABASE_URL and SUPABASE_SERVICE_KEY) else "local-disk",
        "email_verification": "on" if mail_enabled() else "off (SMTP_USER / SMTP_PASSWORD not set)",
        "stack": ["React", "FastAPI", "PostgreSQL/SQLAlchemy", "TensorFlow/Keras", "OpenCV", "scikit-learn"],
    }
    if DB_ERROR:
        payload["database_error"] = DB_ERROR
    return payload


CODE_MINUTES = 10
CODE_MAX_ATTEMPTS = 5
CODE_RESEND_SECONDS = 45
CODES_PER_EMAIL_HOUR = 5
CODES_TOTAL_HOUR = 80  # keeps a flood of sign-ups from getting the sending mailbox blocked


def _session_payload(acc: Account) -> Dict[str, Any]:
    return {
        "token": _sign_token(acc.id),
        "account": {
            "id": acc.id,
            "login": acc.login,
            "display_name": acc.display_name,
            "threshold_days": acc.threshold_days,
        },
    }


def _code_hash(ticket: str, code: str) -> str:
    return hmac.new(AUTH_SECRET, f"{ticket}:{code}".encode("utf-8"), hashlib.sha256).hexdigest()


def _issue_code(
    db: Session, email: str, purpose: str, display_name: str = "", password_hash: str = "", deliver: bool = True
) -> Dict[str, Any]:
    """Save a new code and email it. `deliver=False` skips only the email, so that asking for a
    reset gives the same answer whether or not the account exists."""
    now = int(time.time())
    db.query(EmailCode).filter(EmailCode.created_ts < now - 86400).delete()
    recent = db.query(EmailCode).filter(EmailCode.created_ts > now - 3600)
    mine = [row.created_ts for row in recent.filter(EmailCode.email == email)]
    if mine and now - max(mine) < CODE_RESEND_SECONDS:
        wait = CODE_RESEND_SECONDS - (now - max(mine))
        raise HTTPException(status_code=429, detail=f"Please wait {wait} seconds before asking for another code.")
    if len(mine) >= CODES_PER_EMAIL_HOUR or recent.count() >= CODES_TOTAL_HOUR:
        raise HTTPException(status_code=429, detail="Too many codes requested. Please try again in an hour.")

    ticket = secrets.token_urlsafe(32)
    code = f"{secrets.randbelow(1_000_000):06d}"
    db.add(
        EmailCode(
            id=ticket,
            email=email,
            purpose=purpose,
            code_hash=_code_hash(ticket, code),
            display_name=display_name,
            password_hash=password_hash,
            attempts=0,
            created_ts=now,
            expires_ts=now + CODE_MINUTES * 60,
        )
    )
    db.commit()  # also frees the database connection while the email is being sent
    if deliver:
        try:
            send_code(email, code, purpose, CODE_MINUTES)
        except Exception as exc:
            print(f"[mail] could not send a code: {type(exc).__name__}")
            db.query(EmailCode).filter(EmailCode.id == ticket).delete()
            db.commit()
            raise HTTPException(
                status_code=502, detail="We couldn't send the email. Check the address and try again."
            ) from exc
    return {
        "verification_required": True,
        "ticket": ticket,
        "email": email,
        "expires_minutes": CODE_MINUTES,
        "resend_seconds": CODE_RESEND_SECONDS,
    }


def _redeem_code(db: Session, ticket: str, code: str, purpose: str) -> Dict[str, str]:
    """Check a code. Each guess is counted in the database first, so parallel guesses can't
    get past the limit, and a code can be used only once."""
    now = int(time.time())
    live = db.query(EmailCode).filter(
        EmailCode.id == ticket, EmailCode.purpose == purpose, EmailCode.expires_ts > now
    )
    counted = live.filter(EmailCode.attempts < CODE_MAX_ATTEMPTS).update(
        {EmailCode.attempts: EmailCode.attempts + 1}, synchronize_session=False
    )
    db.commit()
    if not counted:
        raise HTTPException(status_code=400, detail="This code has expired. Please ask for a new one.")
    row = db.query(EmailCode).filter(EmailCode.id == ticket).first()
    clean = re.sub(r"\s", "", code)
    if not row or not hmac.compare_digest(row.code_hash, _code_hash(ticket, clean)):
        raise HTTPException(status_code=400, detail="That code isn't right. Please check your email and try again.")
    found = {"email": row.email, "display_name": row.display_name, "password_hash": row.password_hash}
    used = live.update({EmailCode.expires_ts: 0, EmailCode.password_hash: ""}, synchronize_session=False)
    if not used:
        db.rollback()
        raise HTTPException(status_code=400, detail="This code has already been used.")
    return found  # the caller commits, together with the change the code allows


@app.post("/api/auth/register", status_code=201)
def register(body: AuthPayload, db: Session = Depends(get_db)):
    # No account is ever made without a verified email, so sign-up stays closed until a
    # mailbox is set up (SMTP_USER / SMTP_PASSWORD).
    if not mail_enabled():
        raise HTTPException(status_code=503, detail="New sign-ups aren't open yet. Please try again later.")
    clean_login = body.login.strip().lower()
    if len(clean_login) > 120 or not _EMAIL_RE.fullmatch(clean_login) or _CONTROL_CHARS_RE.search(clean_login):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    if len(body.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
    if db.query(Account).filter(Account.login == clean_login).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    display_name = ((body.display_name or "").strip() or clean_login.split("@")[0])[:80]
    password_hash = hash_password(body.password)
    return _issue_code(db, clean_login, "register", display_name, password_hash)


@app.post("/api/auth/verify-email")
def verify_email(body: CodePayload, db: Session = Depends(get_db)):
    found = _redeem_code(db, body.ticket, body.code, "register")
    acc = Account(
        login=found["email"],
        display_name=found["display_name"],
        password_hash=found["password_hash"],
        threshold_days=30,
    )
    db.add(acc)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="An account with this email already exists.") from exc
    db.refresh(acc)
    return _session_payload(acc)


@app.post("/api/auth/resend-code")
def resend_code(body: TicketPayload, db: Session = Depends(get_db)):
    row = db.query(EmailCode).filter(EmailCode.id == body.ticket, EmailCode.expires_ts > 0).first()
    if not row or not mail_enabled():
        raise HTTPException(status_code=400, detail="Please start again to get a new code.")
    deliver = row.purpose == "register" or _can_reset(db, row.email)
    result = _issue_code(db, row.email, row.purpose, row.display_name, row.password_hash, deliver)
    db.query(EmailCode).filter(EmailCode.id == body.ticket).update({EmailCode.expires_ts: 0, EmailCode.password_hash: ""})
    db.commit()
    return result


@app.post("/api/auth/login")
def login(body: AuthPayload, db: Session = Depends(get_db)):
    clean_login = body.login.strip().lower()
    acc = db.query(Account).filter(Account.login == clean_login).first()
    if not acc or not verify_password(body.password, acc.password_hash):
        raise HTTPException(status_code=401, detail="Invalid login credentials.")
    return {
        "token": _sign_token(acc.id),
        "account": {
            "id": acc.id,
            "login": acc.login,
            "display_name": acc.display_name,
            "threshold_days": acc.threshold_days,
        },
    }


@app.post("/api/auth/demo")
def demo_session(db: Session = Depends(get_db)):
    acc = ensure_demo_account(db)
    return {
        "token": _sign_token(acc.id),
        "account": {
            "id": acc.id,
            "login": acc.login,
            "display_name": acc.display_name,
            "threshold_days": acc.threshold_days,
        },
    }


def _can_reset(db: Session, email: str) -> bool:
    # The demo account is shared and its address is not a real mailbox.
    return email != DEMO_LOGIN and db.query(Account.id).filter(Account.login == email).first() is not None


@app.post("/api/auth/forgot-password")
def forgot_password(body: ForgotPasswordPayload, db: Session = Depends(get_db)):
    clean_login = body.login.strip().lower()
    if not mail_enabled():
        raise HTTPException(status_code=503, detail="Password reset by email isn't set up yet.")
    if len(clean_login) > 120 or not _EMAIL_RE.fullmatch(clean_login) or _CONTROL_CHARS_RE.search(clean_login):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    return _issue_code(db, clean_login, "reset", deliver=_can_reset(db, clean_login))


@app.post("/api/auth/reset-password")
def reset_password(body: ResetPasswordPayload, db: Session = Depends(get_db)):
    if len(body.new_password) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters.")
    email = _redeem_code(db, body.ticket, body.code, "reset")["email"]
    acc = db.query(Account).filter(Account.login == email).first()
    if not acc or email == DEMO_LOGIN:
        raise HTTPException(status_code=400, detail="This code has expired. Please ask for a new one.")
    acc.password_hash = hash_password(body.new_password)
    db.commit()
    return _session_payload(acc)


@app.get("/api/auth/me")
def me(account: Account = Depends(get_current_account)):
    return {
        "id": account.id,
        "login": account.login,
        "display_name": account.display_name,
        "threshold_days": account.threshold_days,
    }


@app.delete("/api/auth/account")
def delete_account(account: Account = Depends(get_current_account), db: Session = Depends(get_db)):
    items = db.query(Item).filter(Item.owner_id == account.id).all()
    for it in items:
        delete_stored_image(it.image_key)
    db.query(EmailCode).filter(EmailCode.email == account.login).delete()
    db.delete(account)
    db.commit()
    return {"ok": True}


@app.get("/api/images/{image_key}")
def serve_image(image_key: str):
    if "/" in image_key or "\\" in image_key or ".." in image_key:
        raise HTTPException(status_code=400, detail="Invalid image key.")
    fp = STORAGE_DIR / image_key
    if not fp.exists():
        raise HTTPException(status_code=404, detail="Image not found.")
    media = "image/svg+xml" if fp.suffix.lower() == ".svg" else "image/jpeg"
    return FileResponse(fp, media_type=media)


def _make_placeholder_image(name: str, category: str, hex_code: str) -> str:
    """Create a tidy colour card for a piece added without a photo, so it is easy to recognise."""
    from html import escape

    h = (hex_code or "#D9B79A").lstrip("#")
    try:
        r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    except Exception:
        r, g, b = 217, 183, 154
    light = (0.299 * r + 0.587 * g + 0.114 * b) > 150
    fg = "#2A221E" if light else "#FFFFFF"
    sub = "rgba(42,34,30,0.6)" if light else "rgba(255,255,255,0.75)"
    words = escape(name.strip() or "New piece").split()
    lines, cur = [], ""
    for w in words:
        if len(cur) + len(w) + 1 > 14 and cur:
            lines.append(cur)
            cur = w
        else:
            cur = f"{cur} {w}".strip()
    if cur:
        lines.append(cur)
    lines = lines[:3]
    start_y = 400 - (len(lines) - 1) * 26
    text = "".join(
        f'<text x="300" y="{start_y + i * 52}" font-family="Georgia, serif" font-size="44" fill="{fg}" text-anchor="middle">{ln}</text>'
        for i, ln in enumerate(lines)
    )
    letter = escape((name.strip() or "P")[0].upper())
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800">'
        f'<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#{h}"/>'
        f'<stop offset="1" stop-color="#{h}" stop-opacity="0.72"/></linearGradient></defs>'
        '<rect width="600" height="800" fill="#FCF9F4"/><rect width="600" height="800" fill="url(#g)"/>'
        f'<circle cx="300" cy="230" r="92" fill="none" stroke="{sub}" stroke-width="2"/>'
        f'<text x="300" y="262" font-family="Georgia, serif" font-size="96" fill="{fg}" text-anchor="middle">{letter}</text>'
        f"{text}"
        f'<text x="300" y="{start_y + len(lines) * 52 + 30}" font-family="Arial, sans-serif" font-size="22" letter-spacing="5" fill="{sub}" text-anchor="middle">{escape(category.upper())}</text>'
        f'<text x="300" y="740" font-family="Arial, sans-serif" font-size="18" letter-spacing="3" fill="{sub}" text-anchor="middle">NO PHOTO YET</text>'
        "</svg>"
    )
    key = f"{uuid.uuid4().hex}.svg"
    return store_bytes(key, svg.encode("utf-8"), "image/svg+xml")


def _process_catalog_job(job_id: str, item_id: str, owner_id: str, expected_version: int, manual_name: str):
    with SessionLocal() as db:
        job = db.query(CatalogJob).filter(CatalogJob.id == job_id).first()
        item = db.query(Item).filter(Item.id == item_id, Item.owner_id == owner_id).first()
        if not job or not item or item.state == "Removed" or item.version != expected_version:
            return

        job.status = "Processing"
        item.state = "Processing"
        db.commit()
        sync_hub.publish_sync(owner_id, {"type": "item_updated", "item_id": item.id, "version": item.version})

        try:
            outcome = recognize_garment(item.image_key, item.category, manual_name)
        except Exception as exc:
            db.refresh(item)
            if item.state == "Removed" or item.version != expected_version:
                return
            item.state = "Failed"
            item.version += 1
            job.status = "Failed"
            job.error_message = str(exc)
            db.commit()
            sync_hub.publish_sync(owner_id, {"type": "item_updated", "item_id": item.id, "version": item.version})
            return

        db.refresh(item)
        if item.state == "Removed" or item.version != expected_version:
            return

        new_state = "Review" if outcome["needs_review"] else "Ready"
        item.tags = outcome["tags"]
        item.state = new_state
        item.version += 1
        job.status = new_state
        job.version = item.version
        db.commit()
        sync_hub.publish_sync(owner_id, {"type": "item_updated", "item_id": item.id, "version": item.version})


@app.get("/api/items")
def list_items(
    category: str = Query("all"),
    q: str = Query(""),
    season: str = Query(""),
    occasion: str = Query(""),
    color: str = Query(""),
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(Item)
        .filter(Item.owner_id == account.id, Item.state != "Removed")
        .order_by(Item.created_at.desc())
        .all()
    )
    stats = _get_wear_stats(db, account.id)
    serialized = [_serialize_item(r, db, stats) for r in rows]

    query_text = q.strip().lower()
    filtered = []
    for it in serialized:
        if category != "all" and it["category"] != category:
            continue
        if season and it["category"] != "jewellery" and it["season"].lower() != season.lower():
            continue
        if occasion and it["occasion"].lower() != occasion.lower():
            continue
        if color and it["color"].lower() != color.lower():
            continue
        if query_text:
            hay = " ".join([it["name"], it["garment_type"], it["color"], it["pattern"], it["season"], it["occasion"]]).lower()
            if query_text not in hay:
                continue
        filtered.append(it)
    return filtered


@app.post("/api/items", status_code=201)
def create_item(
    body: ItemCreatePayload,
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    clean_name = body.name.strip()[:60]
    if not clean_name:
        raise HTTPException(status_code=400, detail="Item name is required.")
    if body.category not in CATEGORY_TO_ZONE:
        raise HTTPException(status_code=400, detail="Unsupported category.")
    if body.season not in SEASONS:
        raise HTTPException(status_code=400, detail="Unsupported season.")

    cname = body.color.strip() or "Neutral"
    hx = COLOR_HEX_MAP.get(cname.lower(), "#D9B79A")

    item = Item(
        id=str(uuid.uuid4()),
        owner_id=account.id,
        image_key=_make_placeholder_image(clean_name, body.garment_type or body.category, hx),
        category=body.category,
        zone=CATEGORY_TO_ZONE[body.category],
        tags={
            "name": clean_name,
            "garment_type": body.garment_type or body.category.capitalize(),
            "color": cname,
            "dominant_colors": [cname],
            "hex": hx,
            "pattern": body.pattern or "Solid",
            "season": body.season,
            "occasion": body.occasion or "Casual",
            "confidence": 1.0,
            "uncertain_fields": [],
        },
        state="Ready",
        version=1,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    sync_hub.publish_sync(account.id, {"type": "item_updated", "item_id": item.id, "version": item.version})
    return _serialize_item(item, db)


@app.post("/api/items/upload", status_code=201)
async def upload_item_image(
    background_tasks: BackgroundTasks,
    photo: UploadFile = File(...),
    category: str = Form("clothing"),
    name: str = Form(""),
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    if category not in CATEGORY_TO_ZONE:
        raise HTTPException(status_code=400, detail="Invalid category selected.")

    raw = await photo.read()
    try:
        image_key, _ = validate_and_store_image(raw, photo.content_type)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    item_id = str(uuid.uuid4())
    job_id = str(uuid.uuid4())
    try:
        item = Item(
            id=item_id,
            owner_id=account.id,
            image_key=image_key,
            category=category,
            zone=CATEGORY_TO_ZONE[category],
            tags={
                "name": name.strip() or "Analyzing piece...",
                "garment_type": "",
                "color": "Pending",
                "dominant_colors": [],
                "hex": "#E3D5C2",
                "pattern": "Pending",
                "season": "Autumn",
                "occasion": "Casual",
                "confidence": 0.0,
                "uncertain_fields": [],
            },
            state="Pending",
            version=1,
        )
        job = CatalogJob(
            id=job_id,
            item_id=item_id,
            version=1,
            status="Pending",
        )
        db.add(item)
        db.add(job)
        db.commit()
        db.refresh(item)
    except Exception:
        db.rollback()
        delete_stored_image(image_key)
        raise HTTPException(status_code=500, detail="Failed to queue item upload.")

    background_tasks.add_task(_process_catalog_job, job_id, item_id, account.id, 1, name)
    return _serialize_item(item, db)


@app.post("/api/items/{item_id}/retry")
def retry_item_recognition(
    item_id: str,
    background_tasks: BackgroundTasks,
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    item = db.query(Item).filter(Item.id == item_id, Item.owner_id == account.id, Item.state != "Removed").first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found.")

    # Pieces added by hand have no photo (just a colour card), so there is nothing to scan:
    # keep the details the person chose and mark the piece ready.
    if (item.image_key or "").lower().endswith(".svg"):
        tags = dict(item.tags or {})
        tags["uncertain_fields"] = []
        tags["confidence"] = 1.0
        item.tags = tags
        item.state = "Ready"
        item.version += 1
        db.commit()
        db.refresh(item)
        sync_hub.publish_sync(account.id, {"type": "item_updated", "item_id": item.id, "version": item.version})
        return _serialize_item(item, db)

    job_id = str(uuid.uuid4())
    keep_name = (item.tags or {}).get("name", "")
    if keep_name.lower().startswith("analyzing"):
        keep_name = ""
    item.state = "Pending"
    item.version += 1
    db.add(CatalogJob(id=job_id, item_id=item.id, version=item.version, status="Pending"))
    db.commit()
    db.refresh(item)

    background_tasks.add_task(_process_catalog_job, job_id, item.id, account.id, item.version, keep_name)
    return _serialize_item(item, db)


@app.put("/api/items/{item_id}")
def update_item(
    item_id: str,
    body: ItemUpdatePayload,
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    item = db.query(Item).filter(Item.id == item_id, Item.owner_id == account.id, Item.state != "Removed").first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found.")
    if body.expected_version is not None and item.version != body.expected_version:
        raise HTTPException(status_code=409, detail="Item was modified in another session. Please refresh.")

    tags = dict(item.tags or {})
    if body.name is not None and body.name.strip():
        tags["name"] = body.name.strip()[:60]
    if body.garment_type is not None:
        tags["garment_type"] = body.garment_type.strip()[:40]
    if body.color is not None and body.color.strip():
        c = body.color.strip()[:24]
        tags["color"] = c
        tags["dominant_colors"] = [c]
        tags["hex"] = COLOR_HEX_MAP.get(c.lower(), tags.get("hex", "#D9B79A"))
    if body.pattern is not None:
        tags["pattern"] = body.pattern.strip()[:30]
    if body.season is not None and body.season in SEASONS:
        tags["season"] = body.season
    if body.occasion is not None:
        tags["occasion"] = body.occasion.strip()[:30]
    if body.metal_tone is not None:
        tags["metal_tone"] = body.metal_tone.strip()[:30]

    if body.category is not None and body.category in CATEGORY_TO_ZONE:
        item.category = body.category
        item.zone = CATEGORY_TO_ZONE[body.category]

    if body.confirm_ready:
        tags["uncertain_fields"] = []
        tags["confidence"] = 1.0
        item.state = "Ready"

    # A piece without a photo shows a colour card: redraw it so it matches the new details.
    if (item.image_key or "").lower().endswith(".svg"):
        old_key = item.image_key
        item.image_key = _make_placeholder_image(
            tags.get("name", "Piece"), tags.get("garment_type") or item.category, tags.get("hex", "#D9B79A")
        )
        delete_stored_image(old_key)

    item.tags = tags
    item.version += 1
    db.commit()
    db.refresh(item)
    sync_hub.publish_sync(account.id, {"type": "item_updated", "item_id": item.id, "version": item.version})
    return _serialize_item(item, db)


@app.post("/api/items/{item_id}/photo")
async def replace_item_photo(
    item_id: str,
    photo: UploadFile = File(...),
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    """Change the photo of a piece. The details the person chose are kept;
    only the colour swatch hex is refreshed from the new photo."""
    item = db.query(Item).filter(Item.id == item_id, Item.owner_id == account.id, Item.state != "Removed").first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found.")
    raw = await photo.read()
    try:
        new_key, bgr = validate_and_store_image(raw, photo.content_type)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    old_key = item.image_key
    tags = dict(item.tags or {})
    try:
        cols = analyze_garment_colors(bgr)
        if cols:
            tags["dominant_colors"] = [c["name"] for c in cols]
            tags["hex"] = cols[0]["hex"]
    except Exception:
        pass
    item.image_key = new_key
    item.tags = tags
    if item.state in ("Failed", "Pending"):
        item.state = "Ready"
    item.version += 1
    db.commit()
    db.refresh(item)
    if old_key and old_key != new_key and "images.unsplash.com" not in old_key:
        delete_stored_image(old_key)
    sync_hub.publish_sync(account.id, {"type": "item_updated", "item_id": item.id, "version": item.version})
    return _serialize_item(item, db)


@app.delete("/api/items/{item_id}")
def delete_item(
    item_id: str,
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    item = db.query(Item).filter(Item.id == item_id, Item.owner_id == account.id, Item.state != "Removed").first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found.")

    item.state = "Removed"
    item.version += 1
    delete_stored_image(item.image_key)
    db.commit()
    sync_hub.publish_sync(account.id, {"type": "item_removed", "item_id": item.id, "version": item.version})
    return {"ok": True}


@app.get("/api/profile")
def get_colour_profile(account: Account = Depends(get_current_account), db: Session = Depends(get_db)):
    prof = db.query(ColourProfile).filter(ColourProfile.owner_id == account.id).first()
    if not prof:
        return {"enabled": False, "profile": None, "palette": []}
    return {"enabled": True, "profile": prof.profile, "palette": prof.palette}


@app.post("/api/profile/selfie")
async def create_colour_profile(
    selfie: UploadFile = File(...),
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    raw = await selfie.read()
    try:
        estimated = estimate_skin_tone_profile(raw)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    finally:
        del raw

    prof = db.query(ColourProfile).filter(ColourProfile.owner_id == account.id).first()
    if prof:
        prof.profile = estimated["profile"]
        prof.palette = estimated["palette"]
    else:
        prof = ColourProfile(
            id=str(uuid.uuid4()),
            owner_id=account.id,
            profile=estimated["profile"],
            palette=estimated["palette"],
        )
        db.add(prof)
    db.commit()
    return {"enabled": True, "profile": prof.profile, "palette": prof.palette}


@app.delete("/api/profile")
def clear_colour_profile(account: Account = Depends(get_current_account), db: Session = Depends(get_db)):
    prof = db.query(ColourProfile).filter(ColourProfile.owner_id == account.id).first()
    if prof:
        db.delete(prof)
        db.commit()
    return {"enabled": False, "profile": None, "palette": []}


@app.post("/api/recommendations")
def recommendations(
    body: RecommendPayload,
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    return rank_recommendations(
        db,
        account.id,
        occasion=body.occasion,
        location=body.location,
        manual_season=body.manual_season,
        anchor_item_id=body.anchor_item_id,
        record_suggestions=not body.preview,
        daily=body.daily,
    )


def _hex_hsl(hex_code: str):
    import colorsys

    h = (hex_code or "#D9B79A").lstrip("#")
    try:
        r, g, b = int(h[0:2], 16) / 255, int(h[2:4], 16) / 255, int(h[4:6], 16) / 255
    except Exception:
        r, g, b = 0.85, 0.72, 0.6
    hh, ll, ss = colorsys.rgb_to_hls(r, g, b)
    return hh * 360, ss, ll


_NEUTRAL_NAMES = {"ivory", "cream", "beige", "taupe", "camel", "tan", "white", "black", "grey", "charcoal",
                  "silver", "gold", "espresso", "brown", "nude", "pearl", "straw", "neutral", "brass"}


_WARM_NEUTRALS = {"gold", "camel", "tan", "brown", "espresso", "beige", "nude", "straw", "brass", "cream", "ivory"}
_COOL_NEUTRALS = {"silver", "grey", "charcoal", "white", "black", "pearl", "taupe"}


def _is_warm_hue(h: float, s: float) -> bool:
    return s >= 0.15 and (h < 70 or h >= 330)


def _harmony(base_hex: str, base_name: str, other_hex: str, other_name: str):
    """Return (score 0..1, reason) for how well another piece's colour goes with the uploaded piece.

    The score depends on the uploaded colour itself: its warmth, depth and brightness decide
    which neutrals, metals and accent colours work, so different uploads get different picks.
    """
    h1, s1, l1 = _hex_hsl(base_hex)
    h2, s2, l2 = _hex_hsl(other_hex)
    o_low = (other_name or "").lower()
    b_low = (base_name or "").lower()
    base_neutral = s1 < 0.16 or b_low in _NEUTRAL_NAMES
    base_warm = _is_warm_hue(h1, s1)
    base_dark = l1 < 0.3
    base_light = l1 > 0.72

    if o_low in _NEUTRAL_NAMES or s2 < 0.16:
        is_metal = o_low in {"gold", "silver", "brass", "pearl"}
        warm_n = o_low in _WARM_NEUTRALS or (o_low not in _COOL_NEUTRALS and _is_warm_hue(h2, max(s2, 0.15)))
        depth_gap = abs(l1 - l2)
        score = 0.58 + 0.18 * min(depth_gap / 0.5, 1.0)
        if base_neutral:
            score -= 0.06
            reason = "keeps a calm, all-neutral palette" if depth_gap < 0.3 else "adds depth to a neutral base"
        elif warm_n == base_warm:
            score += 0.16
            reason = ("warms up" if base_warm else "cools down") + f" the {b_low} nicely"
            if is_metal:
                reason = f"is a {'warm' if base_warm else 'cool'} metal that flatters {b_low}"
        else:
            score += 0.02
            reason = "is a neutral, though a " + ("cooler" if base_warm else "warmer") + " one"
        if base_dark and l2 > 0.6:
            score += 0.06
            reason = f"lightens the deep {b_low}"
        elif base_light and l2 < 0.3:
            score += 0.05
            reason = f"grounds the soft {b_low}"
        return round(max(0.3, min(score, 0.95)), 3), reason

    if base_neutral:
        score = 0.72 + 0.18 * min(s2, 1.0)
        return round(min(score, 0.92), 3), "adds a soft pop of colour to the neutral base"

    d = abs(h1 - h2) % 360
    d = min(d, 360 - d)
    light_gap = abs(l1 - l2)
    if d <= 20:
        score, reason = 0.9 + 0.05 * min(light_gap / 0.3, 1.0), f"is a tonal match for the {b_low}"
    elif d <= 45:
        score, reason = 0.82, f"is a soft neighbour of {b_low} on the colour wheel"
    elif d >= 160:
        score, reason = 0.8, f"is a confident contrast to {b_low}"
    elif d >= 120:
        score, reason = 0.66, f"is a split contrast, best kept small"
    else:
        score, reason = 0.45, f"clashes a little with {b_low}"
    return round(min(score, 0.96), 3), reason


@app.post("/api/stylist")
async def style_garment_photo(
    photo: UploadFile = File(...),
    occasion: str = Form(""),
    notes: str = Form(""),
    language: str = Form("English"),
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    raw = await photo.read()
    try:
        key, bgr = validate_and_store_image(raw, photo.content_type)
        delete_stored_image(key)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    # 1. Read the uploaded piece itself: colours (background removed), detail level, shape.
    colours = analyze_garment_colors(bgr)
    detected_colors = [c["name"] for c in colours]
    primary = detected_colors[0] if detected_colors else "Neutral"
    primary_hex = colours[0]["hex"] if colours else "#D9B79A"
    detail = detail_level(bgr)
    is_detailed = detail >= 0.125
    h_img, w_img = bgr.shape[:2]
    shape_word = "outfit" if h_img / max(1, w_img) >= 1.05 else "piece"
    texture = "embroidered" if is_detailed else "plain"
    garment_name = f"{primary} {'embroidered ' if is_detailed else ''}{shape_word}".strip()

    occ = occasion.strip() or ("Festive" if is_detailed else "Casual")
    is_urdu = False  # the site is English-only
    p_low = primary.lower()

    def _img_url(k: str) -> str:
        return k if k.startswith("http") else f"/api/images/{k}"

    season_now = get_current_season()
    ready = (
        db.query(Item)
        .filter(Item.owner_id == account.id, Item.state == "Ready")
        .all()
    )
    by_zone: Dict[str, List[Item]] = {}
    for it in ready:
        by_zone.setdefault(it.zone, []).append(it)

    look_plan = [occ] + [o for o in ("Office", "Evening", "Casual", "Festive") if o.lower() != occ.lower()][:2]
    titles_en = {
        "Casual": "Effortless daytime", "Office": "Tailored polish", "Evening": "Evening glow",
        "Wedding": "Wedding guest", "Festive": "Festive edit", "Formal": "Formal finish", "Travel": "Travel easy",
    }
    titles_ur = {
        "Casual": "Halka phulka din ka look", "Office": "Office aur smart look", "Evening": "Shaam ki raunaq",
        "Wedding": "Shaadi ka look", "Festive": "Tehwaar ka look", "Formal": "Formal andaaz", "Travel": "Safar ke liye",
    }
    detail_en = "Let the embroidery shine: keep accessories simple." if is_detailed else "A plain base, so accessories can add interest."
    detail_ur = "Kadhai ko chamakne dein, accessories simple rakhein." if is_detailed else "Saada base hai, accessories se jaan daalein."
    outfit_lines_en = {
        "Casual": f"Let the {p_low} {shape_word} lead with relaxed, easy accents. {detail_en}",
        "Office": f"Ground the {p_low} tone with structured, quiet pieces. {detail_en}",
        "Evening": f"Lift the {p_low} {shape_word} with soft shine and one statement accent.",
        "Wedding": f"Pair the {p_low} {shape_word} with rich textures and fine jewellery.",
        "Festive": f"Celebrate the {p_low} {shape_word} with warm metallics and a jewelled clutch.",
        "Formal": f"Keep lines clean around the {p_low} {shape_word}; accessories stay minimal.",
        "Travel": f"Comfort first: the {p_low} {shape_word} with soft, easy layers.",
    }
    outfit_lines_ur = {
        "Casual": f"{primary} {shape_word} ko main rakhein, baaqi sab halka phulka. {detail_ur}",
        "Office": f"{primary} rang ko seedhe saaf, structured cheezon ke saath balance karein. {detail_ur}",
        "Evening": f"{primary} {shape_word} ke saath halki chamak aur ek statement cheez lagayein.",
        "Wedding": f"{primary} {shape_word} ke saath bhari texture aur nafees zewar pehnein.",
        "Festive": f"{primary} {shape_word} ke saath golden accents aur jhilmil clutch.",
        "Formal": f"{primary} {shape_word} ke ird gird lines saaf rakhein, accessories kam.",
        "Travel": f"Aaraam pehle: {p_low} {shape_word} ke saath narm layers.",
    }
    fallbacks = {"shoes": "Neutral flats or loafers", "bag": "Structured tan tote", "jewellery": "Small gold studs", "makeup": "Soft nude lip"}

    looks = []
    picks: List[Dict[str, Any]] = []
    seen_pick_ids: set = set()
    used_count: Dict[str, int] = {}
    for look_occ in look_plan:
        chosen: Dict[str, Dict[str, Any]] = {}
        scores: List[float] = []
        for zone in ("shoes", "bag", "jewellery", "makeup"):
            best = None
            for it in by_zone.get(zone, []):
                t = it.tags or {}
                harm, reason = _harmony(primary_hex, primary, t.get("hex", "#D9B79A"), t.get("color", ""))
                occ_fit = 1.0 if t.get("occasion") in (look_occ, "Everyday") else 0.55
                if look_occ in ("Wedding", "Festive", "Evening") and t.get("occasion") in ("Wedding", "Festive", "Evening", "Formal"):
                    occ_fit = 0.9 if t.get("occasion") != look_occ else 1.0
                seas = 1.0 if (it.category == "jewellery" or t.get("season") == season_now) else 0.7
                val = harm * 0.6 + occ_fit * 0.28 + seas * 0.12 - 0.12 * used_count.get(it.id, 0)
                if best is None or val > best[0]:
                    best = (val, it, harm, reason)
            if best:
                val, it, harm, reason = best
                used_count[it.id] = used_count.get(it.id, 0) + 1
                t = it.tags or {}
                chosen[zone] = {"id": it.id, "name": t.get("name", "Piece"), "color": t.get("color", ""), "image_key": it.image_key, "reason": reason}
                scores.append(max(0.0, min(1.0, val + 0.12 * (used_count[it.id] - 1))))
        for z, p in chosen.items():
            if p["id"] not in seen_pick_ids and len(picks) < 8:
                seen_pick_ids.add(p["id"])
                picks.append({
                    "id": p["id"], "name": p["name"], "image": _img_url(p["image_key"]), "zone": z,
                    "why": (f"{p['color']} {p['reason']}." if not is_urdu else f"{p['color']} rang {p_low} ke saath achha lagta hai."),
                })
        look_score = round(55 + 43 * (sum(scores) / len(scores)), 1) if scores else None
        looks.append({
            "title": (titles_ur if is_urdu else titles_en).get(look_occ, f"{look_occ} look"),
            "occasion": look_occ,
            "score": look_score,
            "zones": {z: p["id"] for z, p in chosen.items()},
            "outfit": (outfit_lines_ur if is_urdu else outfit_lines_en).get(look_occ, f"Style the {p_low} {shape_word} with neutral layers."),
            "shoes": chosen.get("shoes", {}).get("name", fallbacks["shoes"]),
            "bag": chosen.get("bag", {}).get("name", fallbacks["bag"]),
            "jewellery": chosen.get("jewellery", {}).get("name", fallbacks["jewellery"]),
            "hair_makeup": chosen.get("makeup", {}).get("name", fallbacks["makeup"]),
        })

    palette_txt = ", ".join(detected_colors)
    tex_en = "fine embroidery" if is_detailed else "a smooth, plain finish"
    tex_ur = "barik kadhai" if is_detailed else "saada, smooth kapra"
    summary = (
        f"Is {shape_word} mein {palette_txt} rang aur {tex_ur} nazar aaya. Aap ki almari se {occ.lower()} ke liye is ke saath jachne wali cheezein chuni gayi hain."
        if is_urdu
        else f"We see {palette_txt} tones with {tex_en} in this {shape_word}, and pulled the pieces from your closet that suit it best for {occ.lower()} wear."
    ) + (f" Note: {notes.strip()}" if notes.strip() else "")

    neutral = p_low in _NEUTRAL_NAMES or p_low in {"navy"}
    tips = [
        (f"{primary} ek neutral rang hai, is ke saath aik bold accent khoob jachay ga." if is_urdu
         else f"{primary} is a calm base, so one bold accent (bag or lip) will lift the look.")
        if neutral else
        (f"{primary} rang ko neutral ya metallic accessories ke saath balance karein." if is_urdu
         else f"Let {p_low} stay the hero: pair it with neutrals or soft metallics."),
        ("Kadhai wale kapre ke saath zewar halka rakhein." if is_urdu else "With embroidery, keep jewellery delicate so the detail shows.")
        if is_detailed else
        ("Saade kapre par statement jewellery khoob lagti hai." if is_urdu else "A plain fabric is the perfect canvas for a statement earring or clutch."),
        "Joote ka rang skin tone ke qareeb ho to qad lamba lagta hai." if is_urdu
        else "Shoes close to your skin tone visually lengthen the silhouette.",
    ]
    avoid = (
        ["Do bhaari prints aik saath na pehnein."] if is_urdu else ["Pairing it with another busy print or heavy embroidery."]
    ) if is_detailed else (
        ["Bahut saare tez rang aik saath na milayen."] if is_urdu else ["Mixing several loud colours at once."]
    )

    return {
        "garment": {
            "name": garment_name[0].upper() + garment_name[1:],
            "colors": detected_colors,
            "color_hexes": [c["hex"] for c in colours],
            "hex": primary_hex,
            "texture": texture,
            "style": f"{occ}, balanced",
            "best_season": season_now,
        },
        "summary": summary,
        "looks": looks,
        "closet_picks": picks,
        "tips": tips,
        "avoid": avoid,
        "demo": False,
    }


@app.post("/api/planner/score")
def score_draft(
    body: ScoreDraftPayload,
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    item_ids = [iid for iid in body.zones.values() if iid]
    if not item_ids:
        return {"score": 0.0, "breakdown": [], "warnings": []}

    items = (
        db.query(Item)
        .filter(Item.owner_id == account.id, Item.id.in_(item_ids), Item.state == "Ready")
        .all()
    )
    prof = db.query(ColourProfile).filter(ColourProfile.owner_id == account.id).first()
    co_wear = _build_cowear_map(db, account.id)
    return score_combination(items, body.occasion, body.season, prof, co_wear)


@app.get("/api/looks")
def list_looks(account: Account = Depends(get_current_account), db: Session = Depends(get_db)):
    looks = (
        db.query(Look)
        .options(joinedload(Look.look_items).joinedload(LookItem.item))
        .filter(Look.owner_id == account.id)
        .order_by(Look.created_at.desc())
        .all()
    )
    stats = _get_wear_stats(db, account.id)
    return [_serialize_look(lk, db, stats) for lk in looks]


@app.post("/api/looks", status_code=201)
def save_look(
    body: LookSavePayload,
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    selected_pairs = [(z, iid) for z, iid in body.zones.items() if iid]
    if not selected_pairs:
        raise HTTPException(status_code=400, detail="Select at least one piece before saving a look.")

    item_ids = [iid for _, iid in selected_pairs]
    items = (
        db.query(Item)
        .filter(Item.owner_id == account.id, Item.id.in_(item_ids), Item.state == "Ready")
        .all()
    )
    found_map = {it.id: it for it in items}
    missing = [z for z, iid in selected_pairs if iid not in found_map]
    if missing:
        raise HTTPException(
            status_code=409,
            detail=f"Selected item in zone(s) {', '.join(missing)} is no longer available.",
        )

    prof = db.query(ColourProfile).filter(ColourProfile.owner_id == account.id).first()
    co_wear = _build_cowear_map(db, account.id)
    look_season = body.season if body.season in SEASONS else get_current_season()
    scored = score_combination(items, body.occasion, look_season, prof, co_wear)

    look = Look(
        id=str(uuid.uuid4()),
        owner_id=account.id,
        name=(body.name or "Saved Look").strip()[:120],
        occasion=body.occasion or "Casual",
        scheduled_for=body.scheduled_for,
        notes=body.notes.strip()[:300],
        score=scored["score"],
    )
    db.add(look)
    db.flush()
    for zone, iid in selected_pairs:
        db.add(LookItem(id=str(uuid.uuid4()), look_id=look.id, item_id=iid, zone=zone))
    db.commit()
    db.refresh(look)
    sync_hub.publish_sync(account.id, {"type": "look_saved", "look_id": look.id})
    return _serialize_look(look, db)


@app.delete("/api/looks/{look_id}")
def delete_look(look_id: str, account: Account = Depends(get_current_account), db: Session = Depends(get_db)):
    look = db.query(Look).filter(Look.id == look_id, Look.owner_id == account.id).first()
    if not look:
        raise HTTPException(status_code=404, detail="Look not found.")
    db.delete(look)
    db.commit()
    return {"ok": True}


@app.post("/api/wear")
def log_wear_event(
    body: WearLogPayload,
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    if not body.item_ids:
        raise HTTPException(status_code=400, detail="No items specified to record wear.")

    req_key = (body.request_key or str(uuid.uuid4())).strip()[:64]
    worn_date = body.worn_on or date.today()
    items = (
        db.query(Item)
        .filter(Item.owner_id == account.id, Item.id.in_(body.item_ids), Item.state != "Removed")
        .all()
    )
    if not items:
        raise HTTPException(status_code=404, detail="No valid owned items found.")

    inserted = 0
    for it in items:
        exists = (
            db.query(WearEvent)
            .filter(WearEvent.item_id == it.id, WearEvent.request_key == req_key)
            .first()
        )
        if not exists:
            db.add(
                WearEvent(
                    id=str(uuid.uuid4()),
                    owner_id=account.id,
                    item_id=it.id,
                    worn_on=worn_date,
                    request_key=req_key,
                )
            )
            inserted += 1
    db.commit()
    sync_hub.publish_sync(account.id, {"type": "wear_logged", "count": inserted})
    return {"ok": True, "recorded": inserted, "request_key": req_key, "worn_on": worn_date.isoformat()}


@app.get("/api/trends")
def get_trends(
    season: str = Query(default_factory=get_current_season),
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    return compute_wear_analytics(db, account.id, season)


@app.get("/api/reminders")
def get_reminders(account: Account = Depends(get_current_account), db: Session = Depends(get_db)):
    rows = (
        db.query(Reminder)
        .filter(Reminder.owner_id == account.id, Reminder.status == "open")
        .order_by(Reminder.created_at.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "item_id": r.item_id,
            "status": r.status,
            "suggested_look": r.suggested_look,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@app.post("/api/reminders/check")
def check_dormant_reminders(account: Account = Depends(get_current_account), db: Session = Depends(get_db)):
    rows = run_dormancy_check(db, account)
    return [
        {
            "id": r.id,
            "item_id": r.item_id,
            "status": r.status,
            "suggested_look": r.suggested_look,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@app.post("/api/reminders/{reminder_id}/schedule")
def schedule_reminder_look(
    reminder_id: str,
    body: ScheduleReminderPayload,
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    rem = db.query(Reminder).filter(Reminder.id == reminder_id, Reminder.owner_id == account.id).first()
    if not rem:
        raise HTTPException(status_code=404, detail="Reminder not found.")

    sugg = rem.suggested_look or {}
    zones = sugg.get("zones", {})
    sched_date = body.scheduled_for or date.today()

    look = Look(
        id=str(uuid.uuid4()),
        owner_id=account.id,
        name=f"Resurfaced: {sugg.get('anchor_name', 'Wardrobe Piece')}",
        occasion="Casual",
        scheduled_for=sched_date,
        notes="Scheduled from dormant item reminder.",
        score=float(sugg.get("score", 85.0)),
    )
    db.add(look)
    db.flush()
    for z, iid in zones.items():
        if iid:
            db.add(LookItem(id=str(uuid.uuid4()), look_id=look.id, item_id=iid, zone=z))

    rem.status = "scheduled"
    db.commit()
    sync_hub.publish_sync(account.id, {"type": "look_saved", "look_id": look.id})
    return {"ok": True, "look_id": look.id, "scheduled_for": sched_date.isoformat()}


@app.post("/api/reminders/{reminder_id}/dismiss")
def dismiss_reminder(
    reminder_id: str,
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    rem = db.query(Reminder).filter(Reminder.id == reminder_id, Reminder.owner_id == account.id).first()
    if not rem:
        raise HTTPException(status_code=404, detail="Reminder not found.")
    rem.status = "dismissed"
    db.commit()
    return {"ok": True}


@app.put("/api/settings/threshold")
def update_threshold(
    body: ThresholdPayload,
    account: Account = Depends(get_current_account),
    db: Session = Depends(get_db),
):
    if body.threshold_days < 1 or body.threshold_days > 365:
        raise HTTPException(status_code=400, detail="Threshold must be between 1 and 365 days.")
    account.threshold_days = body.threshold_days
    db.commit()
    return {"threshold_days": account.threshold_days}




@app.post("/api/contact", status_code=201)
def send_contact_message(body: ContactPayload, db: Session = Depends(get_db)):
    """Save a message from the public Contact page (no sign-in needed)."""
    if body.contact_ref.strip():
        raise HTTPException(status_code=400, detail="Your message could not be sent. Please try again.")

    name = " ".join(_CONTROL_CHARS_RE.sub(" ", body.name).split())
    email = body.email.strip()
    subject = " ".join(_CONTROL_CHARS_RE.sub(" ", body.subject).split())
    message = _CONTROL_CHARS_RE.sub("", body.message).strip()

    if not 2 <= len(name) <= 80:
        raise HTTPException(status_code=400, detail="Please enter your name (2 to 80 characters).")
    if len(email) > 254 or _CONTROL_CHARS_RE.search(email) or not _EMAIL_RE.fullmatch(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    if not 3 <= len(subject) <= 120:
        raise HTTPException(status_code=400, detail="Please enter a subject (3 to 120 characters).")
    if not 10 <= len(message) <= 2000:
        raise HTTPException(status_code=400, detail="Please write a message (10 to 2000 characters).")

    # The SQLite fallback is temporary, so a message saved there would never reach the owner.
    if DB_BACKEND != "postgresql" and (DB_ERROR or os.getenv("VERCEL")):
        raise HTTPException(status_code=503, detail="Messages can't be saved right now. Please try again later.")

    try:
        db.add(ContactMessage(name=name, email=email, subject=subject, message=message))
        db.commit()
    except Exception as exc:
        db.rollback()
        print(f"[contact] could not save a message: {type(exc).__name__}")
        raise HTTPException(
            status_code=503, detail="Messages can't be saved right now. Please try again later."
        ) from exc
    return {"ok": True}


@app.get("/api/sync/config")
def sync_config(account: Account = Depends(get_current_account)) -> Dict[str, Any]:
    """Where the browser listens for live updates (Supabase Realtime channel)."""
    return realtime_config(account.id)


@app.get("/api/ping")
def ping() -> Dict[str, str]:
    """Tiny keep-warm endpoint for an uptime pinger (no database work)."""
    return {"status": "ok"}


@app.websocket("/ws/sync")
async def websocket_sync(websocket: WebSocket, token: str = Query("")):
    owner_id = _verify_token(token)
    if not owner_id:
        await websocket.close(code=1008)
        return
    await sync_hub.connect(owner_id, websocket)
    try:
        await websocket.send_json({"type": "connected", "owner_id": owner_id})
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        sync_hub.disconnect(owner_id, websocket)


# ---------------------------------------------------------------------------
# FR-11: automatic nightly dormancy check (default 02:00 local server time).
# Runs for every owner, creates reminders for dormant items, and never logs wear.
# ---------------------------------------------------------------------------
import threading
from datetime import timedelta as _timedelta

NIGHTLY_CHECK_HOUR = int(os.getenv("NIGHTLY_CHECK_HOUR", "2"))
_nightly_started = False


def run_nightly_dormancy_for_all() -> int:
    db = SessionLocal()
    checked = 0
    try:
        for acc in db.query(Account).all():
            try:
                run_dormancy_check(db, acc)
                checked += 1
            except Exception as exc:  # keep going for other owners
                db.rollback()
                print(f"[nightly] dormancy check failed for {acc.id}: {exc}")
    finally:
        db.close()
    print(f"[nightly] dormancy check done for {checked} owner(s) at {datetime.now().isoformat(timespec='seconds')}")
    return checked


def _nightly_loop() -> None:
    while True:
        now = datetime.now()
        nxt = now.replace(hour=NIGHTLY_CHECK_HOUR, minute=0, second=0, microsecond=0)
        if nxt <= now:
            nxt += _timedelta(days=1)
        time.sleep(max(60.0, (nxt - now).total_seconds()))
        try:
            run_nightly_dormancy_for_all()
        except Exception as exc:
            print(f"[nightly] run failed: {exc}")


@app.on_event("startup")
def _start_nightly_scheduler() -> None:
    global _nightly_started
    # Serverless hosts (Vercel) cannot keep a background thread alive; there the
    # daily Vercel Cron calls /api/cron/nightly instead.
    if _nightly_started or os.getenv("DISABLE_NIGHTLY_CHECK") == "1" or os.getenv("VERCEL"):
        return
    _nightly_started = True
    threading.Thread(target=_nightly_loop, name="nightly-dormancy", daemon=True).start()


@app.get("/api/cron/nightly")
def cron_nightly(authorization: str = Header("")) -> Dict[str, Any]:
    """Daily dormancy check for serverless hosts (Vercel Cron sends CRON_SECRET)."""
    secret = os.getenv("CRON_SECRET", "")
    if not secret or authorization != f"Bearer {secret}":
        raise HTTPException(status_code=401, detail="Unauthorized")
    return {"checked": run_nightly_dormancy_for_all()}
