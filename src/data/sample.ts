import type { Word } from '../lib/types'

// kanji, reading, meaning, sentence
const rows: [string, string, string, string][] = [
  ['雰囲気', 'ふんいき', 'atmosphere', 'この店は落ち着いた雰囲気で、ゆっくり話せる。'],
  ['経験', 'けいけん', 'experience', '海外で働いた経験がある。'],
  ['習慣', 'しゅうかん', 'habit', '毎朝走る習慣をつけた。'],
  ['関係', 'かんけい', 'relationship', '二人の関係は良好だ。'],
  ['結果', 'けっか', 'result', '試験の結果が今日発表される。'],
  ['理由', 'りゆう', 'reason', '遅れた理由を説明してください。'],
  ['都合', 'つごう', 'convenience, circumstances', '来週は都合が悪くて行けません。'],
  ['約束', 'やくそく', 'promise, appointment', '友達と七時に会う約束をした。'],
  ['準備', 'じゅんび', 'preparation', '旅行の準備はもう終わった。'],
  ['予定', 'よてい', 'plan, schedule', '週末の予定はまだ決まっていない。'],
  ['相談', 'そうだん', 'consultation, advice', '進路について先生に相談した。'],
  ['連絡', 'れんらく', 'contact', '着いたらすぐ連絡してください。'],
  ['周囲', 'しゅうい', 'surroundings', '周囲の意見も聞いてみよう。'],
  ['将来', 'しょうらい', 'future', '将来は通訳になりたい。'],
  ['現在', 'げんざい', 'the present, now', '現在の時刻は午後三時です。'],
  ['目的', 'もくてき', 'purpose', '日本に来た目的は勉強です。'],
  ['条件', 'じょうけん', 'condition', '給料より働く条件のほうが大切だ。'],
  ['資料', 'しりょう', 'materials, document', '会議の資料をコピーしておいた。'],
  ['印象', 'いんしょう', 'impression', '彼の第一印象はとても良かった。'],
  ['興味', 'きょうみ', 'interest', '日本の歴史に興味がある。'],
  ['事情', 'じじょう', 'circumstances', '事情があって、会社を休んだ。'],
  ['態度', 'たいど', 'attitude', 'その店員の態度が悪かった。'],
  ['増える', 'ふえる', 'to increase', '外国人観光客が増えている。'],
  ['続ける', 'つづける', 'to continue', '毎日日本語の勉強を続けている。'],
  ['比べる', 'くらべる', 'to compare', '去年と今年の売り上げを比べる。'],
  ['慣れる', 'なれる', 'to get used to', '新しい仕事にやっと慣れた。'],
  ['伝える', 'つたえる', 'to convey, to tell', '社長にこの話を伝えてください。'],
  ['確かめる', 'たしかめる', 'to make sure, to confirm', '出かける前に鍵を確かめた。'],
  ['疑う', 'うたがう', 'to doubt', '彼の話を疑うつもりはない。'],
  ['珍しい', 'めずらしい', 'rare, unusual', '冬に雪が降るのは珍しい。'],
]

export const SAMPLE_DECK: Word[] = rows.map(([kanji, reading, meaning, sentence]) => ({
  id: kanji + '|' + reading,
  kanji,
  reading,
  meaning,
  sentence,
}))

export const SAMPLE_TSV = rows.map((r) => r.join('\t')).join('\n')
