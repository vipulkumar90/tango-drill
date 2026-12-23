import { closeness, type AchCtx, type AchId } from './achievements'
import type { StatsBlob } from './stats-types'

type Ach = StatsBlob['ach']

export const RANKS = ['E', 'D', 'C', 'B', 'A', 'S'] as const
export type Rank = (typeof RANKS)[number]
export const rankAch = (r: Rank) => `rank_${r.toLowerCase()}` as AchId
export const rankOf = (ach: Ach): Rank => RANKS.findLast((r) => rankAch(r) in ach) ?? 'E'
export const nextRank = (r: Rank): Rank | null => RANKS[RANKS.indexOf(r) + 1] ?? null

/** Ink beasts: pictures to collect, one per achievement. They change nothing in the drill. */
export const BEASTS = [
  { id: 'sparrow', ach: 'first_goal', jp: '雀', yomi: 'すずめ' },
  { id: 'fox', ach: 'rank_d', jp: '狐', yomi: 'きつね' },
  { id: 'snake', ach: 'boss_1', jp: '蛇', yomi: 'へび' },
  { id: 'carp', ach: 'first_stamp', jp: '鯉', yomi: 'こい' },
  { id: 'crane', ach: 'streak_7', jp: '鶴', yomi: 'つる' },
  { id: 'wolf', ach: 'rank_c', jp: '狼', yomi: 'おおかみ' },
  { id: 'bear', ach: 'boss_10', jp: '熊', yomi: 'くま' },
  { id: 'hawk', ach: 'streak_30', jp: '鷹', yomi: 'たか' },
  { id: 'tiger', ach: 'rank_b', jp: '虎', yomi: 'とら' },
  { id: 'turtle', ach: 'mastered_100', jp: '亀', yomi: 'かめ' },
  { id: 'phoenix', ach: 'rank_a', jp: '鳳凰', yomi: 'ほうおう' },
  { id: 'dragon', ach: 'rank_s', jp: '竜', yomi: 'りゅう' },
] as const satisfies readonly { id: string; ach: AchId; jp: string; yomi: string }[]
export type Beast = (typeof BEASTS)[number]
export const beastFor = (ach: string) => BEASTS.find((b) => b.ach === ach)

/** Titles, weakest first. The first one is everybody's. */
export const TITLES = [
  { id: 'rank_e', jp: '名もなき者' },
  { id: 'rank_d', jp: '文字を追う者' },
  { id: 'comeback', jp: '不屈の者' },
  { id: 'boss_10', jp: '強敵を討つ者' },
  { id: 'rank_c', jp: '漢字の狩人' },
  { id: 'streak_30', jp: '歩みを止めぬ者' },
  { id: 'rank_b', jp: '言葉の剣士' },
  { id: 'mastered_100', jp: '百語の主' },
  { id: 'streak_100', jp: '百日の行者' },
  { id: 'boss_50', jp: '強敵の天敵' },
  { id: 'rank_a', jp: '書の守護者' },
  { id: 'rank_s', jp: '言霊の王' },
] as const
export type TitleId = (typeof TITLES)[number]['id']

/** What the learner chose to show. Saved on this device only; anything not earned falls back to the best earned. */
export interface Wear {
  title?: string
  beast?: string
}
export function worn(ach: Ach, w: Wear) {
  const titles = TITLES.filter((t) => t.id === 'rank_e' || t.id in ach)
  const beasts = BEASTS.filter((b) => b.ach in ach)
  return {
    titles,
    beasts,
    title:
      titles.find((t) => t.id === w.title) ??
      titles.findLast((t) => t.id === rankAch(rankOf(ach))) ??
      titles[0]!,
    beast: beasts.find((b) => b.id === w.beast) ?? beasts.at(-1) ?? null,
  }
}
/** The locked beast that is closest to joining. */
export const nextBeast = (ach: Ach, c: AchCtx): Beast | null =>
  BEASTS.filter((b) => !(b.ach in ach)).reduce<Beast | null>(
    (best, b) => (!best || closeness(b.ach, c) > closeness(best.ach, c) ? b : best),
    null,
  )
