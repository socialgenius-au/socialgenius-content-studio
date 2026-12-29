"""CI-01 isolated acceptance contract. Synthetic fixture, NOT Flourish research."""
import io
import asyncio
import json
from datetime import datetime, timezone
from PIL import Image, ImageDraw
import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from sqlalchemy import select, func, event
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from app.database import Base, get_db
from app.config import settings
from app.limiter import limiter
from app.models.user import User
from app.models.commercial_intelligence import IntelligenceReport, IntelligenceBlob, IntelligenceRefresh
from app.routers import commercial_intelligence, auth, saas
from app.services import saas as svc
from app.services.auth import create_token, hash_password
from app.post_creator_access import ROLE
from app.services.commercial_intelligence import Market, market_key, review_date
from datetime import date

MARKET = dict(country="Australia",state="NSW",city="Sydney",region="Greater Sydney",industry="Synthetic Wellness Fixture",sub_industry="")
OTHER = {**MARKET,"region":"Another synthetic market"}
BASE = "/commercial-intelligence"
PASSWORD = "Fixture-only-password-12"

def evidence(value="Synthetic evidence", kind="observation"):
    return {"value":value,"kind":kind,"sources":["https://example.test/research"],"observation_date":"2026-12-01","confidence":"medium"}

def structured(count=18):
    return {"schema_version":1,"findings":[{"title":"Fixture finding",**evidence()}],
        "competitors":[{"business_name":f"Fixture competitor {i+1}","classification":"direct" if i%2 else "indirect",
        "geographical_market":"Greater Sydney","market_positioning":evidence(f"Synthetic positioning {i+1}"),
        "published_pricing":evidence(f"AUD {i+1} (synthetic test, not real pricing)","verified")} for i in range(count)],
        "opportunities":[{"title":f"Synthetic opportunity {i+1}",**evidence("Test hypothesis","hypothesis")} for i in range(7)],
        "audiences":[{"title":"Synthetic audience",**evidence("Fixture target segment")}],"recommendations":[]}

def image(n):
    im=Image.new("RGB",(180,240),(240,240,240));ImageDraw.Draw(im).text((10,35),f"SYNTHETIC PAGE {n}",fill=(10,10,10));b=io.BytesIO();im.save(b,"PNG");return b.getvalue()

def pdf():
    b=io.BytesIO()
    Image.new("RGB",(100,150),"white").save(b,"PDF",save_all=True,append_images=[Image.new("RGB",(100,150),"lightgray")])
    return b.getvalue()

@pytest_asyncio.fixture
async def lab(tmp_path,monkeypatch):
    monkeypatch.setattr(settings,"COMMERCIAL_INTELLIGENCE_ENABLED",True)
    engine=create_async_engine("sqlite+aiosqlite:///"+str(tmp_path/"ci.db"),connect_args={"timeout":30})
    @event.listens_for(engine.sync_engine,"connect")
    def sql_config(conn,_): conn.execute("PRAGMA foreign_keys=ON")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    dbs=async_sessionmaker(engine,expire_on_commit=False)
    users={}
    async with dbs() as db:
        password_hash=hash_password(PASSWORD)
        for name,role in [("admin","admin"),("client_a",ROLE),("client_b",ROLE),("client_c",ROLE),("seat","editor")]:
            u=User(username=name,email=name+"@example.test",hashed_password=password_hash,role=role,is_active=True)
            db.add(u);await db.flush();users[name]=u
        await db.commit();await svc.seed_plans(db)
    app=FastAPI()
    app.state.limiter=limiter
    app.include_router(commercial_intelligence.router,prefix=BASE)
    app.include_router(auth.router,prefix="/auth")
    app.include_router(saas.router,prefix="/saas")
    async def db_override():
        async with dbs() as db: yield db
    app.dependency_overrides[get_db]=db_override
    def h(name,wid=None):
        u=users[name]
        headers={"Authorization":"Bearer "+create_token(u.id,u.username,u.role,u.token_version)}
        if wid:headers["X-SG-Workspace"]=wid
        return headers
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://testserver") as c:
        yield c,dbs,users,h,engine
    await engine.dispose()

def meta(category="competitor",target=None,market=MARKET,day="2026-12-01",roles=None,data=None):
    return {"title":"SYNTHETIC acceptance fixture","market":market,"category":category,
        "private_owner_id":target,"research_date":day,"review_months":3,"notes":"Isolated test only",
        "source_urls":["https://example.test/research"],"file_roles":roles or [],"structured":data}

