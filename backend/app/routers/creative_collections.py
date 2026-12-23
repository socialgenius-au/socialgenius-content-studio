"""Professional collection administration over the existing template/media store."""
from __future__ import annotations

import hashlib
import io
import json
import tempfile
import zipfile
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select, or_, text, update
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile

from app.database import get_db
from app.deps import current_user
from app.models.asset import Asset
from app.models.carousel_template import CarouselTemplate
from app.models.creative_collection import CreativeCollection
from app.models.user import User
from app.routers.carousel_templates import _apply, _present
from app.services.carousel_validation import validate_document, check_asset_ownership, CarouselValidationError
from app.services.creative_collections import (
    CATALOG, PURPOSES, Classification, Manifest, Package, PackageError, DRAFT_MEDIA, PUBLISHED_MEDIA,
    MAX_ZIP, MAX_THUMB, MAX_FILES, image_info, read_package, package_preview, resolve_document,
    package_document, fingerprint, normalize_name,
)
from app.services.media_access import professional_admin
from app.services.media_storage import stage_uploaded_asset, asset_file_present

router = APIRouter()


async def require_admin(user: User = Depends(current_user)) -> User:
    if not professional_admin(user):
        raise HTTPException(403, "Professional collection operations require an authorised Social Genius administrator")
    return user


def invalid(exc):
    return HTTPException(422, detail={"code":"invalid_collection","errors":[str(exc)]})


async def serialise_writes(db):
    if db.get_bind().dialect.name == "postgresql":
        # Same lock as existing template-name operations.
        await db.execute(text("SELECT pg_advisory_xact_lock(73409261)"))


def _multipart_bound(request: Request):
    n=request.headers.get("content-length","")
    if not n.isdigit() or int(n)>MAX_ZIP+40*1024*1024:
        raise HTTPException(413,"Collection upload needs Content-Length and may not exceed 140 MB including generated previews")


def _file(form):
    uploaded=form.get("file")
    if not isinstance(uploaded,UploadFile):
        raise HTTPException(422,"Choose a collection ZIP file")
    return uploaded


def _replacements(form):
    try:
        return json.loads(form.get("font_replacements","{}"))
    except (TypeError,ValueError):
        raise HTTPException(422,"Invalid font replacement mapping")


async def _versions(db,key):
    return (await db.execute(select(CreativeCollection).where(CreativeCollection.collection_key==key).order_by(CreativeCollection.collection_version.desc()))).scalars().all()


async def _name_conflicts(db,user,pkg):
    names={normalize_name(t.name) for t in pkg.manifest.templates}
    rows=(await db.execute(select(CarouselTemplate.name,CarouselTemplate.creative_collection_id).where(
        or_(CarouselTemplate.user_id==user.id,CarouselTemplate.workspace_id=="social-genius",
            CarouselTemplate.creative_collection_id.in_(select(CreativeCollection.id).where(CreativeCollection.status=="published")))
    ))).all()
    same={v.id for v in await _versions(db,pkg.manifest.collection_id)}
    return sorted({r.name for r in rows if r.creative_collection_id not in same and normalize_name(r.name) in names})


@router.get("/capabilities")
async def capabilities(user: User=Depends(current_user)):
    return {"can_manage":professional_admin(user),"purposes":PURPOSES,"catalog":CATALOG}


@router.post("/validate")
async def validate_collection(request:Request,db:AsyncSession=Depends(get_db),user:User=Depends(require_admin)):
    _multipart_bound(request)
    async with request.form(max_files=MAX_FILES,max_fields=8,max_part_size=1024*1024) as form:
        try:
            pkg=await run_in_threadpool(read_package,_file(form).file,_replacements(form))
            preview=await run_in_threadpool(package_preview,pkg)
        except PackageError as exc:
            raise invalid(exc)
        versions=await _versions(db,pkg.manifest.collection_id)
        preview["existing_versions"]=[{"version":v.collection_version,"status":v.status} for v in versions]
        preview["duplicate_version"]=any(v.collection_version==pkg.manifest.version for v in versions)
        preview["name_conflicts"]=await _name_conflicts(db,user,pkg)
        return preview


