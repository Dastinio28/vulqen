import sys
from PIL import Image, ImageDraw, ImageFilter
def tile(src, size, fill=0.86, rounded=True, bleed=False):
    S = 1024
    bg = Image.new("RGBA", (S, S))
    # dusk: indigo glow behind her, ink at the edges
    g = Image.new("RGBA", (S, S))
    d = ImageDraw.Draw(g)
    for i in range(S // 2, 0, -2):
        t = i / (S / 2)
        c = tuple(int(a + (b - a) * t) for a, b in zip((92, 102, 176), (31, 35, 64)))
        d.ellipse((S/2 - i*1.25, S*0.44 - i*1.25, S/2 + i*1.25, S*0.44 + i*1.25), fill=c + (255,))
    bg.alpha_composite(g)
    v = Image.open(src).convert("RGBA")
    bb = v.getbbox(); v = v.crop(bb)
    k = (S * fill) / max(v.size)
    v = v.resize((int(v.size[0]*k), int(v.size[1]*k)), Image.LANCZOS)
    bg.alpha_composite(v, ((S - v.size[0]) // 2, (S - v.size[1]) // 2 + int(S*0.01)))
    if rounded and not bleed:
        m = Image.new("L", (S, S), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, S-1, S-1), radius=int(S*0.235), fill=255)
        bg.putalpha(m)
    out = bg.resize((size, size), Image.LANCZOS)
    if size <= 48: out = out.filter(ImageFilter.UnsharpMask(radius=0.8, percent=60, threshold=1))
    return out
if __name__ == "__main__":
    src = sys.argv[1]; out = sys.argv[2]
    sheet = Image.new("RGB", (900, 300), (243, 244, 250))
    x = 10
    for s in (256, 64, 48, 32, 24, 16):
        t = tile(src, s); sheet.paste(t, (x, 10), t)
        d = Image.new("RGB", (s, s), (32, 32, 32)); d.paste(t, (0, 0), t); sheet.paste(d, (x, 280 - s))
        x += s + 14
    sheet.save(out)
