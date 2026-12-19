"""Needs: npm i --no-save @fontsource/zen-kaku-gothic-new @fontsource/dela-gothic-one; pip install fonttools brotli
Build small WOFF2 subsets into public/fonts (kana+latin base, plus the most common dictionary kanji).
Rarer kanji fall back to the system Japanese font. Run: python scripts/subset-fonts.py"""
import json, re, subprocess, sys, os, tempfile
from collections import Counter
base = set(chr(c) for c in range(0x20, 0x7f)) | set(chr(c) for c in range(0x3000, 0x3100)) \
    | set(chr(c) for c in range(0xff01, 0xff5f)) | set("…—–·•‘’“”→←↑↓×÷°±★☆○●◎✓✕")
cnt = Counter(ch for w in json.load(open('src/data/dict.json', encoding='utf8'))['w']
              for ch in w[0] if '\u4e00' <= ch <= '\u9fff')
fs = 'node_modules/@fontsource'
def sub(src, chars, out):
    with tempfile.NamedTemporaryFile('w', suffix='.txt', delete=False, encoding='utf8') as t:
        t.write(''.join(sorted(chars)))
    subprocess.run([sys.executable, '-m', 'fontTools.subset', src, f'--text-file={t.name}', '--flavor=woff2',
                    '--no-hinting', '--layout-features=', f'--output-file={out}'], check=True)
    os.unlink(t.name)
    print(out, len(chars), os.path.getsize(out))
os.makedirs('public/fonts', exist_ok=True)
for key, src, n in [('zen-400', f'{fs}/zen-kaku-gothic-new/files/zen-kaku-gothic-new-japanese-400-normal.woff2', 900),
                    ('zen-700', f'{fs}/zen-kaku-gothic-new/files/zen-kaku-gothic-new-japanese-700-normal.woff2', 900),
                    ('dela-400', f'{fs}/dela-gothic-one/files/dela-gothic-one-japanese-400-normal.woff2', 500)]:
    kanji = {c for c, _ in cnt.most_common(n)}
    sub(src, base, f'public/fonts/{key}-base.woff2')
    sub(src, kanji, f'public/fonts/{key}-kanji.woff2')
