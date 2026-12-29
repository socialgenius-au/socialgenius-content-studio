"""Permission regression through authenticated, isolated real API routes."""
import pytest
from sqlalchemy import select
from app.config import settings
from app.models.brand_kit import BrandKit
from app.models.user import User
from app.services.client_workspace import delegated_media_allowed
from test_saas import lab, post_doc

@pytest.mark.asyncio
async def test_owner_staff_admin_client_and_revocation(lab,monkeypatch):
    c,sessions,people,h=lab
    monkeypatch.setattr(settings,"SG_PLATFORM_OWNER_USER_ID",people["admin"].id)
    async with sessions() as db:
        for name,role in [("freeuser","post_creator_client"),("plususer","post_creator_client"),("singleuser","admin")]:
            u=await db.get(User,people[name].id);u.role=role;people[name].role=role
        await db.commit()
    k=people["freeuser"].id
    other=people["plususer"].id
    target=f"account:{k}"
    def kit(name):return {"name":name,"kit":{"brand_names":[],"colors":{"primary":"#124C39"},"logos":[],"fonts":[],"font_roles":{},"assets":[]}}
    r=await c.post("/brand-kits/",headers=h("freeuser"),json=kit("Client fixture brand"));assert r.status_code==201,r.text
    kid=r.json()["id"]
    r=await c.post("/brand-kits/",headers=h("plususer"),json=kit("Other fixture brand"));assert r.status_code==201,r.text
    otherkit=r.json()["id"]
    result=await c.get("/brand-kits/workspaces",headers=h("admin"));assert result.status_code==200,result.text
    assert target in [w["id"] for w in result.json()["workspaces"]]
    r=await c.get("/brand-kits/workspaces",headers=h("freeuser"));assert [w["id"] for w in r.json()["workspaces"]]==[target]
    r=await c.get("/brand-kits/",headers=h("admin",target));assert r.status_code==200,r.text
    assert [b["id"] for b in r.json()]==[kid]
    assert (await c.get(f"/brand-kits/{kid}",headers=h("freeuser"))).status_code==200
    assert (await c.get(f"/brand-kits/{otherkit}",headers=h("freeuser"))).status_code==404
    assert (await c.get(f"/brand-kits/{kid}",headers=h("plususer",target))).status_code==404
    assert (await c.get(f"/brand-kits/{kid}",headers=h("outsider",target))).status_code==404
    assert (await c.get(f"/brand-kits/{kid}",headers=h("singleuser",target))).status_code==404
    assert (await c.get(f"/brand-kits/{kid}",headers=h("staff",target))).status_code==404
    assert (await c.get("/brand-kits/workspace-grants",headers=h("singleuser"))).status_code==403
    def grant(name):return f'/brand-kits/workspace-grants/{people[name].id}/{k}'
    body={"active":True,"manage_brand":False,"edit_projects":False}
    assert (await c.put(grant("staff"),headers=h("singleuser"),json=body)).status_code==403
    assert (await c.put(grant("staff"),headers=h("admin"),json=body)).status_code==200
    assert (await c.get(f"/brand-kits/{kid}",headers=h("staff",target))).status_code==200
    assert (await c.post("/brand-kits/",headers=h("staff",target),json=kit("Forbidden"))).status_code==403
    assert (await c.put(f"/brand-kits/{kid}",headers=h("staff",target),json=kit("Forbidden"))).status_code==403
    assert (await c.delete(f"/brand-kits/{kid}",headers=h("staff",target))).status_code==403
    assert (await c.get(f"/brand-kits/{otherkit}",headers=h("staff",f"account:{other}"))).status_code==404
    assert (await c.put(grant("singleuser"),headers=h("admin"),json={**body,"manage_brand":True,"edit_projects":True})).status_code==200
    r=await c.post("/brand-kits/",headers=h("singleuser",target),json=kit("Created through central service"));assert r.status_code==201,r.text
    central=r.json()["id"];assert (await c.get(f"/brand-kits/{central}",headers=h("freeuser"))).status_code==200
    async with sessions() as db:
        assert (await db.get(BrandKit,central)).user_id==k
        assert await delegated_media_allowed(db,await db.get(User,people["staff"].id),k)
    doc=post_doc("fixture-guided");doc["context"]["brandKitId"]=kid
    r=await c.post("/carousels/",headers=h("admin",target),json={"document":doc});assert r.status_code==201,r.text
    assert (await c.get("/carousels/fixture-guided",headers=h("freeuser"))).status_code==200
    assert (await c.get("/carousels/fixture-guided",headers=h("plususer"))).status_code==404
    bad=post_doc("fixture-cross-tenant");bad["context"]["brandKitId"]=otherkit
    r=await c.post("/carousels/",headers=h("admin",target),json={"document":bad});assert r.status_code==422,r.text
    assert (await c.put(grant("staff"),headers=h("admin"),json={**body,"active":False})).status_code==200
    assert (await c.get(f"/brand-kits/{kid}",headers=h("staff",target))).status_code==404
    async with sessions() as db:
        assert not await delegated_media_allowed(db,await db.get(User,people["staff"].id),k)

@pytest.mark.asyncio
async def test_enrolled_subscriber_no_legacy_delegation_and_direct_media_revocation(lab,monkeypatch):
    from app.models.saas import SaaSEnrollment
    from app.services.media_access import MediaAuthMiddleware, create_media_token
    from app import database
    import httpx
    from starlette.responses import PlainTextResponse
    c,sessions,people,h=lab
    monkeypatch.setattr(settings,"SG_PLATFORM_OWNER_USER_ID",people["admin"].id)
    monkeypatch.setattr(database,"AsyncSessionLocal",sessions)
    k=people["freeuser"].id; staff=people["staff"].id; target=f"account:{k}"
    async def protected(scope,receive,send):
        await PlainTextResponse("fixture only")(scope,receive,send)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=MediaAuthMiddleware(protected)),base_url="http://fixture") as media:
        token=create_media_token(staff)[0]
        url=f"/uploads/{k}/fixture.png?mt={token}"
        assert (await media.get(url)).status_code==403
        grant=f"/brand-kits/workspace-grants/{staff}/{k}"
        permissions={"active":True,"manage_brand":False,"edit_projects":True}
        assert (await c.put(grant,headers=h("admin"),json=permissions)).status_code==200
        allowed=await media.get(url);assert allowed.status_code==200 and allowed.headers["cache-control"]=="private, no-store"
        async with sessions() as db:
            db.add(SaaSEnrollment(user_id=staff));await db.commit()
        assert (await c.get("/brand-kits/",headers=h("staff",target))).status_code==404
        assert (await media.get(url)).status_code==403
        assert (await c.put(grant,headers=h("admin"),json=permissions)).status_code==404
        assert target not in [w["id"] for w in (await c.get("/brand-kits/workspaces",headers=h("staff"))).json()["workspaces"]]
