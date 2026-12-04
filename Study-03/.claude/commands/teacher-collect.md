---
description: (선생님 모드) 학생들이 내보낸 퀴즈 기록 파일을 모아 검증하고 하나의 학급 데이터로 합친다
argument-hint: "[학생 파일 폴더, 기본 class-data/]"
allowed-tools: Read, Glob, Grep, Write, Bash(node:*), Bash(ls:*), Bash(mkdir:*), Bash(git check-ignore:*)
---

# 학생 기록 수집 (teacher-collect)

폴더: `$ARGUMENTS` (비어 있으면 `class-data/`)

선생님 모드의 다른 명령(`/teacher-overview`, `/teacher-compare`, `/teacher-weakness`, `/teacher-report`)은 모두 이 명령이 만든 `<폴더>/_merged.json`을 읽는다.

## 배경

이 게임은 서버 없이 각 브라우저의 localStorage(`trivia-quiz:data:v3`)에 기록을 저장한다. 그래서 학생마다 자기 기록을 파일로 내보내 선생님에게 줘야 한다. 형식은 `src/lib/dataManager.ts`의 `StoredData`(`{ version: 3, games: GameRecord[], stats: PlayerStats }`)이고, 타입은 `src/lib/types.ts`에 있다.

기록에는 판 단위 성적(모드, 점수, 정답 수, 소요 시간, 최대 연속 정답, 힌트 사용 수, 카테고리별 정답 수)만 있고 **문제별 답은 없다**. 문제 단위 분석은 할 수 없다는 점을 보고에 적는다.

## 1. 폴더 확인

폴더가 없거나 `.json` 파일(`_`로 시작하는 파일 제외)이 없으면 아래 안내를 출력하고 멈춘다.

> 학생마다 게임을 연 브라우저의 개발자 도구 콘솔에서 아래를 실행하고, 복사된 내용을 `class-data/학생이름.json`으로 저장해 주세요. 파일 이름이 학생 이름으로 쓰입니다.
> ```js
> copy(localStorage.getItem('trivia-quiz:data:v3'))
> ```

`git check-ignore`로 폴더가 git에서 제외되는지 확인한다. 제외되지 않으면 학생 개인 기록이 커밋될 수 있다고 경고하고, `.gitignore`에 폴더와 `reports/`를 추가할지 사용자에게 묻는다(묻기만 하고, 승인 전에는 고치지 않는다).

## 2. 파일 검증

세션 scratchpad 폴더에 Node 스크립트를 만들어 파일마다 검사한다. 검사 기준은 `dataManager.ts`의 `isGameRecord`, `isPlayerStats`와 같게 한다.

- JSON 파싱 가능, `version === 3`, `games`가 배열
- 각 게임: `id`·`nickname`·`playedAt` 문자열, `mode`가 `history|cs|english|general|all|speed`, `score`·`correct`·`total`·`durationSec`·`maxStreak`·`hintsUsed`가 0 이상 숫자, `correct <= total`, `categories` 객체
- 잘못된 게임은 빼고 개수를 센다. 파일 전체가 깨졌으면 그 파일을 건너뛴다.

## 3. 합치기

학생 이름 = 파일 이름(확장자 제외). 같은 게임 `id`가 한 학생 안에서 겹치면 하나만 남긴다. 서로 다른 학생 파일에 같은 게임 id가 있으면 파일을 잘못 복사했을 수 있으니 경고한다.

`<폴더>/_merged.json`에 저장한다:

```json
{
  "generatedAt": "ISO 시각",
  "source": "class-data/",
  "students": [
    {
      "name": "김민수",
      "file": "김민수.json",
      "nicknames": ["민수", "mskim"],
      "games": [ /* 검증 통과한 GameRecord, playedAt 오름차순 */ ],
      "stats": { /* 파일에 있던 PlayerStats, 없거나 깨졌으면 games로 다시 계산 */ },
      "droppedGames": 0
    }
  ],
  "skippedFiles": [{ "file": "x.json", "reason": "JSON 파싱 실패" }]
}
```

`stats`는 누적값이라 기록이 100판을 넘겨 잘린 학생은 `games`보다 크다. 이후 명령은 판 단위 분석에 `games`, 누적 합계에 `stats`를 쓴다.

## 4. 보고

| 학생 | 파일 | 유효 기록 | 제외 기록 | 닉네임 | 마지막 플레이 |
| --- | --- | --- | --- | --- | --- |

그 아래: 학생 수, 총 기록 수, 건너뛴 파일과 이유, 경고(git 미제외, 중복 id, 기록 0개 학생).

학생 파일 원본은 고치지 않는다.
