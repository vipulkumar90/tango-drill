import type { Progress, Word } from './types'

/** Words without a path live here. */
export const INBOX = 'Inbox'
export const SEP = '/'

/** One path segment: no separator, trimmed, bounded. */
export const cleanSeg = (s: string) =>
  s.replace(/[/\\]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^#+/, '').slice(0, 60)
/** Any 'a / b/c' style string to a clean path. */
export const normPath = (s: string) => s.split(SEP).map(cleanSeg).filter(Boolean).join(SEP)
export const joinPath = (...segs: string[]) => segs.map(normPath).filter(Boolean).join(SEP)
export const cleanTags = (s: string | string[]) =>
  [
    ...new Set(
      (Array.isArray(s) ? s : s.split(/[,、;]/))
        .map((t) => t.replace(/^#/, '').trim().slice(0, 30))
        .filter(Boolean),
    ),
  ].slice(0, 20)

export const pathOf = (w: Word) => w.path || INBOX
export const within = (path: string, node: string) => path === node || path.startsWith(node + SEP)
/** Scope entries are node paths, or '#tag' for every word carrying that tag. Empty = everything. */
export const inScope = (w: Word, scope: string[]) =>
  !scope.length ||
  scope.some((n) => (n.startsWith('#') ? !!w.tags?.includes(n.slice(1)) : within(pathOf(w), n)))

export interface Node {
  name: string
  path: string
  own: number // words directly here
  total: number // words here and below
  children: Node[]
}

/** Fixed JLPT levels, hard-coded on purpose (no adding or renaming levels). */
export const LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1']
const levelRank = (p: string) => (LEVELS.includes(p) ? LEVELS.indexOf(p) : LEVELS.length)

/** Tree from word paths (no separate folder storage). Inbox is listed last.
 *  `levels` also lists N5..N1 when empty and sorts them in that order, before other top nodes. */
export function buildTree(deck: Word[], levels = false): Node[] {
  const root: Node = { name: '', path: '', own: 0, total: 0, children: [] }
  if (levels)
    root.children = LEVELS.map((l) => ({ name: l, path: l, own: 0, total: 0, children: [] }))
  for (const w of deck) {
    let n = root
    let acc = ''
    for (const seg of pathOf(w).split(SEP)) {
      acc = acc ? acc + SEP + seg : seg
      let c = n.children.find((x) => x.name === seg)
      if (!c) n.children.push((c = { name: seg, path: acc, own: 0, total: 0, children: [] }))
      c.total++
      n = c
    }
    n.own++
  }
  const sort = (ns: Node[]) => {
    ns.sort((a, b) =>
      a.path === INBOX
        ? 1
        : b.path === INBOX
          ? -1
          : a.name.localeCompare(b.name, undefined, { numeric: true }),
    )
    ns.forEach((n) => sort(n.children))
  }
  sort(root.children)
  if (levels)
    root.children.sort((a, b) =>
      a.path === INBOX ? 1 : b.path === INBOX ? -1 : levelRank(a.path) - levelRank(b.path),
    )
  return root.children
}

/** Move node `from` (and everything under it) to `to`. Merging into an existing node is fine. */
/** Level > Book > Chapter. */
export const MAX_DEPTH = 3
export const pathDepth = (p: string) => (p ? p.split(SEP).length : 0)
/** True when moving `from` to `to` would leave any word deeper than MAX_DEPTH. */
export function moveTooDeep(deck: Word[], from: string, to: string): boolean {
  if (to === INBOX) return false
  return deck.some(
    (w) =>
      within(pathOf(w), from) &&
      pathDepth(to) + pathDepth(pathOf(w).slice(from.length).replace(/^\//, '')) > MAX_DEPTH,
  )
}
/** Ticked entries that are not already covered by a ticked parent (no double counting). */
export const topScope = (scope: string[]) =>
  scope.filter(
    (s) => s.startsWith('#') || !scope.some((o) => o !== s && !o.startsWith('#') && within(s, o)),
  )

export function movePath(deck: Word[], from: string, to: string, now: string): Word[] {
  const dest = to === INBOX ? undefined : to
  return deck.map((w) =>
    within(pathOf(w), from)
      ? {
          ...w,
          path: dest
            ? joinPath(dest, ...pathOf(w).slice(from.length).split(SEP)) || dest
            : undefined,
          mtime: now,
        }
      : w,
  )
}
export const deleteNode = (deck: Word[], node: string) =>
  deck.filter((w) => !within(pathOf(w), node))
export function setTags(deck: Word[], node: string, tags: string[], now: string): Word[] {
  return deck.map((w) => (within(pathOf(w), node) ? { ...w, tags, mtime: now } : w))
}

export function allTags(deck: Word[]): string[] {
  const c = new Map<string, number>()
  for (const w of deck) for (const t of w.tags ?? []) c.set(t, (c.get(t) ?? 0) + 1)
  return [...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t)
}

/** Share of words in `node` that no longer need furigana (the drill's mastery signal). */
export function mastery(deck: Word[], progress: Progress, node: string): number {
  const ws = deck.filter((w) => within(pathOf(w), node))
  if (!ws.length) return 0
  return ws.filter((w) => progress[w.id] && !progress[w.id]!.furigana).length / ws.length
}

const segs = (deck: Word[], at: number, under: string) =>
  [
    ...new Set(
      deck
        .map((w) => (w.path ?? '').split(SEP))
        .filter((p) => p.length > at && p.slice(0, at).join(SEP) === under)
        .map((p) => p[at]!),
    ),
  ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
/** Existing books under a level. */
export const booksUnder = (deck: Word[], level: string) => segs(deck, 1, level)
/** Existing chapters under level/book. */
export const chaptersUnder = (deck: Word[], level: string, book: string) =>
  segs(deck, 2, joinPath(level, book))

/** Sentinel select value for 'Add new book...'. */
export const NEW_BOOK = '__new__'
export const NAME_MAX = 40
export interface DestInput {
  level: string
  book: string // an existing book, or NEW_BOOK
  newBook: string
  chapter: string
}
export type DestError =
  'level' | 'book' | 'bookSlash' | 'bookLong' | 'chapter' | 'chapterSlash' | 'chapterLong'

/** Trim, collapse spaces; null + reason when empty, containing a slash, or too long. */
export function checkName(
  raw: string,
  kind: 'book' | 'chapter',
): { name: string } | { error: DestError } {
  const name = raw.replace(/\s+/g, ' ').trim()
  if (!name) return { error: kind }
  if (/[/\\]/.test(name)) return { error: `${kind}Slash` }
  if (name.length > NAME_MAX) return { error: `${kind}Long` }
  return { name: name.replace(/^#+/, '').trim() || name }
}

/** Level > Book > Chapter path from the form. `depth` 2 stops at the book (moving a book).
 *  A new book that matches an existing one (ignoring case) maps to the existing book. */
export function buildDest(
  deck: Word[],
  d: DestInput,
  depth: 2 | 3 = 3,
): { path: string } | { error: DestError } {
  const level = normPath(d.level)
  if (!level) return { error: 'level' }
  let book: string
  if (d.book === NEW_BOOK) {
    const r = checkName(d.newBook, 'book')
    if ('error' in r) return r
    book = booksUnder(deck, level).find((b) => b.toLowerCase() === r.name.toLowerCase()) ?? r.name
  } else {
    book = normPath(d.book)
    if (!book) return { error: 'book' }
  }
  if (depth === 2) return { path: joinPath(level, book) }
  const c = checkName(d.chapter, 'chapter')
  if ('error' in c) return c
  return { path: joinPath(level, book, c.name) }
}

export const arrow = (path: string) => path.split(SEP).join(' \u203A ')
