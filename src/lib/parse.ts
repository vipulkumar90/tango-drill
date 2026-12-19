import type { ParseError, ParseResult, Word } from './types'
import { cleanTags, joinPath, SEP } from './tree'

const HEADER_RE = /kanji|hiragana|reading|english|meaning|漢字|ひらがな|読み|意味/i
const KANA_RE = /[\u3041-\u3096\u30a1-\u30f6]/
const HIRA_RE = /[\u3041-\u3096]/

/** Katakana -> hiragana (prolonged sound mark and everything else untouched). */
export function toHiragana(s: string): string {
  return s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
}

/** Split one line on `delim`; a field starting with `"` may contain the delimiter and "" escapes. */
function splitFields(line: string, delim: string): string[] {
  const out: string[] = []
  let i = 0
  while (i <= line.length) {
    let f = ''
    if (line[i] === '"') {
      i++
      while (i < line.length) {
        if (line[i] === '"') {
          if (line[i + 1] === '"') {
            f += '"'
            i += 2
            continue
          }
          i++
          break
        }
        f += line[i++]
      }
      while (i < line.length && line[i] !== delim) f += line[i++] // junk after closing quote
    } else {
      while (i < line.length && line[i] !== delim) f += line[i++]
    }
    out.push(f.trim().replace(/^'(?=[=+\-@\t\uFF1D\uFF0B\uFF0D\uFF20])/, '')) // undo the export's formula guard
    i++ // skip delimiter
  }
  return out
}

type Col = 'kanji' | 'reading' | 'meaning' | 'sentence' | 'level' | 'book' | 'chapter' | 'tags'
const COLS: [Col, RegExp][] = [
  ['kanji', /^(kanji|漢字|word|単語)$/i],
  ['reading', /^(hiragana|reading|ひらがな|読み|よみ)$/i],
  ['meaning', /^(english|meaning|意味)$/i],
  ['sentence', /^(sentence|example|例文)$/i],
  ['level', /^(level|レベル)$/i],
  ['book', /^(book|教材|本)$/i],
  ['chapter', /^(chapter|chap|章|課)$/i],
  ['tags', /^(tags?|タグ)$/i],
]
/** Column index per name from a header row, only when it names a level/book/chapter/tags column. */
function namedColumns(header: string[]): Partial<Record<Col, number>> | null {
  const idx: Partial<Record<Col, number>> = {}
  header.forEach((h, i) => {
    const c = COLS.find(([, rx]) => rx.test(h.trim()))
    if (c && idx[c[0]] === undefined) idx[c[0]] = i
  })
  const extra = idx.level ?? idx.book ?? idx.chapter ?? idx.tags
  return extra === undefined ? null : idx
}

export function parseDeck(text: string): ParseResult {
  const rawLines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)
  const rows: { n: number; raw: string; line: string }[] = []
  rawLines.forEach((raw, idx) => {
    let line = raw.trim()
    if (!line || line.startsWith('```')) return
    if (/^[\s|:+-]+$/.test(line) && line.includes('-')) return // markdown separator
    if (line.startsWith('|'))
      line = line
        .slice(1)
        .replace(/\|\s*$/, '')
        .trim()
    line = line.replace(/^\d+\s*[.)]\s+/, '') // "1. " / "2) " (needs a space so "1.5" is untouched)
    if (line.trim()) rows.push({ n: idx + 1, raw, line })
  })

  const joined = rows.map((r) => r.line).join('\n')
  const delim = joined.includes('\t') ? '\t' : joined.includes('|') ? '|' : ','

  let named: Partial<Record<Col, number>> | null = null
  if (rows.length && HEADER_RE.test(rows[0]!.line)) {
    named = namedColumns(splitFields(rows[0]!.line, delim))
    rows.shift()
  }

  const words: Word[] = []
  const errors: ParseError[] = []
  const seen = new Set<string>()
  for (const { n, raw, line } of rows) {
    const err = (reason: string) => errors.push({ line: n, raw, reason })
    let d = delim
    let f = splitFields(line, d)
    if (f.length < 3) {
      // a line using another delimiter than the first one: try the others before giving up
      for (const alt of ['\t', '|', ',']) {
        if (alt === delim || !line.includes(alt)) continue
        const g = splitFields(line, alt)
        if (g.length >= 3) {
          f = g
          d = alt
          break
        }
      }
    }
    if (f.length < 3) {
      err('fewer than 3 columns')
      continue
    }
    const at = (c: Col, legacy: number) => f[named ? (named[c] ?? -1) : legacy] ?? ''
    const kanji = at('kanji', 0)
    const meaning = at('meaning', 2)
    if (!kanji) {
      err('empty kanji')
      continue
    }
    if (!meaning) {
      err('empty meaning')
      continue
    }
    if (!KANA_RE.test(at('reading', 1))) {
      err('reading has no kana')
      continue
    }
    const reading = toHiragana(at('reading', 1))
    if (!HIRA_RE.test(reading)) {
      err('reading has no hiragana')
      continue
    }
    const id = kanji + '|' + reading
    if (seen.has(id)) continue
    seen.add(id)
    const path = named ? joinPath(at('level', -1), at('book', -1), at('chapter', -1)) : ''
    const tags = named ? cleanTags(at('tags', -1)) : []
    words.push({
      id,
      kanji,
      reading,
      meaning,
      sentence: named
        ? at('sentence', -1)
        : f
            .slice(3)
            .join(d === '\t' ? ' ' : d)
            .trim(),
      ...(path && { path }),
      ...(tags.length > 0 && { tags }),
    })
  }
  return { words, errors }
}

/** RFC 4180 field quoting. */
export function csvField(s: string): string {
  s = s.replace(/\s*[\r\n]+\s*/g, ' ') // parseDeck is line based: a field never spans lines
  if (/^[=+\-@\t\uFF1D\uFF0B\uFF0D\uFF20]/.test(s)) s = "'" + s // spreadsheet formula injection guard; parseDeck strips it
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

export function toCsv(words: Word[]): string {
  const head = ['kanji', 'hiragana', 'english', 'sentence', 'level', 'book', 'chapter', 'tags']
  const body = words.map((w) => {
    const [level = '', book = '', ...rest] = (w.path ?? '').split(SEP)
    return [
      w.kanji,
      w.reading,
      w.meaning,
      w.sentence,
      level,
      book,
      rest.join(SEP),
      (w.tags ?? []).join(';'),
    ]
  })
  return [head, ...body].map((r) => r.map(csvField).join(',')).join('\r\n')
}
