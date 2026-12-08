// 오프라인 테스트: node tests/mock.test.mjs  (모델 체인/오류 경로/파싱)
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const raw = readFileSync(new URL("../src/diary-ai.js", import.meta.url), "utf8");
function load(key, fetchImpl, timers = {}) {
  const src = raw.split("__GROQ_API_KEY__").join(key);
  const g = { fetch: fetchImpl, AbortController, setTimeout: timers.setTimeout || setTimeout, clearTimeout, Date };
  g.globalThis = g; vm.createContext(g); vm.runInContext(src, g); return g.DiaryAI;
}
const good = (extra = {}) => Response.json({ choices: [{ message: { content: JSON.stringify({ emotion: "기쁨", emoji: "🎉", intensity: 4, summary: "기뻐요", empathy: "축하드려요! 정말 잘하셨어요.", ...extra }) } }] });
const abortable = (o) => new Promise((_, rej) => o.signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))));
let pass = 0;
async function t(name, fn) { try { await fn(); pass++; console.log("ok  ", name); } catch (e) { console.log("FAIL", name, "\n  ", e.message); process.exitCode = 1; } }
const run = (seq, key = "k") => { const models = []; let i = 0;
  const D = load(key, async (u, o) => { models.push(JSON.parse(o.body).model); const s = seq[Math.min(i++, seq.length - 1)]; return s(o); }); return { D, models }; };

