import { MODES } from './modes'
import { rankingsForMode } from './ranking'
import {
  CATEGORIES,
  type Category,
  type CategoryStats,
  type GameRecord,
  type PlayerStats,
  type RankingEntry,
} from './types'

/** 게임 기록과 누적 통계를 한 번에 저장하는 키. */
export const STORAGE_KEY = 'trivia-quiz:data:v3'
/** 점수 시스템이 들어간 뒤의 순위 기록(v2). 처음 한 번 v3로 옮긴다. */
export const LEGACY_RANKINGS_KEY = 'trivia-quiz:rankings:v2'

export const MAX_GAMES = 100
/** 오래된 기록을 지울 때도 모드별 역대 상위 기록은 남긴다. 순위표의 표시 수와 같다. */
export const KEEP_TOP_PER_MODE = 10

/** localStorage에서 쓰는 부분만 뽑은 형태. 테스트에서는 메모리 저장소를 넘긴다. */
export type DataStorage = Pick<Storage, 'getItem' | 'setItem'>

interface StoredData {
  version: 3
  games: GameRecord[]
  stats: PlayerStats
}

export interface SaveResult {
  /** 브라우저 저장소에 썼는지. false면 이번 세션 동안만 메모리에 남는다. */
  saved: boolean
  games: GameRecord[]
  stats: PlayerStats
}

/** 브라우저 저장소를 쓸 수 없으면(사파리 사생활 보호 모드, 차단 설정 등) null. */
export function getBrowserStorage(): DataStorage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function emptyStats(): PlayerStats {
  return {
    gamesPlayed: 0,
    questionsAnswered: 0,
    correctAnswers: 0,
    totalScore: 0,
    totalPlaySec: 0,
    bestStreak: 0,
    bestScoreByMode: {},
    categories: Object.fromEntries(
      CATEGORIES.map((c) => [c, { questions: 0, correct: 0 }]),
    ) as Record<Category, CategoryStats>,
    lastPlayedAt: null,
  }
}

/** 통계에 한 판을 더한 새 통계를 돌려준다(원본은 바꾸지 않는다). */
export function addGameToStats(stats: PlayerStats, game: GameRecord): PlayerStats {
  const categories = { ...stats.categories }
  for (const category of CATEGORIES) {
    const result = game.categories[category]
    if (!result) continue
    categories[category] = {
      questions: categories[category].questions + result.total,
      correct: categories[category].correct + result.correct,
    }
  }
  const best = stats.bestScoreByMode[game.mode]
  return {
    gamesPlayed: stats.gamesPlayed + 1,
    questionsAnswered: stats.questionsAnswered + game.total,
    correctAnswers: stats.correctAnswers + game.correct,
    totalScore: stats.totalScore + game.score,
    totalPlaySec: stats.totalPlaySec + game.durationSec,
    bestStreak: Math.max(stats.bestStreak, game.maxStreak),
    bestScoreByMode: {
      ...stats.bestScoreByMode,
      [game.mode]: best === undefined ? game.score : Math.max(best, game.score),
    },
    categories,
    lastPlayedAt:
      stats.lastPlayedAt && stats.lastPlayedAt > game.playedAt ? stats.lastPlayedAt : game.playedAt,
  }
}

export function buildStats(games: readonly GameRecord[]): PlayerStats {
  return games.reduce(addGameToStats, emptyStats())
}

/**
 * 최근 maxGames판만 남긴다. 단, 모드별 역대 상위 KEEP_TOP_PER_MODE개는 오래됐어도 남겨
 * '전체 기간' 순위표가 줄어들지 않게 한다. 남은 기록은 원래 순서(저장된 순서)를 유지한다.
 */
