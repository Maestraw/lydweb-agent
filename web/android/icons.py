# Draws the app's icons: python3 android/icons.py (needs Pillow).
from pathlib import Path
from PIL import Image, ImageDraw
RES = Path(__file__).parent / 'app/src/main/res'
def bubble(size, scale, bg=None, round_=False):
    n = size * 4; im = Image.new('RGBA', (n, n), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    if bg: d.ellipse((0, 0, n, n), fill=bg) if round_ else d.rounded_rectangle((0, 0, n, n), n * .2, fill=bg)
    w = n * scale; x, y = (n - w) / 2, (n - w * .92) / 2
    d.rounded_rectangle((x, y, x + w, y + w * .74), w * .2, fill='white'); d.polygon([(x + w * .2, y + w * .7), (x + w * .5, y + w * .7), (x + w * .22, y + w * .95)], fill='white')
    for i in range(3): cx, cy, r = x + w * (.27 + .23 * i), y + w * .37, w * .072; d.ellipse((cx - r, cy - r, cx + r, cy + r), fill='#1F7A4D')
    return im.resize((size, size), Image.LANCZOS)
for name, k in dict(mdpi=1, hdpi=1.5, xhdpi=2, xxhdpi=3, xxxhdpi=4).items():
    p = RES / f'mipmap-{name}'; s = round(48 * k)
    bubble(s, .6, '#0F2542').save(p / 'ic_launcher.png'); bubble(s, .55, '#0F2542', True).save(p / 'ic_launcher_round.png'); bubble(round(108 * k), .4).save(p / 'ic_launcher_foreground.png')
pub = Path(__file__).parent.parent / 'public'; pub.mkdir(exist_ok=True); bubble(64, .62, '#0F2542').save(pub / 'icon.png')
