"""SG-SAAS-01 additive commercial tables; native creative rows remain in their existing tables."""
from datetime import datetime
from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, BigInteger, JSON, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column
from app.database import Base


class SaaSPlan(Base):
    __tablename__ = "saas_plans"
    code: Mapped[str] = mapped_column(String(50), primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    config: Mapped[dict] = mapped_column(JSON)
    revision: Mapped[int] = mapped_column(Integer, default=1)


class SaaSSubscription(Base):
    __tablename__ = "saas_subscriptions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    plan_code: Mapped[str] = mapped_column(ForeignKey("saas_plans.code"), index=True)
    status: Mapped[str] = mapped_column(String(24), default="active")
    payment_status: Mapped[str] = mapped_column(String(24), default="not_configured")
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    renews_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SaaSWorkspace(Base):
    __tablename__ = "saas_workspaces"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    subscription_id: Mapped[str] = mapped_column(ForeignKey("saas_subscriptions.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    # Optional mapping to authoritative Ops client UUID; never trust caller-provided mapping for access.
    ops_client_id: Mapped[str | None] = mapped_column(String(64), unique=True)
    # A newly created NON-login storage owner. Never points to an existing user/customer's files.
    storage_owner_id: Mapped[int] = mapped_column(ForeignKey("users.id"), unique=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class SaaSSeat(Base):
    __tablename__ = "saas_seats"
    __table_args__ = (UniqueConstraint("subscription_id", "user_id", name="uq_saas_subscription_user"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    subscription_id: Mapped[str] = mapped_column(ForeignKey("saas_subscriptions.id"), index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), index=True)
    email: Mapped[str] = mapped_column(String(255))
    state: Mapped[str] = mapped_column(String(20))  # invited | active | inactive
    manager: Mapped[bool] = mapped_column(Boolean, default=False)
    invite_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    invite_expires: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SaaSEnrollment(Base):
    """An opted-in identity stays managed even after seat reassignment/revocation."""
    __tablename__ = "saas_enrollments"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)


class SaaSGrant(Base):
    __tablename__ = "saas_workspace_grants"
    seat_id: Mapped[str] = mapped_column(ForeignKey("saas_seats.id"), primary_key=True)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("saas_workspaces.id"), primary_key=True)
    role: Mapped[str] = mapped_column(String(20))  # manager | editor | viewer


class SaaSUsage(Base):
    __tablename__ = "saas_usage"
    __table_args__ = (
        UniqueConstraint("subscription_id", "request_key", name="uq_saas_request"),
        Index("ix_saas_usage_period", "subscription_id", "period", "seat_id"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    subscription_id: Mapped[str] = mapped_column(ForeignKey("saas_subscriptions.id"))
    workspace_id: Mapped[str] = mapped_column(ForeignKey("saas_workspaces.id"))
    seat_id: Mapped[str] = mapped_column(ForeignKey("saas_seats.id"))
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    period: Mapped[str] = mapped_column(String(7))  # UTC calendar month at reservation
    request_key: Mapped[str] = mapped_column(String(160))
    fingerprint: Mapped[str] = mapped_column(String(64))
    retry_of: Mapped[str | None] = mapped_column(ForeignKey("saas_usage.id"))
    tool: Mapped[str] = mapped_column(String(50))
    state: Mapped[str] = mapped_column(String(20))  # reserved | succeeded | failed | uncertain
    requested: Mapped[dict] = mapped_column(JSON)
    planned: Mapped[dict] = mapped_column(JSON)
    actual: Mapped[dict] = mapped_column(JSON)
    alternatives: Mapped[int] = mapped_column(Integer)
    provider: Mapped[str | None] = mapped_column(String(50))
    ceiling_micros: Mapped[int] = mapped_column(BigInteger, default=0)
    actual_micros: Mapped[int | None] = mapped_column(BigInteger)
    error_code: Mapped[str | None] = mapped_column(String(80))
    result_ref: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    settled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SaaSAudit(Base):
    __tablename__ = "saas_audit"
    id: Mapped[int] = mapped_column(primary_key=True)
    subscription_id: Mapped[str | None] = mapped_column(ForeignKey("saas_subscriptions.id"), index=True)
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(50))
    subject: Mapped[str] = mapped_column(String(120))
    details: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SaaSBillingEvent(Base):
    __tablename__ = "saas_billing_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    subscription_id: Mapped[str] = mapped_column(ForeignKey("saas_subscriptions.id"), index=True)
    action: Mapped[str] = mapped_column(String(40))
    snapshot: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