async def upload(c,h,m,files=(),path="import"):
    return await c.post(BASE+"/admin/"+path,headers=h,data={"metadata":json.dumps(m)},files=[("files",(name,raw,mime)) for name,raw,mime in files])

async def publish(c,h,r):
    rid=r["id"]
    assert (await c.post(BASE+"/admin/reports/"+rid+"/submit",headers=h)).status_code==200
    assert (await c.post(BASE+"/admin/reports/"+rid+"/approve",headers=h,json={"notes":"Reviewed fixture only","visual_reviewed":True,"confidentiality_reviewed":False})).status_code==422
    result=await c.post(BASE+"/admin/reports/"+rid+"/approve",headers=h,json={"notes":"Reviewed fixture only","visual_reviewed":True,"confidentiality_reviewed":True})
    assert result.status_code==200,result.text
    return result.json()

@pytest.mark.asyncio
async def test_import_persistence_permissions_context_and_refresh(lab):
    c,dbs,users,h,engine=lab
    admin=h("admin")
    for n,m in [("client_a",MARKET),("client_b",MARKET),("client_c",OTHER)]:
        res=await c.put(BASE+"/admin/markets/"+str(users[n].id),json=m,headers=admin);assert res.status_code==200,res.text
    # 12 original pages + corresponding JSON, deliberately in non-numeric order.
    files=[(f"page-{i}.png",image(i),"image/png") for i in [3,1,2,*range(4,13)]]
    data=structured()
    files.append(("research.json",json.dumps(data).encode(),"application/json"))
    m=meta(roles=["visual"]*12+["structured"])
    v=await upload(c,admin,m,files,"validate");assert v.status_code==200,v.text
    assert (v.json()["visual_pages"],v.json()["competitors"],v.json()["opportunities"],v.json()["audiences"])==(12,18,7,1)
    assert (await upload(c,h("client_a"),m,files)).status_code==403
    draft=await upload(c,admin,m,files);assert draft.status_code==201,draft.text
    row=draft.json();rid=row["id"]
    assert row["files"][0]["name"]=="page-3.png" and row["next_review_date"]=="2027-03-01"
    assert (await c.get(BASE+"/reports/"+rid,headers=h("client_a"))).status_code==404
    assert (await c.get(BASE+"/context",headers=h("client_a"))).json()["reports"]==[]
    assert (await upload(c,admin,m,files)).status_code==409
    assert (await c.post(BASE+"/admin/reports/"+rid+"/approve",headers=admin,json={"notes":"Invalid state","visual_reviewed":True,"confidentiality_reviewed":True})).status_code==409
    approved=await publish(c,admin,row)
    assert approved["status"]=="approved"
    for n in ("client_a","client_b"):
        assert (await c.get(BASE+"/reports",headers=h(n))).json()[0]["id"]==rid
        report=(await c.get(BASE+"/context",headers=h(n))).json()["reports"][0]
        assert len(report["structured"]["competitors"])==18 and len(report["structured"]["opportunities"])==7
        assert report["structured"]["competitors"][0]["published_pricing"]["kind"]=="verified"
    assert (await c.get(BASE+"/reports/"+rid,headers=h("client_c"))).status_code==200 # published reusable research is now open to registered users
    assert (await c.get(BASE+"/reports/"+rid+"/files/0",headers=h("client_c"))).status_code==403
    assert (await c.get(BASE+"/context",headers=h("client_c"))).json()["reports"]==[]
    for i,f in enumerate(files):
        assert (await c.get(BASE+f"/reports/{rid}/files/{i}",headers=h("client_a"))).status_code==403
        original=await c.get(BASE+f"/reports/{rid}/files/{i}",headers=admin)
        assert original.status_code==200 and original.content==f[1]
        assert original.headers["cache-control"]=="private, no-store"
        if i<12:
            page=await c.get(BASE+f"/reports/{rid}/files/{i}/pages/0",headers=h("client_a"))
            assert page.status_code==200 and page.headers["content-type"]=="image/png"
            assert Image.open(io.BytesIO(page.content)).tobytes()==Image.open(io.BytesIO(f[1])).tobytes()
    import zipfile
    assert (await c.get(BASE+f"/reports/{rid}/download",headers=h("client_a"))).status_code==403
    package = await c.get(BASE+f"/reports/{rid}/download",headers=admin)
    assert package.status_code==200
    with zipfile.ZipFile(io.BytesIO(package.content)) as archive:
        assert len(archive.namelist())==12
        assert archive.read("001/page-3.png")==files[0][1]
    assert (await c.get(BASE+f"/reports/{rid}/download",headers=h("client_c"))).status_code==403
    # Login again in a new HTTP client session, same permanent DB, no JS cache or old token.
    await engine.dispose()
    login=await c.post("/auth/login",json={"username":"client_a","password":PASSWORD})
    assert login.status_code==200,login.text
    logged_in={"Authorization":"Bearer "+login.json()["access_token"]}
    assert (await c.get(BASE+"/reports/"+rid,headers=logged_in)).status_code==200
    # Client recommendations remain private, even when another client shares the same market.
    private={"recommendations":[{"title":"Fixture private direction",**evidence("PRIVATE TEST ONLY","recommendation")}]}
    pr=await upload(c,admin,meta("business",users["client_a"].id,data=private));assert pr.status_code==201,pr.text
    private_id=pr.json()["id"];await publish(c,admin,pr.json())
    assert (await c.get(BASE+"/reports/"+private_id,headers=logged_in)).status_code==200
    assert (await c.get(BASE+"/reports/"+private_id,headers=h("client_b"))).status_code==404
    assert (await c.get(BASE+"/context",headers=h("client_b"),params={"owner_id":users["client_a"].id})).status_code==404
    assert "PRIVATE TEST ONLY" not in (await c.get(BASE+"/context",headers=h("client_b"))).text
    assert (await upload(c,admin,meta(data=private))).status_code==422
    # Manual refresh is deduplicated and stays active until a newer version is approved.
    request=await c.post(BASE+"/reports/"+rid+"/refresh",headers=logged_in);assert request.status_code==200,request.text
    dup=await c.post(BASE+"/reports/"+rid+"/refresh",headers=logged_in);assert dup.json()["id"]==request.json()["id"] and dup.json()["already_requested"]
    assert (await c.get(BASE+"/admin/refresh-requests",headers=h("client_a"))).status_code==403
    inbox=(await c.get(BASE+"/admin/refresh-requests",headers=admin)).json();assert inbox[0]["status"]=="requested"
    new=await upload(c,admin,meta(day="2027-03-01",roles=m["file_roles"]),files);assert new.status_code==201,new.text
    v2=new.json();assert v2["version"]==2
    # New version uses existing file bytes; report records remain separate.
    async with dbs() as db:
        assert await db.scalar(select(func.count()).select_from(IntelligenceBlob))==13
    ctx=(await c.get(BASE+"/context",headers=logged_in)).json()
    assert rid in [r["id"] for r in ctx["reports"]] and v2["id"] not in [r["id"] for r in ctx["reports"]]
    await publish(c,admin,v2)
    history=(await c.get(BASE+"/reports",params={"history":True},headers=logged_in)).json()
    assert {rid,v2["id"],private_id}=={r["id"] for r in history}
    active=(await c.get(BASE+"/context",headers=logged_in)).json()["reports"]
    assert v2["id"] in [r["id"] for r in active] and rid not in [r["id"] for r in active]
    assert (await c.get(BASE+"/reports/"+rid,headers=logged_in)).status_code==200
    assert (await c.get(BASE+"/admin/refresh-requests",headers=admin)).json()[0]["status"]=="fulfilled"
    assert (await c.post(BASE+"/reports/"+rid+"/refresh",headers=logged_in)).status_code==404

