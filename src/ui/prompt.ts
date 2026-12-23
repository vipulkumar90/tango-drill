export const CHATGPT_PROMPT = `I will send you a photo of a Japanese textbook vocabulary page. Make a vocabulary list from it and return a TSV table inside a single code block.

Which words to take:
- This is for a JLPT N3 deck. Take exactly two kinds of words, also from shaded or starred rows: every word printed in bold, and every word on a line that starts with a round bullet (●), bold or not. In ● 通る・合格する／落ちる all three count.
- Leave out all other words in the rows. They are only context and mostly N5 or N4, like 試験 in 試験の結果 or 勉強 in 徹夜で勉強する. Also leave out the page's titles, instructions and exercises.
- If the page has no bold words and no bullets, take its vocabulary entries, but skip words that are clearly N5 or N4.
- List a word once, even if it is printed several times.
- One row can hold several words, e.g. 私立／国立 or 確かめる・確認する, or a list that fits an empty box. Each word gets its own line.
- Match each word with its own English translation; the translations are often printed in a separate column in the same order, and not every word has one. If a word has no printed translation, write the meaning yourself.
- Skip a word you cannot read clearly rather than guessing.

Columns, separated by a TAB character:
1. The word with its kanji. Verbs and adjectives in dictionary form with okurigana (増える, not 増). For a noun + する, write only the noun (受験, not 受験する). If the word has no kanji, repeat the kana.
2. The reading in hiragana only, also for katakana words.
3. A short English meaning. Separate two meanings with a semicolon. Put the meaning the word has on this page first, and use that meaning in the sentence (落ちる on a page about exams is to fail an exam, not to fall).
4. One Japanese example sentence that you write yourself.

The example sentence:
- The phrases in the book are only fragments: do not copy them. Write a full sentence that a Japanese person would really say or write in daily life, school or work.
- Easy but natural: one clear situation, about 15 to 35 characters, and apart from the word itself only N4 to N3 vocabulary.
- Build it with an N3 grammar pattern and use many different ones over the list, for example ～ようにする、～ようになる、～ことにする、～ために、～せいで、～おかげで、～ばかり、～たびに、～ところだ、～はずだ、～わけではない、～かもしれない、～とおりに、～によって、～として、～について、～てしまう、～ておく、～ば～ほど、～らしい、～そうだ. Do not use the same pattern more than twice. If a pattern sounds forced with a word, choose another one: natural always wins.
- Mix polite (です・ます) and plain sentences.
- Write the word exactly as in column 1, once. So choose a pattern that takes the dictionary form of a verb or adjective (続けるようにする, 続けるために), not 続けて or 続けた. A noun + する may be conjugated: 受験した is fine.
- The app replaces the word with a blank, so the rest of the sentence must make clear which word fits. None of the word's kanji may appear anywhere else in the sentence, not even in a different word (for 医学部 avoid 医者 and 学ぶ), and neither may its reading. No other kanji may touch the word: write 毎日の努力, not 毎日努力, and never a longer word such as 受験生 for 受験.

Lines should look like this:
約束\tやくそく\tpromise; appointment\t約束を忘れたせいで、友達を怒らせてしまった。
続ける\tつづける\tto continue\t健康のために、運動を続けるようにしている。
珍しい\tめずらしい\trare; unusual\tこの町で雪が降るのは珍しいそうです。

Before you answer, check every line without writing about it: is the reading right, is the sentence natural, is the word in it exactly once, does any of its kanji appear a second time?
Inside a column use no commas (,), tabs or pipes; Japanese 、 is fine. No header row, no numbering, no blank lines. Output only the code block.`
