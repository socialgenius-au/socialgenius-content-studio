"""Reviewed image-layer extraction for the existing static Deconstructor.

Uses the existing Pillow/NumPy/SciPy image stack (SciPy is already installed by
EasyOCR) and the existing GrabCut helper. All work is temporary, bounded and
pure: no stored asset, no AI provider, no independent document model.
"""
from io import BytesIO
from math import ceil, floor, sqrt
import numpy as np
from PIL import Image
from scipy import ndimage
from app.services.static_creative import StaticCreativeError, read_image, MAX_BYTES

MAX_WORK_PIXELS = 1_800_000
MAX_REGION_FRACTION = .36


def png_bytes(image: Image.Image) -> bytes:
    out = BytesIO()
    image.save(out, format="PNG", compress_level=4)
    result = out.getvalue()
    if len(result) > MAX_BYTES:
        raise StaticCreativeError("Prepared PNG exceeds 20 MB. Use a smaller source.")
    return result


def _plane(rgb: np.ndarray, perimeter: np.ndarray):
    """Robust RGB plane fit to a perimeter; only used for a reviewed smooth fill."""
    h, w = rgb.shape[:2]
    y, x = np.nonzero(perimeter)
    if len(x) < 12:
        return None, float("inf")
    step = max(1, ceil(len(x)/4000))
    y, x = y[::step], x[::step]
    design = np.column_stack((np.ones(len(x)), x/max(1, w-1), y/max(1, h-1)))
    samples = rgb[y, x].astype(np.float32)
    coeff = np.linalg.lstsq(design, samples, rcond=None)[0]
    residual = np.max(np.abs(samples-design@coeff), axis=1)
    keep = residual <= max(8, np.percentile(residual, 75))
    if int(keep.sum()) >= 12:
        coeff = np.linalg.lstsq(design[keep], samples[keep], rcond=None)[0]
    residual = np.max(np.abs(samples-design@coeff), axis=1)
    error = float(np.percentile(residual, 90))
    plane = (coeff[0][None, None, :] +
             np.linspace(0, 1, w, dtype=np.float32)[None, :, None]*coeff[1][None, None, :] +
             np.linspace(0, 1, h, dtype=np.float32)[:, None, None]*coeff[2][None, None, :])
    return np.clip(plane, 0, 255).astype(np.float32), error


