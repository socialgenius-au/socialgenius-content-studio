"""Deliberate one-time provisioning using the existing User and auth services.

Run interactively inside the existing acceptance API service only. Password input
is hidden; no password, token, account change or secret is committed or logged.
The current application isolates documents/assets by owner; no workspace table exists.
"""
import argparse
import asyncio
import getpass
import os
import re
import sys

ACCEPTANCE_ENVIRONMENT_ID = "a2b1fad2-b0db-4fc3-a42e-b6ebb1d0c4a3"
ACCEPTANCE_PROJECT_ID = "313d324c-9076-4ca3-bcc4-c49fe91587f9"
ACCEPTANCE_SERVICE_ID = "484ba6eb-6899-409d-ad1e-4c805216e703"


def verify_scope(username: str, env: dict) -> None:
    if (env.get("RAILWAY_ENVIRONMENT_ID") != ACCEPTANCE_ENVIRONMENT_ID
            or env.get("RAILWAY_PROJECT_ID") != ACCEPTANCE_PROJECT_ID
            or env.get("RAILWAY_SERVICE_ID") != ACCEPTANCE_SERVICE_ID):
        raise ValueError("Refused: run only inside the specified Railway acceptance environment.")
    if not re.fullmatch(r"sg_reel_acceptance_[a-z0-9_]{1,32}", username):
        raise ValueError("Use an explicitly identifiable sg_reel_acceptance_ username.")


async def provision(username: str, password: str) -> None:
    from sqlalchemy import select, or_
    from sqlalchemy.exc import IntegrityError
    from app.database import AsyncSessionLocal
    from app.models.user import User
    from app.services.auth import hash_password
    email = username + "@example.test"
    async with AsyncSessionLocal() as db:
        exists = (await db.execute(select(User.id).where(or_(User.username == username, User.email == email)))).first()
        if exists:
            raise SystemExit("Account already exists. No changes made.")
        db.add(User(username=username, email=email, hashed_password=hash_password(password), role="editor", is_active=True))
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            raise SystemExit("Account already exists or conflicts with existing data. No changes made.")
    print("Created isolated owner account:", username)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("username", help="e.g. sg_reel_acceptance_primary")
    args = parser.parse_args()
    try:
        verify_scope(args.username, os.environ)
    except ValueError as e:
        raise SystemExit(str(e))
    if not (sys.stdin.isatty() and sys.stderr.isatty()):
        raise SystemExit("An interactive terminal is required for hidden password entry.")
    password = getpass.getpass("Choose a unique acceptance-only password (12–72 bytes): ")
    confirmation = getpass.getpass("Confirm password: ")
    if password != confirmation or len(password) < 12 or len(password.encode("utf-8")) > 72 or args.username.lower() in password.lower():
        raise SystemExit("Password validation failed. No changes made.")
    asyncio.run(provision(args.username, password))


if __name__ == "__main__":
    main()
