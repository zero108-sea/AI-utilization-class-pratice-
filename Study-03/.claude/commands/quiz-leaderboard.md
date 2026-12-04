---
description: 순위 시스템을 관리한다 (순위표 조회, 순위 규칙 점검, 기록 정리)
argument-hint: "[show <내보낸 JSON 경로> [모드] [all|week|day] | check | prune <경로> <닉네임|id>]"
allowed-tools: Read, Grep, Glob, Write, Bash(node:*), Bash(npm test:*), Bash(npx vitest:*)
---

# 순위 시스템 관리

요청: `$ARGUMENTS`

첫 단어로 하위 명령을 고른다. 비어 있거나 모르는 하위 명령이면 아래 세 가지 사용법을 보여 주고 멈춘다.

순위 규칙(PRD.md, `src/lib/ranking.ts`):
- 모드별로 따로 집계 (모드: `history`, `cs`, `english`, `general`, `all`, `speed` — 이름표는 `src/lib/modes.ts`의 `MODE_LABELS`)
- 점수 높은 순 → 동점이면 `durationSec` 짧은 순 → 그래도 같으면 먼저 남긴 기록
- 기간: 전체 / 이번 주(월요일 0시부터) / 오늘(0시부터), 사용자 시간대 기준
- 순위표는 모드별 상위 10명(`KEEP_TOP_PER_MODE`) 표시
- 저장은 localStorage `trivia-quiz:data:v3`의 `games` 배열. 최근 100판만 남기되 모드별 역대 상위 10개는 유지(`trimGames`)

계산이 필요하면 임시 Node 스크립트를 세션 scratchpad 폴더에 만들어 실행한다. 정렬·기간 계산은 `ranking.ts`와 똑같이 구현한다.

---

## `show <경로> [모드] [기간]` — 순위표 보기

기록은 브라우저에만 있다. 경로가 없으면 아래 방법을 안내하고 멈춘다.

> 게임을 연 브라우저 개발자 도구 콘솔에서 실행한 뒤, 복사된 내용을 파일(예: `quiz-data.json`)로 저장해 경로를 알려 주세요.
> ```js
> copy(localStorage.getItem('trivia-quiz:data:v3'))
> ```

- 모드를 생략하면 6개 모드 모두, 기간을 생략하면 `all`.
- 모드마다 상위 10개를 표로 보여 준다.

| 순위 | 닉네임 | 점수 | 정답 | 소요 시간 | 플레이 시각 |
| --- | --- | --- | --- | --- | --- |
| 1 | ... | 312 | 9/10 | 1:42 | 2026-12-04 21:10 |

- 표 아래에 모드별 참가 기록 수, 1위와 10위 점수 차, 같은 닉네임이 여러 번 오른 경우를 적는다.

## `check` — 순위 로직 점검

1. `npx vitest run src/lib/ranking.test.ts src/lib/dataManager.test.ts`를 실행하고 결과를 적는다.
2. `ranking.ts`를 읽고 위 순위 규칙과 맞는지 확인한다: 정렬 기준과 동점 처리, `rankOf`가 같은 모드 안에서만 순위를 매기는지, `periodStart`의 주 시작(월요일)·자정 계산, 잘못된 `playedAt` 날짜 처리.
3. `trimGames`가 오래된 기록을 지울 때 모드별 상위 10개를 정말 남기는지 확인한다.
4. `RankingScreen.tsx`가 상위 10개만 보여 주고 방금 기록을 강조하는지 확인한다.
5. 테스트에 빠진 경계 상황(동점·동시간, 기간 경계 시각, 기록 0개, 100판 초과)이 있으면 추가할 테스트를 제안한다.
6. 찾은 문제는 `파일:줄 — 문제 — 수정 제안` 형식으로 보고한다. 사용자가 승인하기 전에는 코드를 고치지 않는다.

## `prune <경로> <닉네임|id>` — 기록 정리

테스트 기록이나 잘못된 기록을 순위에서 빼고 싶을 때 쓴다.

1. 내보낸 파일에서 닉네임 또는 id가 일치하는 기록을 찾아 목록(모드, 점수, 시각)으로 보여 준다. 없으면 멈춘다.
2. **지울 기록을 사용자에게 확인받는다.** 확인 없이는 진행하지 않는다.
3. 원본 파일은 그대로 두고, 그 기록을 뺀 새 파일(`<원본이름>.pruned.json`)을 만든다. 누적 통계(`stats`)는 이미 반영된 값이라 그대로 둔다는 점을 알린다.
4. 브라우저에 다시 넣는 방법을 안내한다. 덮어쓰기 전에 원본 파일을 백업해 두라고 먼저 경고한다.

> ```js
> localStorage.setItem('trivia-quiz:data:v3', JSON.stringify(/* .pruned.json 내용 붙여넣기 */))
> ```
> 그 뒤 페이지를 새로고침하면 순위표에 반영된다.
