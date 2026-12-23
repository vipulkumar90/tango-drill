"""Paints the backdrops. Glow: torn slate with embers in two cracks. Paper: torn white sheets with ink soaked into two edges.

python scripts/backdrop-art.py  ->  public/bg/{slate,paper}-{wide,tall}.webp   (needs numpy, Pillow)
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
    out.save(path, quality=66, method=6)
    print(path, out.size, os.path.getsize(path) // 1024, 'KB')


if __name__ == '__main__':
    os.makedirs('public/bg', exist_ok=True)
    slate(1920, 1200, 11, 'slate-wide')
    slate(900, 1800, 23, 'slate-tall')
    paper(1920, 1200, 5, 'paper-wide')
    paper(900, 1800, 8, 'paper-tall')
