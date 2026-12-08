# 🤖 AI 서브에이전트 실습 (AI 공감 다이어리 · PDF 문서 요약)

**Claude Code 서브에이전트 5명(PM · 백엔드 · 프론트엔드 · QA · AI 통합)이 역할을 나눠 협업해 만든 AI 웹 앱 2종입니다.**
서버 없이 `index.html` 파일 하나를 브라우저로 열면 바로 동작하며, AI 기능은 [Groq API](https://console.groq.com)의 무료 티어를 사용합니다.

| 앱 | 설명 | 결과 파일 |
| --- | --- | --- |
| 📔 AI 공감 다이어리 | 오늘 있었던 일을 한 줄로 쓰면 AI가 감정을 분석하고 공감·위로해 줍니다. | `index.html` |
| 📄 PDF 문서 요약 | PDF를 끌어다 놓으면 텍스트를 추출해 AI가 한국어로 요약합니다. | `index_pdf.html` |

## 🚀 시작하기

API 키가 결과 HTML에 들어가기 때문에, 결과 파일은 저장소에 포함되어 있지 않습니다. 아래 순서로 한 번만 빌드하면 됩니다. (Node.js 18 이상 필요)

```bash
git clone https://github.com/zero108-sea/AI-utilization-class-pratice-.git
cd AI-utilization-class-pratice-/Study-05

cp .env.example .env      # .env의 GROQ_API_KEY= 뒤에 키 붙여넣기 (https://console.groq.com/keys)
npm install               # PDF 앱용 pdf.js 설치

node build.mjs            # → index.html (AI 공감 다이어리)
node build_pdf.mjs        # → index_pdf.html (PDF 문서 요약)

open index.html
open index_pdf.html
```

*빌드된 `index.html` / `index_pdf.html`을 더블클릭해 브라우저로 열기만 해도 동작합니다.*

---

## ✨ 주요 기능 (Features)

**📔 AI 공감 다이어리**

* 하루를 한 줄(최대 500자)로 입력 → `Enter` 또는 **마음 전하기** 버튼으로 전송 (한글 입력 중 `Enter` 오작동 방지)
* **감정 분석:** 기쁨 / 슬픔 / 분노 / 불안 / 평온 / 피곤 / 설렘 / 외로움 8가지 감정 + 이모지 + 강도(하트 5개)
* **공감 답장:** 따뜻한 해요체 2~4문장의 위로 메시지를 편지 형태로 표시
* **지난 일기:** 브라우저에 자동 저장되며, 지난 답장 다시 보기 / 개별 삭제 가능
* 감정별 포인트 색상, 종이 노트 느낌의 손글씨 UI

**📄 PDF 문서 요약**

* **드래그 앤 드롭 업로드** (클릭·키보드로 파일 선택도 가능, 최대 20MB / 100페이지)
* **브라우저 안에서 텍스트 추출:** pdf.js를 HTML에 내장해 인터넷 없이도 추출, 한글 CMap 포함
* **4가지 요약 형식:** 한 줄 요약 / 핵심 포인트(5~7개) / 상세 요약 / 키워드 칩
* **긴 문서 지원:** 문서를 구간으로 나눠 요약한 뒤 다시 합치는 map-reduce 방식
* **진행 상황 표시:** 업로드 → 텍스트 추출(페이지 n/N) → AI 요약(구간 n/N, 무료 사용량 대기 카운트다운) → 완료, 언제든 취소 가능
* 요약 결과 복사 / `.md`·`.txt` 다운로드 / 텍스트 재추출 없이 **다시 요약**
* 영어 문서도 항상 한국어로 요약

**🧑‍💻 서브에이전트 (`.claude/agents/`)**

| 에이전트 | 역할 | 색상 |
| --- | --- | --- |
| `product-manager` | PRD 작성, 목표·기능·일정 정의 | Red |
| `backend-developer` | 서버 아키텍처, API, 데이터 처리, 보안 | Blue |
| `frontend-developer` | UI 구현, 반응형, 웹 접근성 | Green |
| `qa-engineer` | 기능 테스트, 에러 검증, 코드 리뷰, 버그 수정 | Yellow |
| `ai-integration-specialist` | LLM 연동, 프롬프트 최적화, AI 파이프라인 | Purple |

모든 에이전트는 Sonnet 모델과 전체 도구 권한을 사용합니다.

**⌨️ 키보드 사용**

| 키 | 동작 설명 |
| --- | --- |
| `Enter` | 다이어리 전송 / 업로드 영역에서 파일 선택 창 열기 |
| `Space` | 업로드 영역에서 파일 선택 창 열기 |
| `←` `→` `Home` `End` | 요약 결과 탭 이동 |
| `Tab` | 모든 버튼·입력 요소 순서대로 이동 (포커스 표시) |

---

## 📂 프로젝트 파일 구조

```text
├── .claude/agents/          // 서브에이전트 5종 정의
├── .env.example             // 필요한 환경변수 (GROQ_API_KEY)
├── build.mjs                // 다이어리 빌드: 키 주입 → index.html
├── build_pdf.mjs            // PDF 앱 빌드: pdf.js·워커·CMap 인라인 + 키 주입 → index_pdf.html
├── src/
│   ├── diary-ai.js          // 다이어리 AI 모듈 (Groq 호출, 감정 분석 JSON 파싱)
│   └── index.template.html  // 다이어리 UI
├── pdf/
│   ├── extract.js           // PDF 검증·텍스트 추출 (PdfExtractor)
│   ├── summarize.js         // Groq map-reduce 요약 엔진 (PdfSummarizer)
│   └── index_pdf.template.html  // PDF 요약 UI
├── docs/PRD_pdf.md          // PDF 요약 앱 PRD (product-manager 작성)
└── tests/                   // 오프라인 목(mock)·실제 API·헤드리스 브라우저 테스트
```

---

## 💡 개발 구현 노트 (Implementation Notes)

개발 과정에서 마주했던 기술적 고민과 해결 과정입니다.

### 1. 서버 없이 `file://`로 여는 단일 HTML에서 API 키 사용하기

브라우저에서 파일을 직접 열면 `.env`를 읽을 수 없습니다.

* **해결:** 소스에는 `__GROQ_API_KEY__` 자리표시자만 두고, Node 빌드 스크립트가 `.env`의 키를 주입해 결과 HTML을 생성합니다. 결과 파일은 `.gitignore`에 등록해 키가 저장소에 올라가지 않도록 했습니다. Groq API가 `Origin: null`(file://) 요청의 CORS를 허용하는지 미리 확인했습니다.

### 2. 무료 모델 한도와 모델 폴백 체인

처음엔 교재대로 OpenRouter의 DeepSeek V3.1 무료 모델을 쓰려 했지만, 해당 무료 모델이 사라졌고 OpenRouter 무료 키는 하루 50회 한도가 있어 테스트만으로 소진되었습니다.

* **해결:** Groq 무료 티어로 전환하고 `openai/gpt-oss-120b → qwen/qwen3.8-27b → openai/gpt-oss-20b` 순서의 **모델 체인**을 만들었습니다. Groq 한도는 모델별이라, 한 모델이 429(한도 초과)·5xx·타임아웃·잘못된 응답을 내면 다음 모델로 넘어갑니다. 401(잘못된 키)과 네트워크 오류는 다른 모델로 넘어가도 소용없으므로 즉시 중단합니다.

### 3. 긴 PDF 요약과 분당 토큰 한도 (8,000 TPM)

모델별 분당 토큰 한도가 8,000이라 긴 문서를 한 번에 보낼 수 없고, 한국어는 영어보다 글자당 토큰이 2~3배 많습니다.

* **해결:** 글자 수가 아닌 **추정 토큰 수** 기준으로 문단 → 줄 → 문장 경계에서 문서를 나눕니다(구간 간 300자 겹침). 구간별 요약(map) 후 통합 요약(reduce)을 하며, 통합할 내용이 많으면 단계적으로 합칩니다. 응답 헤더의 남은 토큰 수를 추적하고, 429가 오면 `retry-after`를 읽어 20초 이하면 카운트다운 후 재시도, 더 길면 다른 모델로 넘어갑니다.

### 4. `file://`에서 pdf.js 워커와 한글 추출

`file://` 페이지는 origin이 `null`이라 pdf.js 기본 워커 설정이 메인 스레드로 대체되어 UI가 멈추고, 한글 CMap 파일도 불러올 수 없습니다.

* **해결:** 빌드 시 pdf.js 라이브러리·워커·한글 CMap 24개를 HTML에 인라인하고, 워커는 **Blob URL**로 실행합니다. 워커 로드에 실패하면 메인 스레드로 한 번 재시도합니다. 덕분에 100페이지 PDF 추출이 약 0.1초에 끝나며 네트워크 요청도 없습니다.

### 5. 기타 주요 기술적 결정 사항

* **견고한 JSON 파싱:** 모델 응답에서 코드블록·`<think>` 태그를 제거하고, 문자열 속 중괄호를 고려해 JSON 후보를 모두 찾아 유효한 마지막 객체를 사용합니다. 필드 값은 범위 보정(강도 1~5, 글자 수 제한)합니다.
* **언어 품질 검사:** 한글이 없거나 일본어 가나·한자가 섞인 응답은 불량으로 판단해 다음 모델로 넘깁니다.
* **추론 모델 속도 최적화:** gpt-oss에는 `reasoning_effort: "low"`, qwen에는 `reasoning_format: "hidden"`을 모델별로 적용해 응답 속도를 높이고 생각 과정이 답변에 섞이지 않게 했습니다.
* **프롬프트 인젝션 방어:** 사용자 입력/문서 내용은 분석 대상 데이터로만 취급하도록 지시하고, PDF 본문은 `<document>` 태그로 감싸 본문 속 `</document>`를 무력화했습니다.
* **보안 (XSS 방지):** 사용자 입력과 AI 응답은 모두 `textContent`로만 렌더링하며 `innerHTML`을 사용하지 않습니다.
* **한글 입력 대응:** 한글 조합 중(`isComposing`) `Enter`는 무시해 마지막 글자가 중복 전송되지 않게 했습니다.
* **접근성:** `aria-live` 진행 상황 알림, `role="alert"` 오류, ARIA 탭 패턴, 포커스 표시, `prefers-reduced-motion` 대응.

---

## 💾 데이터 구조

**다이어리 기록**은 `localStorage`의 `diary-ai-entries-v1` 키에 최신순 배열(최대 100개)로 저장됩니다.

```javascript
{
  id: "mf3k2x9a1b",             // 고유 식별자 (타임스탬프+난수)
  date: "2026-12-08T10:00:00Z", // 작성 시각
  text: "오늘 승진 소식을 들었다",   // 사용자가 쓴 한 줄
  result: {
    emotion: "기쁨",             // 8가지 감정 중 하나
    emoji: "🎉",
    intensity: 5,               // 감정 강도 1~5
    summary: "승진 소식에 큰 기쁨을 느꼈어요.",
    empathy: "승진을 진심으로 축하드려요! ..."
  }
}
```

**PDF 요약 결과** (`PdfSummarizer.summarize()` 반환값, 저장하지 않음)

```javascript
{
  oneLine: "한 줄 요약 (80자 이내)",
  bullets: ["핵심 포인트", "..."],   // 5~7개
  detail: "## 소제목\n본문 ...",      // 1,500자 이내
  keywords: ["키워드", "..."],       // 5~10개
  model: "openai/gpt-oss-120b",    // 최종 요약에 사용된 모델
  chunks: 6,                       // 나눠 요약한 구간 수
  partial: false                   // 30만 자 초과로 일부만 요약했는지
}
```

---

## 🧪 테스트

```bash
node tests/mock.test.mjs          # 다이어리 오프라인 테스트 (모델 체인·오류·파싱)
node tests/analyze.test.mjs       # 다이어리 실제 API 테스트 (15가지 상황)
node tests/pdf/mock.test.mjs      # 요약 엔진 오프라인 테스트
node tests/pdf/real.test.mjs      # 요약 엔진 실제 API 테스트
npm run test:pdf                  # PDF 추출 + 헤드리스 Chrome(file://) 테스트
```

---

## ⚠️ 알려진 제약 사항

* **API 키 노출:** 빌드된 `index.html` / `index_pdf.html`에는 API 키가 그대로 들어 있습니다. 개인 PC에서만 사용하고 파일을 공유하거나 웹에 올리지 마세요.
* **무료 티어 속도:** 분당 토큰 한도 때문에 긴 PDF는 오래 걸립니다. (14페이지·2.6만 자 한국어 문서 약 90초, 매우 긴 문서는 수 분 이상)
* **OCR 미지원:** 스캔·이미지로만 된 PDF와 비밀번호가 걸린 PDF는 요약할 수 없습니다.
* **복잡한 레이아웃:** 다단 편집·표가 많은 PDF는 텍스트 읽기 순서가 어긋날 수 있습니다.
* **로컬 저장소 한계:** 다이어리 기록은 브라우저에만 저장되어 다른 기기와 동기화되지 않으며, 브라우저 데이터를 지우면 함께 삭제됩니다.
* **테스트 환경:** macOS의 Chrome에서만 검증했습니다. 테스트용 PDF 생성 스크립트는 macOS 기본 글꼴(AppleGothic)을 사용합니다.
