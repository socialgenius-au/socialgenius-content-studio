"""Bounded, local static creative analysis using the existing Deconstructor OCR.

Measured detections are distinct from the approximate colours and restoration
suggestions. The source is never modified or persisted by this analysis.
"""
import asyncio
import tempfile
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_BYTES = 20 * 1024 * 1024
MAX_PIXELS = 8_000_000
MAX_LINES = 24
analysis_slot = asyncio.Lock()


class StaticCreativeError(ValueError):
    pass


def read_image(content: bytes) -> Image.Image:
    if not content or len(content) > MAX_BYTES:
        raise StaticCreativeError("Choose a nonempty image under 20 MB.")
    try:
        with Image.open(BytesIO(content)) as source:
            if source.format not in {"PNG", "JPEG", "WEBP"} or getattr(source, "n_frames", 1) != 1:
                raise StaticCreativeError("Choose a single-frame PNG, JPEG or WebP.")
            if source.width * source.height > MAX_PIXELS or min(source.size) < 32:
                raise StaticCreativeError("Analysis requires 32px minimum sides and at most 8 megapixels.")
            return ImageOps.exif_transpose(source).convert("RGBA")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise StaticCreativeError("Invalid or unsupported image.") from exc


def _hex(rgb) -> str:
    return "#" + "".join(f"{int(v):02x}" for v in rgb[:3])


def analyse_detections(image: Image.Image, detections: list[dict]) -> dict:
    """Report OCR geometry and conservative uniform-edge replacement candidates."""
    w, h = image.size
    pixels = np.asarray(image)
    rgb = pixels[:, :, :3]
    # Small sampled palette, not a semantic brand palette.
    thumb = image.convert("RGB").resize((48, 48)).quantize(colors=6)
    palette = thumb.getpalette()
    colors = [_hex(palette[i * 3:i * 3 + 3]) for _, i in sorted(thumb.getcolors(), reverse=True)]
    lines = []
    for detected in sorted(detections, key=lambda item: (item["bbox_px"][1], item["bbox_px"][0]))[:MAX_LINES]:
        x0, y0, x1, y1 = detected["bbox_px"]
        x0, y0 = max(0, int(x0)), max(0, int(y0))
        x1, y1 = min(w, int(np.ceil(x1))), min(h, int(np.ceil(y1)))
        if x1 <= x0 or y1 <= y0 or not str(detected["text"]).strip():
            continue
        pad = max(2, min(10, round((y1-y0)*.13)))
        a, b, c, d = max(0,x0-pad), max(0,y0-pad), min(w,x1+pad), min(h,y1+pad)
        ring = np.concatenate((pixels[b:y0,a:c].reshape(-1,4), pixels[y1:d,a:c].reshape(-1,4),
                               pixels[y0:y1,a:x0].reshape(-1,4), pixels[y0:y1,x1:c].reshape(-1,4)))
        bg = None
        fg = "#111111"
        if len(ring) >= 12:
            median = np.median(ring[:,:3], axis=0)
            stride = max(1, int(np.ceil(np.sqrt((x1-x0)*(y1-y0)/50000))))
            inner = rgb[y0:y1:stride,x0:x1:stride].reshape(-1,3)
            distance = np.max(np.abs(inner.astype(float)-median),axis=1)
            candidate = inner[distance >= max(25, np.percentile(distance, 75))]
            if len(candidate):
                fg = _hex(np.median(candidate,axis=0))
            # All sides must be visible, opaque, and nearly uniform. No inpainting
            # photographs or claiming to recover hidden pixels.
            if a<x0 and b<y0 and c>x1 and d>y1 and np.min(ring[:,3])==255 and np.percentile(np.max(np.abs(ring[:,:3].astype(float)-median),axis=1),99)<=9:
                bg = _hex(median)
        lines.append({"text": str(detected["text"])[:500], "confidence": round(max(0,min(1,float(detected["confidence"]))),3),
                      "x": x0/w, "y": y0/h, "width": (x1-x0)/w, "height": (y1-y0)/h,
                      "color": fg, "flatFill": bg, "patch": {"x":a/w,"y":b/h,"width":(c-a)/w,"height":(d-b)/h}})
    # Overlapping patches are unsafe to remove independently.
    for i, line in enumerate(lines):
        p=line["patch"]
        for j, other in enumerate(lines):
            if i==j: continue
            q=other["patch"]
            if p["x"]<q["x"]+q["width"] and q["x"]<p["x"]+p["width"] and p["y"]<q["y"]+q["height"] and q["y"]<p["y"]+p["height"]:
                line["flatFill"]=None
    from app.services.static_layers import text_review, visual_regions
    for line in lines:
        line.update(text_review(image,line))
        if any(line is not other and line["patch"]["x"]<other["patch"]["x"]+other["patch"]["width"] and other["patch"]["x"]<line["patch"]["x"]+line["patch"]["width"] and line["patch"]["y"]<other["patch"]["y"]+other["patch"]["height"] and other["patch"]["y"]<line["patch"]["y"]+line["patch"]["height"] for other in lines):
            line.update({"suspect":True,"restoration":"complex","reviewReason":"Overlapping bounds; select one reviewed region or use paired artwork."})
    regions=visual_regions(image,lines)
    for line in lines:
        cx,cy=line["x"]+line["width"]/2,line["y"]+line["height"]/2
        if any(r["kind"]=="foreground_candidate" and r["label"].startswith("Potential foreground") and r["x"]<=cx<=r["x"]+r["width"] and r["y"]<=cy<=r["y"]+r["height"] for r in regions):
            line.update({"suspect":True,"reviewReason":"Possible product printing, logo or copy over foreground; leave embedded unless explicitly reviewed."})
    return {"width":w,"height":h,"palette":colors,"lines":lines,"visualRegions":regions,
            "limitations":["OCR boxes and recognizer confidence are measured; fonts and colours are estimates.",
                           "Flat or smooth text removal is approximate; complex removal requires extra review. OCR can confuse product markings and decoration with copy.",
                           "Photographs, logos, borders, shapes, gradients and shadows remain raster unless separately supplied."]}


