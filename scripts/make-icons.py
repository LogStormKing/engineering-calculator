"""Draw the app icon (1024 px master) and the PWA sizes. Run: python scripts/make-icons.py"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

out = Path(sys.argv[1] if len(sys.argv) > 1 else 'public')
out.mkdir(exist_ok=True)
S = 1024


def draw(maskable=False):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = 0 if maskable else 64  # maskable icons must fill the square
    body = (24, 27, 33, 255)
    d.rounded_rectangle([pad, pad, S - pad, S - pad], radius=0 if maskable else 200, fill=body)
    inner = 150 if maskable else 170
    # LCD
    lcd = [inner, inner, S - inner, inner + 230]
    d.rounded_rectangle(lcd, radius=36, fill=(201, 212, 194, 255))
    try:
        font = ImageFont.truetype('consola.ttf', 150)
    except OSError:
        font = ImageFont.load_default()
    d.text((S - inner - 40, inner + 115), 'f(x)', font=font, fill=(27, 33, 24, 255), anchor='rm')
    # keys: 3 rows x 4
    top = inner + 290
    cols, rows = 4, 3
    gap = 26
    w = (S - 2 * inner - gap * (cols - 1)) / cols
    h = (S - inner - top - gap * (rows - 1)) / rows
    for r in range(rows):
        for c in range(cols):
            x = inner + c * (w + gap)
            y = top + r * (h + gap)
            color = (110, 168, 255, 255) if (r == rows - 1 and c == cols - 1) else (240, 180, 41, 255) if (r == 0 and c == 0) else (58, 63, 74, 255)
            d.rounded_rectangle([x, y, x + w, y + h], radius=22, fill=color)
    return img


master = draw()
master.save(out / 'icon-1024.png')
for size in (192, 512):
    master.resize((size, size), Image.LANCZOS).save(out / f'icon-{size}.png')
draw(maskable=True).resize((512, 512), Image.LANCZOS).save(out / 'icon-maskable-512.png')
master.resize((180, 180), Image.LANCZOS).save(out / 'apple-touch-icon.png')
master.resize((48, 48), Image.LANCZOS).save(out / 'favicon.png')
print('icons written to', out)

# Android splash screens (Capacitor): same sizes as the generated ones, dark background + icon.
res = Path('android/app/src/main/res')
if res.exists():
    for f in res.glob('drawable*/splash.png'):
        w, h = Image.open(f).size
        img = Image.new('RGB', (w, h), (20, 22, 26))
        s = int(min(w, h) * 0.4)
        icon = master.resize((s, s), Image.LANCZOS)
        img.paste(icon, ((w - s) // 2, (h - s) // 2), icon)
        img.save(f)
    print('splash screens updated')
