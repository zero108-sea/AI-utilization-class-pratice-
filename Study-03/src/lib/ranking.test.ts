import { describe, expect, it } from 'vitest'
import { leaderboard, periodStart, rankingsForMode, rankOf, sortRankings } from './ranking'
import { makeEntry as entry } from './testUtils'

describe('sortRankings', () => {
  it('점수 내림차순으로 정렬한다', () => {
    const sorted = sortRankings([entry('a', 5, 60), entry('b', 9, 60), entry('c', 7, 60)])
    expect(sorted.map((e) => e.id)).toEqual(['b', 'c', 'a'])
  })

  it('동점이면 소요 시간이 짧은 순이다', () => {
    const sorted = sortRankings([entry('slow', 8, 120), entry('fast', 8, 45), entry('mid', 8, 90)])
    expect(sorted.map((e) => e.id)).toEqual(['fast', 'mid', 'slow'])
  })

  it('점수가 시간보다 우선한다', () => {
    const sorted = sortRankings([entry('quick-low', 6, 10), entry('slow-high', 7, 300)])
    expect(sorted.map((e) => e.id)).toEqual(['slow-high', 'quick-low'])
  })

  it('원본 배열을 바꾸지 않는다', () => {
    const entries = [entry('a', 1, 10), entry('b', 2, 10)]
    sortRankings(entries)
    expect(entries.map((e) => e.id)).toEqual(['a', 'b'])
  })

  it('빈 배열은 빈 배열을 돌려준다', () => {
    expect(sortRankings([])).toEqual([])
  })
})

describe('rankingsForMode', () => {
  it('해당 모드 기록만 순위대로 돌려준다', () => {
    const entries = [
      entry('h1', 5, 60, 'history'),
      entry('c1', 9, 60, 'cs'),
      entry('h2', 8, 60, 'history'),
      entry('a1', 30, 300, 'all'),
    ]
    expect(rankingsForMode(entries, 'history').map((e) => e.id)).toEqual(['h2', 'h1'])
    expect(rankingsForMode(entries, 'all').map((e) => e.id)).toEqual(['a1'])
    expect(rankingsForMode(entries, 'english')).toEqual([])
  })
})

describe('rankOf', () => {
  const entries = [
    entry('h1', 5, 60, 'history'),
    entry('c1', 10, 30, 'cs'),
    entry('h2', 8, 90, 'history'),
    entry('h3', 8, 40, 'history'),
  ]

  it('같은 모드 안에서의 순위를 1부터 센다', () => {
    expect(rankOf(entries, 'h3')).toBe(1)
    expect(rankOf(entries, 'h2')).toBe(2)
    expect(rankOf(entries, 'h1')).toBe(3)
    expect(rankOf(entries, 'c1')).toBe(1)
  })

  it('점수와 시간이 모두 같으면 먼저 남긴 기록이 앞선다', () => {
    const tied = [entry('first', 7, 50), entry('second', 7, 50)]
    expect(rankOf(tied, 'first')).toBe(1)
    expect(rankOf(tied, 'second')).toBe(2)
  })

  it('없는 id면 null', () => {
    expect(rankOf(entries, 'nope')).toBeNull()
  })
})

describe('periodStart', () => {
  // 2026-10-15는 목요일
  const thursday = new Date(2026, 9, 15, 13, 44)

  it('오늘은 그날 0시, 이번 주는 월요일 0시부터', () => {
    expect(periodStart('day', thursday)).toBe(new Date(2026, 9, 15).getTime())
    expect(periodStart('week', thursday)).toBe(new Date(2026, 9, 12).getTime())
    expect(periodStart('all', thursday)).toBeNull()
  })

  it('일요일은 그 주의 마지막 날, 월요일은 첫날이다', () => {
    expect(periodStart('week', new Date(2026, 9, 18, 23, 59))).toBe(new Date(2026, 9, 12).getTime())
    expect(periodStart('week', new Date(2026, 9, 19, 0, 1))).toBe(new Date(2026, 9, 19).getTime())
  })

  it('달이 바뀌는 주도 계산한다', () => {
    // 2026-11-01(일) → 그 주 월요일은 10월 26일
    expect(periodStart('week', new Date(2026, 10, 1, 9))).toBe(new Date(2026, 9, 26).getTime())
  })
})

describe('leaderboard', () => {
  const now = new Date(2026, 9, 15, 13, 0)
  const at = (d: Date) => d.toISOString()
  const entries = [
    { ...entry('today', 50, 60), playedAt: at(new Date(2026, 9, 15, 9)) },
    { ...entry('monday', 90, 60), playedAt: at(new Date(2026, 9, 12, 0, 0)) },
    { ...entry('lastSunday', 200, 60), playedAt: at(new Date(2026, 9, 11, 23, 59)) },
    { ...entry('csToday', 300, 60, 'cs'), playedAt: at(new Date(2026, 9, 15, 10)) },
  ]

  it('기간과 모드로 거른 뒤 점수 순으로 정렬한다', () => {
    expect(leaderboard(entries, 'history', 'all', now).map((e) => e.id)).toEqual(['lastSunday', 'monday', 'today'])
    expect(leaderboard(entries, 'history', 'week', now).map((e) => e.id)).toEqual(['monday', 'today'])
    expect(leaderboard(entries, 'history', 'day', now).map((e) => e.id)).toEqual(['today'])
    expect(leaderboard(entries, 'cs', 'day', now).map((e) => e.id)).toEqual(['csToday'])
  })
})
