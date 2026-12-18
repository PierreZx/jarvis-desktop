# -*- coding: utf-8 -*-
"""Monta folha de contato das stills (pasta stills/)."""
import glob
import os
import sys
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "stills")
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "stills-sheet.jpg")
cols = int(sys.argv[3]) if len(sys.argv) > 3 else 4
files = sorted(glob.glob(os.path.join(src, "t_*.png")), key=lambda p: float(os.path.basename(p)[2:-4]))
if not files:
    raise SystemExit("sem stills")
W, H = 360, 640
rows = (len(files) + cols - 1) // cols
sheet = Image.new("RGB", (cols * W, rows * H), (15, 15, 15))
font = ImageFont.truetype(r"C:\Windows\Fonts\arialbd.ttf", 22)
for k, f in enumerate(files):
    im = Image.open(f).convert("RGB").resize((W, H), Image.LANCZOS)
    d = ImageDraw.Draw(im)
    label = os.path.basename(f)[2:-4] + "s"
    d.rectangle([0, 0, 96, 28], fill=(0, 0, 0))
    d.text((3, 2), label, font=font, fill=(255, 212, 0))
    sheet.paste(im, ((k % cols) * W, (k // cols) * H))
sheet.save(out, quality=88)
print(out, sheet.size, len(files))
