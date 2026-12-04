---
description: (선생님 모드 통합) 수집 → 요약 → 비교 → 약점 분석 → 보고서 → CSV·PDF 내보내기를 한 번에 실행한다
argument-hint: "[학생 파일 폴더, 기본 class-data/] [기간: all | week | day, 기본 all] [내보내기: csv | pdf | all | none, 기본 all]"
allowed-tools: Read, Glob, Grep, Write, Bash(node:*), Bash(ls:*), Bash(mkdir:*), Bash(date:*), Bash(git check-ignore:*)
---

# 선생님 모드 (통합 실행)

요청: `$ARGUMENTS`
- 폴더: 첫 값이 `all`/`week`/`day`가 아니면 폴더로 본다. 없으면 `class-data/`
- 기간: `all`(기본) / `week` / `day`
- 내보내기: `csv` / `pdf` / `all`(기본) / `none`(6단계 건너뜀)

## 실행 순서

아래 명령 파일을 차례대로 **Read로 읽고 그 지시대로** 수행한다. 각 명령의 `$ARGUMENTS`에는 괄호 안의 값을 넣은 것으로 본다.

| 순서 | 명령 파일 | 넘기는 값 | 하는 일 |
| --- | --- | --- | --- |
| 1 | `.claude/commands/teacher-collect.md` | 폴더 | 학생 파일 검증·합치기 → `_merged.json` |
| 2 | `.claude/commands/teacher-overview.md` | 기간 | 학급 요약과 학생별 성적표 |
| 3 | `.claude/commands/teacher-compare.md` | `--period 기간` | 카테고리·모드·추이 비교 |
| 4 | `.claude/commands/teacher-weakness.md` | (기본값 60) | 약점과 도움이 필요한 학생 |
| 5 | `.claude/commands/teacher-report.md` | 기간 | 1~4 결과로 학급 보고서 저장 (.md + `reports/teacher_report.html`, 상대평가 등급 포함) |
| 6 | `.claude/commands/export-report.md` | 내보내기 형식 | `teacher_report.html`을 CSV·PDF로 저장 |

## 규칙

- 단계마다 끝에 `✅ N/6 <명령 이름> 완료` 또는 `❌ N/6 <명령 이름> 실패`를 출력한다.
- 1단계가 실패하면(학생 파일 없음, 모든 파일이 깨짐) **즉시 중단**한다. 뒤 단계는 1단계 데이터가 있어야 하기 때문이다.
- 2~4단계 중 하나가 실패하면 그 단계는 건너뛰고 이유를 기록한 뒤 계속한다. 5단계 보고서에는 빠진 부분을 "분석 실패: 이유"로 적는다.
- 5단계는 2~4단계에서 계산한 결과를 그대로 쓰고 다시 계산하지 않는다.
- 5단계가 실패하면 6단계는 읽을 HTML이 없으므로 건너뛴다. 6단계가 실패해도 5단계 보고서는 그대로 남기고 실패 이유만 보고한다.
- 2~4단계 결과를 채팅에 모두 길게 펼치지 않는다. 단계마다 핵심 2~3줄만 보여 주고, 전체 표는 보고서 파일에 넣는다.
- 어느 단계도 학생 원본 파일이나 게임 코드를 고치지 않는다.

## 최종 출력

1. 단계별 결과 (✅/❌ 6줄)
2. 한눈에 보기: 학생 수, 기록 수, 학급 정답률, 가장 약한 카테고리, 도움이 필요한 학생(우선순위 높음) 이름
3. 보고서 파일 경로 (.md, .html)와 내보낸 CSV·PDF 경로
4. 등급 분포: A n명 · B n명 · C n명 · D n명 · 기록 부족 n명
5. 다음에 할 수 있는 일: `/export-report pdf`로 다시 내보내기, `/teacher-compare 학생1 학생2`로 두 학생 비교, `/teacher-report 학생이름`으로 개인 보고서, `/teacher-weakness 70`처럼 기준 바꿔 보기
