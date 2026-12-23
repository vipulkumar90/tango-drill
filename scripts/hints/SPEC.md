# Write one-line memory hints for kanji
Reader: an adult N3 learner of Japanese who confuses similar-looking kanji. A hint is shown after they miss a word. It must let them rebuild the meaning from the parts they can see.

Input `inN.json`: list of {k: kanji, parts: the names of ALL its visible parts, meanings: dictionary meanings, words: common words that use it}.
Output `outN.json`: JSON list, same order, one object per input item, exactly these keys:
{"k": "休", "m": "rest", "h": "A {person} leans against a {tree} to *rest*."}

## Accuracy rules (absolute)
1. The parts list is verified data. Use every part exactly once, wrapped in braces, with the exact words given. Never add, rename or drop a part and never say the kanji contains anything else. Endings go outside the braces: {tree}s.
2. `m` must be copied exactly from `meanings`. Choose the sense that fits the everyday `words`, not a rare or classical sense (的 is "target", not "bull's eye").
3. Mark that meaning once in the sentence with *asterisks*. The marked text must be `m` itself or a natural inflection of it (rest -> *resting*). It must be used in the same sense as in the words.
4. The hint is a memory trick. Never claim history or origin.
## Quality rules
5. One concrete, picturable, slightly surprising scene in which the parts CAUSE or explain the meaning. Not a list ("A {person} and a {tree} mean rest" is a failure).
6. Natural, grammatical English. One sentence, at most 95 characters without markers, plain ASCII. A part name that is an adjective or verb (old, stand) must be used as one, e.g. {stand}s.
7. No violence beyond what the parts require, nothing sexual, no stereotypes, no real people or brands. Every hint gets its own scene.
Good: "In {road} traffic, every {car} must *connect* in one long line."  "A {hand} grabs the {temple} bell rope to *hold* on."
## Method
Write the hints yourself, one kanji at a time, thinking about each. Do NOT generate them with a script or template. Then run `node check.mjs N` and fix until it prints OK. Then reread every hint once for sense, grammar and rule 5 and improve the weak ones, and run the checker again.
Touch only outN.json. No web access is needed. Do not edit check.mjs or the inputs.
## Lessons from the first batch
- Every part must do a job in the scene. "It serves as head support" or "the reason for the padding" is filler: find another scene.
- Prefer the sense a learner meets first in the listed words ("write down" beats "account" for 記). If a meaning reads oddly in English, choose another listed one.
- Read the sentence as a stranger would: if it needs explaining, rewrite it.
