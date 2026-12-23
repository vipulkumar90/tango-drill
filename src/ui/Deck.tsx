import { useMemo, useRef, useState } from 'react'
import type { ParseResult, Progress, Word } from '../lib/types'
import { parseDeck } from '../lib/parse'
import {
  allTags,
  arrow,
  booksUnder,
  buildDest,
  cleanTags,
  type DestError,
  type DestInput,
} from '../lib/tree'
import { exportCsv, saveDeck } from '../lib/storage'
import { SAMPLE_TSV } from '../data/sample'
import { useT, type Key } from './i18n'
import { CHATGPT_PROMPT } from './prompt'
import { DestPicker } from './DestPicker'
import { DeckTree } from './Library'
import './library.css'

const LS_LEVEL = 'td-dest-level'
const LS_BOOK = 'td-dest-book'
const lsGet = (k: string) => {
  try {
    return localStorage.getItem(k) ?? ''
  } catch {
    return ''
  }
}
const lsSet = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v)
  } catch {
    /* storage blocked: the choice just is not remembered */
  }
}

interface Props {
  deck: Word[]
  setDeck: (w: Word[]) => void
  onDone: () => void
  /** Optional: progress for the tree's mastery bars. */
  progress?: Progress
  /** Optional: commit for tree edits (rename, move, delete). Omit and the tree is view-only. */
  onChange?: (next: Word[]) => void
}

const REASONS: Record<string, Key | undefined> = {
  'fewer than 3 columns': 'reason.fewerCols',
  'empty kanji': 'reason.emptyKanji',
  'empty meaning': 'reason.emptyMeaning',
  'reading has no kana': 'reason.noKana',
  'reading has no hiragana': 'reason.noHiragana',
}