@pytest.mark.asyncio
async def test_pdf_validation_and_rejected_draft(lab):
    c,_,users,h,_=lab
    admin=h("admin")
    files=[("fixture.pdf",pdf(),"application/pdf")]
    r=await upload(c,admin,meta("industry",roles=["visual"],data={"findings":[{"title":"fixture",**evidence()}]}),files)
    assert r.status_code==201,r.text
    report=r.json();rid=report["id"]
    assert report["files"][0]["pages"]==2
    p=await c.get(BASE+f"/reports/{rid}/files/0/pages/1?width=180",headers=admin)
    assert p.status_code==200 and p.content.startswith(b"\x89PNG")
    assert (await c.get(BASE+f"/reports/{rid}/files/0/pages/2",headers=admin)).status_code==404
    assert (await c.post(BASE+"/admin/reports/"+rid+"/submit",headers=admin)).status_code==200
    assert (await c.post(BASE+"/admin/reports/"+rid+"/reject",headers=admin,json={"notes":"Synthetic rejection"})).status_code==200
    assert (await c.post(BASE+"/admin/reports/"+rid+"/approve",headers=admin,json={"notes":"Reviewed","visual_reviewed":True,"confidentiality_reviewed":True})).status_code==409
    bad=structured(1);bad["competitors"][0]["published_pricing"]={"value":"not actually verified","kind":"verified"}
    assert (await upload(c,admin,meta(data=bad))).status_code==422
    assert (await upload(c,admin,meta(roles=["visual"],data=structured(1)),[("unsafe.html",b"<html>invalid</html>","text/html")])).status_code==422
    assert (await upload(c,admin,meta("business",data=structured(1)))).status_code==422
    assert (await c.get(BASE+"/context")).status_code in (401,403)

