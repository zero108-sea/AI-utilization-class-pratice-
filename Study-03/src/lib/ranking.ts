import type { Mode, RankingEntry } from './types'

/** 점수 내림차순, 동점이면 소요 시간(durationSec) 오름차순. 원본은 바꾸지 않는다. */
export function sortRankings(entries: readonly RankingEntry[]): RankingEntry[] {
  return [...entries].sort((a, b) => b.score - a.score || a.durationSec - b.durationSec)
}

/** 한 모드의 기록만 골라 순위대로 정렬한다. */
export function rankingsForMode(entries: readonly RankingEntry[], mode: Mode): RankingEntry[] {
  return sortRankings(entries.filter((entry) => entry.mode === mode))
}

/**
 * 같은 모드 기록 중 몇 위인지(1부터) 돌려준다. 기록이 없으면 null.
 * 점수와 시간이 같으면 먼저 남긴 기록이 앞선다.
 */
export function rankOf(entries: readonly RankingEntry[], id: string): number | null {
  const entry = entries.find((e) => e.id === id)
  if (!entry) return null
  return rankingsForMode(entries, entry.mode).findIndex((e) => e.id === id) + 1
}

/** 리더보드 기간: 전체 기간, 이번 주(월요일 0시부터), 오늘(0시부터). 사용자 시간대 기준. */
export type Period = 'all' | 'week' | 'day'

export const PERIODS: readonly Period[] = ['all', 'week', 'day']

export const PERIOD_LABELS: Record<Period, string> = {
  all: '전체',
  week: '이번 주',
  day: '오늘',
}

/** 기간이 시작되는 시각(밀리초). 전체 기간이면 null. */
export function periodStart(period: Period, now: Date): number | null {
  if (period === 'all') return null
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (period === 'week') {
    const daysSinceMonday = (start.getDay() + 6) % 7
    start.setDate(start.getDate() - daysSinceMonday)
  }
  return start.getTime()
}

/** 한 모드·기간의 기록을 순위대로 정렬한다. */
export function leaderboard(
  entries: readonly RankingEntry[],
  mode: Mode,
  period: Period,
  now: Date,
): RankingEntry[] {
  const start = periodStart(period, now)
  const inPeriod =
    start === null ? entries : entries.filter((e) => Date.parse(e.playedAt) >= start)
  return rankingsForMode(inPeriod, mode)
}
