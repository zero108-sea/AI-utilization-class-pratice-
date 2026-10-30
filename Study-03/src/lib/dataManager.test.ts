import { describe, expect, it } from 'vitest'
import {
  addGameToStats,
  buildStats,
  emptyStats,
  LEGACY_RANKINGS_KEY,
  LocalDataManager,
  STORAGE_KEY,
  trimGames,
} from './dataManager'
import { failingStorage, makeEntry, makeGame, memoryStorage } from './testUtils'

describe('통계 계산', () => {
  it('빈 통계는 모든 값이 0이고 네 카테고리가 있다', () => {
    const stats = emptyStats()
    expect(stats.gamesPlayed).toBe(0)
    expect(Object.keys(stats.categories)).toEqual(['history', 'cs', 'english', 'general'])
    expect(stats.lastPlayedAt).toBeNull()
  })

  it('한 판을 더하면 누적 값, 최고 기록, 카테고리별 성적이 갱신된다', () => {
    const game = makeGame('g1', 120, {
      mode: 'all',
      correct: 30,
      total: 40,
      durationSec: 300,
      maxStreak: 7,
      categories: {
        history: { correct: 8, total: 10 },
        cs: { correct: 6, total: 10 },
        english: { correct: 9, total: 10 },
        general: { correct: 7, total: 10 },
      },
    })
    const stats = addGameToStats(emptyStats(), game)
    expect(stats).toMatchObject({
      gamesPlayed: 1,
      questionsAnswered: 40,
      correctAnswers: 30,
      totalScore: 120,
      totalPlaySec: 300,
      bestStreak: 7,
      bestScoreByMode: { all: 120 },
      lastPlayedAt: game.playedAt,
    })
    expect(stats.categories.cs).toEqual({ questions: 10, correct: 6 })
  })

  it('모드별 최고 점수는 더 높은 점수만 남기고, 원본 통계는 바꾸지 않는다', () => {
    const first = addGameToStats(emptyStats(), makeGame('a', 90))
    const second = addGameToStats(first, makeGame('b', 70))
    const third = addGameToStats(second, makeGame('c', 110, { mode: 'cs' }))
    expect(third.bestScoreByMode).toEqual({ history: 90, cs: 110 })
    expect(first.gamesPlayed).toBe(1)
  })

  it('buildStats는 기록을 차례로 더한 결과와 같다', () => {
    const games = [makeGame('a', 50), makeGame('b', 80, { mode: 'speed', total: 20 })]
    expect(buildStats(games)).toEqual(addGameToStats(addGameToStats(emptyStats(), games[0]), games[1]))
  })
})

describe('trimGames', () => {
  it('최근 기록만 남기되 모드별 역대 상위 10개는 오래됐어도 남긴다', () => {
    // 오래된 고득점 15판 뒤에 저득점 100판
    const old = Array.from({ length: 15 }, (_, i) => makeGame(`old${i}`, 200 + i))
    const recent = Array.from({ length: 100 }, (_, i) => makeGame(`new${i}`, i % 50))
    const kept = trimGames([...old, ...recent], 100)

    const keptOld = kept.filter((g) => g.id.startsWith('old')).map((g) => g.id)
    expect(keptOld).toEqual(['old5', 'old6', 'old7', 'old8', 'old9', 'old10', 'old11', 'old12', 'old13', 'old14'])
    expect(kept.filter((g) => g.id.startsWith('new'))).toHaveLength(100)
    expect(kept[0].id).toBe('old5') // 저장된 순서 유지
  })

  it('최근 기록이 상위 10개를 차지하면 정확히 100판만 남는다', () => {
    const games = Array.from({ length: 130 }, (_, i) => makeGame(`g${i}`, i))
    const kept = trimGames(games, 100)
    expect(kept).toHaveLength(100)
    expect(kept[0].id).toBe('g30')
  })

  it('100판 이하면 그대로 둔다', () => {
    const games = [makeGame('a', 1), makeGame('b', 2)]
    expect(trimGames(games, 100)).toEqual(games)
  })
})