async def analyse_static_creative(content: bytes) -> dict:
    if analysis_slot.locked():
        raise StaticCreativeError("Another static analysis is running. Retry shortly.")
    async with analysis_slot:
        image = await asyncio.to_thread(read_image, content)
        # Use existing Deconstructor's bounded Tesseract runner, even on installs
        # configured for EasyOCR, to avoid downloading model weights or using APIs.
        from app.services.local_ocr import detect_tesseract
        with tempfile.TemporaryDirectory(prefix="sg-static-ocr-") as temp:
            path = Path(temp) / "source.png"
            await asyncio.to_thread(image.convert("RGB").save, path)
            try:
                detections = await detect_tesseract(str(path))
            except (FileNotFoundError, RuntimeError, TimeoutError) as exc:
                raise StaticCreativeError("Local OCR unavailable. Quick Import or artwork + JSON remains available.") from exc
            return await asyncio.to_thread(analyse_detections, image, detections)

async def separate_static_artwork(content: bytes) -> bytes:
    """Reuse the existing approximate offline foreground extractor without
    creating a permanent asset. The caller must review the result."""
    if analysis_slot.locked():
        raise StaticCreativeError("Another static analysis is running. Retry shortly.")
    async with analysis_slot:
        image = await asyncio.to_thread(read_image, content)
        if image.width * image.height > 2_000_000:
            raise StaticCreativeError("Existing foreground extraction supports up to 2 megapixels. Supply a clean transparent artwork or smaller authorised source.")
        from app.services.image_enhancement import remove_complex_background, ImageProcessingError
        try:
            return await asyncio.to_thread(remove_complex_background, content)
        except (ImageProcessingError, ImportError) as exc:
            raise StaticCreativeError("Approximate foreground could not be separated. Supply a clean transparent artwork.") from exc
