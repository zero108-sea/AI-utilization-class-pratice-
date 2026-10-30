import { MAX_GAMES } from '../lib/dataManager'
import { accuracyPercent, formatDuration, MODE_LABELS, MODES } from '../lib/modes'
import { CATEGORIES, type GameRecord, type PlayerStats } from '../lib/types'

interface StatsScreenProps {
  stats: PlayerStats
  /** 최근 판부터. */
  recentGames: GameRecord[]
  onHome: () => void
  onShowRanking: () => void
}

/** "2026-10-15T04:44:00Z" → "10.15 13:44" (사용자 시간대 기준) */
function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function StatsScreen({ stats, recentGames, onHome, onShowRanking }: StatsScreenProps) {
  const playedCategories = CATEGORIES.filter((c) => stats.categories[c].questions > 0)
  const weakest = playedCategories.length > 1
    ? playedCategories.reduce((a, b) =>
        accuracyPercent(stats.categories[b].correct, stats.categories[b].questions) <
        accuracyPercent(stats.categories[a].correct, stats.categories[a].questions)
          ? b
          : a,
      )
    : null
  const bestModes = MODES.filter((m) => stats.bestScoreByMode[m] !== undefined)

  return (
    <section className="sheet stats" aria-labelledby="stats-title">
      <h1 id="stats-title" className="ranking__title">
        내 통계
      </h1>
      <p className="ranking__lead">
        이 브라우저에서 플레이한 기록이에요. 통계는 모든 판을 누적하고, 판별 기록은 최근 {MAX_GAMES}판까지
        보관해요.
      </p>

      {stats.gamesPlayed === 0 ? (
        <p className="ranking__empty">아직 플레이한 게임이 없어요. 한 판 끝내면 여기에 통계가 쌓여요.</p>
      ) : (
        <>
          <dl className="tiles">
            <div className="tile">
              <dt>플레이한 게임</dt>
              <dd>{stats.gamesPlayed}판</dd>
            </div>
            <div className="tile">
              <dt>전체 정답률</dt>
              <dd>
                {accuracyPercent(stats.correctAnswers, stats.questionsAnswered)}%
                <span className="tile__sub">
                  {stats.correctAnswers} / {stats.questionsAnswered}문제
                </span>
              </dd>
            </div>
            <div className="tile">
              <dt>최장 연속 정답</dt>
              <dd>{stats.bestStreak}개</dd>
            </div>
            <div className="tile">
              <dt>총 플레이 시간</dt>
              <dd>{formatDuration(stats.totalPlaySec)}</dd>
            </div>
          </dl>

          <section className="stats__section" aria-labelledby="category-stats-title">
            <h2 id="category-stats-title" className="stats__heading">
              카테고리별 정답률
            </h2>
            <table className="board category-table">
              <thead>
                <tr>
                  <th scope="col">카테고리</th>
                  <th scope="col" className="category-table__bar-col">
                    <span className="sr-only">정답률 막대</span>
                  </th>
                  <th scope="col" className="board__num">정답률</th>
                  <th scope="col" className="board__num">정답</th>
                </tr>
              </thead>
              <tbody>
                {CATEGORIES.map((category) => {
                  const { questions, correct } = stats.categories[category]
                  const percent = accuracyPercent(correct, questions)
                  return (
                    <tr key={category} data-weakest={category === weakest}>
                      <th scope="row" className="category-table__name">
                        {MODE_LABELS[category]}
                        {category === weakest && <span className="board__tag">보완 필요</span>}
                      </th>
                      <td className="category-table__bar-col" aria-hidden="true">
                        <span className="meter">
                          <span className="meter__fill" style={{ width: `${questions > 0 ? percent : 0}%` }} />
                        </span>
                      </td>
                      <td className="board__num">{questions > 0 ? `${percent}%` : '-'}</td>
                      <td className="board__num">
                        {correct}/{questions}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {playedCategories.length < CATEGORIES.length && (
              <p className="stats__note">'-'는 아직 풀어 보지 않은 카테고리예요.</p>
            )}
          </section>

          <section className="stats__section" aria-labelledby="best-title">
            <h2 id="best-title" className="stats__heading">
              모드별 최고 점수
            </h2>
            <dl className="best-list">
              {bestModes.map((m) => (
                <div key={m} className="breakdown__row">
                  <dt>{MODE_LABELS[m]}</dt>
                  <dd>{stats.bestScoreByMode[m]}점</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="stats__section" aria-labelledby="recent-title">
            <h2 id="recent-title" className="stats__heading">
              최근 게임
            </h2>
            <table className="board">
              <thead>
                <tr>
                  <th scope="col">날짜</th>
                  <th scope="col">모드</th>
                  <th scope="col" className="board__num">점수</th>
                  <th scope="col" className="board__num">정답</th>
                </tr>
              </thead>
              <tbody>
                {recentGames.map((game) => (
                  <tr key={game.id}>
                    <td className="board__date-cell">{formatDateTime(game.playedAt)}</td>
                    <td>{MODE_LABELS[game.mode]}</td>
                    <td className="board__num">{game.score}</td>
                    <td className="board__num">
                      {game.correct}/{game.total}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      <div className="result__actions">
        <button type="button" className="button button--primary" onClick={onHome}>
          처음으로
        </button>
        <button type="button" className="button" onClick={onShowRanking}>
          순위표 보기
        </button>
      </div>
    </section>
  )
}