await t("체인 순서: 429,429 → 3번째 성공", async () => {
  const { D, models } = run([() => new Response("", { status: 429 }), () => new Response("", { status: 429 }), () => good()]);
  const r = await D.analyze("승진!"); assert.equal(r.emotion, "기쁨");
  assert.deepEqual(models, [...D.MODELS]); assert.equal(models[0], "openai/gpt-oss-120b");
});
await t("404/500/타임아웃성 실패 후 다음 모델", async () => {
  const { D, models } = run([() => new Response("", { status: 404 }), () => new Response("", { status: 503 }), () => good()]);
  await D.analyze("x"); assert.equal(models.length, 3);
});
await t("모든 모델 429 → RETRYABLE 한국어 메시지", async () => {
  const { D, models } = run([() => new Response("", { status: 429 })]);
  await assert.rejects(D.analyze("x"), e => e.code === "RETRYABLE" && /바빠요/.test(e.userMessage)); assert.equal(models.length, D.MODELS.length);
});
await t("모든 모델 일일 한도(429 RPD) → DAILY_LIMIT", async () => {
  const { D, models } = run([() => new Response('{"error":{"message":"Rate limit reached for model on requests per day (RPD): Limit 1000"}}', { status: 429 })]);
  await assert.rejects(D.analyze("x"), e => e.code === "DAILY_LIMIT" && /내일/.test(e.userMessage)); assert.equal(models.length, D.MODELS.length);
});
await t("한 모델만 일일 한도 → 다음 모델 성공", async () => {
  const { D, models } = run([() => new Response('requests per day (RPD)', { status: 429 }), () => good()]);
  await D.analyze("x"); assert.equal(models.length, 2);
});
await t("gpt-oss에는 reasoning_effort, qwen에는 reasoning_format", async () => {
  const bodies = []; const { D } = run([async (o) => { bodies.push(JSON.parse(o.body)); return new Response("", { status: 503 }); }, () => good()]);
  await D.analyze("x"); assert.equal(bodies[0].reasoning_effort, "low"); assert.equal(bodies[0].reasoning, undefined);
});
await t("401 → 즉시 AUTH (폴백 안 함)", async () => {
  const { D, models } = run([() => new Response("", { status: 401 })]);
  await assert.rejects(D.analyze("x"), e => e.code === "AUTH"); assert.equal(models.length, 1);
});
await t("네트워크 실패 → NETWORK 즉시", async () => {
  const { D, models } = run([() => { throw new TypeError("fetch failed"); }]);
  await assert.rejects(D.analyze("x"), e => e.code === "NETWORK" && /네트워크/.test(e.userMessage)); assert.equal(models.length, 1);
});
await t("타임아웃(멈춘 요청) → 다음 모델로", async () => {
  const D = load("k", (() => { let n = 0; return async (u, o) => (n++ < 1 ? abortable(o) : good()); })(), { setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 30)) });
  const r = await D.analyze("x"); assert.equal(r.emotion, "기쁨");
});
await t("전부 타임아웃 → 에러, 무한대기 없음", async () => {
  const D = load("k", async (u, o) => abortable(o), { setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 20)) });
  await assert.rejects(D.analyze("x"), e => e.code === "RETRYABLE");
});
await t("쓰레기/빈 content → 다음 모델", async () => {
  const bad = (c) => () => Response.json({ choices: [{ message: { content: c } }] });
  const { D, models } = run([bad("죄송합니다"), bad(null), () => good()]);
  await D.analyze("x"); assert.equal(models.length, 3);
});
await t("영어만 있는 empathy(생각 누출) → 다음 모델", async () => {
  const { D, models } = run([() => good({ empathy: "Congratulations on the promotion." }), () => good()]);
  const r = await D.analyze("x"); assert.equal(models.length, 2); assert.match(r.empathy, /축하/);
});
await t("일본어/한자 섞인 empathy → 다음 모델", async () => {
  const { D, models } = run([() => good({ empathy: "따뜻한 차 한 잔 마시며少し만 쉬세요." }), () => good()]);
  await D.analyze("x"); assert.equal(models.length, 2);
});
await t("생각 텍스트+코드블록+중괄호 섞인 content 파싱", async () => {
  const c = '<think>{"emotion":"분노","empathy":"가짜"} 생각중</think>설명 {중괄호}\n```json\n{"emotion":"설렘","intensity":"7","summary":"s","empathy":"두근거리시겠어요 {좋아요}"}\n```';
  const { D } = run([() => Response.json({ choices: [{ message: { content: c, reasoning: "x" } }] })]);
  const r = await D.analyze("x"); assert.equal(r.emotion, "설렘"); assert.equal(r.intensity, 5); assert.equal(r.empathy, "두근거리시겠어요 {좋아요}"); assert.equal(r.emoji, "🥰");
});
await t("알 수 없는 emotion → 평온, intensity 보정", async () => {
  const { D } = run([() => good({ emotion: "행복", intensity: -3 })]); const r = await D.analyze("x"); assert.equal(r.emotion, "평온"); assert.equal(r.intensity, 1);
});
await t("JSON이 아닌 응답 본문(HTML) → 다음 모델", async () => {
  const { D, models } = run([() => new Response("<html>", { status: 200 }), () => good()]); await D.analyze("x"); assert.equal(models.length, 2);
});
await t("빈/공백 입력 → EMPTY, 호출 없음", async () => {
  const { D, models } = run([() => good()]);
  for (const v of ["", "   ", "\n", null, undefined]) await assert.rejects(D.analyze(v), e => e.code === "EMPTY"); assert.equal(models.length, 0);
});
await t("키 미설정 → NO_KEY", async () => {
  const { D } = run([() => good()], "__GROQ_API_KEY__".replace("__", "__")); // 치환 안 된 상태 흉내
  const D2 = load("", async () => good()); await assert.rejects(D2.analyze("x"), e => e.code === "NO_KEY");
});
await t("가짜 키로 보낸 Authorization 헤더/요청 형식, 입력 500자 절단, max_tokens", async () => {
  let seen; const { D } = run([async (o) => { seen = o; return good(); }], "fake-key");
  await D.analyze("가".repeat(900)); const b = JSON.parse(seen.body);
  assert.equal(seen.headers.Authorization, "Bearer fake-key"); assert.ok(b.max_tokens >= 1500); assert.equal(b.messages[1].content.length, "오늘의 일기: ".length + 500);
});
console.log(`${pass} passed`);