def _url(asset):
    return f"/uploads/{asset.user_id}/{asset.stored_filename}"


async def _stage_asset(db,user,data,path,rights,staged,thumb=False):
    _,mime=image_info(data,path,thumb)
    sha=hashlib.sha256(data).hexdigest()
    meta={"sha256":sha,**rights}
    # Reuse only assets already explicitly in the professional pool with
    # identical usage rights/provenance. Never hash-match a customer's library.
    rows=(await db.execute(select(Asset).where(
        Asset.shared_workspace.in_([DRAFT_MEDIA,PUBLISHED_MEDIA]),
        Asset.professional_meta["sha256"].as_string()==sha
    ))).scalars().all()
    for asset in rows:
        if asset.professional_meta==meta and asset.file_type==("thumbnail" if thumb else "image") and asset_file_present(asset.file_path):
            return asset
    asset=await stage_uploaded_asset(db,user.id,Path(path).name,data,mime,"thumbnail" if thumb else "image",
                                     shared_workspace=DRAFT_MEDIA,professional_meta=meta)
    staged.append(Path(asset.file_path))
    await db.flush()
    return asset


def _meta(manifest,entry,thumbnail_id,thumbnail_url,doc):
    c=entry.classification.model_dump(mode="json")
    c["industry"]=c.get("industry") or manifest.industry
    c["professions"]=c.get("professions") or manifest.professions
    c["creative_fingerprint"]=fingerprint(doc,entry.classification)
    c.update({"collection_id":manifest.collection_id,"collection_name":manifest.name,
              "collection_version":manifest.version,"template_id":entry.id,
              "thumbnail_id":thumbnail_id,"thumbnail_url":thumbnail_url,
              "font_requirements":[f.model_dump(mode="json") for f in entry.font_requirements]})
    c["search_text"]=" ".join([manifest.name,c["industry"],*c["professions"],c["primary_purpose"],*c["supporting_purposes"],c["creative_style"],c["layout_family"],c["artistic_finish"],c["typography_treatment"],c["image_placement_mode"],*c["tags"]])
    return c


async def _templates(db,collection_id):
    return (await db.execute(select(CarouselTemplate).where(CarouselTemplate.creative_collection_id==collection_id).order_by(CarouselTemplate.id))).scalars().all()


async def _get(db,collection_id):
    row=await db.get(CreativeCollection,collection_id)
    if row is None: raise HTTPException(404,"Creative collection not found")
    return row


def _summary(row,templates):
    m=row.manifest
    return {"id":row.id,"collection_id":row.collection_key,"version":row.collection_version,
            "name":m["name"],"description":m["description"],"industry":m["industry"],"professions":m["professions"],
            "status":row.status,"asset_count":len(row.asset_map),"template_count":len(templates),
            "templates":[{"id":t.id,"name":t.name,"description":t.description,"professional":t.professional,"platform_key":t.platform_key,"format_key":t.format_key,"slide_count":t.slide_count} for t in templates]}


