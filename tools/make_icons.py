#!/usr/bin/env python3
"""오늘의이슈 앱 아이콘 생성 — 웜 그라데이션(핑크→오렌지) + Pretendard '이슈'."""
from PIL import Image, ImageDraw, ImageFont
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'app', 'icons')
os.makedirs(OUT, exist_ok=True)
FONT = '/workspace/.fonts/Pretendard-ExtraBold.otf'

def grad(size, c1=(255, 45, 85), c2=(255, 149, 0)):
    img = Image.new('RGB', (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            px[x, y] = (int(c1[0] + (c2[0] - c1[0]) * t),
                        int(c1[1] + (c2[1] - c1[1]) * t),
                        int(c1[2] + (c2[2] - c1[2]) * t))
    return img

def rounded(img, radius, transparent=False):
    size = img.size[0]
    mask = Image.new('L', (size, size), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    if transparent:
        out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        out.paste(img, (0, 0), mask)
        return out
    return img, mask

def make(size, path, radius_ratio=0.225, padding_ratio=0.0, transparent=True):
    base = grad(size)
    if padding_ratio:
        # maskable: full-bleed background, smaller text handled separately
        pass
    img, mask = rounded(base, int(size * radius_ratio), transparent=False)
    # text '이슈'
    draw = ImageDraw.Draw(img)
    fs = int(size * (0.34 if not padding_ratio else 0.27))
    font = ImageFont.truetype(FONT, fs)
    text = '이슈'
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = (size - tw) / 2 - bbox[0]
    ty = (size - th) / 2 - bbox[1] - size * 0.015
    draw.text((tx, ty), text, font=font, fill=(255, 255, 255))
    if transparent:
        out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        out.paste(img, (0, 0), mask)
        img = out
    else:
        # maskable: square full bleed (rounded slightly still fine for maskable)
        img = img.convert('RGB')
    img.save(path, 'PNG')
    print('wrote', path, size)

make(192, os.path.join(OUT, 'icon-192.png'))
make(512, os.path.join(OUT, 'icon-512.png'))
make(180, os.path.join(OUT, 'apple-touch-icon.png'), radius_ratio=0.0, transparent=False)
make(32, os.path.join(OUT, 'favicon-32.png'), radius_ratio=0.225)

# maskable: full-bleed square with generous safe zone
base = grad(512)
draw = ImageDraw.Draw(base)
fs = int(512 * 0.27)
font = ImageFont.truetype(FONT, fs)
bbox = draw.textbbox((0, 0), '이슈', font=font)
tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
draw.text(((512 - tw) / 2 - bbox[0], (512 - th) / 2 - bbox[1]), '이슈', font=font, fill=(255, 255, 255))
base.save(os.path.join(OUT, 'icon-maskable-512.png'), 'PNG')
print('wrote maskable')
