// 실제 서버 대상 에지 테스트: CORS(Origin: null), 잘못된 키(401), 존재하지 않는 모델 → 체인 폴백(404)
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const key = readFileSync(new URL("../.env", import.meta.url), "utf8").match(/^GROQ_API_KEY\s*=\s*(.*)$/m)[1].trim().replace(/^["']|["']$/g, "");
const raw = readFileSync(new URL("../src/diary-ai.js", import.meta.url), "utf8");
const URL_ = "https://api.groq.com/openai/v1/chat/completions";
function load(k, patch) {
  let src = raw.split("__GROQ_API_KEY__").join(k); if (patch) src = patch(src);
  const g = { fetch, AbortController, setTimeout, clearTimeout, Date }; g.globalThis = g; vm.createContext(g); vm.runInContext(src, g); return g.DiaryAI;
}
// CORS preflight + 실제 POST (file:// 은 Origin: null)
const pre = await fetch(URL_, { method: "OPTIONS", headers: { Origin: "null", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type" } });
console.log("preflight", pre.status, "allow-origin:", pre.headers.get("access-control-allow-origin"), "allow-headers:", pre.headers.get("access-control-allow-headers"));
assert.ok(pre.status < 300); assert.ok(["*", "null"].includes(pre.headers.get("access-control-allow-origin")));
const post = await fetch(URL_, { method: "POST", headers: { Origin: "null", Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify({ model: "openai/gpt-oss-20b", max_tokens: 20, messages: [{ role: "user", content: "hi" }] }) });
console.log("POST", post.status, "allow-origin:", post.headers.get("access-control-allow-origin")); assert.equal(post.status, 200);
// 잘못된 키
await assert.rejects(load("gsk_invalidinvalidinvalid").analyze("기뻐"), e => { console.log("bad key ->", e.code, e.userMessage); return e.code === "AUTH"; });
// 첫 모델이 없는 모델(404)이어도 다음 모델로 폴백
const D = load(key, s => s.replace('"openai/gpt-oss-120b",', '"openai/does-not-exist",'));
const t0 = Date.now(); const r = await D.analyze("오늘 비가 와서 기분이 차분해요");
console.log("fallback chain ->", JSON.stringify(r), Date.now() - t0, "ms");
console.log("REAL EDGE PASSED");