@router.post("/import",status_code=201)
async def import_collection(request:Request,db:AsyncSession=Depends(get_db),user:User=Depends(require_admin)):
    _multipart_bound(request)
    staged=[]
    try:
        async with request.form(max_files=MAX_FILES,max_fields=8,max_part_size=1024*1024) as form:
            pkg=await run_in_threadpool(read_package,_file(form).file,_replacements(form))
            if pkg.digest!=form.get("package_digest"):
                raise PackageError("ZIP changed after validation. Validate the selected file again.")
            if pkg.missing_fonts:
                raise PackageError("Resolve every missing font/weight/style before confirming import")
            mode=form.get("mode","replace")
            if mode not in ("replace","append"):
                raise PackageError("Collection version mode must be replace or append")
            declared_paths={a.path.casefold() for a in pkg.manifest.assets}|{t.path.casefold() for t in pkg.manifest.templates}|{t.thumbnail.casefold() for t in pkg.manifest.templates if t.thumbnail}
            for entry in pkg.manifest.templates:
                if entry.id not in pkg.thumbnails:
                    uploaded=form.get("thumb_"+entry.id)
                    if not isinstance(uploaded,UploadFile):
                        raise PackageError(f"{entry.id}: missing thumbnail. Generate previews with the existing Studio renderer before import.")
                    data=await uploaded.read(MAX_THUMB+1)
                    await run_in_threadpool(image_info,data,entry.id+".jpg",True)
                    pkg.thumbnails[entry.id]=data
                    path=f"thumbnails/{entry.id}-generated.jpg"; index=1
                    while path.casefold() in declared_paths:
                        path=f"thumbnails/{entry.id}-generated-{index}.jpg"; index+=1
                    entry.thumbnail=path
                    declared_paths.add(path.casefold())
            await serialise_writes(db)
            versions=await _versions(db,pkg.manifest.collection_id)
            if versions and (pkg.manifest.version<=versions[0].collection_version or form.get("confirm_update")!="true"):
                raise HTTPException(409,"Use a strictly higher collection version and explicitly confirm the version update. No existing master was changed.")
            if mode=="append" and not versions:
                raise PackageError("Append requires an existing collection version")
            conflicts=await _name_conflicts(db,user,pkg)
            if conflicts:
                raise HTTPException(409,detail={"code":"template_name_exists","errors":["Existing template names: "+", ".join(conflicts[:10])]})
            manifest=pkg.manifest
            old_manifest=None;old_rows=[];mapping={}
            if mode=="append":
                previous=versions[0]
                old_manifest=Manifest.model_validate(previous.manifest)
                old_rows=await _templates(db,previous.id)
                IDs={t.id.casefold() for t in old_manifest.templates};names={normalize_name(t.name) for t in old_manifest.templates}
                if any(t.id.casefold() in IDs or normalize_name(t.name) in names for t in manifest.templates):
                    raise PackageError("Append must use new template IDs and names; use a complete replacement version to revise a design")
                mapping=dict(previous.asset_map)
                folded={k.casefold():k for k in mapping}
                if any(a.id.casefold() in folded and folded[a.id.casefold()]!=a.id for a in manifest.assets):
                    raise PackageError("Append asset IDs must match existing IDs exactly")
            for entry in manifest.assets:
                data=pkg.assets[entry.id]
                if mapping and entry.id in mapping:
                    existing=next(a for a in old_manifest.assets if a.id==entry.id)
                    if existing.model_dump()!=entry.model_dump() or mapping[entry.id]["sha256"]!=hashlib.sha256(data).hexdigest():
                        raise PackageError(f"{entry.id}: append cannot change an existing asset identifier")
                    continue
                asset=await _stage_asset(db,user,data,entry.path,{"provenance":entry.provenance,"usage_rights":entry.usage_rights,"shared_use_authorized":True},staged)
                mapping[entry.id]={"id":asset.id,"url":_url(asset),"sha256":hashlib.sha256(data).hexdigest()}
            if old_manifest:
                # New version keeps previous masters intact and uses new rows.
                old_ids={a.id for a in old_manifest.assets}
                manifest.assets=[*old_manifest.assets,*[a for a in manifest.assets if a.id not in old_ids]]
                manifest.templates=[*old_manifest.templates,*manifest.templates]
                paths=[a.path.casefold() for a in manifest.assets]+[t.path.casefold() for t in manifest.templates]+[t.thumbnail.casefold() for t in manifest.templates if t.thumbnail]
                if len(paths)!=len(set(paths)):
                    raise PackageError("Append package paths collide with a previous asset, template or thumbnail")
            collection=CreativeCollection(collection_key=manifest.collection_id,collection_version=manifest.version,user_id=user.id,status="draft",
                                          manifest=manifest.model_dump(mode="json"),asset_map=mapping)
            db.add(collection);await db.flush()
            new_rows=[]
            old_by_id={t.professional["template_id"]:t for t in old_rows}
            for entry in manifest.templates:
                if entry.id in old_by_id:
                    source=old_by_id[entry.id]
                    doc=source.template_json;thumb_id=source.professional["thumbnail_id"];thumb_url=source.professional["thumbnail_url"]
                else:
                    doc=resolve_document(pkg.documents[entry.id],mapping)
                    doc,refs=validate_document(doc)
                    await check_asset_ownership(db,user.id,refs)
                    data=pkg.thumbnails[entry.id]
                    thumb=await _stage_asset(db,user,data,entry.thumbnail,{"provenance":"Collection design preview","usage_rights":"Authorised collection preview","shared_use_authorized":True},staged,True)
                    thumb_id,thumb_url=thumb.id,_url(thumb)
                row=CarouselTemplate(user_id=user.id,created_by=user.username,modified_by=user.username,name=entry.name,description=entry.description,
                                     kind="layout" if len(doc["pages"])==1 else "carousel",template_json=doc,
                                     creative_collection_id=collection.id,professional=_meta(manifest,entry,thumb_id,thumb_url,doc))
                _apply(row,doc);db.add(row);new_rows.append(row)
            await db.flush()
            result=_summary(collection,new_rows)
            await db.commit()
            return result
    except BaseException as exc:
        # Roll back all rows, then remove only files created in this request.
        # If a commit outcome is uncertain, query the rows before unlinking;
        # an existing committed Asset must never lose its file.
        await db.rollback()
        if staged:
            try:
                retained=set((await db.execute(select(Asset.file_path).where(Asset.file_path.in_([str(p) for p in staged])))).scalars().all())
                for path in staged:
                    if str(path) not in retained: path.unlink(missing_ok=True)
            except Exception:
                # A database outage prevents safe cleanup; do not risk deleting
                # committed data. Normal validation/transaction failures clean up.
                pass
        if isinstance(exc,(PackageError,CarouselValidationError)):
            raise invalid(exc)
        raise


