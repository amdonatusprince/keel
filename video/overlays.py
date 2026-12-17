"""Builds caption, chapter-chip and feature-chip overlays for the Melo demo, timed to the voiceover.

Run: python overlays.py  ->  overlays/*.png, overlays/items.json, melo-demo-captions.srt
"""
import json, os, re
from PIL import Image, ImageDraw, ImageFont

W, H = 1920, 1080
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "overlays")
FONT = "/System/Library/Fonts/SFNS.ttf"
MONO = "/System/Library/Fonts/SFNSMono.ttf"
os.makedirs(OUT, exist_ok=True)

INK = (16, 24, 40, 236)        # caption and chapter pills
BRASS = (148, 103, 26, 245)    # Melo accent, for the feature chip

# What the transcriber heard -> what was said.
FIX = [(r"\bMellow\b", "Melo"), (r"risk 00 knowledge", "RISC Zero zero-knowledge"), (r"Groth 16 Verifier", "Groth16 verifier"),
       (r"\bstellar\b", "Stellar"), (r"\bExplorer\b", "explorer"), (r"\breflector\b", "Reflector"), (r"\bblend\b", "Blend"),
       (r"\breadme\b", "README"), (r"\bTestnet\b", "testnet"), (r"zero knowledge", "zero-knowledge"), (r"!", "."),
       (r"^20 rounds", "Twenty rounds"), (r"^3 approved", "Three approved"), (r"^30 tests", "Thirty tests")]

CHAPTERS = [  # start, chapter chip, feature chip
    (0.0, "1 · The problem", "AI treasury on Stellar"),
    (31.1, "2 · The rules", "Soroban vault contract"),
    (53.3, "3 · Cash", "90-day forecast"),
    (76.0, "4 · Pay a bill", "Live on testnet"),
    (102.2, "5 · Invoice fraud", "Compromised agent"),
    (133.3, "6 · Paid twice?", "Duplicate invoice"),
    (139.7, "7 · Try to gamble it", "RISC Zero risk engine"),
    (167.3, "8 · Prove and invest", "Groth16 verifier on Stellar"),
    (202.4, "9 · Recall", "Agent key, no proof needed"),
    (209.4, "10 · People in charge", "Admin wallet"),
    (220.0, "11 · On the record", "Stellar Expert"),
    (244.5, "12 · Why Melo", "Live on testnet"),
]
END_CARD = 274.6


def chunks(words, limit=64):
    """One caption per sentence; a long sentence splits at the comma nearest its middle, else the middle word."""
    merged = []
    for w in words:  # the transcriber splits "on-chain" into "on" + "-chain"
        if merged and w[2].startswith("-"): merged[-1] = [merged[-1][0], w[1], merged[-1][2] + w[2]]
        else: merged.append(list(w))
    words = merged
    sentences, cur = [], []
    for w in words:
        cur.append(w)
        if w[2].strip()[-1:] in ".!?": sentences.append(cur); cur = []
    if cur: sentences.append(cur)
    text = lambda ws: " ".join(x[2].strip() for x in ws)
    def split(ws):
        if len(text(ws)) <= limit or len(ws) < 6: return [ws]
        half = len(text(ws)) / 2
        cuts = [i for i in range(2, len(ws) - 2) if ws[i - 1][2].strip().endswith(",")] or list(range(3, len(ws) - 2))
        weak = {"the", "a", "an", "and", "of", "to", "on", "what", "its", "put", "is", "byte"}
        i = min(cuts, key=lambda i: abs(len(text(ws[:i])) - half) + (40 if ws[i - 1][2].strip().lower() in weak else 0))
        return split(ws[:i]) + split(ws[i:])
    out = [[p[0][0], p[-1][1], text(p)] for ws in sentences for p in split(ws)]
    for c in out:
        for a, b in FIX:
            c[2] = re.sub(a, b, c[2])
    for i in range(len(out) - 1):  # hold each caption until the next one starts
        out[i][1] = max(out[i][1], min(out[i + 1][0], out[i][1] + 0.6))
    return out


def wrap(draw, text, font, width):
    lines, line = [], ""
    for word in text.split():
        trial = (line + " " + word).strip()
        if draw.textlength(trial, font=font) <= width: line = trial
        else: lines.append(line); line = word
    return lines + [line]


