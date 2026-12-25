"""Opt-in local real-MP4 profile, NOT a live browser acceptance test.

Run against a temporary test directory: PYTHONPATH=. python tests/profile_reel_alpha.py
The only audio is a diagnostic frequency signal used for stream alignment measurement.
Uses no database, upload storage, service, provider or customer project.
"""
import asyncio
import io
import json
import os
from pathlib import Path
import resource
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import types
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFont

# The deployed package uses imageio_ffmpeg's binary. The isolated executor may
# instead have system FFmpeg but no imageio_ffmpeg package: use that actual binary.
try:
    import imageio_ffmpeg
except ImportError:
    binary=shutil.which("ffmpeg")
    if not binary: raise
    module=types.ModuleType("imageio_ffmpeg")
    module.get_ffmpeg_exe=lambda:binary
    sys.modules["imageio_ffmpeg"]=module

from app.services import ffmpeg_svc, reel_frames

BIN=ffmpeg_svc.FFMPEG_BIN
PROBE=shutil.which("ffprobe")
assert PROBE,"FFprobe is required for this profile"


def run(*args, **kwargs):
    return subprocess.run([BIN,"-hide_banner","-loglevel","error",*map(str,args)],check=True,**kwargs)


def probe(p):
    return json.loads(subprocess.check_output([PROBE,"-v","error","-show_streams","-show_format","-of","json",str(p)]))


def pixel(p,t,w,h):
    b=subprocess.check_output([BIN,"-v","error","-ss",str(t),"-i",str(p),"-frames:v","1","-pix_fmt","rgb24","-f","rawvideo","-"])
    return np.frombuffer(b,dtype=np.uint8).reshape(h,w,3)