@router.get("/")
async def list_collections(db:AsyncSession=Depends(get_db),user:User=Depends(require_admin)):
    rows=(await db.execute(select(CreativeCollection).order_by(CreativeCollection.collection_key,CreativeCollection.collection_version.desc()))).scalars().all()
    return [_summary(r,await _templates(db,r.id)) for r in rows]


@router.get("/{collection_id}/templates/{template_id}")
async def preview_template(collection_id:int,template_id:int,db:AsyncSession=Depends(get_db),user:User=Depends(require_admin)):
    t=(await db.execute(select(CarouselTemplate).where(CarouselTemplate.id==template_id,CarouselTemplate.creative_collection_id==collection_id))).scalar_one_or_none()
    if not t: raise HTTPException(404,"Collection template not found")
    return _present(t,user)


class CollectionEdit(BaseModel):
    name:str|None=Field(default=None,min_length=1,max_length=120)
    description:str|None=Field(default=None,max_length=1000)
    industry:str|None=Field(default=None,min_length=1,max_length=120)
    professions:list[str]|None=None
    template_id:str|None=None
    classification:Classification|None=None


@router.patch("/{collection_id}")
async def edit_collection(collection_id:int,body:CollectionEdit,db:AsyncSession=Depends(get_db),user:User=Depends(require_admin)):
    await serialise_writes(db)
    row=await _get(db,collection_id);manifest=Manifest.model_validate(row.manifest)
    if row.status=="archived": raise HTTPException(409,"Archived versions are immutable; import a new version")
    for key in ("name","description","industry","professions"):
        value=getattr(body,key)
        if value is not None: setattr(manifest,key,value)
    if body.classification is not None:
        entry=next((t for t in manifest.templates if t.id==body.template_id),None)
        if not entry: raise HTTPException(404,"Template ID is not in this collection")
        if body.classification.primary_purpose in body.classification.supporting_purposes or len(set(body.classification.supporting_purposes))!=len(body.classification.supporting_purposes):
            raise HTTPException(422,"Communication purposes must be unique")
        entry.classification=body.classification
    try: manifest=Manifest.model_validate(manifest.model_dump(mode="json"))
    except ValueError as exc: raise invalid(exc)
    rows=await _templates(db,row.id);by_id={t.id:t for t in manifest.templates}
    for t in rows:
        old=t.professional
        t.professional=_meta(manifest,by_id[old["template_id"]],old["thumbnail_id"],old["thumbnail_url"],t.template_json)
        t.modified_by=user.username
    row.manifest=manifest.model_dump(mode="json")
    await db.commit()
    return _summary(row,rows)