def pill(text, size, fill, color="white", pad=(26, 14), radius=None):
    font = ImageFont.truetype(FONT, size)
    probe = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    lines = wrap(probe, text, font, 1100)
    lh = int(size * 1.3)
    tw = max(probe.textlength(l, font=font) for l in lines)
    w, h = int(tw + pad[0] * 2), lh * len(lines) + pad[1] * 2
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=radius or min(h // 2, 18), fill=fill)
    for i, l in enumerate(lines):
        d.text((w / 2, pad[1] + i * lh + lh / 2), l, font=font, fill=color, anchor="mm")
    return img


def terminal(lines, w=1240):
    """A terminal card showing a real command and its real output."""
    f = ImageFont.truetype(MONO, 26); lh = 40
    h = 86 + lh * len(lines) + 40
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=16, fill=(14, 20, 32, 248))
    for i, c in enumerate([(255, 95, 86), (255, 189, 46), (39, 201, 63)]):
        d.ellipse((24 + i * 30, 24, 40 + i * 30, 40), fill=c)
    d.text((w / 2, 32), "keel — zsh", font=ImageFont.truetype(FONT, 22), fill=(140, 150, 166), anchor="mm")
    for i, (t, col) in enumerate(lines):
        d.text((32, 86 + i * lh), t, font=f, fill=col)
    return img


def main():
    words = json.load(open(os.path.join(HERE, "words.json")))
    caps = chunks(words)
    items = []  # (png, x, y, start, end)
    for i, (a, b, text) in enumerate(caps):
        if a >= END_CARD: continue
        img = pill(text, 40, INK, pad=(34, 18))
        p = f"cap{i:03d}.png"; img.save(os.path.join(OUT, p))
        items.append((p, "(W-w)/2", "H-h-70", a, min(b, END_CARD)))
    for i, (a, chip, feature) in enumerate(CHAPTERS):
        b = CHAPTERS[i + 1][0] if i + 1 < len(CHAPTERS) else END_CARD
        c = pill(chip, 30, INK, pad=(24, 12)); p = f"chap{i:02d}.png"; c.save(os.path.join(OUT, p))
        items.append((p, "W-w-36", "30", a, b))
        f = pill(feature, 28, BRASS, pad=(22, 11), radius=10); p = f"feat{i:02d}.png"; f.save(os.path.join(OUT, p))
        items.append((p, "36", "30", a, b))
    # "Same hash": the real local build, hashed (see README; matches the explorer's wasm hash)
    t = terminal([("$ stellar contract build", (230, 236, 245)),
                  ("$ shasum -a 256 target/wasm32v1-none/release/keel_treasury.wasm", (230, 236, 245)),
                  ("e606c30da979a3e0363291b28c85e590eac990a634b12178e202a78f849d2169", (212, 162, 76)),
                  ("explorer, vault CBQF…O3HE:  hash e606c30d…849d2169", (140, 200, 150))])
    t.save(os.path.join(OUT, "hash.png"))
    items.append(("hash.png", "(W-w)/2", "(H-h)/2-60", 239.0, 244.4))
    # End card: logo, name, tagline, three facts.
    card = Image.new("RGBA", (W, H), (10, 18, 32, 255)); d = ImageDraw.Draw(card)
    logo = Image.open(os.path.join(HERE, "..", "web", "public", "melo-icon.png")).convert("RGBA").resize((150, 150))
    card.alpha_composite(logo, ((W - 150) // 2, 330))
    d.text((W / 2, 560), "Melo", font=ImageFont.truetype(FONT, 76), fill="white", anchor="mm")
    d.text((W / 2, 630), "The AI does the work. The vault decides.", font=ImageFont.truetype(FONT, 34), fill=(190, 198, 210), anchor="mm")
    d.text((W / 2, 720), "Soroban vault       RISC Zero proofs, verified on Stellar       Reflector prices",
           font=ImageFont.truetype(FONT, 26), fill=(150, 160, 176), anchor="mm")
    d.text((W / 2, 780), "github.com/amdonatusprince/keel", font=ImageFont.truetype(FONT, 26), fill=(212, 162, 76), anchor="mm")
    card.save(os.path.join(OUT, "endcard.png"))
    items.append(("endcard.png", "0", "0", END_CARD, 9999))
    json.dump([[p, x, y, a, b] for p, x, y, a, b in items], open(os.path.join(OUT, "items.json"), "w"))
    srt = []
    ts = lambda s: f"{int(s//3600):02d}:{int(s%3600//60):02d}:{int(s%60):02d},{int(s*1000%1000):03d}"
    for n, (a, b, t) in enumerate(caps, 1):
        srt.append(f"{n}\n{ts(a)} --> {ts(b)}\n{t}\n")
    open(os.path.join(HERE, "melo-demo-captions.srt"), "w").write("\n".join(srt))
    print(len(caps), "captions,", len(items), "overlays")
    for a, b, t in caps: print(f"{a:7.2f} {t}")

main()
