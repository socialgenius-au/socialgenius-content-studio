"""Actual local image operations: diagnostic artwork, not customer imagery."""
import unittest
import numpy as np
from io import BytesIO
from PIL import Image, ImageDraw, ImageFont
from app.services.static_creative import analyse_static_creative,read_image,StaticCreativeError
from app.services.static_layers import prepare_static_layers, restore_reviewed_text, separate_reviewed_foreground, text_review, visual_regions, png_bytes

def diagnostic():
    w,h=1080,1920
    # Smooth cream gradient, two distinct unbranded paper-shaped products.
    y=np.linspace(0,1,h)[:,None,None]
    bg=np.round(np.broadcast_to(np.array([248,240,223])[None,None,:]+y*np.array([-17,-20,-26])[None,None,:],(h,w,3))).astype(np.uint8)
    clean=Image.fromarray(bg).convert("RGBA")
    d=ImageDraw.Draw(clean)
    # Products use different silhouettes; retain their exact RGB and geometry.
    d.polygon([(185,790),(254,723),(490,723),(542,790),(530,1510),(195,1510)],fill="#B7864D")
    d.polygon([(185,790),(254,723),(254,1470),(195,1510)],fill="#91643E")
    d.polygon([(254,723),(490,723),(542,790),(300,790)],fill="#D8B176")
    d.rounded_rectangle((590,930,899,1483),radius=23,fill="#D8AA70",outline="#8E6742",width=5)
    d.polygon([(590,930),(683,841),(880,841),(899,930)],fill="#BE884C")
    # Integrated marks on each product stay raster, not reconstructed type.
    f=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",40)
    d.text((288,1145),"PACK",font=f,fill="#653F32")
    d.text((674,1200),"PACK",font=f,fill="#653F32")
    original=clean.copy();d=ImageDraw.Draw(original)
    head=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",85)
    body=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",46)
    d.text((95,140),"PAPER BAG",font=head,fill="#43252C")
    d.text((95,245),"OPTIONS",font=head,fill="#43252C")
    d.text((100,420),"Choose your packaging",font=body,fill="#43252C")
    return original,clean

class StaticLayerTests(unittest.IsolatedAsyncioTestCase):
    async def test_real_ocr_restoration_and_alpha(self):
        original,clean=diagnostic()
        content=png_bytes(original)
        a=await analyse_static_creative(content)
        lines=[l for l in a["lines"] if any(t in l["text"].upper() for t in ("PAPER BAG","OPTIONS","CHOOSE YOUR"))]
        self.assertEqual(len(lines),3,a)
        self.assertTrue(all(l["confidence"]>.85 for l in lines))
        self.assertTrue(all(l["restoration"] in ("flat","smooth") for l in lines),lines)
        self.assertTrue(a["visualRegions"])
        marks=[l for l in a["lines"] if l["text"].upper().strip()=="PACK"]
        self.assertTrue(all(l["suspect"] for l in marks),marks)
        restored=read_image(prepare_static_layers(content,{"regions":[{**l["patch"],"color":l["color"]} for l in lines]}))
        # The removed text area approximates the actual clean artwork; all
        # unselected product pixels (including lettering) stay untouched.
        orig=np.asarray(original);arr=np.asarray(restored);reference=np.asarray(clean)
        self.assertLess(np.mean(np.abs(arr[120:490].astype(float)-reference[120:490].astype(float))),2.2)
        self.assertTrue(np.array_equal(arr[720:1530],orig[720:1530]))
        alpha=read_image(prepare_static_layers(png_bytes(restored),{"regions":[],"separate":True,"method":"flat","tolerance":24}))
        aa=np.asarray(alpha)
        self.assertLess(aa[50,50,3],10)
        self.assertGreater(aa[1100,390,3],240)
        self.assertTrue(np.array_equal(aa[1100,390,:3],orig[1100,390,:3]))
        bg=Image.new("RGBA",alpha.size,"#6C213C");bg.alpha_composite(alpha)
        self.assertEqual(bg.getpixel((50,50)),(108,33,60,255))
        self.assertEqual(bg.getpixel((390,1100)),original.getpixel((390,1100)))
        self.assertEqual(alpha.size,original.size)
        print("OCR reviewed:",[(l["text"],l["confidence"],l["restoration"]) for l in lines],"; alpha transparent fraction:",round(float(np.mean(aa[:,:,3]<32)),3))
    async def test_background_only_and_transparent_pair(self):
        original,clean=diagnostic()
        alpha=separate_reviewed_foreground(clean,method="flat")
        self.assertEqual(alpha.size,clean.size)
        self.assertEqual(alpha.getpixel((20,20))[3],0)
        # An already transparent input should retain alpha and geometry.
        self.assertTrue(np.array_equal(np.asarray(alpha),np.asarray(separate_reviewed_foreground(alpha))))
    def test_false_ocr_review(self):
        orig,_=diagnostic()
        line={"text":"| /","confidence":.97,"x":.1,"y":.1,"width":.015,"height":.01,"patch":{"x":.09,"y":.09,"width":.04,"height":.03},"flatFill":None}
        self.assertTrue(text_review(orig,line)["suspect"])
        self.assertEqual(visual_regions(orig,[])[0]["kind"],"background")
    def test_input_and_overlap_guards(self):
        orig,_=diagnostic()
        for regions in ([{"x":0,"y":0,"width":1,"height":1}], [{"x":.1,"y":.1,"width":.3,"height":.1},{"x":.2,"y":.1,"width":.3,"height":.1}], [{"x":-.1,"y":0,"width":.2,"height":.2}]):
            with self.assertRaises(StaticCreativeError):restore_reviewed_text(orig,regions)
        with self.assertRaises(StaticCreativeError):prepare_static_layers(png_bytes(orig),{"separate":"yes"})
    def test_complex_restoration_requires_explicit_opt_in(self):
        img=Image.new("RGBA",(600,300),"#E8D5AE")
        d=ImageDraw.Draw(img)
        for x in range(0,600,20):d.rectangle((x,0,x+10,300),fill="#A9B8AA")
        f=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",45)
        d.text((100,90),"COPY",font=f,fill="#84203A")
        rect={"x":.15,"y":.28,"width":.28,"height":.25,"color":"#84203A"}
        with self.assertRaises(StaticCreativeError):restore_reviewed_text(img,[rect],False)
        result=restore_reviewed_text(img,[rect],True)
        self.assertTrue(np.array_equal(np.asarray(img)[:60],np.asarray(result)[:60]))
        self.assertFalse(np.array_equal(np.asarray(img),np.asarray(result)))
