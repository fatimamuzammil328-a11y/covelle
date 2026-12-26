import os
import time
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from sqlalchemy.pool import NullPool

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

# Vercel's code folder is read-only, so a fallback SQLite file must live in /tmp there.
_SQLITE_PATH = Path("/tmp/wardrobe.db") if os.getenv("VERCEL") else BASE_DIR / "wardrobe.db"
DEFAULT_SQLITE_URL = f"sqlite:///{_SQLITE_PATH.as_posix()}"
RAW_DATABASE_URL = os.getenv("DATABASE_URL", "").strip()
DB_ERROR = ""


def _normalize_db_url(url: str) -> str:
    if url.startswith("postgres://"):
        return "postgresql+psycopg2://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg2://" + url[len("postgresql://") :]
    return url


class Base(DeclarativeBase):
    pass


def _connect_with_retry(dialect, _record, cargs, cparams):
    """Supabase allows few connections at once, so when it is full wait briefly for a free one."""
    for delay in (0.3, 0.6, 1.0, 1.5, None):
        try:
            return dialect.connect(*cargs, **cparams)
        except dialect.loaded_dbapi.OperationalError as exc:
            if delay is None or "max clients" not in str(exc):
                raise
            time.sleep(delay)


def _create_serverless_engine(url: str):
    """Vercel runs many short-lived copies of this app. An idle pool in each copy uses up
    Supabase's connection limit, so close every connection as soon as its request is done.
    There is no SQLite fallback here: data saved in a copy's /tmp would be lost."""
    pg_engine = create_engine(url, poolclass=NullPool, connect_args={"connect_timeout": 5})
    event.listen(pg_engine, "do_connect", _connect_with_retry)
    return pg_engine


def _create_engine_with_fallback():
    global DB_ERROR
    if RAW_DATABASE_URL and os.getenv("VERCEL"):
        return _create_serverless_engine(_normalize_db_url(RAW_DATABASE_URL)), "postgresql"
    if RAW_DATABASE_URL:
        normalized = _normalize_db_url(RAW_DATABASE_URL)
        for attempt in range(4):  # retry briefly: a network/DNS hiccup at start-up should not drop us to SQLite
            try:
                connect_args = {"connect_timeout": 5} if normalized.startswith("postgresql") else {}
                pg_engine = create_engine(
                    normalized,
                    pool_pre_ping=True,
                    pool_recycle=300,
                    # small pool: each serverless instance keeps few Supabase connections
                    pool_size=int(os.getenv("DB_POOL_SIZE", "3")),
                    max_overflow=int(os.getenv("DB_MAX_OVERFLOW", "5")),
                    connect_args=connect_args,
                )
                with pg_engine.connect() as conn:
                    conn.execute(text("SELECT 1"))
                return pg_engine, "postgresql"
            except Exception as exc:
                DB_ERROR = str(exc)
                if attempt < 3:
                    time.sleep(4)

    sqlite_engine = create_engine(
        DEFAULT_SQLITE_URL,
        connect_args={"check_same_thread": False},
    )
    return sqlite_engine, "sqlite-relational-fallback"


engine, DB_BACKEND = _create_engine_with_fallback()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