describe('LocalDataManager', () => {
  it('게임을 저장하면 기록과 통계가 저장소에 남고, 새로 만들어도 그대로 읽힌다', () => {
    const storage = memoryStorage()
    const manager = new LocalDataManager(storage)
    const result = manager.saveGame(makeGame('g1', 85))

    expect(result.saved).toBe(true)
    expect(result.games.map((g) => g.id)).toEqual(['g1'])
    expect(result.stats.gamesPlayed).toBe(1)
    expect(JSON.parse(storage.data[STORAGE_KEY]).version).toBe(3)

    const reopened = new LocalDataManager(memoryStorage({ ...storage.data }))
    expect(reopened.getGames().map((g) => g.id)).toEqual(['g1'])
    expect(reopened.getStats()).toEqual(result.stats)
  })

  it('기록은 최대 개수(+모드별 상위 10개)만 남기지만 통계는 모든 판을 누적한다', () => {
    const manager = new LocalDataManager(memoryStorage(), { maxGames: 3 })
    for (let i = 0; i < 15; i++) manager.saveGame(makeGame(`g${i}`, 100 - i))
    // 최근 3판(g12~g14)은 점수가 낮고, 상위 10개(g0~g9)는 오래된 판이다.
    expect(manager.getGames().map((g) => g.id)).toEqual([
      'g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9', 'g12', 'g13', 'g14',
    ])
    expect(manager.getStats().gamesPlayed).toBe(15)
    expect(manager.getStats().questionsAnswered).toBe(150)
  })

  it('getRecentGames는 최근 판부터 돌려준다', () => {
    const manager = new LocalDataManager(memoryStorage())
    for (const id of ['a', 'b', 'c']) manager.saveGame(makeGame(id, 10))
    expect(manager.getRecentGames(2).map((g) => g.id)).toEqual(['c', 'b'])
  })

  it('저장소에 쓰지 못하면 saved: false이고, 이번 세션에서는 기록이 계속 쌓인다', () => {
    const manager = new LocalDataManager(failingStorage())
    expect(manager.saveGame(makeGame('a', 10)).saved).toBe(false)
    const second = manager.saveGame(makeGame('b', 20))
    expect(second.saved).toBe(false)
    expect(second.games.map((g) => g.id)).toEqual(['a', 'b'])
    expect(second.stats.gamesPlayed).toBe(2)
  })

  it('저장소가 없어도(null) 동작한다', () => {
    const manager = new LocalDataManager(null)
    expect(manager.getGames()).toEqual([])
    expect(manager.saveGame(makeGame('a', 10))).toMatchObject({ saved: false, stats: { gamesPlayed: 1 } })
  })

  it('저장 직전에 저장소를 다시 읽어 다른 탭의 기록을 덮어쓰지 않는다', () => {
    const storage = memoryStorage()
    const tabA = new LocalDataManager(storage)
    const tabB = new LocalDataManager(storage)
    tabA.saveGame(makeGame('fromA', 10))
    tabB.saveGame(makeGame('fromB', 20))
    expect(new LocalDataManager(storage).getGames().map((g) => g.id)).toEqual(['fromA', 'fromB'])
  })

  it('예전 v2 순위 기록을 옮겨 온다', () => {
    const legacy = [makeEntry('old1', 120, 80), makeEntry('old2', 95, 60, 'cs')]
    const manager = new LocalDataManager(memoryStorage({ [LEGACY_RANKINGS_KEY]: JSON.stringify(legacy) }))
    expect(manager.getGames().map((g) => g.id)).toEqual(['old1', 'old2'])
    expect(manager.getGames()[0]).toMatchObject({ maxStreak: 0, hintsUsed: 0, categories: {} })
    expect(manager.getStats()).toMatchObject({ gamesPlayed: 2, bestScoreByMode: { history: 120, cs: 95 } })
  })

  it('깨진 데이터는 건너뛰고, 통계가 깨졌으면 남은 기록으로 다시 계산한다', () => {
    const good = makeGame('good', 40)
    const storage = memoryStorage({
      [STORAGE_KEY]: JSON.stringify({ version: 3, games: [good, { id: 'bad' }, null], stats: { gamesPlayed: 'x' } }),
    })
    const manager = new LocalDataManager(storage)
    expect(manager.getGames()).toEqual([good])
    expect(manager.getStats()).toEqual(buildStats([good]))

    expect(new LocalDataManager(memoryStorage({ [STORAGE_KEY]: '{not json' })).getGames()).toEqual([])
  })

  it('getItem이 예외를 던져도 빈 데이터로 시작한다', () => {
    const storage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {},
    }
    expect(new LocalDataManager(storage).getGames()).toEqual([])
  })
})
