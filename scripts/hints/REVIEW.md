# Independent review of kanji memory hints
You did not write these. Be a strict examiner: a rejected hint is simply left out of the app, so when in doubt, reject.
Input `all.json`: list of {n, k: kanji, p: [[glyph, name], ...] its parts, m: chosen meaning, words: common words, h: hint}. In h, {..} marks a part name and *..* marks the meaning.
Judge EVERY item yourself by reading it; no script may decide. Reject if any of these is true:
- MEANING: m is not a correct, usual meaning of this kanji in the listed words, or h uses it in a different sense (e.g. "account" as a bank account).
- PARTS: a listed part is not plainly visible in the standard Japanese form of the kanji, or its name is wrong or misleading for that glyph.
- LANGUAGE: ungrammatical, unnatural, or a part word is used in a way that makes no sense.
- LOGIC: a part is mere decoration, or the meaning does not follow from the scene, so it would not help recall.
- TONE: gore, sex, stereotype, or insulting content.
Write `review.json`: {"checked": <count>, "reject": [{"k": "...", "why": "MEANING|PARTS|LANGUAGE|LOGIC|TONE: short reason"}]}. Touch no other file. Python is unavailable; use node if you need to read files.
