"""Needs: pip install fonttools brotli, and YujiBoku-Regular.ttf (github.com/google/fonts, ofl/yujiboku).
Cuts the brush font of the mastery moment into slices of neighbouring code points, so a word loads only the one to three
slices it needs and the CSS ranges stay short. Writes public/fonts/brush-*.woff2 and prints the @font-face rules.
Run: python scripts/brush-font.py path/to/YujiBoku-Regular.ttf"""
import json, os, sys, glob
from fontTools import subset
from fontTools.ttLib import TTFont
SRC, PER = sys.argv[1], 170
have = set(TTFont(SRC).getBestCmap())
used = {ord(c) for w in json.load(open('src/data/dict.json', encoding='utf8'))['w'] for c in w[0] if '\u4e00' <= c <= '\u9fff' }
kana = [c for c in [0x3005, *range(0x3041, 0x30ff)] if c in have]
kanji = sorted(used & have)
print(f'/* kanji {len(kanji)}, not in the font: {len(used - have)} */', file=sys.stderr)
for f in glob.glob('public/fonts/brush-*.woff2'): os.remove(f)
total = 0
groups = [kana] + [kanji[i:i + PER] for i in range(0, len(kanji), PER)]
for i, g in enumerate(groups):
    out = f'public/fonts/brush-{i:02d}.woff2'
    o = subset.Options(flavor='woff2', hinting=False, layout_features=[])
    font = subset.load_font(SRC, o)
    s = subset.Subsetter(o); s.populate(unicodes=g); s.subset(font); subset.save_font(font, out, o)
    total += os.path.getsize(out)
    lo, hi = (0x3005, 0x30ff) if i == 0 else (g[0], (groups[i + 1][0] - 1) if i + 1 < len(groups) else 0x9fff)
    print(f"@font-face {{ font-family: 'Yuji Boku'; font-display: swap; src: url('/fonts/brush-{i:02d}.woff2') format('woff2'); unicode-range: U+{lo:X}-{hi:X}; }}")
print(f'{len(groups)} files, {total // 1024} KB', file=sys.stderr)