@pytest.mark.asyncio
async def test_large_private_pdf_preserves_original_only(lab,monkeypatch):
    c,_,users,h,_=lab
    from app.services import commercial_intelligence as ci
    # Reduced limits keep tests lightweight; bytes must still parse as an actual PDF.
    raw=pdf()
    monkeypatch.setattr(ci,"MAX_FILE",len(raw)-20)
    monkeypatch.setattr(ci,"MAX_PRIVATE_PDF",len(raw)+20)
    files=[("complete.pdf",raw,"application/pdf")]
    private=meta("business",users["client_a"].id,roles=["source"])
    r=await upload(c,h("admin"),private,files)
    assert r.status_code==201,r.text
    assert r.json()["files"][0]["pages"]==0
    original=await c.get(BASE+"/reports/"+r.json()["id"]+"/files/0",headers=h("admin"))
    assert original.status_code==200 and original.content==raw
    assert (await upload(c,h("admin"),meta("industry",roles=["source"]),files)).status_code==413
    assert (await upload(c,h("admin"),private,[("fake.pdf",b"x"*len(raw),"application/pdf")])).status_code==413
    assert (await upload(c,h("admin"),private,[("other.pdf",raw+b" "*21,"application/pdf")])).status_code==413

@pytest.mark.asyncio
async def test_managed_workspace_grants_and_acceptance_flag(lab,monkeypatch):
    c,dbs,users,h,_=lab
    admin=h("admin")
    sub=await c.post("/saas/admin/subscriptions",headers=admin,json={"name":"Synthetic managed business","plan_code":"free","owner_user_id":users["seat"].id,"workspace_name":"Fixture workspace"})
    assert sub.status_code==200,sub.text
    wid=sub.json()["workspace"]["id"]
    assert (await c.get(BASE+"/context",headers=h("seat",wid))).status_code==403 # feature disabled by plan
    plans=(await c.get("/saas/admin/plans",headers=admin)).json()
    plan=next(x for x in plans if x["code"]=="free")
    plan["config"]["features"]["intelligence"]=True
    resp=await c.put("/saas/admin/plans/free",headers=admin,json={**{k:plan[k] for k in ("code","name","active","config")},"expected_revision":plan["revision"]})
    assert resp.status_code==200,resp.text
    assert (await c.get(BASE+"/context",headers=h("seat",wid))).status_code==200
    from app.models.saas import SaaSWorkspace
    async with dbs() as db:
        workspace = await db.get(SaaSWorkspace,wid)
        oid = workspace.storage_owner_id
    private = await upload(c,admin,meta("business",target=oid,data={"recommendations":[{"title":"Managed private","value":"MANAGED PRIVATE TEST","kind":"recommendation"}]}))
    assert private.status_code==201,private.text
    await publish(c,admin,private.json())
    assert "MANAGED PRIVATE TEST" in (await c.get(BASE+"/context",headers=h("seat",wid))).text
    assert "MANAGED PRIVATE TEST" not in (await c.get(BASE+"/context",headers=h("client_b"))).text
    assert (await c.get(BASE+"/context",headers=h("seat"))).status_code==403
    assert (await c.get(BASE+"/context",headers=h("client_b",wid))).status_code==404
    monkeypatch.setattr(settings,"COMMERCIAL_INTELLIGENCE_ENABLED",False)
    assert (await c.get(BASE+"/context",headers=admin)).status_code==404

def test_normalisation_and_calendar_month_end():
    assert market_key(MARKET)==market_key({k:v.upper() for k,v in MARKET.items()})
    assert review_date(date(2026,8,31),6)==date(2027,2,28)


