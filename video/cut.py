"""Cuts the scene recordings to the narration.  python cut.py OUT.mp4

Each clip: (narration start, scene, source in, source out, optional crop (x, y, w, h) in 1920x1080 source px,
optional box to cover (x, y, w, h, colour)). A clip runs until the next clip's start; its source is
sped up or slowed down to fit.
"""
import os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.join(HERE, "raw")
out = sys.argv[1]
TX = (100, 100, 1440, 810)                 # zoom into an explorer transaction page
ATTACKER = (120, 90, 1440, 810)
VENDOR = (950, 60, 800, 450)               # the vendor's balances
VENDOR_COVER = (1000, 395, 760, 160, "0x1b414a")  # the explorer's own "Unhandled error" banner (a bug on its side)

E = [
    # 1. The problem / what Melo is
    (0.0, "intro", 0, 17.2),
    # 2. The rules
    (31.1, "intro", 17.3, 36.4),
    # 3. Cash
    (53.3, "cash", 0, 11.9),
    (66.76, "cash", 11.9, 23.6),
    # 4. Pay a bill
    (76.0, "billpay", 0, 8.0),
    (79.04, "billpay", 8.0, 21.6),
    (92.18, "billpay", 21.6, 29.0),
    (96.06, "billpay", 29.6, 38.0, TX),
    (100.4, "billpay", 43.0, 47.0, VENDOR, VENDOR_COVER),
    # 5. Invoice fraud
    (102.2, "fraud", 0, 18.6),
    (112.42, "fraud", 18.6, 26.0),
    (117.38, "fraud", 45.0, 53.2),
    (121.66, "fraud", 53.2, 61.0),
    (127.52, "fraud", 64.8, 72.2, ATTACKER),
    # 6. Paid twice
    (133.3, "dup", 0, 4.5),
    (135.4, "dup", 15.0, 24.0),
    # 7. Try to gamble it
    (139.7, "invest_bad", 0, 7.0),
    (145.2, "invest_bad", 26.5, 30.0),
    (146.52, "invest_bad", 30.0, 66.3),
    (156.04, "invest_bad", 66.3, 78.1, (700, 0, 960, 540)),  # only the refused proposal
    # 8. Prove and invest
    (167.32, "invest_good1", 0, 5.0),
    (170.2, "invest_good1", 15.0, 23.2),
    (173.5, "invest_good1", 23.2, 32.3),
    # filled in after recording invest_good2 / recall / history / close
]
E += [tuple(x) for x in eval(open(os.path.join(HERE, "cut_tail.py")).read())]
END = 274.6

T = os.path.join(R, "clips"); os.makedirs(T, exist_ok=True); lst = []
for i, (s, src, a, b, *opt) in enumerate(E):
    d = (E[i + 1][0] if i + 1 < len(E) else END) - s; k = d / (b - a); f = f"{T}/c{i:02d}.mp4"
    vf = ""
    if len(opt) > 1:
        x, y, w, h, c = opt[1]; vf += f"drawbox=x={x}:y={y}:w={w}:h={h}:color={c}:t=fill,"
    if opt:
        x, y, w, h = opt[0]; vf += f"crop={w}:{h}:{x}:{y},scale=1920:1080:flags=lanczos,"
    vf += f"setpts=(PTS-STARTPTS)*{k:.5f},fps=30,format=yuv420p"
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-ss", str(a), "-t", str(b - a), "-i", f"{R}/{src}.mp4",
                    "-vf", vf, "-an", "-t", f"{d:.3f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", f], check=True)
    lst.append(f"file '{f}'"); print(f"{s:7.2f} {src}:{a}-{b} x{1/k:.2f}")
open(f"{T}/list.txt", "w").write("\n".join(lst))
subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", f"{T}/list.txt", "-c", "copy", out], check=True)
print("wrote", out)