async def sample(root,w,h,with_video,seconds,caption=False):
    job=root/("job-"+str(w));job.mkdir()
    count=seconds*30
    # Moving blue/green diagnostic clip. Actual encoded video, not a mocked renderer.
    footage=root/f"source-{w}.mp4"
    if with_video:
        run("-y","-f","lavfi","-i",f"color=c=0x1955CC:s={w//2}x{h//2}:r=30:d={seconds}","-f","lavfi","-i",f"sine=frequency=330:sample_rate=44100:duration={seconds}","-vf","drawbox=x=iw/2:y=0:w=iw/2:h=ih:color=0x176C46:t=fill","-c:v","libx264","-threads","2","-pix_fmt","yuv420p","-c:a","aac","-shortest",footage)
    tracks=[]
    for i,freq in enumerate([550,770]):
        tone=root/f"test-{w}-{i}.wav"
        run("-y","-f","lavfi","-i",f"sine=frequency={freq}:sample_rate=44100:duration={seconds}","-ac","2",tone)
        start=0.5+i*0.5
        tracks.append({"path":str(tone),"start_time":start,"end_time":seconds,"trim_in":0,"volume":0.3})
    meta={"state":"receiving","next":0,"bytes":0,"frames":count,"width":w,"height":h}
    raw=0; unique=0; start_ts=time.perf_counter();last=None
    # Rectangular partial-opacity mask and moving title, with a held 1-second
    # final scene to verify real PNG hardlink reuse and repeated decode.
    for i in range(count):
        k=min(i, min(180,count-30))
        if i>k and last is not None:
            raw+=len(last)
            reel_frames.accept_alpha_batch(job,meta,struct.pack(">I",0),i)
            continue
        im=Image.new("RGBA",(w,h));d=ImageDraw.Draw(im)
        d.rectangle((w//8,h//8,w//2,h//2),fill=(255,0,0,128))
        d.ellipse((w*5//8,h//4,w*7//8,h//2), fill=(255,255,255,255))
        x=w//8+(k%30)*3
        d.rectangle((x,h*3//4,x+w//10,h*3//4+h//15),fill=(255,200,0,230))
        d.text((w//8,h//16),"Native alpha fixture",fill=(255,255,255,255),font=ImageFont.load_default(size=max(14,w//35)))
        buffer=io.BytesIO();im.save(buffer,format="PNG",compress_level=3);png=buffer.getvalue()
        raw+=len(png)
        record=b"" if png==last else png
        if record:unique+=1
        reel_frames.accept_alpha_batch(job,meta,struct.pack(">I",len(record))+record,i)
        last=png
    prepare=time.perf_counter()-start_ts
    job_bytes=ffmpeg_svc._directory_bytes(job)
    project={"canvas_width":w,"canvas_height":h,"timeline_duration":seconds,
             "video_clips":[{"path":str(footage),"start_time":0,"end_time":seconds,"trim_in":0,"speed":1,"color_grade":"none","brightness":0,"contrast":0,"saturation":0,"transition":"cut","transition_duration":0,"has_separated_audio":False,"muted":False,"volume":0.25,"fit_mode":"fit","crop_x":50,"crop_y":50}] if with_video else [],
             "audio_tracks":tracks,"alpha_frames":{"directory":str(job),"frames":count}}
    if caption:
        # Place a magenta caption directly over the otherwise opaque white alpha ellipse.
        # Its visible pixels prove captions are not hidden by the native artwork pass.
        project["text_overlays"] = [{"text":"TEST", "start_time":.2,"end_time":1.2,"x":68,"y":31,
            "font_size":max(28,w//25),"color":"#FF00FF","width_pct":16,"align":"left","order":0}]
    render_start=time.perf_counter()
    with ffmpeg_svc.temporary_render_scope(job,reel_frames.MAX_ALPHA_JOB):
        output=await ffmpeg_svc.render_project(project,999)
    render_seconds=time.perf_counter()-render_start
    facts=probe(output)
    # Real decode of entire MP4; pixel samples check transparent underlay, a distinct
    # opaque region, and blended partial-alpha red. Probe actual audio and frame count.
    run("-v","error","-i",output,"-f","null","")
    pix=pixel(output,.5,w,h)
    under=tuple(map(int,pix[h*2//3,w//4]));partial=tuple(map(int,pix[h//4,w//4]));opaque=tuple(map(int,pix[h*44//100 if caption else h*3//8,w*3//4]))
    assert partial[0]>100 and partial[0]>under[0]+70,(under,partial)
    assert min(opaque)>225,opaque
    caption_pixels=0
    if caption:
        roi=pix[h*30//100:h*40//100,w*67//100:w*85//100]
        caption_pixels=int(((roi[:,:,0]>150)&(roi[:,:,1]<100)&(roi[:,:,2]>150)).sum())
        assert caption_pixels>50,caption_pixels
        later=pixel(output,1.5,w,h)[h*30//100:h*40//100,w*67//100:w*85//100]
        assert int(((later[:,:,0]>150)&(later[:,:,1]<100)&(later[:,:,2]>150)).sum())<10
    if with_video:assert under[2]>130 and under[0]<60,under
    else:assert max(under)<15,under
    streams={s["codec_type"]:s for s in facts["streams"]}
    v,a=streams["video"],streams["audio"]
    assert v["codec_name"]=="h264" and a["codec_name"]=="aac"
    assert (v["width"],v["height"])==(w,h)
    assert int(v["nb_frames"])==count,(v.get("nb_frames"),count)
    assert abs(float(a["duration"])-float(v["duration"]))<.06
    wav=root/f"decoded-{w}.wav"
    run("-y","-i",output,"-vn","-ac","1","-ar","8000",wav)
    with wave.open(str(wav)) as audio:
        rate=audio.getframerate();samples=np.frombuffer(audio.readframes(audio.getnframes()),dtype=np.int16).astype(float)
    def energy(start,end,freq):
        arr=samples[round(start*rate):round(end*rate)]
        mags=np.abs(np.fft.rfft(arr*np.hanning(len(arr))))
        hz=np.fft.rfftfreq(len(arr),1/rate)
        return float(mags[np.abs(hz-freq)<12].max())
    early=energy(.1,.4,550);mid=energy(.65,.9,550);second_early=energy(.65,.9,770);second_late=energy(1.15,1.4,770)
    assert mid>max(100,early*5) and second_late>max(100,second_early*5),(early,mid,second_early,second_late)
    if with_video: assert energy(.1,.4,330)>100
    result={"size":[w,h],"source_video":with_video,"frames":count,"video_duration":float(v["duration"]),"audio_duration":float(a["duration"]),"png_unique_frames":unique,"png_logical_bytes":raw,"png_stored_bytes":job_bytes,"png_preparation_seconds":round(prepare,3),"compositor_seconds":round(render_seconds,3),"mp4_bytes":output.stat().st_size,"child_peak_rss_kib":resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss,"pixel_under":under,"pixel_partial":partial,"pixel_opaque":opaque,"audio_first_before_after":[round(early),round(mid)],"audio_second_before_after":[round(second_early),round(second_late)],"decode":"pass","caption_above_native_pixels":caption_pixels}
    print(json.dumps(result),flush=True)
    shutil.rmtree(job)
    assert not job.exists() and (not with_video or footage.exists())
    return result


async def main():
    with tempfile.TemporaryDirectory(prefix="sg-reel-alpha-test-") as directory:
        root=Path(directory)
        if "--caption-stack" in sys.argv:
            await sample(root,1080,1920,True,30,True)
            await sample(root,1080,1080,False,2,True)
            await sample(root,1920,1080,False,2,True)
        elif "--representative" in sys.argv:
            await sample(root,1080,1920,True,30)
        elif "--square" in sys.argv:
            await sample(root,1080,1080,False,2)
        else:
            await sample(root,1080,1920,True,3)
            await sample(root,1920,1080,False,2)
    print("Temporary profile artifacts cleaned.",flush=True)

if __name__=="__main__":asyncio.run(main())
