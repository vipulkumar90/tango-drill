# Independent check of kanji part breakdowns
Learners will see these breakdowns as facts. Be strict. Input `partsreview_in.json`: [kanji, "glyph name + glyph name ..."].
Judge every item yourself (no script decides) against the standard Japanese printed form (shinjitai). Reject if:
- a listed part is not really drawn in that kanji (e.g. 兑 in 説 is not topped by 八; 画 holds 田, not 由), or a visible main part is missing;
- the name is wrong or misleading for that part (a kanji's usual meaning or the standard radical name are both fine: 亻 person, 月 flesh in body words, 尸 corpse, 隹 small bird, 攵 strike, 又 right hand).
Usual dictionary-style groupings are fine (格 = 木 + 各). Do not reject for style.
Write `partsreview.json`: {"checked": n, "reject": [{"k":"..","why":"short"}]}. Touch no other file. Python is unavailable; use node.
