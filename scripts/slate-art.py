"""Paints the Glow backdrop: layers of torn slate, with embers along two of the cracks.

python scripts/slate-art.py  ->  public/bg/slate-wide.webp, slate-tall.webp   (needs numpy, Pillow)
Same seed, same art.
"""
import os
import numpy as np
from PIL import Image


def noise(rng, h, w, cy, cx):
    """Smooth noise with about cy x cx bumps, values -1..1."""
    g = rng.uniform(-1, 1, (max(2, int(cy)) + 3, max(2, int(cx)) + 3)).astype(np.float32)
    im = Image.fromarray(g).resize((int(w * g.shape[1] / cx) + 1, int(h * g.shape[0] / cy) + 1), Image.BICUBIC)
    oy, ox = int(h / cy), int(w / cx)
    return np.asarray(im)[oy : oy + h, ox : ox + w]


def fbm(rng, h, w, cell, octaves, gain=0.5, stretch=1.0):
    out, amp, tot = np.zeros((h, w), np.float32), 1.0, 0.0
    for _ in range(octaves):
        out += amp * noise(rng, h, w, max(1.5, h / cell), max(1.5, w / (cell * stretch)))
        tot += amp
        amp *= gain
        cell /= 2
        if cell < 1.5:
            break
    return out / tot


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def slate(w, h, seed, name):
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    u = min(w, h) / 900  # so cracks and grain have the same size in both pictures
    # height of a rough stone face, lit from the upper left
    rough = fbm(rng, h, w, 150 * u, 7, 0.62, 1.7)
    lum = np.full((h, w), 0.05, np.float32)
    ember = np.zeros((h, w), np.float32)
    slope = -0.42
    diag = h + abs(slope) * w
    edges = np.linspace(-0.02, 0.98, 9) + rng.uniform(-0.025, 0.025, 9)
    warm = {1: 'left', 7: 'right'}
    for i, e in enumerate(edges):
        # each sheet starts at a torn line running up to the right and covers the ones behind it
        torn = 150 * u * fbm(rng, 1, w, 340 * u, 2)[0] + 60 * u * fbm(rng, 1, w, 90 * u, 7, 0.66)[0]
        line = e * diag + slope * x + torn[None, :]
        rag = 10 * u * fbm(rng, h, w, 26 * u, 4, 0.6)
        d = (y - line + rag) / u  # distance below the torn edge
        on = smooth(-0.8, 0.8, d)
        patch = 0.5 + 0.5 * fbm(rng, h, w, 260 * u, 3)
        face = 0.05 + 0.13 * np.exp(-np.clip(d, 0, None) / 95) * (0.35 + 0.95 * patch)
        lip = np.exp(-np.clip(d, 0, None) / 2.6) * (0.05 + 0.17 * patch**2)
        cast = 1 - 0.72 * np.exp(-np.clip(-d, 0, None) / 30) * (d < 0)  # shadow on the sheet behind
        lum = lum * cast * (1 - on) + (face + lip) * on
        ember *= 1 - on
        if i in warm:
            along = x / w if warm[i] == 'left' else 1 - x / w
            reach = smooth(0.46, 0.04, along) * (0.25 + 0.75 * smooth(-0.35, 0.5, fbm(rng, h, w, 120 * u, 3)))
            hot = np.exp(-np.abs(d) / 3.2) * 1.15 + np.exp(-np.abs(d) / 16) * 0.5 + np.exp(-np.abs(d) / 70) * 0.2
            ember += hot * reach
    gy, gx = np.gradient(rough)
    relief = np.clip(-(gx + gy) * 26 / 1, -1, 1) * u
    lum *= 1 + 0.55 * relief + 0.25 * rough
    # calm, darker middle where the word and the text stand
    r = np.hypot((x / w - 0.5) / 0.62, (y / h - 0.52) / 0.62)
    lum *= 0.5 + 0.5 * smooth(0.15, 1.0, r)
    ember *= 1 + 0.9 * relief + 0.5 * rough
    ember = np.clip(ember, 0, 1.35)
    grain = rng.normal(0, 1, (h, w)).astype(np.float32)
    rgb = np.stack([lum * c for c in (0.60, 0.80, 1.0)], -1) * 0.92 + np.array([0.018, 0.029, 0.043])
    rgb += np.stack([ember * 0.86, ember**2.1 * 0.36, ember**3.4 * 0.13], -1)
    rgb += grain[..., None] * 0.0065
    out = Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8))
    path = f'public/bg/{name}.webp'
    out.save(path, quality=62, method=6)
    print(path, out.size, os.path.getsize(path) // 1024, 'KB')
    return out


if __name__ == '__main__':
    os.makedirs('public/bg', exist_ok=True)
    slate(1920, 1200, 11, 'slate-wide')
    slate(900, 1800, 23, 'slate-tall')
