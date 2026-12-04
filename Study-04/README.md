# 🧊 냉장고 레시피

냉장고 사진을 찍으면 AI가 재료를 찾고, 그 재료로 만들 수 있는 레시피를 추천해 주는 웹 앱입니다.

```
📷 사진 올리기  →  🥕 재료 확인·수정  →  🍳 레시피 추천  →  ⭐ 내 레시피에 저장
```

## 주요 기능

| 단계 | 하는 일 |
| --- | --- |
| **1. 재료 인식** | 냉장고 사진에서 재료를 찾아 분류별로 보여 줌. 틀린 건 고치고 빠진 건 직접 추가 |
| **2. 레시피 추천** | 인분·조리 시간·난이도·요리 종류를 골라 레시피 3개 추천. 있는 재료와 사야 할 재료를 나눠 표시 |
| **3. 프로필·저장** | 알레르기·식단을 적어 두면 추천에 반영. 마음에 드는 레시피를 저장하고 메모·별점 남기기 |

## 시작하기

**필요한 것**: Node.js 22.18 이상 (`.ts` 파일을 바로 실행), [OpenRouter](https://openrouter.ai/keys) API 키

```bash
# 1. 패키지 설치
npm install

# 2. 환경 변수 파일 만들기
cp .env.example .env
#    → .env를 열어 OPENROUTER_API_KEY= 뒤에 키 붙여 넣기

# 3. 실행
npm run dev
```

브라우저에서 **http://localhost:5173** 을 엽니다.

## 명령어

| 명령어 | 설명 |
| --- | --- |
| `npm run dev` | 개발 서버 실행 (화면 5173 + API 8787) |
| `npm test` | 전체 테스트 |
| `npm run build` | 배포용 빌드 (+ API 키 노출 검사) |
| `npm start` | 빌드한 앱 실행 (http://localhost:8787) |

## 환경 변수 (`.env`)

| 이름 | 설명 | 기본값 |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | OpenRouter API 키 **(필수)** | — |
| `VISION_MODEL` | 사진 인식 모델 | `google/gemma-3-27b-it:free` |
| `TEXT_MODEL` | 레시피 생성 모델 | `deepseek/deepseek-chat-v3.1:free` |
| `VISION_FALLBACK_MODEL` | 사진 인식 모델이 안 될 때 쓸 모델 | 없음 |
| `TEXT_FALLBACK_MODEL` | 레시피 생성 모델이 안 될 때 쓸 모델 | 없음 |
| `DB_PATH` | 저장 데이터 파일 위치 | `data/app.db` |

> 💡 무료 모델은 종료되거나(404) 혼잡하면(429) 쓸 수 없을 때가 있습니다.
> 그때는 `*_FALLBACK_MODEL`에 적은 모델로 한 번 더 시도합니다.
> 2026년 12월 기준 기본 모델 두 개는 404이고, `nvidia/nemotron-3.5-super-vl:free`가 사진·레시피 둘 다 동작합니다.

## 🔒 API 키 안전 수칙

- `.env`는 git에 올라가지 않도록 `.gitignore`에 등록되어 있습니다. **절대 커밋하지 마세요.**
- 키는 서버만 읽습니다. 브라우저는 우리 서버(`/api`)만 부르고, OpenRouter는 서버가 부릅니다.
- 키 이름에 `VITE_`를 붙이지 마세요. 브라우저 코드에 키가 그대로 들어갑니다.
- 키가 노출된 것 같으면 [OpenRouter](https://openrouter.ai/keys)에서 바로 폐기하고 새로 발급하세요.

## 폴더 구조

```
src/      화면 (React)
server/   API 서버 (OpenRouter 호출, 데이터 저장)
shared/   화면과 서버가 함께 쓰는 타입
data/     저장된 프로필·레시피 (SQLite, git 제외)
```

## 참고

- 로그인 없이 기기별로 프로필을 만듭니다. 개인 학습용으로 내 컴퓨터에서만 실행하세요.
- AI가 만든 레시피입니다. 재료 상태와 알레르기는 직접 한 번 더 확인하세요.
- 기획 문서: [PRD_step1.md](PRD_step1.md) · [PRD_step2.md](PRD_step2.md) · [PRD_step3.md](PRD_step3.md)
