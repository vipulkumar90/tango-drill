"""Cuts the painted sheets of ink beasts into squares with a clear background: dark ink for light styles, pale ink (-l) for dark ones.

python scripts/beast-masks.py sheet-a.png sheet-b.png  ->  public/beasts/*.webp   (needs numpy, Pillow)
"""
import os
import sys
import numpy as np
from PIL import Image

NAMES = [
    ['sparrow', 'fox', 'snake', 'carp', 'crane', 'wolf'],
    ['bear', 'tiger', 'hawk', 'turtle', 'phoenix', 'dragon'],
]
SIZE = 520


def cut(ink, parts, axis):
    """Cut positions in the emptiest line near each expected boundary."""
    n = ink.shape[axis]
    total = ink.sum(axis=1 - axis)
    at = [0]
    for i in range(1, parts):
        c, r = n * i // parts, n // (parts * 7)
        band = np.convolve(total, np.ones(5), 'same')[c - r : c + r]
        at.append(c - r + int(band.argmin()))
    return at + [n]


os.makedirs('public/beasts', exist_ok=True)
for sheet, names in zip(sys.argv[1:], NAMES):
    lum = np.asarray(Image.open(sheet).convert('L')).astype(np.float32) / 255
    ink = np.clip((0.95 - lum) / 0.83, 0, 1)  # paper noise off, black fully opaque
    rows = cut(ink, 2, 0)
    for r in range(2):
        band = ink[rows[r] : rows[r + 1]]
        cols = cut(band, 3, 1)
        for c in range(3):
            cell = band[:, cols[c] : cols[c + 1]]
            edge = max(cell[:, :2].max(), cell[:, -2:].max(), cell[:2].max(), cell[-2:].max())
            ys, xs = np.where(cell > 0.12)
            cell = cell[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
            side = max(cell.shape)
            sq = np.zeros((side, side), np.float32)
            y, x = (side - cell.shape[0]) // 2, (side - cell.shape[1]) // 2
            sq[y : y + cell.shape[0], x : x + cell.shape[1]] = cell
            a = Image.fromarray((sq * 255).astype(np.uint8)).resize((SIZE, SIZE), Image.LANCZOS)
            for suffix, colour in (('', (15, 18, 20)), ('-l', (246, 242, 234))):
                out = Image.new('RGBA', (SIZE, SIZE), colour)
                out.putalpha(a)
                path = f'public/beasts/{names[r * 3 + c]}{suffix}.webp'
                out.save(path, quality=60, alpha_quality=55, method=6, exact=True)
                print(path, os.path.getsize(path) // 1024, 'KB', 'ink at the cut: %.2f' % edge)
