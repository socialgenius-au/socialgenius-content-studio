"""One-time, hash-only client provisioning from protected runtime configuration."""
import json
import logging
import os
import re
from sqlalchemy import select, or_
from app.database import AsyncSessionLocal
from app.models.user import User
from app.post_creator_access import ROLE
logger = logging.getLogger(__name__)

async def seed_post_creator_client() -> None:
    raw = os.getenv("POST_CREATOR_CLIENT_BOOTSTRAP", "").strip()
    if raw:
        await _provision(json.loads(raw), legacy=True)
    additional = os.getenv('POST_CREATOR_CLIENT_BOOTSTRAP_ADDITIONAL', '').strip()
    if additional:
        configs = json.loads(additional)
        if not isinstance(configs, list) or len(configs) > 20:
            raise RuntimeError('Invalid additional client bootstrap configuration')
        for cfg in configs:
            await _provision(cfg, legacy=False)


async def _provision(cfg: dict, *, legacy: bool) -> None:
    username, email, hashed = cfg["username"], cfg["email"], cfg["password_hash"]
    valid_identity = (bool(re.fullmatch(r"[a-z0-9_.-]{3,64}", username)) and bool(re.fullmatch(r"[a-z0-9_.-]+@example\.invalid", email))) if legacy else (username == email and len(username) <= 64 and bool(re.fullmatch(r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}", email)))
    if not valid_identity or not re.fullmatch(r"\$2[aby]\$12\$[./A-Za-z0-9]{53}", hashed):
        raise RuntimeError("Invalid restricted-client bootstrap configuration")
    async with AsyncSessionLocal() as db:
        row = (await db.execute(select(User).where(or_(User.username == username, User.email == email)))).scalars().all()
        if row:
            if len(row) != 1 or row[0].role != ROLE or row[0].email != email or row[0].username != username:
                if legacy:
                    raise RuntimeError("Restricted client bootstrap username collision; existing account unchanged")
                logger.warning("Restricted client bootstrap identity collision; existing accounts unchanged")
            return
        db.add(User(username=username,email=email,hashed_password=hashed,role=ROLE,is_active=True))
        await db.commit()
        logger.info("Restricted Post Creator client provisioned: %s", username)
