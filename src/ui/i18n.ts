import { useLang } from './prefs'

export const en = {
  'nav.drill': 'Drill',
  'nav.words': 'Words',
  'nav.deck': 'Deck',
  'nav.label': 'Main',
  'theme.toDark': 'Dark theme',
  'theme.toLight': 'Light theme',
  'lang.switch': '日本語',
  'deck.title': 'Build your deck',
  'deck.lead':
    'Paste a table with four columns: kanji, hiragana, English meaning, example sentence. Tabs, commas or pipes all work.',
  'deck.current': 'Current deck: {n} words',
  'deck.textLabel': 'Deck text',
  'deck.placeholder': '雰囲気\tふんいき\tatmosphere\tこの店は落ち着いた雰囲気だ。',
  'deck.upload': 'Upload .csv, .tsv or .txt',
  'deck.sample': 'Load sample deck',
  'deck.copyPrompt': 'Copy ChatGPT prompt',
  'deck.copied': 'Prompt copied',
  'deck.promptHelp':
    'Photograph a textbook page, send it to ChatGPT with this prompt, then paste its table above.',
  'deck.check': 'Check rows',
  'deck.summary': '{ok} words ready, {bad} rows rejected',
  'deck.rejected': 'Rejected rows',
  'deck.line': 'Line {n}',
  'deck.fix': 'Fix the text above, then check the rows again.',
  'deck.replace': 'Replace current deck',
  'deck.append': 'Add to current deck',
  'deck.save': 'Save deck',
  'deck.saved': 'Saved. The deck now has {n} words.',
  'deck.saveFailed': 'Could not save. Browser storage is full or blocked.',
  'deck.export': 'Export CSV',
  'deck.empty': 'No words yet. Load the sample deck or paste your list.',
  'deck.fileError': 'Could not read that file.',
  'deck.fileTooBig': 'That file is larger than 1 MB. Split the list into smaller files.',
  'deck.fileType': 'Only .csv, .tsv or .txt text files can be loaded.',
  'drill.empty': 'Your deck is empty.',
  'drill.addWords': 'Add words',
  'drill.round': 'Round {n}',
  'drill.accuracy': 'Accuracy {p}%',
  'drill.accuracyNone': 'Accuracy -',
  'drill.mastery': 'Furigana off for {a} of {b} words',
  'drill.q.A': 'What does this word mean?',
  'drill.q.B': 'Which word matches this reading?',
  'drill.q.C': 'Which word means this?',
  'drill.q.D': 'How is this word read?',
  'drill.options': 'Answer options',
  'drill.correct': 'Correct',
  'drill.wrong': 'Not quite',
  'drill.next': 'Next word',
  'drill.furiOff': 'Streak reached. Furigana is now off for this word.',
  'drill.furiOn': 'Missed. Furigana is back on for this word.',
  'drill.furiOnLabel': 'Furigana on',
  'drill.furiOffLabel': 'Furigana off',
  'drill.streak': 'Streak {n} of {m}',
  'drill.toDrop': '{n} of {m} correct to drop furigana',
  'drill.toReturn': 'Furigana is off. One miss brings it back.',
  'drill.keys': 'Keys 1 to 4 answer, arrow keys move between options. Enter or Space moves on.',
  'drill.sentence': 'Example',
  'drill.error': 'Could not build a question: {msg}',
  'words.title': 'Progress',
  'words.total': 'Words',
  'words.unseen': 'Not seen',
  'words.learning': 'Furigana on',
  'words.furiOff': 'Furigana off',
  'words.mastered': 'Mastered (Box 5)',
  'words.due': 'Due now',
  'words.listTitle': 'Weakest first',
  'words.new': 'Not seen yet',
  'words.box': 'Box {n}',
  'words.score': '{c} of {s} correct',
  'words.reset': 'Reset progress',
  'words.resetAsk': 'Reset all progress? Your deck stays. This cannot be undone.',
  'words.resetYes': 'Reset',
  'words.cancel': 'Cancel',
  'words.empty': 'No words yet. Add a deck first.',
}

export type Key = keyof typeof en