export function trimGames(games: readonly GameRecord[], maxGames = MAX_GAMES): GameRecord[] {
  if (games.length <= maxGames) return [...games]
  const keep = new Set(games.slice(-maxGames).map((g) => g.id))
  for (const mode of MODES) {
    for (const g of rankingsForMode(games, mode).slice(0, KEEP_TOP_PER_MODE)) keep.add(g.id)
  }
  return games.filter((g) => keep.has(g.id))
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

function isRankingEntry(value: unknown): value is RankingEntry {
  if (typeof value !== 'object' || value === null) return false
  const e = value as Record<string, unknown>
  return (
    typeof e.id === 'string' &&
    typeof e.nickname === 'string' &&
    MODES.includes(e.mode as RankingEntry['mode']) &&
    isCount(e.score) &&
    isCount(e.correct) &&
    isCount(e.total) &&
    isCount(e.durationSec) &&
    typeof e.playedAt === 'string'
  )
}

function isGameRecord(value: unknown): value is GameRecord {
  if (!isRankingEntry(value)) return false
  const g = value as unknown as Record<string, unknown>
  return (
    isCount(g.maxStreak) &&
    isCount(g.hintsUsed) &&
    typeof g.categories === 'object' &&
    g.categories !== null
  )
}

function isPlayerStats(value: unknown): value is PlayerStats {
  if (typeof value !== 'object' || value === null) return false
  const s = value as Record<string, unknown>
  const categories = s.categories as Record<string, CategoryStats> | undefined
  return (
    isCount(s.gamesPlayed) &&
    isCount(s.questionsAnswered) &&
    isCount(s.correctAnswers) &&
    isCount(s.totalScore) &&
    isCount(s.totalPlaySec) &&
    isCount(s.bestStreak) &&
    typeof s.bestScoreByMode === 'object' &&
    s.bestScoreByMode !== null &&
    typeof categories === 'object' &&
    categories !== null &&
    CATEGORIES.every((c) => isCount(categories[c]?.questions) && isCount(categories[c]?.correct)) &&
    (s.lastPlayedAt === null || typeof s.lastPlayedAt === 'string')
  )
}

/** v2 순위 기록에는 카테고리별 성적이 없어 전체 수치만 옮긴다. */
function fromLegacy(entry: RankingEntry): GameRecord {
  return { ...entry, maxStreak: 0, hintsUsed: 0, categories: {} }
}

function parse(raw: string | null): unknown {
  if (raw === null) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/**
 * 게임 결과와 누적 통계를 localStorage에 저장·관리한다.
 * - 저장할 때마다 통계를 갱신하고, 기록은 최근 100판(+모드별 상위 기록)만 남긴다.
 * - 저장소를 못 쓰면 이번 세션 동안 메모리에 유지하고, 결과로 saved: false를 알려 준다.
 */
export class LocalDataManager {
  private readonly storage: DataStorage | null
  private readonly maxGames: number
  private data: StoredData
  /** 마지막 쓰기가 실패했으면 false. 그동안은 메모리 데이터가 최신이다. */
  private inSync = true

  constructor(storage: DataStorage | null, options: { maxGames?: number } = {}) {
    this.storage = storage
    this.maxGames = options.maxGames ?? MAX_GAMES
    this.data = this.read()
  }

  getGames(): GameRecord[] {
    return [...this.data.games]
  }

  getStats(): PlayerStats {
    return this.data.stats
  }

  /** 최근 판부터 count개. */
  getRecentGames(count: number): GameRecord[] {
    return this.data.games.slice(-count).reverse()
  }

  saveGame(game: GameRecord): SaveResult {
    // 다른 탭에서 저장한 기록을 덮어쓰지 않도록 쓰기 직전에 저장소를 다시 읽는다.
    const latest = this.storage && this.inSync ? this.read() : this.data
    this.data = {
      version: 3,
      games: trimGames([...latest.games, game], this.maxGames),
      stats: addGameToStats(latest.stats, game),
    }
    const saved = this.write()
    this.inSync = saved
    return { saved, games: this.getGames(), stats: this.getStats() }
  }

  private read(): StoredData {
    const empty: StoredData = { version: 3, games: [], stats: emptyStats() }
    if (!this.storage) return this.data ?? empty

    let raw: unknown
    let legacy: unknown
    try {
      raw = parse(this.storage.getItem(STORAGE_KEY))
      legacy = raw === null ? parse(this.storage.getItem(LEGACY_RANKINGS_KEY)) : null
    } catch {
      return this.data ?? empty
    }

    if (raw === null) {
      // 처음 실행: 예전 순위 기록이 있으면 옮겨 온다. 쓰기는 첫 저장 때 한다.
      const games = Array.isArray(legacy) ? legacy.filter(isRankingEntry).map(fromLegacy) : []
      return { version: 3, games, stats: buildStats(games) }
    }

    const record = (typeof raw === 'object' ? raw : {}) as Partial<StoredData>
    const games = Array.isArray(record.games) ? record.games.filter(isGameRecord) : []
    // 통계가 깨져 있으면 남아 있는 기록으로 다시 계산한다.
    const stats = isPlayerStats(record.stats) ? record.stats : buildStats(games)
    return { version: 3, games, stats }
  }

  private write(): boolean {
    if (!this.storage) return false
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.data))
      return true
    } catch {
      return false
    }
  }
}
