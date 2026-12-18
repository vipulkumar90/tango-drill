# Table E (licence-clean). `python -I build_e.py`
Inputs: KanjiVG (stroke rasterisation 32x32, blur, correlation; element sets), KRADFILE (EDRDG, ftp.edrdg.org/pub/Nihongo/kradzip.zip), KANJIDIC2 (strokes, radical, on), kanjium kanjidict.txt phonetic column. E+ adds kanjium lookalikes.txt. No niai/ids input.
Score = .45 raster + .30 KRADFILE idf-Jaccard + .10 KanjiVG-element Jaccard + .08 stroke closeness + .06 phonetic series + .02 shared on + .04 same radical. Weights hand-set, lightly checked on the hand-list proxy (not fitted).
Independent set: 39 in-scope pairs I chose (45 proposed, 6 out of scope), none in the hand list.
E-rs ablation shows raster adds only ~1pt; KRADFILE does the work.
