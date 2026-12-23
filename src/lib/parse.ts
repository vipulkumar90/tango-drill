import type { ParseError, ParseResult, Word } from './types'
import { cleanTags, joinPath, SEP } from './tree'

const HEADER_RE = /kanji|hiragana|reading|english|meaning|漢字|ひらがな|読み|意味/i
const KANA_RE = /[\u3041-\u3096\u30a1-\u30f6]/
const HIRA_RE = /[\u3041-\u3096]/
/** A cell that can be a reading: kana without any kanji. */
const isReading = (s = '') => KANA_RE.test(s) && !/[\u4e00-\u9fff]/.test(s)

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
  ['reading', /^(hiragana|reading|ひらがな|かな|ふりがな|よみがな|読み|よみ|よみかた)$/i],
  ['meaning', /^(english|meaning|意味)$/i],
  ['sentence', /^(sentence|example|例文)$/i],
  ['level', /^(level|レベル)$/i],
  ['book', /^(book|教材|本)$/i],
  ['chapter', /^(chapter|chap|章|課)$/i],
  ['tags', /^(tags?|タグ)$/i],
]
const colOf = (cell = '') => COLS.find(([, rx]) => rx.test(cell.trim()))?.[0]
const DELIMS = ['\t', '|', ',']
/** The delimiter that gives the most rows with a reading in column 2, so a `|` inside a sentence does not turn a comma
 *  file into a pipe table. Files with another column order fall back to the first delimiter that occurs. */
function findDelim(lines: string[]): string {
  const score = (d: string) =>
    lines.filter((l) => {
      const f = splitFields(l, d)
      // a word that still holds another delimiter was not split at the right places
      return f.length >= 3 && isReading(f[1]) && !/[\t|,]/.test(f[0]!)
    }).length
  const [best, n] = DELIMS.map((d) => [d, score(d)] as const).reduce((a, b) =>
    b[1] > a[1] ? b : a,
  )
  return n ? best : (DELIMS.find((d) => lines.some((l) => l.includes(d))) ?? ',')
}
/** 読書 / どくしょ / reading is a word, not a header: with a reading in column 2, two different columns must be named
 *  (漢字 / かな / 意味). 意味 / いみ / meaning names the same column twice. */
function isHeader(line: string, cells: string[]): boolean {
  if (!isReading(cells[1])) return HEADER_RE.test(line)
  return new Set(cells.slice(0, 3).map(colOf).filter(Boolean)).size > 1
}

/** Column index per name from a header row, only when it names a level/book/chapter/tags column. */
function namedColumns(header: string[]): Partial<Record<Col, number>> | null {
  const idx: Partial<Record<Col, number>> = {}
  header.forEach((h, i) => {
    const c = colOf(h)
    if (c && idx[c] === undefined) idx[c] = i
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

  const delim = findDelim(rows.map((r) => r.line))
  /** A line using another delimiter than the rest: try the others before giving up. */
  const split = (line: string): { f: string[]; d: string } => {
    for (const d of [delim, ...DELIMS.filter((x) => x !== delim && line.includes(x))]) {
      const f = splitFields(line, d)
      if (f.length >= 3) return { f, d }
    }
    return { f: splitFields(line, delim), d: delim }
  }

  let named: Partial<Record<Col, number>> | null = null
  const head = rows[0] && split(rows[0].line).f
  if (head && isHeader(rows[0]!.line, head)) {
    named = namedColumns(head)
    rows.shift()
  }

  const words: Word[] = []
  const errors: ParseError[] = []
  const seen = new Set<string>()
  for (const { n, raw, line } of rows) {
    const err = (reason: string) => errors.push({ line: n, raw, reason })
    const { f, d } = split(line)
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
