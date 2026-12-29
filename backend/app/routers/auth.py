from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.database import get_db
from app.limiter import limiter
from app.models.user import User
from app.schemas.auth import LoginRequest, TokenResponse
from app.services.auth import verify_password, create_token
from app.deps import current_user

router = APIRouter()


@router.post("/login", response_model=TokenResponse)
@limiter.limit("5/minute")
async def login(request: Request, body: LoginRequest, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.username == body.username))
    user = result.scalar_one_or_none()

    if not user or user.role == "workspace_storage" or not verify_password(body.password, user.hashed_password):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account disabled")

    return TokenResponse(
        access_token=create_token(user.id, user.username, user.role, user.token_version),
        user_id=user.id,
        username=user.username,
        role=user.role,
    )


@router.get("/me")
async def me(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    from app.services.saas import has_managed_seat
    from app.services.client_workspace import platform_owner, global_admin
    return {"platform_owner":platform_owner(user),"global_admin":global_admin(user),"id": user.id, "username": user.username, "email": user.email, "role": user.role, "saas_managed": user.role == "saas_member" or await has_managed_seat(db,user.id)}


from pydantic import BaseModel, Field
from app.services.auth import hash_password

class ChangePassword(BaseModel):
    current_password: str = Field(min_length=1, max_length=72)
    new_password: str = Field(min_length=12, max_length=72)

@router.post("/change-password")
@limiter.limit("5/minute")
async def change_password(request: Request, body: ChangePassword, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if len(body.new_password.encode("utf-8")) > 72:
        raise HTTPException(422, "Password must be at most 72 UTF-8 bytes.")
    if not verify_password(body.current_password, user.hashed_password):
        raise HTTPException(400, "Current password is incorrect.")
    if body.new_password == body.current_password or user.username.lower() in body.new_password.lower():
        raise HTTPException(422, "Choose a different password, without your username.")
    user.hashed_password = hash_password(body.new_password)
    user.token_version += 1
    await db.commit()
    return {"message": "Password changed. Sign in again."}
