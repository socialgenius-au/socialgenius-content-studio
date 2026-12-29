"""CI-01 additive tables in the existing application database.

Files are immutable, content-addressed and private. Storing the original bytes in
the existing DB avoids dependence on an unverified container upload mount and
keeps them out of the general-purpose, deletable creative asset library.
"""
from datetime import date, datetime
from sqlalchemy import Date, DateTime, ForeignKey, Integer, JSON, LargeBinary, String, Text, UniqueConstraint, Index, func
from sqlalchemy.orm import Mapped, mapped_column, deferred
from app.database import Base


class IntelligenceMarket(Base):
    __tablename__ = "ci_workspace_markets"
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    market_key: Mapped[str] = mapped_column(String(64), index=True)
    market: Mapped[dict] = mapped_column(JSON)
    assigned_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class IntelligenceBlob(Base):
    __tablename__ = "ci_original_blobs"
    sha256: Mapped[str] = mapped_column(String(64), primary_key=True)
    mime: Mapped[str] = mapped_column(String(100))
    size: Mapped[int] = mapped_column(Integer)
    content: Mapped[bytes] = deferred(mapped_column(LargeBinary))


class IntelligenceReport(Base):
    __tablename__ = "ci_reports"
    __table_args__ = (
        UniqueConstraint("series_key", "version", name="uq_ci_series_version"),
        UniqueConstraint("series_key", "fingerprint", name="uq_ci_series_content"),
        Index("ix_ci_market_category", "market_key", "category", "status"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    series_key: Mapped[str] = mapped_column(String(64), index=True)
    market_key: Mapped[str] = mapped_column(String(64))
    market: Mapped[dict] = mapped_column(JSON)
    private_owner_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), index=True)
    category: Mapped[str] = mapped_column(String(32))
    title: Mapped[str] = mapped_column(String(240))
    version: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(24))  # draft, submitted, approved, rejected
    research_date: Mapped[date] = mapped_column(Date)
    review_months: Mapped[int] = mapped_column(Integer)
    next_review_date: Mapped[date] = mapped_column(Date)
    fingerprint: Mapped[str] = mapped_column(String(64))
    structured: Mapped[dict] = mapped_column(JSON)
    files: Mapped[list] = mapped_column(JSON)
    notes: Mapped[str] = mapped_column(Text, default="")
    source_urls: Mapped[list] = mapped_column(JSON, default=list)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    reviewed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    review_notes: Mapped[str | None] = mapped_column(Text)


class IntelligenceRefresh(Base):
    __tablename__ = "ci_refresh_requests"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    active_key: Mapped[str | None] = mapped_column(String(64), unique=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    requested_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    report_id: Mapped[str] = mapped_column(ForeignKey("ci_reports.id"))
    series_key: Mapped[str] = mapped_column(String(64), index=True)
    baseline_version: Mapped[int] = mapped_column(Integer)
    market: Mapped[dict] = mapped_column(JSON)
    category: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(24), default="requested")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_report_id: Mapped[str | None] = mapped_column(ForeignKey("ci_reports.id"))


class IntelligenceDownload(Base):
    """Append-only original-file delivery ledger; each successful response costs one download."""
    __tablename__ = "ci_downloads"
    __table_args__ = (Index("ix_ci_download_subscription_report", "subscription_id", "report_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    report_id: Mapped[str] = mapped_column(ForeignKey("ci_reports.id"), index=True)
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    subscription_id: Mapped[str | None] = mapped_column(ForeignKey("saas_subscriptions.id"), nullable=True)
    file_index: Mapped[int | None] = mapped_column(Integer, nullable=True)  # null = complete original package
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class IntelligenceDownloadRequest(Base):
    __tablename__ = "ci_download_requests"
    __table_args__ = (Index("ix_ci_request_subscription_report", "subscription_id", "report_id", "status"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    report_id: Mapped[str] = mapped_column(ForeignKey("ci_reports.id"))
    subscription_id: Mapped[str] = mapped_column(ForeignKey("saas_subscriptions.id"))
    requested_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(String(20), default="requested")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    review_notes: Mapped[str | None] = mapped_column(Text)


class IntelligenceInterest(Base):
    """A registered reader's interest in a report series; updates are explicitly opt-in."""
    __tablename__ = "ci_research_interests"
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    series_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    last_report_id: Mapped[str] = mapped_column(ForeignKey("ci_reports.id"))
    views: Mapped[int] = mapped_column(Integer, default=0)
    updates_opt_in: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
