"""Shared bounded local Tesseract runner for video and static image analysis."""
import asyncio
import csv
import io
import os
from collections import defaultdict

async def detect_tesseract(image_path: str) -> list[dict]:
    process = await asyncio.create_subprocess_exec(
        "tesseract", image_path, "stdout", "-l", "eng+hin+urd+ara", "--psm", "11", "tsv",
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        env={**os.environ, "OMP_THREAD_LIMIT": "1"},
    )
    try:
        output, _ = await asyncio.wait_for(process.communicate(), timeout=15)
    except (TimeoutError, asyncio.CancelledError):
        if process.returncode is None:
            process.kill()
        await process.wait()
        raise
    if process.returncode:
        raise RuntimeError("Tesseract could not analyse this frame")
    lines = defaultdict(list)
    for row in csv.DictReader(io.StringIO(output.decode()), delimiter="\t"):
        word = (row.get("text") or "").strip()
        if row["level"] != "5" or not word:
            continue
        confidence = float(row["conf"])
        if confidence < 0:
            continue
        x, y, width, height = (int(row[key]) for key in ("left", "top", "width", "height"))
        lines[tuple(row[key] for key in ("block_num", "par_num", "line_num"))].append(
            (word, confidence, x, y, x + width, y + height),
        )
    return [
        {
            "text": " ".join(word[0] for word in words),
            "confidence": sum(word[1] for word in words) / (100 * len(words)),
            "bbox_px": (min(word[2] for word in words), min(word[3] for word in words),
                        max(word[4] for word in words), max(word[5] for word in words)),
            "language_group": ["en", "hi", "ur", "ar"],
            "source": "tesseract",
        }
        for words in lines.values()
    ]
