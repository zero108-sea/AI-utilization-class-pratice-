---
description: (선생님 모드) reports/teacher_report.html을 읽어 CSV 또는 PDF로 저장한다
argument-hint: "[csv | pdf | all, 기본 all] [HTML 경로, 기본 reports/teacher_report.html]"
allowed-tools: Read, Glob, Write, Bash(node:*), Bash(ls:*), Bash(mkdir:*), Bash(date:*), Bash(open:*)
---

# 보고서 내보내기 (export-report)

요청: `$ARGUMENTS`
- 형식: `csv` / `pdf` / `all`(기본, 둘 다)
- HTML 경로: 생략하면 `reports/teacher_report.html`

## 0. 입력 확인

HTML 파일이 없으면 "먼저 `/teacher-report`(또는 `/teacher-mode`)로 보고서를 만드세요"라고 안내하고 멈춘다. 파일을 읽어 `<table data-export="...">` 표가 하나 이상 있는지 확인한다. 없으면 `/teacher-report`가 정한 형식이 아니라고 알리고 멈춘다.

출력 폴더: `reports/export/` (없으면 만든다). 파일 이름 앞에 날짜를 붙인다: `YYYYMMDD` (`date +%Y%m%d`).

## 1. CSV (형식이 `csv` 또는 `all`)

세션 scratchpad 폴더에 Node 스크립트를 만들어 실행한다(외부 패키지 없이).

1. `data-export` 속성이 있는 표마다 CSV 파일 하나: `reports/export/YYYYMMDD-teacher_report-<이름>.csv` (예: `-students.csv`, `-grades.csv`)
2. 첫 줄은 `<thead>`의 머리글, 그다음은 `<tbody>`의 행
3. 셀 값: 태그를 지우고, `&amp;` `&lt;` `&gt;` `&quot;` `&#39;` `&nbsp;`를 원래 문자로 바꾸고, 앞뒤 공백과 줄바꿈을 정리한다. ▲▼ 같은 기호는 그대로 둔다.
4. 쉼표·큰따옴표·줄바꿈이 있는 값은 큰따옴표로 감싸고 안의 `"`는 `""`로 바꾼다.
5. Excel에서 한글이 깨지지 않게 파일 맨 앞에 UTF-8 BOM(`﻿`)을 넣고, 줄바꿈은 `\r\n`.
6. `=` `+` `-` `@`로 시작하는 셀은 Excel 수식으로 실행되지 않게 앞에 `'`를 붙인다(음수 숫자는 제외).

**검증**: 파일마다 CSV 행 수 = HTML 표의 행 수(머리글 포함), 모든 행의 열 수가 머리글과 같음. 다르면 그 표 이름과 차이를 보고한다.

## 2. PDF (형식이 `pdf` 또는 `all`)

Chrome 헤드리스 인쇄를 쓴다. HTML의 `@media print` 스타일(A4)이 그대로 적용된다.

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --disable-gpu --no-pdf-header-footer \
  --print-to-pdf="<프로젝트 절대경로>/reports/export/YYYYMMDD-teacher_report.pdf" \
  "file://<HTML 절대경로>"
```

- `CVDisplayLinkCreateWithCGDisplay failed` 같은 그래픽 경고는 무시해도 된다. 성공 여부는 출력의 `bytes written to file`과 파일 존재로 판단한다.
- Chrome이 없으면(macOS가 아니거나 설치 안 됨): PDF를 만들지 않고 "브라우저에서 `teacher_report.html`을 열고 인쇄 → PDF로 저장"하라고 안내한다. `open` 명령으로 HTML을 열어 줄지 묻는다.

**검증**: PDF 파일이 있고 크기가 0보다 크며 첫 바이트가 `%PDF`.

## 3. 보고

| 형식 | 파일 | 내용 | 검증 |
| --- | --- | --- | --- |
| CSV | `reports/export/20261204-teacher_report-students.csv` | 학생 24행 × 12열 | ✅ |
| PDF | `reports/export/20261204-teacher_report.pdf` | 3쪽, 182KB | ✅ |

- 실패한 항목은 오류 메시지 원문과 원인을 적는다.
- 학생 개인정보가 들어 있으니 `reports/`가 git에서 제외됐는지 확인하고, 아니면 경고한다.
- 원본 HTML은 고치지 않는다.
