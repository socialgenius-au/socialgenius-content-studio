"""Only permissions for existing account-owned workspaces; no copy of client data."""
from datetime import datetime
from sqlalchemy import Boolean, DateTime, ForeignKey, func
from sqlalchemy.orm import Mapped, mapped_column
from app.database import Base


class ClientWorkspaceGrant(Base):
    __tablename__ = "client_workspace_grants"
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    manage_brand: Mapped[bool] = mapped_column(Boolean, default=False)
    edit_projects: Mapped[bool] = mapped_column(Boolean, default=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    changed_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
