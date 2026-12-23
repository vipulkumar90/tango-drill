import { ACHIEVEMENTS, recordAch, type AchCtx, type AchId } from './achievements'
import { deriveCards, TIERS, type Card, type KanjiTable } from './cards'
import {
  chapterProgress,
  coverageByLevel,
  forecast7,
  isLeech,
  stageCounts,
  isMastered,
  readAlone,
  BOSS_MISSES,
} from './stats'
import { dayXp, levelOf } from './xp'
import { dayKey, goalNeed, streakInfo, type Now, type StreakInfo } from './streak'
import type { StatsBlob } from './stats-types'
import type { Progress, Word, WordState } from './types'

const tierAtLeast = (c: Card, t: Card['tier']) => TIERS.indexOf(c.tier) >= TIERS.indexOf(t)

/** Idempotent: records spent freezes, new chapter stamps and new achievements. Returns the same object when nothing changed. */
export function settle(
  library: Word[],
  progress: Progress,
  blob: StatsBlob,
  now: Now,
): {
  blob: StatsBlob
  cards: Card[]
  streak: StreakInfo
  ctx: AchCtx
  xp: ReturnType<typeof levelOf>
} {
  const today = dayKey(now)
  const streak = streakInfo(blob, today)
  let b = blob
  if (streak.spent.length)
    b = { ...b, freezeUsed: [...new Set([...b.freezeUsed, ...streak.spent])].sort() }
  const stamps = chapterProgress(library, progress).filter((c) => c.earned && !(c.path in b.stamps))
  if (stamps.length)
    b = { ...b, stamps: { ...b.stamps, ...Object.fromEntries(stamps.map((c) => [c.path, today])) } }
  const cards = deriveCards(library, progress)
  const days = Object.values(b.daily)
  const done = new Set(streak.done)
  const xp = levelOf(Object.entries(b.daily).reduce((a, [k, d]) => a + dayXp(d, done.has(k)), 0))
  const alone = readAlone(library, progress).n
  const ctx: AchCtx = {
    answers: days.reduce((a, d) => a + d.n, 0),
    correct: days.reduce((a, d) => a + d.c, 0),
    doneDays: streak.done.length,
    bestStreak: streak.best,
    comebacks: streak.comebacks,
    mastered: library.filter((w) => progress[w.id] && isMastered(progress[w.id]!)).length,
    stamps: Object.keys(b.stamps).length,
    cardsKnown: cards.filter((c) => tierAtLeast(c, 'known')).length,
    cardsSeen: cards.filter((c) => tierAtLeast(c, 'seen')).length,
    level: xp.level,
    alone,
    bosses: library.filter((w) => {
      const s = progress[w.id]
      return !!s && !s.furigana && s.miss >= BOSS_MISSES
    }).length,
  }
  b = recordAch(b, ctx, today)
  return { blob: b, cards, streak, ctx, xp }
}

export interface InsightKey {
  key: string
  vars: Record<string, string | number>
}
const MILESTONES = [7, 30, 100]
export function buildMe(
  library: Word[],
  progress: Progress,
  blob0: StatsBlob,
  now: Now,
  kanji: KanjiTable = {},
) {
  const { blob, cards: bare, streak, ctx, xp } = settle(library, progress, blob0, now)
  const today = dayKey(now)
  const st = blob.daily[today] ?? { n: 0, c: 0, s: 0 }
  const { goal, goalUnit } = blob.settings
  const need = goalNeed(goal, streak.comeback)
  const stage = stageCounts(library, progress, now)
  const forecast = forecast7(progress, now)
  const byId = new Map(library.map((w) => [w.id, w]))
  const leeches = Object.values(progress)
    .filter((s): s is WordState => s.seen > 0 && isLeech(s) && byId.has(s.id))
    .sort((a, b) => b.miss - a.miss || (a.id < b.id ? -1 : 1))
    .map((s) => ({ word: byId.get(s.id)!, state: s }))
  const cards = bare.map((c) => {
    const t = kanji[c.kanji]
    return t ? { ...c, meaning: t[0], on: t[1], kun: t[2], jlpt: t[3] } : c
  })
  const spent = goalUnit === 'reviews' ? st.n : Math.floor(st.s / 60)

  // insights: first 3 that apply; each has a number and an action, none blames the learner
  const ins: string[] = []
  const keys: InsightKey[] = [] // same order as `ins`: i18n key + vars so the UI can translate
  const add = (text: string, key: string, vars: InsightKey['vars']) => {
    ins.push(text)
    keys.push({ key, vars })
  }
  if (streak.comeback)
    add(
      `Welcome back. A goal of ${need} ${goalUnit === 'min' ? 'minutes' : 'reviews'} today restarts your streak.`,
      goalUnit === 'min' ? 'insight.comebackMin' : 'insight.comebackRev',
      { n: need },
    )
  if (leeches.length >= 3)
    add(
      `${leeches.length} words keep slipping. Five minutes on them now saves twenty later.`,
      'insight.leech',
      {
        n: leeches.length,
      },
    )
  if (forecast[1]! >= 20)
    add(
      `Tomorrow has ${forecast[1]} reviews due. Doing 10 now makes it lighter.`,
      'insight.tomorrow',
      {
        n: forecast[1]!,
      },
    )
  const next = MILESTONES.find((m) => m > streak.streak && m - streak.streak <= 2)
  if (next && streak.streak > 0)
    add(
      `${next - streak.streak} more ${next - streak.streak === 1 ? 'day' : 'days'} to a ${next}-day streak.`,
      'insight.streak',
      { n: next - streak.streak, m: next },
    )
  const close = chapterProgress(library, progress)
    .filter((c) => !c.earned && c.total - c.known <= 3 && c.known > 0)
    .sort((a, b) => a.total - a.known - (b.total - b.known) || (a.path < b.path ? -1 : 1))[0]
  if (close)
    add(
      `${close.total - close.known} more Known ${close.total - close.known === 1 ? 'word' : 'words'} earn the ${close.path} stamp.`,
      'insight.stamp',
      { n: close.total - close.known, path: close.path },
    )
  if (stage.due > 0)
    add(
      `${stage.due} words are due. Reviewing them is what moves words towards Mastered.`,
      'insight.due',
      {
        n: stage.due,
      },
    )

  return {
    blob, // persist this when it differs from the input (freezes, stamps, achievements)
    stageCounts: stage,
    forecast7: forecast,
    coverageByLevel: coverageByLevel(library, progress),
    leeches,
    insights: ins.slice(0, 3),
    insightKeys: keys.slice(0, 3),
    streak,
    ctx,
    xp,
    level: xp.level,
    today: {
      answers: st.n,
      correct: st.c,
      seconds: st.s,
      goal,
      goalUnit,
      need,
      spent,
      done: spent >= need,
    },
    cards,
    stamps: blob.stamps,
    ach: blob.ach,
    achievements: ACHIEVEMENTS.map((id: AchId) => ({ id, unlockedOn: blob.ach[id] ?? null })),
  }
}
export type MeData = ReturnType<typeof buildMe>
