# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Fridge-photo recipe app (Korean UI). Built in three stages, each specified in its own PRD:
`PRD_step1.md` (photo → ingredient list), `PRD_step2.md` (ingredients → recipes via text model), `PRD_step3.md` (device-local profiles + saved recipes in SQLite). All three are implemented. Read the relevant PRD before changing behavior; API shapes, error codes and acceptance criteria are defined there.

`Study-04` lives inside the `VibeCoding` git repo (repo root is the parent directory).

## Commands

```bash
npm run dev          # API server (:8787, node --watch) + Vite (:5173, proxies /api) together
npm test             # vitest run (all tests)
npx vitest run server/app.test.ts          # one file
npx vitest run -t "retries once"           # one test by name
npm run typecheck    # tsc -b (app + node projects)
npm run build        # tsc -b, vite build, then scripts/check-bundle-secrets.mjs
npm start            # production: API server also serves dist/
node --env-file=.env test-openrouter.mjs   # raw OpenRouter smoke test (TEXT_MODEL / IMAGE_MODEL env overrides)
```

## Architecture

- **Browser never talks to OpenRouter.** Flow is `src/` (React) → `/api/*` (Hono server in `server/`) → OpenRouter. `OPENROUTER_API_KEY` is read only by the server from `.env`. Never add a `VITE_`-prefixed key; `npm run build` fails if the key or its name appears in `dist/`.
- **Server runs TypeScript directly** via Node's type stripping (`node server/index.ts`, no build step). Consequences: imports must use explicit `.ts` extensions, and only erasable syntax is allowed (no enums, no constructor parameter properties) — enforced by `erasableSyntaxOnly` in both tsconfigs.
- `shared/types.ts` holds every API contract (request/response shapes, `ErrorCode`, enums); `shared/names.ts` is the loose ingredient-name matcher used both for server rules and client allergy warnings.
- `server/app.ts` `createApp({ config, db, fetchImpl })` registers all routes; `server/index.ts` only wires real config/DB and listens. Tests call `app.request()` with a mocked `fetchImpl` and `openDb(':memory:')` — no network, no files.
- Every OpenRouter call sends `reasoning: { enabled: false }`. Reasoning models (nemotron) otherwise spend ~5k tokens thinking (80s+), blowing the 60s timeout; with it off, vision ≈3s and recipes ≈13s.
- `server/openrouter.ts`: `chat()` maps upstream failures to `ApiError` (404→503 `MODEL_UNAVAILABLE`, 429→429 `RATE_LIMITED`, timeout→504 `TIMEOUT`, and errors inside a 200 body). `chatWithFallback()` retries once with the fallback model only on 404/429.
- Model output is never trusted as-is. `server/parse.ts` `parseModelJson()` strips code fences and slices the outermost `{…}`. `server/recognize.ts` normalizes ingredients. `server/recipes.ts` `normalizeRecipes()` recomputes `have` from the pantry (basic seasonings count as owned), assigns ids server-side, and drops recipes that break time/difficulty/cuisine/missing-ingredient limits or contain a profile allergen. `POST /api/recipes` re-asks the model once if nothing survives, then returns 422 `NO_RECIPES`. Prompts ask for 4 recipes so one can be dropped.
- Step 3 storage: `server/db.ts` (Node built-in `node:sqlite`, schema created on open, FKs on so deleting a profile cascades to saved recipes), `server/profiles.ts` (validation + repository). No auth: the browser keeps profile ids in localStorage (`src/lib/useProfiles.ts`) and drops ids the server returns 404 for.
- Error responses are `{ error: { code, message, fields? } }`; the client (`src/lib/api.ts`) maps `code` to Korean user-facing text. Server logs must not include the API key, image base64, or profile data such as allergies.
- Client: hash router (`src/lib/router.ts`, routes `#/`, `#/recipes[/:id]`, `#/saved[/:id]`, `#/profile[/new]`), pages in `src/pages/`, cross-page state in `App.tsx`. Step 1/2 state persists in sessionStorage, profile ids in localStorage (keys in `src/lib/storage.ts`).
- `src/lib/context.tsx` `ServicesProvider` injects `api` and `resize` (canvas isn't available in jsdom). UI tests use `src/test/fakeApi.ts`, an in-memory fake of the whole API.
- Tests: default vitest environment is `node`; React tests opt into jsdom with a `// @vitest-environment jsdom` docblock.

## Models / environment

Env vars: `VISION_MODEL`, `VISION_FALLBACK_MODEL`, `TEXT_MODEL`, `TEXT_FALLBACK_MODEL`, `DB_PATH` (default `data/app.db`, gitignored), `PORT`, `OPENROUTER_TIMEOUT_MS` — see `.env.example`. As of 2026-12-04 the PRD's default free models (`google/gemma-3-27b-it:free`, `deepseek/deepseek-chat-v3.1:free`) return 404; `.env` sets `nvidia/nemotron-3.5-super-vl:free` as both fallbacks, so every real call currently goes 404 → fallback. `google/gemma-4-31b-it:free` works but often returns 429.

## Visual design

UI metaphor is a fridge interior: ingredient categories are glass shelves, owned ingredients are masking-tape labels, to-buy items are dashed shopping slips, recipe cards are notes held by a magnet (`src/styles.css` tokens at top). Fonts: Do Hyeon (display), Gowun Dodum (body).