export const ja: Record<Key, string> = {
  'nav.drill': 'ドリル',
  'nav.words': '単語',
  'nav.deck': 'デッキ',
  'nav.label': 'メインメニュー',
  'theme.toDark': 'ダークテーマ',
  'theme.toLight': 'ライトテーマ',
  'lang.switch': 'English',
  'deck.title': 'デッキを作る',
  'deck.lead':
    '漢字・ひらがな・英語の意味・例文の4列の表を貼り付けてください。タブ、カンマ、縦線のどれでも読み込めます。',
  'deck.current': '現在のデッキ: {n}語',
  'deck.textLabel': 'デッキのテキスト',
  'deck.placeholder': '雰囲気\tふんいき\tatmosphere\tこの店は落ち着いた雰囲気だ。',
  'deck.upload': '.csv / .tsv / .txt を読み込む',
  'deck.sample': 'サンプルデッキを読み込む',
  'deck.copyPrompt': 'ChatGPT用プロンプトをコピー',
  'deck.copied': 'コピーしました',
  'deck.promptHelp':
    '教科書のページを撮影し、このプロンプトと一緒にChatGPTへ送り、返ってきた表を上に貼り付けます。',
  'deck.check': '行をチェック',
  'deck.summary': '{ok}語を読み込み、{bad}行を除外',
  'deck.rejected': '除外された行',
  'deck.line': '{n}行目',
  'deck.fix': '上のテキストを直してから、もう一度チェックしてください。',
  'deck.replace': '今のデッキを置き換える',
  'deck.append': '今のデッキに追加する',
  'deck.save': 'デッキを保存',
  'deck.saved': '保存しました。デッキは{n}語になりました。',
  'deck.saveFailed':
    '保存できませんでした。ブラウザの保存領域がいっぱいか、利用が制限されています。',
  'deck.export': 'CSVを書き出す',
  'deck.empty': '単語がありません。サンプルを読み込むか、リストを貼り付けてください。',
  'deck.fileError': 'ファイルを読み込めませんでした。',
  'deck.fileTooBig': 'ファイルが1MBを超えています。リストを小さなファイルに分けてください。',
  'deck.fileType': '読み込めるのは .csv / .tsv / .txt のテキストファイルだけです。',
  'drill.empty': 'デッキが空です。',
  'drill.addWords': '単語を追加',
  'drill.round': '{n}周目',
  'drill.accuracy': '正答率 {p}%',
  'drill.accuracyNone': '正答率 -',
  'drill.mastery': 'ふりがななし: {a} / {b}語',
  'drill.q.A': 'この単語の意味は?',
  'drill.q.B': 'この読みに合う単語は?',
  'drill.q.C': 'この意味の単語は?',
  'drill.q.D': 'この単語の読みは?',
  'drill.options': '答えの選択肢',
  'drill.correct': '正解',
  'drill.wrong': '不正解',
  'drill.next': '次の単語',
  'drill.furiOff': '連続正解です。この単語のふりがなを外します。',
  'drill.furiOn': '間違えたので、この単語のふりがなを戻します。',
  'drill.furiOnLabel': 'ふりがなあり',
  'drill.furiOffLabel': 'ふりがななし',
  'drill.streak': '連続正解 {n} / {m}',
  'drill.toDrop': 'ふりがなを外すまであと{m}回中{n}回正解',
  'drill.toReturn': 'ふりがななし。1回間違えると戻ります。',
  'drill.keys': '1〜4キーで回答、矢印キーで選択肢を移動。EnterまたはSpaceで次へ進みます。',
  'drill.sentence': '例文',
  'drill.error': '問題を作れませんでした: {msg}',
  'words.title': '進み具合',
  'words.total': '単語数',
  'words.unseen': '未出題',
  'words.learning': 'ふりがなあり',
  'words.furiOff': 'ふりがななし',
  'words.mastered': '定着(ボックス5)',
  'words.due': '復習する単語',
  'words.listTitle': '苦手な順',
  'words.new': 'まだ出ていません',
  'words.box': 'ボックス{n}',
  'words.score': '{s}回中{c}回正解',
  'words.reset': '進み具合をリセット',
  'words.resetAsk': '進み具合をすべてリセットしますか? デッキは残ります。元に戻せません。',
  'words.resetYes': 'リセットする',
  'words.cancel': 'キャンセル',
  'words.empty': '単語がありません。先にデッキを追加してください。',
}

export const CHATGPT_PROMPT = `I will send you a photo of a Japanese textbook vocabulary page. Read every vocabulary entry on it and return a TSV table inside a single code block.

Rules:
- One word per line, four columns separated by a TAB character: kanji, hiragana reading, English meaning, example sentence.
- Column 1: the word written with kanji, in dictionary form for verbs and adjectives (if the word has no kanji, repeat the kana). Keep okurigana, e.g. 増える not 増.
- Column 2: the reading in hiragana only (no romaji).
- Column 3: a short English meaning.
- Column 4: one natural Japanese example sentence containing the word in the same form as column 1. Use the sentence printed in the book if there is one, otherwise write a simple one.
- Inside a column use semicolons, never commas, tabs or pipes.
- Skip entries you cannot read clearly rather than guessing.
- No header row, no numbering, no blank lines. Output only the code block.`

export type TFn = (key: Key, vars?: Record<string, string | number>) => string

export function translate(
  lang: 'en' | 'ja',
  key: Key,
  vars?: Record<string, string | number>,
): string {
  const s = (lang === 'ja' ? ja : en)[key]
  return vars ? s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? '')) : s
}

export function useT(): TFn {
  const [lang] = useLang()
  return (key, vars) => translate(lang, key, vars)
}
