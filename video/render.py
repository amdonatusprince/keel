"""Puts the overlays and the voiceover on the cut footage.

python render.py FOOTAGE.mp4 OUT.mp4
"""
import json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); O = os.path.join(HERE, "overlays")
AUDIO = os.path.expanduser("~/Downloads/melo-UDIO.mp3")
footage, out = sys.argv[1], sys.argv[2]
items = json.load(open(os.path.join(O, "items.json")))
dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", AUDIO]).decode()) + 1.5
args = ["ffmpeg", "-v", "error", "-y", "-i", footage, "-i", AUDIO]
for p, x, y, a, b in items:  # each image is decoded only while it is on screen
    args += ["-loop", "1", "-framerate", "30", "-t", f"{min(b, dur) - a:.3f}", "-itsoffset", str(a), "-i", os.path.join(O, p)]
# footage ends where the end card starts; hold its last frame underneath
chain = [f"[0:v]scale=1920:1080,fps=30,format=yuv420p,tpad=stop_mode=clone:stop_duration={dur}[v0]"]
last = "v0"
for n, (p, x, y, a, b) in enumerate(items, start=1):
    chain.append(f"[{last}][{n+1}:v]overlay=x={x}:y={y}:eof_action=pass:repeatlast=0[v{n}]")
    last = f"v{n}"
open(os.path.join(O, "filter.txt"), "w").write(";\n".join(chain))
args += ["-filter_complex_script", os.path.join(O, "filter.txt"), "-map", f"[{last}]", "-map", "1:a", "-t", str(dur),
         "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out]
subprocess.run(args, check=True); print("wrote", out)