@pytest.mark.asyncio
async def test_ci02_registered_readers_paid_quota_requests_versions_and_privacy(lab):
    c,dbs,users,h,_=lab
    admin=h("admin")
    shared=await upload(c,admin,meta("industry",roles=["visual"],data={"findings":[{"title":"Fixture",**evidence()}]}),[("fixture.png",image(1),"image/png")])
    rid=shared.json()["id"]
    free=h("client_b")
    assert (await c.get(BASE+"/reports/"+rid,headers=free)).status_code==404
    await publish(c,admin,shared.json())
    assert (await c.get(BASE+"/reports",headers=free)).json()[0]["id"]==rid
    assert (await c.get(BASE+"/reports/"+rid,headers=free)).status_code==200
    assert (await c.get(BASE+"/reports/"+rid+"/files/0/pages/0?width=4800",headers=free)).status_code==200
    assert (await c.get(BASE+"/reports/"+rid+"/download-access",headers=free)).json()["mode"]=="subscribe"
    for url in ["/download","/files/0"]:
        assert (await c.get(BASE+"/reports/"+rid+url,headers=free)).status_code==403
    assert (await c.post(BASE+"/reports/"+rid+"/download-requests",headers=free)).status_code==403
    assert (await c.put(BASE+"/reports/"+rid+"/updates",headers=free,json={"opt_in":True})).json()["updates_opt_in"]
    assert (await c.get(BASE+"/reports/"+rid+"/download-access",headers=free)).json()["updates_opt_in"]
    assert (await c.get(BASE+"/admin/access",headers=free)).status_code==403
    overview=(await c.get(BASE+"/admin/access",headers=admin)).json()
    assert overview["registered_readers"]==1 and overview["interests"][0]["updates_opt_in"]
    assert (await c.put(BASE+"/reports/"+rid+"/updates",headers=free,json={"opt_in":False})).status_code==200

    # Free plan can browse even with intelligence feature off and without any chosen workspace.
    def subbody(plan, user):
        return {"name":"Fixture subscription","plan_code":plan,"owner_user_id":users[user].id,"workspace_name":"Fixture workspace"}
    sub=await c.post("/saas/admin/subscriptions",headers=admin,json=subbody("free","seat"))
    assert sub.status_code==200,sub.text
    wid=sub.json()["workspace"]["id"]
    assert (await c.get(BASE+"/reports",headers=h("seat"))).status_code==200
    assert (await c.get(BASE+"/reports/"+rid,headers=h("seat",wid))).status_code==200
    assert (await c.get(BASE+"/reports/"+rid+"/download",headers=h("seat",wid))).status_code==403
    assert (await c.get(BASE+"/reports/"+rid,headers=h("client_a",wid))).status_code==404

    # Existing SaaS commercial authority: explicit paid status, paid plan and enabled entitlements.
    plans=(await c.get("/saas/admin/plans",headers=admin)).json()
    plan=next(x for x in plans if x["code"]=="pro")
    plan["config"]["features"]["intelligence"]=True
    plan["config"]["features"]["download"]=True
    assert (await c.put("/saas/admin/plans/pro",headers=admin,json={**{k:plan[k] for k in ("code","name","active","config")},"expected_revision":plan["revision"]})).status_code==200
    pro=await c.post("/saas/admin/subscriptions",headers=admin,json=subbody("pro","client_a"))
    assert pro.status_code==200,pro.text
    sid=pro.json()["id"];pw=pro.json()["workspace"]["id"];paid=h("client_a",pw)
    assert (await c.get(BASE+"/reports/"+rid+"/download",headers=paid)).status_code==403 # payment unconfigured
    assert (await c.patch("/saas/admin/subscriptions/"+sid,headers=admin,json={"payment_status":"paid"})).status_code==200
    route=BASE+"/reports/"+rid
    assert (await c.get(route+"/download-access",headers=paid)).json()["remaining"]==3
    assert (await c.post(route+"/download-requests",headers=paid)).status_code==409
    assert (await c.get(route+"/files/99",headers=paid)).status_code==404
    assert (await c.get(route+"/download-access",headers=paid)).json()["remaining"]==3
    # Parallel deliveries can't exceed the shared subscription/report-version limit.
    results=await asyncio.gather(*[c.get(route+("/download" if j%2 else "/files/0"),headers=paid) for j in range(5)])
    assert sorted(x.status_code for x in results)==[200,200,200,403,403]
    assert all(r.content==image(1) for r in results if r.status_code==200)
    assert (await c.get(route+"/download-access",headers=paid)).json()["remaining"]==0
    reqs=await asyncio.gather(*[c.post(route+"/download-requests",headers=paid) for _ in range(3)])
    assert all(r.status_code==200 for r in reqs)
    assert len({r.json()["id"] for r in reqs})==1
    req=reqs[0].json()["id"]
    decision=BASE+"/admin/download-requests/"+req+"/decision"
    assert (await c.post(decision,headers=paid,json={"approve":True,"notes":"not authorised"})).status_code==403
    assert (await c.post(decision,headers=admin,json={"approve":True,"notes":"Approved fixture only"})).status_code==200
    assert (await c.post(decision,headers=admin,json={"approve":True,"notes":"Duplicate decision"})).status_code==409
    assert (await c.get(route+"/download-access",headers=paid)).json()["remaining"]==1
    assert (await c.get(route+"/download",headers=paid)).status_code==200
    assert (await c.get(route+"/download",headers=paid)).status_code==403
    overview=(await c.get(BASE+"/admin/access",headers=admin)).json()
    assert overview["download_count"]==4 and overview["requests"][0]["status"]=="approved"

    # Quarterly approved version has its own three deliveries; old version remains intact.
    v2=await upload(c,admin,meta("industry",day="2027-03-01",roles=["visual"],data={"findings":[{"title":"Fixture",**evidence()}]}),[("fixture.png",image(1),"image/png")])
    await publish(c,admin,v2.json())
    assert (await c.get(BASE+"/reports/"+v2.json()["id"]+"/download-access",headers=paid)).json()["remaining"]==3
    assert (await c.get(route+"/download-access",headers=paid)).json()["remaining"]==0
    assert (await c.patch("/saas/admin/subscriptions/"+sid,headers=admin,json={"payment_status":"unpaid"})).status_code==200
    assert (await c.get(BASE+"/reports/"+v2.json()["id"]+"/download",headers=paid)).status_code==403
    assert (await c.get(BASE+"/reports/"+v2.json()["id"],headers=paid)).status_code==200

    from app.models.saas import SaaSWorkspace
    async with dbs() as db: oid=(await db.get(SaaSWorkspace,pw)).storage_owner_id
    private=await upload(c,admin,meta("business",target=oid,roles=["visual"],data={"recommendations":[{"title":"Private fixture",**evidence("Private fixture","recommendation")}]}),[("private.png",image(2),"image/png")])
    await publish(c,admin,private.json())
    pr=BASE+"/reports/"+private.json()["id"]
    assert (await c.get(pr,headers=paid)).status_code==200
    for suffix in ["","/download-access","/download","/files/0","/files/0/pages/0"]:
        assert (await c.get(pr+suffix,headers=free)).status_code==404
    assert (await c.get(pr,headers=h("client_a"))).status_code==404