export function Deck({ deck, setDeck, onDone, progress, onChange }: Props) {
  const t = useT()
  const [text, setText] = useState('')
  const [res, setRes] = useState<ParseResult | null>(null)
  // derived, so a library that loads after mount still defaults to append; replace only on an empty library
  const [picked, setMode] = useState<'replace' | 'append' | null>(null)
  const mode = deck.length ? (picked ?? 'append') : (picked ?? 'replace')
  const [note, setNote] = useState('')
  const [bad, setBad] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const [dest, setDest] = useState<DestInput>(() => {
    const level = lsGet(LS_LEVEL)
    const book = lsGet(LS_BOOK)
    return {
      level,
      book: book && booksUnder(deck, level).includes(book) ? book : '',
      newBook: '',
      chapter: '',
    }
  })
  const [tags, setTags] = useState('')
  const [err, setErr] = useState<DestError | null>(null)
  const known = useMemo(() => ({ tags: allTags(deck) }), [deck])
  const target = buildDest(deck, dest)
  // CSV rows with their own level/book/chapter need no form destination
  const needsDest = !!res?.words.some((w) => !w.path)

  const check = (s = text) => {
    setRes(parseDeck(s))
    setNote('')
  }
  const sample = () => {
    setText(SAMPLE_TSV)
    check(SAMPLE_TSV)
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(CHATGPT_PROMPT)
      setBad(false)
      setNote(t('deck.copied'))
    } catch {
      setRes(null)
      setText(CHATGPT_PROMPT) // clipboard blocked: show it so it can be copied by hand
    }
  }
  const paste = async () => {
    try {
      const s = await navigator.clipboard.readText()
      if (!s.trim()) {
        setBad(true)
        setNote(t('deck.pasteEmpty'))
        return
      }
      setText(s)
      check(s)
      setBad(false)
    } catch {
      // the browser said no (or iPhone's own Paste bubble was dismissed): leave the cursor ready for a normal paste
      setBad(true)
      setNote(t('deck.pasteBlocked'))
      box.current?.focus()
    }
  }
  const upload = async (f?: File) => {
    if (!f) return
    const okType = /\.(csv|tsv|txt)$/i.test(f.name) || f.type.startsWith('text/')
    if (!okType || f.size > 1_000_000) {
      setBad(true)
      setNote(t(okType ? 'deck.fileTooBig' : 'deck.fileType'))
      return
    }
    try {
      const s = await f.text()
      setText(s)
      check(s)
      setBad(false)
    } catch {
      setBad(true)
      setNote(t('deck.fileError'))
    }
  }
  const save = () => {
    if (!res?.words.length) return
    if (needsDest && 'error' in target) return setErr(target.error)
    const map = new Map<string, Word>()
    for (const w of mode === 'append' ? deck : []) map.set(w.id, w)
    // a word's own CSV columns win, then the form below, then where it already lived
    const formPath = 'path' in target ? target.path : ''
    const formTags = cleanTags(tags)
    const now = new Date().toISOString()
    for (const w of res.words) {
      const old = map.get(w.id)
      const path = w.path ?? (formPath || old?.path)
      const tags = w.tags ?? (formTags.length ? formTags : old?.tags)
      map.set(w.id, {
        ...w,
        ...(path && { path }),
        ...(tags?.length && { tags }),
        mtime: now,
      })
    }
    const next = [...map.values()]
    if (!saveDeck(next)) {
      setBad(true)
      setNote(t('deck.saveFailed'))
      return
    }
    if (needsDest && 'path' in target) {
      const [lv, bk] = target.path.split('/')
      lsSet(LS_LEVEL, lv ?? '')
      lsSet(LS_BOOK, bk ?? '')
      setDest({ ...dest, book: bk ?? '', newBook: '', chapter: '' })
    }
    setDeck(next)
    setBad(false)
    setNote(t('deck.saved', { n: next.length }))
    setRes(null)
    setText('')
  }
  const download = () => {
    const url = URL.createObjectURL(
      new Blob(['\ufeff' + exportCsv(deck)], { type: 'text/csv;charset=utf-8' }),
    )
    const a = document.createElement('a')
    a.href = url
    a.download = 'tango-deck.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section className="panel deck" aria-labelledby="deck-title">
      <h2 id="deck-title">{t('deck.title')}</h2>
      <p className="lead">{t('deck.lead')}</p>

      <div className="row">
        <button className="btn" onClick={sample}>
          {t('deck.sample')}
        </button>
        <button className="btn" onClick={() => file.current?.click()}>
          {t('deck.upload')}
        </button>
        <input
          ref={file}
          type="file"
          accept=".csv,.tsv,.txt,text/*"
          hidden
          onChange={(e) => {
            void upload(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <button className="btn" onClick={() => void copy()}>
          {t('deck.copyPrompt')}
        </button>
      </div>
      <p className="muted small">{t('deck.promptHelp')}</p>

      <label className="field">
        <span>{t('deck.textLabel')}</span>
        <textarea
          ref={box}
          className="jp"
          rows={8}
          spellCheck={false}
          value={text}
          placeholder={t('deck.placeholder')}
          onChange={(e) => {
            setText(e.target.value)
            setRes(null) // the checked result belongs to the old text
          }}
        />
      </label>
      <div className="row">
        <button className="btn" onClick={() => void paste()}>
          {t('deck.paste')}
        </button>
        <button className="btn primary" onClick={() => check()} disabled={!text.trim()}>
          {t('deck.check')}
        </button>
        {deck.length > 0 && (
          <button className="btn" onClick={download}>
            {t('deck.export')}
          </button>
        )}
      </div>

      <div role="status" aria-live="polite">
        {note && <p className={bad ? 'verdict bad' : 'verdict ok'}>{note}</p>}
      </div>

      {res && (
        <div className="result">
          <p className="verdict">
            {t('deck.summary', { ok: res.words.length, bad: res.errors.length })}
          </p>
          {res.errors.length > 0 && (
            <>
              <h3>{t('deck.rejected')}</h3>
              <ul className="rejects">
                {res.errors.map((e, i) => (
                  <li key={i}>
                    <span className="ln">{t('deck.line', { n: e.line })}</span>
                    <code className="jp">{e.raw}</code>
                    <span className="why">
                      {REASONS[e.reason] ? t(REASONS[e.reason]!) : e.reason}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="muted small">{t('deck.fix')}</p>
            </>
          )}
          {res.words.length > 0 && (
            <>
              <ul className="preview">
                {res.words.slice(0, 5).map((w) => (
                  <li key={w.id} className="jp" lang="ja">
                    {w.kanji} <span>{w.reading}</span> <span lang="en">{w.meaning}</span>
                  </li>
                ))}
              </ul>
              <fieldset className="dest">
                <legend>{t('deck.fileInto')}</legend>
                <DestPicker
                  deck={deck}
                  value={dest}
                  error={err}
                  onChange={(v) => {
                    setDest(v)
                    setErr(null)
                  }}
                />
                <label className="field">
                  <span>{t('deck.tags')}</span>
                  <input
                    className="lib-input"
                    list="dl-tags"
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                  />
                  <datalist id="dl-tags">
                    {known.tags.map((v) => (
                      <option key={v} value={v} />
                    ))}
                  </datalist>
                </label>
                <p className="muted small">{t('deck.fileHint')}</p>
              </fieldset>
              <fieldset className="modes">
                <label>
                  <input
                    type="radio"
                    name="mode"
                    checked={mode === 'replace'}
                    onChange={() => setMode('replace')}
                  />
                  {t('deck.replace')}
                </label>
                <label>
                  <input
                    type="radio"
                    name="mode"
                    checked={mode === 'append'}
                    onChange={() => setMode('append')}
                  />
                  {t('deck.append')}
                </label>
              </fieldset>
              <button className="btn primary save-dest" onClick={save}>
                {needsDest && 'path' in target
                  ? t('dest.saveTo', { path: arrow(target.path) })
                  : t('deck.save')}
              </button>
            </>
          )}
        </div>
      )}

      <h3>{t('dest.where')}</h3>
      <p className="muted small">{t('dest.treeLead')}</p>
      <DeckTree
        deck={deck}
        progress={progress ?? {}}
        onChange={onChange ?? setDeck}
        readOnly={!onChange}
        levels
      />
      <p className="muted">
        {deck.length ? t('deck.current', { n: deck.length }) : t('deck.empty')}
      </p>
      {deck.length > 0 && (
        <button className="btn" onClick={onDone}>
          {t('nav.drill')}
        </button>
      )}
    </section>
  )
}
