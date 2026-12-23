"""Targeted PCL-01 checks with an isolated in-memory DB and temporary media."""
import io
import json
import zipfile
from pathlib import Path

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from PIL import Image
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker

from app.config import settings
from app.database import Base, get_db
from app.deps import current_user
from app.models import User, Brand, Job, Asset, BrandKit, CreativeCollection, CarouselTemplate
from app.routers import creative_collections, carousel_templates
from app.services.carousel_validation import check_asset_ownership, CarouselValidationError
from app.services.creative_collections import read_package, PackageError
from app.services.media_access import allowed_shared_media, DRAFT_MEDIA, PUBLISHED_MEDIA

SAMPLE = Path(__file__).resolve().parents[2] / "docs/PCL-01/example-collection.zip"


def modified_zip(edit):
    with zipfile.ZipFile(SAMPLE) as archive:
        files = {name: archive.read(name) for name in archive.namelist()}
    edit(files)
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    stream.seek(0)
    return stream


def test_preflight():
    with SAMPLE.open("rb") as f:
        pkg = read_package(f)
    assert pkg.used_assets == {"editable-example": {"sample-swatch"}}
    assert not pkg.missing_fonts
    with pytest.raises(PackageError, match="Unsafe package path"):
        read_package(modified_zip(lambda files: files.update({"../outside": b"bad"})))
    def rewrite(files, key, value):
        doc = json.loads(files["templates/example-post.json"])
        element = doc["pages"][0]["elements"][0]
        if key == "fontFamily":
            doc["pages"][0]["elements"][1]["style"][key] = value
        else:
            element["source"][key] = value
        files["templates/example-post.json"] = json.dumps(doc).encode()
    with pytest.raises(PackageError, match="missing or non-package asset reference"):
        read_package(modified_zip(lambda files: rewrite(files, "url", "/uploads/999/private.png")))
    stream = modified_zip(lambda files: rewrite(files, "fontFamily", "Missing PCL font"))
    missing = read_package(stream).missing_fonts
    assert missing and missing[0]["family"] == "Missing PCL font"
    assert not read_package(stream, {missing[0]["key"]: "Manrope"}).missing_fonts


@pytest.mark.asyncio
async def test_import_publish_archive_and_permissions(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path))
    monkeypatch.setenv("SG_SHARED_TEMPLATE_STAFF_EMAILS", "pcl-admin@example.test")
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all, tables=[m.__table__ for m in (User, Brand, Job, Asset, BrandKit, CreativeCollection, CarouselTemplate)])
    async with sessions() as db:
        admin = User(username="pcl-admin", email="pcl-admin@example.test", hashed_password="unused", role="admin", is_active=True)
        customer = User(username="pcl-customer", email="customer@example.test", hashed_password="unused", role="editor", is_active=True)
        db.add_all([admin,customer]); await db.commit()
    who = [admin]
    app = FastAPI()
    app.include_router(creative_collections.router,prefix="/creative-collections")
    app.include_router(carousel_templates.router,prefix="/carousel-templates")
    async def db_dep():
        async with sessions() as db:
            yield db
    app.dependency_overrides[get_db] = db_dep
    app.dependency_overrides[current_user] = lambda: who[0]
    archive = SAMPLE.read_bytes()
    thumbnail = io.BytesIO()
    Image.new("RGB", (96, 120), "#DDEEDD").save(thumbnail, "JPEG")
    async with AsyncClient(transport=ASGITransport(app=app),base_url="http://test") as client:
        async def validate():
            return await client.post("/creative-collections/validate",files={"file":("sample.zip",archive,"application/zip")})
        check = await validate()
        assert check.status_code == 200, check.text
        digest = check.json()["package_digest"]
        async def submit():
            return await client.post("/creative-collections/import", data={"package_digest":digest},
                files={"file":("sample.zip",archive,"application/zip"),"thumb_editable-example":("example.jpg",thumbnail.getvalue(),"image/jpeg")})
        who[0] = customer
        assert (await validate()).status_code == 403
        assert (await submit()).status_code == 403
        who[0] = admin
        imported = await submit()
        assert imported.status_code == 201, imported.text
        record = imported.json()
        assert record["status"] == "draft"
        collection_id = record["id"]; template_id = record["templates"][0]["id"]
        duplicate = await submit()
        assert duplicate.status_code == 409, duplicate.text
        async with sessions() as db:
            assert (await db.scalar(select(func.count(Asset.id)))) == 2
            assert (await db.scalar(select(func.count(CreativeCollection.id)))) == 1
            asset = (await db.execute(select(Asset).where(Asset.file_type=="image"))).scalar_one()
            asset_id = asset.id
            private = Asset(user_id=admin.id,original_filename="private.png",stored_filename="private.png",file_path="unused",file_type="image",mime_type="image/png",file_size=5)
            db.add(private);await db.commit(); private_id=private.id
            assert DRAFT_MEDIA in allowed_shared_media(admin) and DRAFT_MEDIA not in allowed_shared_media(customer)
            with pytest.raises(CarouselValidationError):
                await check_asset_ownership(db, customer.id, {asset_id})
        who[0] = customer
        assert (await client.get("/carousel-templates/?library=professional")).json() == []
        assert (await client.get(f"/carousel-templates/{template_id}")).status_code == 404
        who[0] = admin
        result = await client.post(f"/creative-collections/{collection_id}/status",json={"action":"publish","confirm":True})
        assert result.status_code == 200, result.text
        who[0] = customer
        result = await client.get("/carousel-templates/?library=professional&profession=Universal&purpose=education")
        assert result.status_code == 200 and len(result.json()) == 1, result.text
        template = await client.get(f"/carousel-templates/{template_id}")
        assert template.status_code == 200, template.text
        source = template.json()["document"]["pages"][0]["elements"][0]["source"]
        assert source["assetId"] == asset_id and source["url"].startswith(f"/uploads/{admin.id}/")
        async with sessions() as db:
            await check_asset_ownership(db,customer.id,{asset_id})
            with pytest.raises(CarouselValidationError):
                await check_asset_ownership(db,customer.id,{private_id})
        who[0] = admin
        result = await client.get(f"/creative-collections/{collection_id}/export")
        assert result.status_code == 200
        exported = read_package(io.BytesIO(result.content))
        assert exported.used_assets == {"editable-example":{"sample-swatch"}}
        assert (await client.post(f"/creative-collections/{collection_id}/status",json={"action":"archive","confirm":True})).status_code == 200
        who[0] = customer
        assert (await client.get("/carousel-templates/?library=professional")).json() == []
        async with sessions() as db:
            await check_asset_ownership(db, customer.id, {asset_id})
    await engine.dispose()
