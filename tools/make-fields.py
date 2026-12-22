"""Paint the battlefields (public/field/<name>.webp) - one scene per board.

The board used to repeat a texture patch (public/ground) in every tile. A field
is ONE picture under the whole grid: a crop of the region's own painting
(public/maps), calmed down so cards stay the brightest thing on it, with that
region's ground texture worked back in so it is a floor and not a map. The
stone field (Arena, Tower, training: no region) is drawn here: worn stone with
one great inlaid circle.

3:4, because every board is (N tiles of 3:4 a side), 900x1200, about 100-200KB.

Run from the repo root:  python tools/make-fields.py [out_dir] [names...]
Needs numpy + Pillow.
"""
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 900, 1200
OUT = sys.argv[1] if len(sys.argv) > 1 else "public/field"

# name: (left, top, height) of the 3:4 crop in the 1536x1024 painting, and how
# bright the finished field may be on average (0-255).
CROPS = {
    "leaf": (420, 120, 680, 82),
    "pyro": (150, 60, 790, 76),
    "aqua": (470, 90, 800, 80),
    "gale": (440, 60, 620, 80),
    "bolt": (440, 40, 860, 76),
    "bore": (520, 90, 860, 76),
    "dusk": (300, 120, 860, 74),
    "dawn": (445, 60, 860, 82),
}


def arr(im):
    return np.asarray(im.convert("RGB"), dtype=np.float32) / 255


def img(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))


def tiled(path, scale):
    """The seamless texture repeated over the field, as light/dark detail
    around 1.0 (its own colour is dropped: the painting brings the colour)."""
    t = Image.open(path).convert("L")
    s = int(W * scale)
    t = t.resize((s, s), Image.LANCZOS)
    big = Image.new("L", (W, H))
    for y in range(0, H, s):
        for x in range(0, W, s):
            big.paste(t, (x, y))
    a = np.asarray(big, dtype=np.float32)
    low = np.asarray(big.filter(ImageFilter.GaussianBlur(40)), dtype=np.float32)
    return np.clip(1 + (a - low) / 255 * 2.2, 0.55, 1.6)[..., None]


def finish(a, target):
    """Even the light out: compress the highlights, settle the mean, and let
    the corners fall away so the middle of the fight is the lit part."""
    y = a.mean(axis=2, keepdims=True)
    a = a / (1 + 0.9 * y)                                # highlights give way first
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    d = np.hypot((xx / W - 0.5) / 0.72, (yy / H - 0.48) / 0.72)[..., None]
    a = a * np.clip(1.12 - 0.55 * d ** 2, 0.45, 1.12)
    return a * (target / 255 / a.mean())


def field(name):
    left, top, h, target = CROPS[name]
    w = h * 3 // 4
    src = Image.open(f"public/maps/{name}.webp").convert("RGB").crop((left, top, left + w, top + h))
    src = src.resize((W, H), Image.LANCZOS)
    sharp = arr(src)
    soft = arr(src.filter(ImageFilter.GaussianBlur(7)))
    a = soft * 0.55 + sharp * 0.45                       # keep the scene, lose the fuss
    if name != "dawn":                                   # its bricks laid a wall over the ice
        a = a * (0.45 + 0.55 * tiled(f"public/ground/{name}.webp", 0.62))
    return finish(a, target)


def stone():
    t = Image.open("public/tile-stone.webp").convert("RGBA")   # it has alpha: lay it on the dark
    t = Image.alpha_composite(Image.new("RGBA", t.size, (38, 40, 52, 255)), t).convert("RGB")
    s = 600
    t = t.resize((s, s), Image.LANCZOS)
    big = Image.new("RGB", (W, H))
    for y in range(0, H, s):
        for x in range(0, W, s):
            big.paste(t, (x, y))
    a = arr(big)
    # The inlay, drawn at 2x: rings, an eight-point star, ticks. Cut INTO the
    # stone (a dark groove up-left) and filled with worn gold.
    k = 2
    m = Image.new("L", (W * k, H * k))
    d = ImageDraw.Draw(m)
    cx, cy = W * k / 2, H * k / 2

    def ring(r, w):
        r *= k
        d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=255, width=int(w * k))

    for r, w in ((424, 7), (400, 2.5), (300, 4), (120, 5), (104, 2)):
        ring(r, w)
    for turn, w in ((0, 4), (math.pi / 4, 4)):
        p = [(cx + 300 * k * math.cos(turn + i * math.pi / 2),
              cy + 300 * k * math.sin(turn + i * math.pi / 2)) for i in range(4)]
        d.line(p + [p[0]], fill=255, width=int(w * k))
    for i in range(72):
        ang = i * math.pi / 36
        r0, r1 = (404, 420)
        if i % 9 == 0:
            r0, r1 = 304, 396
        d.line([(cx + r0 * k * math.cos(ang), cy + r0 * k * math.sin(ang)),
                (cx + r1 * k * math.cos(ang), cy + r1 * k * math.sin(ang))], fill=255, width=int(2.5 * k))
    for sy in (-1, 1):                                   # a bracket at each end of the board
        for sx in (-1, 1):
            x, y = cx + sx * 400 * k, cy + sy * 555 * k
            d.line([(x, y - sy * 110 * k), (x, y), (x - sx * 110 * k, y)], fill=255, width=int(4 * k))
    m = m.resize((W, H), Image.LANCZOS)
    line = np.asarray(m, dtype=np.float32)[..., None] / 255
    groove = np.roll(np.asarray(m.filter(ImageFilter.GaussianBlur(1.6)), dtype=np.float32), (-2, -2), (0, 1))[..., None] / 255
    glow = np.asarray(m.filter(ImageFilter.GaussianBlur(16)), dtype=np.float32)[..., None] / 255
    worn = np.clip(a.mean(axis=2, keepdims=True) / a.mean(), 0.35, 1.5)
    gold = np.array([0.86, 0.62, 0.28], dtype=np.float32)
    a = a * (1 - 0.55 * groove)
    a = a * (1 - 0.62 * line) + gold * line * 0.62 * worn * 0.8
    a = a + gold * glow * 0.10
    return finish(a, 70)


os.makedirs(OUT, exist_ok=True)
names = sys.argv[2:] or [*CROPS, "stone"]
for n in names:
    p = f"{OUT}/{n}.webp"
    img(stone() if n == "stone" else field(n)).save(p, "WEBP", quality=74, method=6)
    print(n, os.path.getsize(p) // 1024, "KB")