class StatusChange(BaseModel):
    action:Literal["publish","archive"]
    confirm:Literal[True]


@router.post("/{collection_id}/status")
async def set_status(collection_id:int,body:StatusChange,db:AsyncSession=Depends(get_db),user:User=Depends(require_admin)):
    await serialise_writes(db)
    row=await _get(db,collection_id);templates=await _templates(db,row.id)
    if body.action=="publish":
        if row.status!="draft" or not templates: raise HTTPException(409,"Only a complete draft can be published")
        versions=await _versions(db,row.collection_key)
        if any(v.status=="published" and v.collection_version>=row.collection_version for v in versions):
            raise HTTPException(409,"A newer or equal version has already been published")
        # Prevent collisions that appeared after validation/import.
        names={normalize_name(t.name) for t in templates}
        others=(await db.execute(select(CarouselTemplate.name).where(
            CarouselTemplate.creative_collection_id.in_(select(CreativeCollection.id).where(CreativeCollection.status=="published",CreativeCollection.collection_key!=row.collection_key))
        ))).scalars().all()
        if any(normalize_name(n) in names for n in others):
            raise HTTPException(409,"Another published collection already uses one of these template names")
        ids={v["id"] for v in row.asset_map.values()}|{t.professional["thumbnail_id"] for t in templates}
        assets=(await db.execute(select(Asset).where(Asset.id.in_(ids),Asset.shared_workspace.in_([DRAFT_MEDIA,PUBLISHED_MEDIA])))).scalars().all()
        if len(assets)!=len(ids) or any(not a.professional_meta or not asset_file_present(a.file_path) for a in assets):
            raise HTTPException(409,"One or more collection assets are missing; publish blocked")
        for asset in assets: asset.shared_workspace=PUBLISHED_MEDIA
        for v in versions:
            if v.status=="published": v.status="archived"
        row.status="published"
    else:
        if row.status=="archived": raise HTTPException(409,"Already archived")
        row.status="archived"
        # Keep published assets accessible for independent customer projects.
    await db.commit()
    return _summary(row,templates)


@router.get("/{collection_id}/export")
async def export_collection(collection_id:int,db:AsyncSession=Depends(get_db),user:User=Depends(require_admin)):
    row=await _get(db,collection_id);templates=await _templates(db,row.id)
    manifest=Manifest.model_validate(row.manifest)
    by_id={t.professional["template_id"]:t for t in templates}
    media_ids={v["id"] for v in row.asset_map.values()}|{t.professional["thumbnail_id"] for t in templates}
    assets={a.id:a for a in (await db.execute(select(Asset).where(Asset.id.in_(media_ids),Asset.shared_workspace.in_([DRAFT_MEDIA,PUBLISHED_MEDIA])))).scalars().all()}
    if len(assets)!=len(media_ids) or any(not asset_file_present(a.file_path) for a in assets.values()):
        raise HTTPException(409,"Stored collection media is missing; cannot export a complete backup")
    buffer=tempfile.SpooledTemporaryFile(max_size=8*1024*1024)
    try:
        with zipfile.ZipFile(buffer,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=3) as z:
            z.writestr("manifest.json",manifest.model_dump_json(indent=2))
            for a in manifest.assets: z.write(assets[row.asset_map[a.id]["id"]].file_path,a.path)
            for t in manifest.templates:
                saved=by_id[t.id]
                z.writestr(t.path,json.dumps(package_document(saved.template_json,row.asset_map),ensure_ascii=False))
                if t.thumbnail: z.write(assets[saved.professional["thumbnail_id"]].file_path,t.thumbnail)
        buffer.seek(0)
    except Exception:
        buffer.close();raise
    def chunks():
        with buffer:
            while data:=buffer.read(1024*1024): yield data
    return StreamingResponse(chunks(),media_type="application/zip",headers={"Content-Disposition":f'attachment; filename="{row.collection_key}-v{row.collection_version}.zip"'})
