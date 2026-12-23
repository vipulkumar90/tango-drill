# How src/data/hints.json was made (2026-12-23)
Kept as a record; the scripts expect a working folder with `raw/` (KanjiVG r20260714 xml, kradfile and kanjidic2-en 3.6.2 JSON from jmdict-simplified) and the batch files.
1. `parts.py`, `resolve.py`, `table.py`, `plan.py`: parts from KanjiVG with hand-reviewed names. A kanji is dropped unless named parts cover every stroke and each part has its full stroke count.
2. Sentences written by ChatGPT (Codex) from the verified parts (`SPEC.md`), checked by `check.mjs`.
3. A separate ChatGPT run rejected weak or wrong hints (`REVIEW.md`) and wrong parts (`PARTS.md`); `cross.py` compares with KRADFILE; `final.py` holds the manual drops; `build.py` writes the file.
