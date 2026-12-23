"""Turns the painted night scenes (wide, tall) into sharp backdrops for Glow.

python scripts/night-art.py wide.png tall.png  ->  public/bg/night-{wide,tall}.webp   (needs numpy, Pillow)
"""
import os
import sys
import numpy as np
from PIL import Image, ImageFilter

for src, name, width in ((sys.argv[1], 'night-wide', 2560), (sys.argv[2], 'night-tall', 1440)):
    im = Image.open(src).convert('RGB')
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im = im.filter(ImageFilter.UnsharpMask(1.6, 70, 2))
    a = np.asarray(im).astype(np.float32)
    a += np.random.default_rng(3).normal(0, 1.1, a.shape[:2])[..., None]  # grain hides steps in the dark sky
    out = f'public/bg/{name}.webp'
    Image.fromarray(np.clip(a + 0.5, 0, 255).astype(np.uint8)).save(out, quality=80, method=6)
    print(out, im.size, os.path.getsize(out) // 1024, 'KB')
