"""Targeted local static creative analysis contract and real OCR smoke test."""
from io import BytesIO
import shutil
import unittest
from PIL import Image, ImageDraw, ImageFont
from app.services.static_creative import analyse_detections, analyse_static_creative, read_image, StaticCreativeError


def fixture():
    image = Image.new("RGB", (960, 600), "#FFFFFF")
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 52)
    draw.text((60, 80), "PAPER BAG OPTIONS", fill="#123456", font=font)
    draw.rectangle((300, 300, 600, 540), fill="#BD945B")
    data = BytesIO()
    image.save(data, format="PNG")
    return data.getvalue()


class StaticCreativeTests(unittest.IsolatedAsyncioTestCase):
    def test_reject_invalid_or_tiny_file(self):
        with self.assertRaises(StaticCreativeError):
            read_image(b"invalid")
        out = BytesIO()
        Image.new("RGB", (5, 5)).save(out, format="PNG")
        with self.assertRaises(StaticCreativeError):
            read_image(out.getvalue())

    def test_flat_candidate_and_approximation(self):
        image = read_image(fixture())
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 52)
        bounds = ImageDraw.Draw(image).textbbox((60,80), "PAPER BAG OPTIONS", font=font)
        result = analyse_detections(image, [{"bbox_px": bounds, "text": "PAPER BAG OPTIONS", "confidence": .91}])
        self.assertEqual(result["width"], 960)
        self.assertEqual(result["lines"][0]["text"], "PAPER BAG OPTIONS")
        self.assertEqual(result["lines"][0]["flatFill"], "#ffffff")
        self.assertEqual(result["lines"][0]["confidence"], .91)
        self.assertTrue(result["limitations"])

    def test_complex_edges_and_overlaps_not_auto_restored(self):
        image = read_image(fixture())
        lines = [{"bbox_px": (290, 295, 620, 535), "text": "complex", "confidence": .5},
                 {"bbox_px": (60, 85, 640, 145), "text": "same area", "confidence": .8},
                 {"bbox_px": (70, 95, 630, 135), "text": "overlap", "confidence": .5}]
        result = analyse_detections(image, lines)
        self.assertTrue(all(line["flatFill"] is None for line in result["lines"]))

    @unittest.skipUnless(shutil.which("tesseract"), "Local Tesseract required")
    async def test_actual_ocr_uses_existing_local_runner(self):
        data = fixture()
        result = await analyse_static_creative(data)
        self.assertTrue(any("PAPER BAG OPTIONS" in x["text"].upper() for x in result["lines"]), result)
        self.assertEqual(read_image(data).size, (960, 600))
        print("Real local OCR:", [(x["text"], x["confidence"], x["flatFill"]) for x in result["lines"]])
