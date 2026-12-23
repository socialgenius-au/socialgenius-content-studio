"""Version metadata only; the editable designs remain CarouselTemplate records."""
from datetime import datetime
from sqlalchemy import DateTime, ForeignKey, Integer, JSON, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column
from app.database import Base


class CreativeCollection(Base):
    __tablename__ = "creative_collections"
    __table_args__ = (UniqueConstraint("collection_key", "collection_version", name="uq_creative_collection_version"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    collection_key: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    collection_version: Mapped[int] = mapped_column(Integer, nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="draft")
    manifest: Mapped[dict] = mapped_column(JSON, nullable=False)
    asset_map: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
