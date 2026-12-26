from __future__ import annotations

import uuid
from datetime import date, datetime, timezone

from sqlalchemy import (
    DDL,
    JSON,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    event,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Account(Base):
    __tablename__ = "accounts"
    __table_args__ = (
        CheckConstraint("threshold_days > 0", name="ck_account_threshold_positive"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    login: Mapped[str] = mapped_column(String(120), unique=True, nullable=False, index=True)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False, default="Wardrobe Owner")
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    threshold_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    items: Mapped[list["Item"]] = relationship("Item", back_populates="owner", cascade="all, delete-orphan")
    colour_profile: Mapped["ColourProfile | None"] = relationship(
        "ColourProfile", back_populates="owner", uselist=False, cascade="all, delete-orphan"
    )
    looks: Mapped[list["Look"]] = relationship("Look", back_populates="owner", cascade="all, delete-orphan")


class ColourProfile(Base):
    __tablename__ = "colour_profiles"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    owner_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("accounts.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    profile: Mapped[str] = mapped_column(String(20), nullable=False)
    palette: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)

    owner: Mapped["Account"] = relationship("Account", back_populates="colour_profile")


class Item(Base):
    __tablename__ = "items"
    __table_args__ = (
        Index("ix_items_owner_category", "owner_id", "category"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    owner_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    image_key: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(32), nullable=False)
    zone: Mapped[str] = mapped_column(String(32), nullable=False)
    tags: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    state: Mapped[str] = mapped_column(String(24), nullable=False, default="Ready")
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    owner: Mapped["Account"] = relationship("Account", back_populates="items")
    jobs: Mapped[list["CatalogJob"]] = relationship("CatalogJob", back_populates="item", cascade="all, delete-orphan")
    wear_events: Mapped[list["WearEvent"]] = relationship(
        "WearEvent", back_populates="item", cascade="all, delete-orphan"
    )


class CatalogJob(Base):
    __tablename__ = "catalog_jobs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    item_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="Pending")
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)

    item: Mapped["Item"] = relationship("Item", back_populates="jobs")


class Look(Base):
    __tablename__ = "looks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    owner_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False, default="Saved Look")
    occasion: Mapped[str] = mapped_column(String(64), nullable=False, default="Casual")
    scheduled_for: Mapped[date | None] = mapped_column(Date, nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    owner: Mapped["Account"] = relationship("Account", back_populates="looks")
    look_items: Mapped[list["LookItem"]] = relationship(
        "LookItem", back_populates="look", cascade="all, delete-orphan"
    )


class LookItem(Base):
    __tablename__ = "look_items"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    look_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("looks.id", ondelete="CASCADE"), nullable=False, index=True
    )
    item_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    zone: Mapped[str] = mapped_column(String(32), nullable=False)

    look: Mapped["Look"] = relationship("Look", back_populates="look_items")
    item: Mapped["Item"] = relationship("Item")


class Reminder(Base):
    __tablename__ = "reminders"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    owner_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    item_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    suggested_look: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="open")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class Suggestion(Base):
    __tablename__ = "suggestions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    owner_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    item_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    shown_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class WearEvent(Base):
    __tablename__ = "wear_events"
    __table_args__ = (
        UniqueConstraint("item_id", "request_key", name="uq_wearevent_item_request"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    owner_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    item_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    worn_on: Mapped[date] = mapped_column(Date, nullable=False)
    request_key: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    item: Mapped["Item"] = relationship("Item", back_populates="wear_events")


class ContactMessage(Base):
    """A message sent from the public Contact page. Read it in Supabase > Table Editor."""

    __tablename__ = "contact_messages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    email: Mapped[str] = mapped_column(String(254), nullable=False)
    subject: Mapped[str] = mapped_column(String(120), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)


class EmailCode(Base):
    """One emailed code, for a new sign-up or a password reset. A new account waits here and is
    only added to `accounts` once its code is entered, so every account made this way is verified."""

    __tablename__ = "email_codes"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)  # secret ticket held by the browser
    email: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    purpose: Mapped[str] = mapped_column(String(16), nullable=False)
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    password_hash: Mapped[str] = mapped_column(Text, nullable=False, default="")
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_ts: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    expires_ts: Mapped[int] = mapped_column(Integer, nullable=False)


# The browser holds Supabase's anon key, so lock these tables in the same transaction that
# creates them: Row Level Security on with no policies means only the backend can read them.
for _private in (ContactMessage, EmailCode):
    event.listen(
        _private.__table__,
        "after_create",
        DDL(f"ALTER TABLE {_private.__tablename__} ENABLE ROW LEVEL SECURITY").execute_if(dialect="postgresql"),
    )
