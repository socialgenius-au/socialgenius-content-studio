"""One-time, hash-only client provisioning from protected runtime configuration."""
import json
import logging
import os
import re
from sqlalchemy import select
from app.database import AsyncSessionLocal
from app.models.user import User
from app.post_creator_access import ROLE
logger = logging.getLogger(__name__)

async def seed_post_creator_client() -> None:
    raw = os.getenv("POST_CREATOR_CLIENT_BOOTSTRAP", "").strip()
    if not raw:
        return
    cfg = json.loads(raw)
    username, email, hashed = cfg["username"], cfg["email"], cfg["password_hash"]
    if not re.fullmatch(r"[a-z0-9_.-]{3,64}", username) or not re.fullmatch(r"[a-z0-9_.-]+@example\.invalid", email) or not re.fullmatch(r"\$2[aby]\$12\$[./A-Za-z0-9]{53}", hashed):
        raise RuntimeError("Invalid restricted-client bootstrap configuration")
    async with AsyncSessionLocal() as db:
        row = (await db.execute(select(User).where(User.username == username))).scalar_one_or_none()
        if row:
            if row.role != ROLE or row.email != email:
                raise RuntimeError("Restricted client bootstrap username collision; existing account unchanged")
            return
        db.add(User(username=username,email=email,hashed_password=hashed,role=ROLE,is_active=True))
        await db.commit()
        logger.info("Restricted Post Creator client provisioned: %s", username)