def text_review(image: Image.Image, line: dict) -> dict:
    """Classify a detection as reviewable, not as proof of semantic text."""
    x, y, w, h = (line[k] for k in ("x", "y", "width", "height"))
    text = line["text"].strip()
    meaningful = [c for c in text if c.isalnum()]
    # A word/number is plausible, but confidence and shape never prove it is
    # marketing copy rather than a product marking.
    suspect = (len(meaningful) < 3 or len(meaningful)/max(1, len(text.replace(" ", ""))) < .55
               or line["confidence"] < .65 or h > .22 or (w*image.width)/(h*image.height) < .28)
    patch = line["patch"]
    box = _bounds(patch, image.size)
    if box:
        a,b,c,d = box
        patch_image=image.crop(box).convert("RGB")
        patch_image.thumbnail((320,320))
        rgb = np.asarray(patch_image)
        ring = np.zeros(rgb.shape[:2], bool)
        pad = max(1, min(5, min(rgb.shape[:2])//8))
        ring[:pad] = ring[-pad:] = True
        ring[:,:pad] = ring[:,-pad:] = True
        _, error = _plane(rgb, ring)
    else:
        error = float("inf")
    restoration = "flat" if line["flatFill"] else "smooth" if error <= 13 else "complex"
    # Estimates derived from size, not font recognition.
    return {"suspect": suspect, "restoration": restoration,
            "reviewReason": "Possible non-copy / low-confidence marking; exclude unless reviewed." if suspect else "Plausible text; confirm it is copy, not integrated branding.",
            "estimatedWeight": 700 if h >= .045 else 500}


def _bounds(rect: dict, size: tuple[int, int]):
    if not isinstance(rect, dict):
        return None
    vals = [rect.get(k) for k in ("x","y","width","height")]
    if any(isinstance(v,bool) or not isinstance(v,(int,float)) or not np.isfinite(v) for v in vals):
        return None
    x,y,w,h = vals
    if min(x,y)<0 or min(w,h)<=0 or x+w>1.000001 or y+h>1.000001:
        return None
    W,H=size
    return max(0,floor(x*W)),max(0,floor(y*H)),min(W,ceil((x+w)*W)),min(H,ceil((y+h)*H))


def restore_reviewed_text(image: Image.Image, regions: list[dict], allow_complex: bool = False) -> Image.Image:
    """Selective text removal using smooth local inpainting or explicit complex
    restoration. Pixels outside the reviewed rectangles are never changed."""
    if not isinstance(regions,list) or len(regions)>24:
        raise StaticCreativeError("Choose at most 24 reviewed text regions.")
    if not regions:
        return image.copy()
    boxes = []
    # Prevent overlapping, unbounded and canvas-sized destructive requests.
    for region in regions:
        bounds = _bounds(region, image.size)
        if not bounds or (bounds[2]-bounds[0])*(bounds[3]-bounds[1]) < 4:
            raise StaticCreativeError("Invalid reviewed text bounds.")
        a,b,c,d=bounds
        if any(a<q[2] and c>q[0] and b<q[3] and d>q[1] for q in boxes):
            raise StaticCreativeError("Overlapping OCR regions need paired artwork or manual correction.")
        boxes.append(bounds)
    if sum((c-a)*(d-b) for a,b,c,d in boxes)>MAX_REGION_FRACTION*image.width*image.height:
        raise StaticCreativeError("Selected text regions cover too much artwork. Use matching text-free artwork.")
    output = np.asarray(image).copy()
    for region,(a,b,c,d) in zip(regions,boxes):
        h,w=d-b,c-a
        if min(h,w)<3:
            raise StaticCreativeError("Text region too small for restoration.")
        rgb=output[b:d,a:c,:3].copy()
        pad=max(1,min(4,min(h,w)//8))
        ring=np.zeros((h,w),bool)
        ring[:pad]=ring[-pad:]=True
        ring[:,:pad]=ring[:,-pad:]=True
        plane,error=_plane(rgb,ring)
        if plane is None:
            raise StaticCreativeError("Text region has insufficient surrounding pixels.")
        residual=np.max(np.abs(rgb.astype(np.float32)-plane),axis=2)
        # On a smooth surface, replace glyph candidates only, including
        # antialiasing. Intact matching background pixels are retained.
        if error <= 13:
            mask=(residual>max(5,error*1.6+2)) & ~ring
            if not mask.any():
                continue
            mask=ndimage.binary_dilation(mask,iterations=1)&~ring
            output[b:d,a:c,:3][mask]=np.round(plane[mask]).astype(np.uint8)
        else:
            if not allow_complex:
                raise StaticCreativeError("A selected text region has a complex background. Select reviewed approximate removal or provide text-free artwork.")
            color=region.get("color")
            if not isinstance(color,str) or len(color)!=7 or color[0]!="#":
                raise StaticCreativeError("Complex removal needs the reviewed estimated text colour.")
            try: ink=np.array([int(color[i:i+2],16) for i in (1,3,5)],dtype=np.float32)
            except ValueError as exc: raise StaticCreativeError("Invalid text colour.") from exc
            # Constrain to likely ink pixels, not the whole photograph; review
            # explicitly because similarly coloured details may still be lost.
            mask=(np.max(np.abs(rgb.astype(np.float32)-ink),axis=2)<60)&~ring
            fraction=float(mask.mean())
            if not .006<=fraction<=.55:
                raise StaticCreativeError("Cannot reliably isolate ink in this region. Use matching text-free artwork or leave it raster.")
            mask=ndimage.binary_dilation(mask,iterations=max(1,min(3,round(h*.025))))&~ring
            try:
                import cv2
                fill=cv2.inpaint(rgb, mask.astype(np.uint8)*255, 3, cv2.INPAINT_TELEA)
            except ImportError:
                # Same reviewed approximate fallback on local installations:
                # nearest intact pixels followed by a small masked smoothing.
                indices=ndimage.distance_transform_edt(mask,return_distances=False,return_indices=True)
                fill=rgb[tuple(indices)]
                fill=ndimage.gaussian_filter(fill.astype(np.float32),sigma=(1.2,1.2,0))
            output[b:d,a:c,:3][mask]=np.clip(fill[mask],0,255).astype(np.uint8)
    return Image.fromarray(output)


def _work_image(image: Image.Image):
    scale=min(1,sqrt(MAX_WORK_PIXELS/(image.width*image.height)))
    if scale==1:
        return image
    return image.resize((max(32,round(image.width*scale)),max(32,round(image.height*scale))),Image.Resampling.LANCZOS)


def separate_reviewed_foreground(image: Image.Image, method: str = "auto", tolerance: int = 24) -> Image.Image:
    """Produce a full-size transparent foreground candidate. Flat/smooth
    surfaces use a border-connected mask; complex uses existing GrabCut.
    Never stretches, crops or modifies original RGB pixels."""
    if method not in {"auto","flat","complex"} or not isinstance(tolerance,int) or not 8<=tolerance<=60:
        raise StaticCreativeError("Invalid foreground extraction method or tolerance.")
    if image.getchannel("A").getextrema()[0] < 16 and np.mean(np.asarray(image.getchannel("A"))<16)>.02:
        return image.copy()
    work=_work_image(image)
    rgb=np.asarray(work.convert("RGB"))
    h,w=rgb.shape[:2]
    alpha=None
    if method!="complex":
        ring=np.zeros((h,w),bool)
        k=max(1,min(5,min(h,w)//70))
        ring[:k]=ring[-k:]=True
        ring[:,:k]=ring[:,-k:]=True
        plane,error=_plane(rgb,ring)
        if plane is not None and error<=max(18,tolerance*.8):
            distance=np.max(np.abs(rgb.astype(np.float32)-plane),axis=2)
            seeds=ring & (distance<=tolerance)
            # Connected to border, not interior holes of similar colour alone.
            bg=ndimage.binary_propagation(seeds,mask=distance<=tolerance)
            coverage=float(bg.mean())
            if .025<coverage<.96:
                # A small soft edge helps antialiased pixels. Preserve subject
                # colours and keep existing alpha; shadows may remain attached.
                alpha=np.where(bg,0,255).astype(np.uint8)
                band=ndimage.binary_dilation(bg,iterations=1)&~bg
                alpha[band]=np.clip((distance[band]-tolerance)/max(5,tolerance*.45)*255,40,255).astype(np.uint8)
        if alpha is None and method=="flat":
            raise StaticCreativeError("No reliable smooth edge-connected background found. Use complex extraction, a clean pair or manual mask refinement.")
    if alpha is None:
        from app.services.image_enhancement import remove_complex_background, ImageProcessingError
        try:
            out=read_image(remove_complex_background(png_bytes(work),margin_percent=5))
            alpha=np.asarray(out.getchannel("A")).copy()
        except (ImageProcessingError,ImportError,StaticCreativeError) as exc:
            raise StaticCreativeError("Complex foreground extraction unavailable or uncertain. Use a clean artwork or refine a manual mask.") from exc
    mask=Image.fromarray(alpha).resize(image.size,Image.Resampling.LANCZOS)
    original=np.asarray(image.getchannel("A"))
    final=np.minimum(np.asarray(mask),original)
    if float(np.mean(final<32))<.02 or float(np.mean(final>200))<.015:
        raise StaticCreativeError("The candidate has insufficient foreground or background. Refine manually or use clean artwork.")
    result=image.copy()
    result.putalpha(Image.fromarray(final))
    return result


def visual_regions(image: Image.Image, lines: list[dict]) -> list[dict]:
    """Measured coarse colour/edge regions, not semantic object recognition.
    Exclude detected copy from tentative foreground candidates, so a headline
    is not advertised as a separated product. All candidates need approval."""
    small=image.convert("RGB")
    small.thumbnail((384,384))
    rgb=np.asarray(small);h,w=rgb.shape[:2]
    ring=np.zeros((h,w),bool)
    k=max(1,min(4,min(h,w)//80))
    ring[:k]=ring[-k:]=True
    ring[:,:k]=ring[:,-k:]=True
    plane,error=_plane(rgb,ring)
    regions=[{"kind":"background","label":"Smooth or gradient backdrop candidate" if error<=18 else "Complex background / photography",
              "status":"approximate" if error<=18 else "unavailable","x":0,"y":0,"width":1,"height":1,
              "color":"#"+"".join(f"{int(v):02x}" for v in np.median(rgb[ring],axis=0))}]
    if plane is None or error>18:
        return regions
    distance=np.max(np.abs(rgb.astype(np.float32)-plane),axis=2)
    bg=ndimage.binary_propagation(ring&(distance<=24),mask=distance<=24)
    fg=~bg
    for line in lines:
        box=_bounds(line["patch"],(w,h))
        if box:
            a,b,c,d=box;fg[b:d,a:c]=False
    labeled,count=ndimage.label(fg,structure=np.ones((3,3),int))
    if not count:
        return regions
    counts=np.bincount(labeled.ravel())
    objects=ndimage.find_objects(labeled)
    for i in sorted(range(1,count+1),key=lambda n:counts[n],reverse=True)[:8]:
        if counts[i]<w*h*.003 or objects[i-1] is None:continue
        ys,xs=objects[i-1]
        rw,rh=(xs.stop-xs.start)/w,(ys.stop-ys.start)/h
        label="Potential foreground / artwork group" if counts[i]>w*h*.02 else "Small visual detail / decoration"
        regions.append({"kind":"foreground_candidate","label":label,"status":"approximate",
                        "x":xs.start/w,"y":ys.start/h,"width":rw,"height":rh})
    return regions

def prepare_static_layers(content: bytes, options: dict) -> bytes:
    if not isinstance(options,dict) or set(options)-{"regions","allowComplex","separate","method","tolerance"}:
        raise StaticCreativeError("Invalid reconstruction options.")
    for key in ("allowComplex","separate"):
        if key in options and not isinstance(options[key],bool):
            raise StaticCreativeError("Invalid reconstruction option.")
    image=read_image(content)
    restored=restore_reviewed_text(image,options.get("regions",[]),options.get("allowComplex",False))
    if options.get("separate",False):
        restored=separate_reviewed_foreground(restored,options.get("method","auto"),options.get("tolerance",24))
    return png_bytes(restored)
