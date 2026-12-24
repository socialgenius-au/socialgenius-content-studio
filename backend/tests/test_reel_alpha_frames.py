"""Standard-library focused checks for the approved transport, using real PNG bytes."""
import io
import pathlib
import struct
import tempfile
import unittest
from PIL import Image
from app.services.reel_frames import accept_alpha_batch, ReelFrameError, validate_project_timing
from app.services.reel_master import initial_draft, validate_reel_design, ReelError


def png(size=(32, 32)):
    b=io.BytesIO()
    Image.new("RGBA",size,(255,0,0,128)).save(b,format="PNG")
    return b.getvalue()


def pack(*frames):
    return b"".join(struct.pack(">I",len(f))+f for f in frames)


class ReelAlphaTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.d=pathlib.Path(self.temp.name)
        self.meta={"state":"receiving","next":0,"bytes":0,"width":32,"height":32,"frames":4}

    def tearDown(self):
        self.temp.cleanup()

    def test_png_repeat_preserves_alpha_and_reuses_inode(self):
        a=png()
        self.assertEqual(accept_alpha_batch(self.d,self.meta,pack(a,b""),0),2)
        f=self.d/"frame_000000.png";g=self.d/"frame_000001.png"
        self.assertEqual(f.stat().st_ino,g.stat().st_ino)
        self.assertEqual(Image.open(g).getpixel((0,0)),(255,0,0,128))
        self.assertEqual(self.meta["bytes"],len(a))
        self.assertEqual(accept_alpha_batch(self.d,self.meta,pack(b"",a),2),2)
        self.assertEqual(self.meta["next"],4)

    def test_reject_invalid_batch_without_partial_files(self):
        for packet in (pack(b""),pack(png(),png((16,16))),pack(png(),b"bad"),pack(png())[:-1]):
            with self.assertRaises(ReelFrameError):
                accept_alpha_batch(self.d,self.meta,packet,0)
            self.assertEqual(list(self.d.iterdir()),[])
            self.assertEqual(self.meta["next"],0)
        with self.assertRaises(ReelFrameError):
            accept_alpha_batch(self.d,self.meta,pack(png()),1)

    def test_timing_bound(self):
        validate_project_timing({"audio_tracks":[{"start_time":0.5,"end_time":2,"trim_in":0,"volume":0.5}]},60)
        with self.assertRaises(ReelFrameError):
            validate_project_timing({"audio_tracks":[{"start_time":0.5,"end_time":3}]},60)

    def test_native_source_retains_document_and_canonicalises_paths(self):
        native=initial_draft("Title")
        native["reelDesign"]={"kind":"post","schemaVersion":1,"format":{"width":1080,"height":1920},
                             "pages":[{"durationMs":1000,"elements":[{"type":"image","source":{"kind":"asset","assetId":2,"url":"https://example.test/uploads/1/photo.png?mt=old"}}]}]}
        ids,paths=validate_reel_design(native)
        self.assertEqual(ids,{2});self.assertEqual(paths,{"/uploads/1/photo.png"})
        self.assertEqual(native["reelDesign"]["pages"][0]["elements"][0]["source"]["url"],"/uploads/1/photo.png")
        native["reelDesign"]["pages"][0]["elements"][0]["source"]["url"]="https://example.test/unsafe"
        with self.assertRaises(ReelError):validate_reel_design(native)

if __name__=="__main__":unittest.main()
