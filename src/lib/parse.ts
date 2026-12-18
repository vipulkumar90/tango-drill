import type { ParseError, ParseResult, Word } from './types'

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
    out.push(f.trim())
    i++ // skip delimiter
  }
  return out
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
  // shortcut: one delimiter for the whole input; mixed-delimiter pastes are not supported.

  if (rows.length && HEADER_RE.test(rows[0]!.line)) rows.shift()

  const words: Word[] = []
  const errors: ParseError[] = []
  const seen = new Set<string>()
  for (const { n, raw, line } of rows) {
    const err = (reason: string) => errors.push({ line: n, raw, reason })
    const f = splitFields(line, delim)
    if (f.length < 3) {
      err('fewer than 3 columns')
      continue
    }
    const kanji = f[0] ?? ''
    const meaning = f[2] ?? ''
    if (!kanji) {
      err('empty kanji')
      continue
    }
    if (!meaning) {
      err('empty meaning')
      continue
    }
    if (!KANA_RE.test(f[1] ?? '')) {
      err('reading has no kana')
      continue
    }
    const reading = toHiragana(f[1] ?? '')
    if (!HIRA_RE.test(reading)) {
      err('reading has no hiragana')
      continue
    }
    const id = kanji + '|' + reading
    if (seen.has(id)) continue
    seen.add(id)
    words.push({
      id,
      kanji,
      reading,
      meaning,
      sentence: f
        .slice(3)
        .join(delim === '\t' ? ' ' : delim)
        .trim(),
    })
  }
  return { words, errors }
}

/** RFC 4180 field quoting. */
export function csvField(s: string): string {
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

export function toCsv(words: Word[]): string {
  const head = ['kanji', 'hiragana', 'english', 'sentence']
  const body = words.map((w) => [w.kanji, w.reading, w.meaning, w.sentence])
  return [head, ...body].map((r) => r.map(csvField).join(',')).join('\r\n')
}