@pytest.mark.asyncio
async def test_ci_fix_high_resolution_visual_renditions(lab):
    c,_,_,h,_=lab
    admin=h("admin")
    files=[]
    for fmt,ext,mime in [("PNG","png","image/png"),("JPEG","jpg","image/jpeg"),("WEBP","webp","image/webp")]:
        b=io.BytesIO(); Image.new("RGB",(2600,1900),(30,50,80)).save(b,fmt)
        files.append(("fixture."+ext,b.getvalue(),mime))
    files.append(("fixture.pdf",pdf(),"application/pdf"))
    result=await upload(c,admin,meta("industry",roles=["visual"]*4,data={"findings":[{"title":"Fixture",**evidence()}]}),files)
    assert result.status_code==201,result.text
    await publish(c,admin,result.json())
    root=BASE+"/reports/"+result.json()["id"]
    free=h("client_b")
    for i in range(4):
        p=await c.get(root+f"/files/{i}/pages/0?width=4800",headers=free)
        assert p.status_code==200,p.text[:100]
        rendered=Image.open(io.BytesIO(p.content))
        assert rendered.width==2600 if i<3 else rendered.width>2200
        assert rendered.width*rendered.height<=16_010_000
        assert p.headers["cache-control"]=="private, no-store"
        assert (await c.get(root+f"/files/{i}",headers=free)).status_code==403
        assert (await c.get(root+f"/files/{i}",headers=admin)).content==files[i][1]
    assert (await c.get(root+"/files/3/pages/1?width=4800",headers=free)).status_code==200
    assert (await c.get(root+"/files/3/pages/2?width=4800",headers=free)).status_code==404
    assert (await c.get(root+"/files/3/pages/0?width=4801",headers=free)).status_code==422
