---
description: 퀴즈 게임의 통계(문제 은행 분포, 플레이 기록 통계, 통계 로직 점검)를 관리한다
argument-hint: "[bank | data <내보낸 JSON 경로> | audit] (생략하면 bank)"
allowed-tools: Read, Grep, Glob, Write, Bash(node:*), Bash(npm test:*), Bash(npx vitest:*)
---

# 퀴즈 통계 관리

요청: `$ARGUMENTS`

첫 단어로 하위 명령을 고른다. 비어 있으면 `bank`를 실행한다. 모르는 하위 명령이면 아래 목록을 보여 주고 멈춘다.

관련 코드:
- 타입: `src/lib/types.ts` (`GameRecord`, `PlayerStats`, `CategoryStats`)
- 통계 계산·저장: `src/lib/dataManager.ts` (`addGameToStats`, `buildStats`, `trimGames`, 저장 키 `trivia-quiz:data:v3`)
- 점수 규칙: `src/lib/scoreManager.ts`, 모드·문제 수: `src/lib/modes.ts`
- 화면: `src/components/StatsScreen.tsx`

계산이 필요하면 임시 Node 스크립트를 세션 scratchpad 폴더에 만들어 실행한다(프로젝트 안에 만들지 않는다). 상수(배수, 보너스, 문제 수)는 추측하지 말고 위 파일에서 읽어 쓴다.

---

## `bank` — 문제 은행 통계

`src/data/questions.json`을 분석해 보고한다.

1. 카테고리 × 난이도 표 (문제 수, 합계 행·열 포함)
2. 정답 위치(`answerIndex` 0~3) 분포. 한쪽에 몰려 있으면 알린다(게임에서 보기를 섞긴 하지만 원본 데이터 품질 지표로 본다).
3. 모드별 이론상 최고 점수: 모든 문제를 힌트 없이 10초 안에 연속으로 맞혔을 때. `scoreManager.ts`의 기본 점수 × 난이도 배수 + 시간 보너스 + 힌트 미사용 보너스 + 콤보 보너스로 계산한다.
   - 카테고리 모드: 그 카테고리 10문제 기준
   - 전체 도전: 40문제 전부
   - 스피드 퀴즈: 무작위 출제이므로 카테고리마다 5문제씩 가장 어려운 문제를 고른 경우(최대)와 가장 쉬운 문제를 고른 경우(최소)로 범위를 보여 준다
4. 문제 길이(글자 수) 평균·최장 문제 id

## `data <경로>` — 플레이 기록 통계

플레이 기록은 브라우저 localStorage에만 있다. 경로가 없으면 아래 방법을 안내하고 멈춘다.

> 게임을 연 브라우저 개발자 도구 콘솔에서 실행한 뒤, 복사된 내용을 파일(예: `quiz-data.json`)로 저장해 경로를 알려 주세요.
> ```js
> copy(localStorage.getItem('trivia-quiz:data:v3'))
> ```

파일이 있으면 `{ version, games, stats }` 형식인지 확인하고 아래를 보고한다.

1. **요약**: 플레이 판 수, 푼 문제 수, 전체 정답률, 누적 점수, 총 플레이 시간(분:초), 최고 연속 정답, 마지막 플레이 시각
2. **모드별**: 판 수, 평균 점수, 최고 점수, 평균 정답률, 평균 소요 시간
3. **카테고리별 정답률**: 가장 약한 카테고리를 짚고, 연습할 모드를 추천한다
4. **추이**: 최근 10판 점수 흐름(오름/내림), 힌트 사용 수 평균
5. **정합성 검사**: `games`로 `buildStats`와 같은 방식으로 다시 계산한 값과 저장된 `stats`를 비교한다.
   - 기록은 최근 100판(+모드별 상위 10개)만 남기므로 `stats.gamesPlayed`가 `games.length`보다 클 수 있다. 이것은 정상이다.
   - `games`가 전부 남아 있는데(`gamesPlayed === games.length`) 값이 다르면 불일치 항목을 표로 보여 준다.
   - `correct > total`, 음수, `mode`가 알 수 없는 값인 기록이 있으면 id와 함께 알린다.

원본 파일은 고치지 않는다.

## `audit` — 통계 로직 점검

코드가 PRD와 타입 설명대로 통계를 쌓는지 확인한다.

1. `npx vitest run src/lib/dataManager.test.ts src/lib/scoreManager.test.ts`를 실행하고 결과를 적는다.
2. `addGameToStats`가 모든 `PlayerStats` 필드를 갱신하는지, 원본을 바꾸지 않는지, `bestScoreByMode`·`lastPlayedAt` 처리가 맞는지 읽고 확인한다.
3. `trimGames`로 기록을 지워도 누적 통계가 유지되는지 확인한다.
4. `StatsScreen.tsx`가 보여 주는 수치(정답률 등)의 계산식이 0으로 나누기 등 경계 상황에 안전한지 확인한다.
5. 찾은 문제는 `파일:줄 — 문제 — 수정 제안` 형식으로 보고한다. 사용자가 승인하기 전에는 코드를 고치지 않는다.
