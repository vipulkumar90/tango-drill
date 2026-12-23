"""Paints the Paper backdrop (Glow: night-art.py): torn white sheets with ink soaked into two edges.

python scripts/backdrop-art.py  ->  public/bg/paper-{wide,tall}.webp   (needs numpy, Pillow)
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


def paper(w, h, seed, name):
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    u = min(w, h) / 900
    rough = fbm(rng, h, w, 60 * u, 6, 0.7, 1.4)
    lum = np.full((h, w), 0.93, np.float32)
    ink = np.zeros((h, w), np.float32)
    slope = -0.42
    diag = h + abs(slope) * w
    edges = np.linspace(-0.02, 0.98, 7) + rng.uniform(-0.03, 0.03, 7)
    soaked = {1: 'left', 5: 'right'}
    for i, e in enumerate(edges):
        torn = 170 * u * fbm(rng, 1, w, 420 * u, 2)[0] + 34 * u * fbm(rng, 1, w, 80 * u, 6, 0.6)[0]
        line = e * diag + slope * x + torn[None, :]
        d = (y - line + 5 * u * fbm(rng, h, w, 18 * u, 4, 0.65)) / u
        # torn paper shows a strip of bare, fluffy fibre before the smooth face begins
        strip = 5 + 9 * (0.5 + 0.5 * fbm(rng, 1, w, 60 * u, 4, 0.6)[0][None, :])
        on = smooth(-0.9, 0.9, d)
        bare = smooth(1.5, -1.5, d + 2.5 * rough - strip)
        face = 0.925 + 0.03 * np.exp(-np.clip(d, 0, None) / 120)
        sheet = face * (1 - bare) + (0.99 + 0.05 * rough) * bare
        sheet -= 0.05 * np.exp(-((d - strip) ** 2) / 5)  # the step down from the face to the fibre
        # soft things follow the tear loosely: its small teeth would smear into streaks
        k = np.hanning(int(90 * u) | 1)
        loose = np.convolve(np.pad(torn, len(k) // 2, mode='edge'), k / k.sum(), 'valid')
        ds = (y - (e * diag + slope * x + loose[None, :])) / u * 0.92
        away = np.clip(-ds, 0, None)
        cast = 1 - (0.15 * np.exp(-np.clip(-d, 0, None) / 4) + 0.15 * np.exp(-away / 40)) * (d < 0)
        lum = lum * cast * (1 - on) + sheet * on
        ink *= 1 - on * 0.94
        if i in soaked:
            along = x / w if soaked[i] == 'left' else 1 - x / w
            reach = smooth(0.52, 0.0, along)
            for size, seed_cell, dark in ((74, 190, 0.17), (40, 110, 0.24), (15, 60, 0.42)):  # washes laid over each other
                blot = fbm(rng, h, w, seed_cell * u, 6, 0.55)
                f = reach * (1 + 0.9 * blot) - np.abs(ds - 6) / size - 0.12  # > 0 inside the wash
                wash = smooth(0.0, 0.035, f)
                rim = wash * np.exp(-np.clip(f, 0, None) / 0.05)  # ink dries darkest at its rim
                tone = dark * wash * (0.62 + 0.3 * blot) + dark * 0.75 * rim
                ink = 1 - (1 - ink) * (1 - np.clip(tone, 0, 1))
    gy, gx = np.gradient(rough)
    lum += np.clip(-(gx + gy) * u, -0.25, 0.25) * 0.2
    r = np.hypot((x / w - 0.5) / 0.62, (y / h - 0.52) / 0.62)
    lum = 0.955 + (lum - 0.955) * (0.6 + 0.4 * smooth(0.15, 1.0, r))
    ink = np.clip(ink * (1 + 0.5 * rough), 0, 0.9)[..., None]
    rgb = lum[..., None] * np.array([1.0, 1.003, 1.006])
    rgb = rgb * (1 - ink) + np.array([0.075, 0.09, 0.105]) * ink
    rgb += rng.normal(0, 0.005, (h, w, 1))
    out = Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8))
    path = f'public/bg/{name}.webp'
    out.save(path, quality=84, method=6)
    print(path, out.size, os.path.getsize(path) // 1024, 'KB')


if __name__ == '__main__':
    os.makedirs('public/bg', exist_ok=True)
    paper(1920, 1200, 5, 'paper-wide')
    paper(900, 1800, 8, 'paper-tall')
