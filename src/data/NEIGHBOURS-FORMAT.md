# neighbours.bin format (version 1)

Built by `scripts/build-neighbours.mjs`. Word order = `src/data/dict.json` `w` array (index i = `w[i]`); dict.json is NOT modified.
Words outside scope (a kanji not in the 2,230 JLPT-tagged KANJIDIC2 kanji) have 0 neighbours.

```
header  : 4 bytes ASCII "TDN1", then u32 little-endian wordCount (== dict.w.length)
per word, in dict order (variable length, so build an offset table in one pass at load):
  u8   count            (0..8)
  count x 3 bytes:
    u16 big-endian  idx   index into dict.w of the neighbour (hi byte first)
    u8              bits  (low 6 bits used)
```

Entries are best first. Bits:

| bit | value | meaning                                                                                                                                       |
| --- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 0   | 1     | looks: similar surface (same-script; look-alike kanji / shared kanji / kana edit distance)                                                    |
| 1   | 2     | reads: similar reading                                                                                                                        |
| 2   | 4     | means: related meaning (JMdict xref/antonym, or same-POS gloss overlap)                                                                       |
| 3   | 8     | syn: gloss overlaps the word's own answer. NEVER offer as a wrong option on English-meaning questions; fine for reading/cloze/kanji questions |
| 4   | 16    | homophone: identical reading. Skip on reading questions; good on meaning questions                                                            |
| 5   | 32    | same surface, other reading                                                                                                                   |

At least one of bits 0-2 is always set. Companion: `neighbours.meta.json` (wordCount, bit layout, sources, build date).
Decode: `idx = (b[o]<<8)|b[o+1]; bits = b[o+2]`.
