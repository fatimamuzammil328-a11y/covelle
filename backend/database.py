import os
import time
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

DEFAULT_SQLITE_URL = f"sqlite:///{(BASE_DIR / 'wardrobe.db').as_posix()}"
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


def _create_engine_with_fallback():
    global DB_ERROR
    if RAW_DATABASE_URL:
        normalized = _normalize_db_url(RAW_DATABASE_URL)
        for attempt in range(4):  # retry briefly: a network/DNS hiccup at start-up should not drop us to SQLite
            try:
                connect_args = {"connect_timeout": 5} if normalized.startswith("postgresql") else {}
                pg_engine = create_engine(
                    normalized,
                    pool_pre_ping=True,
                    pool_recycle=300,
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
