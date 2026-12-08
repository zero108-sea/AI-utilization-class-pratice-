// Node 단위 테스트: node tests/pdf/extract.test.mjs  (legacy pdf.js + 실제 pdf/extract.js)
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const fx = join(here, "fixtures");
if (!existsSync(join(fx, "english.pdf"))) execFileSync("node", [join(here, "make-fixtures.mjs")], { stdio: "inherit" });

const pdfjs = await import(pathToFileURL(join(root, "node_modules/pdfjs-dist/legacy/build/pdf.mjs")));
pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(join(root, "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs")).href;
globalThis.pdfjsLib = pdfjs;
// 브라우저와 같은 경로(인라인 CMap)를 타도록 한글 CMap 주입
const cmapDir = join(root, "node_modules/pdfjs-dist/cmaps");
globalThis.PdfJsAssets = { cmaps: Object.fromEntries(readdirSync(cmapDir).filter(f => /^(Adobe-Korea1-|KSC|UniKS-)/.test(f)).map(f => [f, readFileSync(join(cmapDir, f)).toString("base64")])) };
if (process.env.NO_CMAP) globalThis.PdfJsAssets = { cmaps: {} }; // CMap 없이 한글 CMap 테스트가 실패해야 함을 확인용
await import(pathToFileURL(join(root, "pdf/extract.js")));
const X = globalThis.PdfExtractor;

const file = (name, { type = "application/pdf", as = name } = {}) => new File([readFileSync(join(fx, name))], as, { type });
let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log("  ok  ", name); } catch (e) { fail++; console.log("  FAIL", name, "\n      ", e.message); } }
async function rejects(p, code, msgRe) {
  try { await p; } catch (e) { assert.equal(e.code, code, `code ${e.code}: ${e.message}`); assert.ok(e.userMessage && /[가-힣]/.test(e.userMessage)); if (msgRe) assert.match(e.userMessage, msgRe); return e; }
  assert.fail("expected rejection " + code);
}

await t("english text", async () => {
  const r = await X.extractText(file("english.pdf"));
  assert.equal(r.pages, 1); assert.equal(r.truncated, false); assert.equal(r.imageOnly, false);
  assert.match(r.text, /Transformer/); assert.equal(r.text.split("\n").length, 4); assert.equal(r.charCount, r.text.length);
});
await t("korean embedded font (Identity-H)", async () => {
  const r = await X.extractText(file("korean-embedded.pdf"));
  assert.ok(r.text.includes("인공지능 기반 문서 요약 서비스 설계 보고서"), r.text);
  assert.ok(r.text.includes("개인정보 보호를 위해"));
});
await t("korean non-embedded CID font via inlined CMap (KSCms-UHC-H)", async () => {
  const r = await X.extractText(file("korean-cmap-nonembedded.pdf"));
  assert.ok(r.text.includes("한글 글꼴과 CMap 처리가 올바른지"), r.text);
  assert.ok(r.text.includes("인공지능 기반 문서 요약"));
});
await t("multi-page + progress + page separator", async () => {
  const calls = [];
  const r = await X.extractText(file("multipage-5.pdf"), { onProgress: (p, n) => calls.push([p, n]) });
  assert.equal(r.pages, 5); assert.equal(r.pageTexts.length, 5);
  assert.deepEqual(calls, [[1, 5], [2, 5], [3, 5], [4, 5], [5, 5]]);
  assert.match(r.pageTexts[2], /^\[p3\]/); assert.ok(r.text.includes("\n\n[p2]"));
});
await t("hyphenated line break joined", async () => {
  const r = await X.extractText(file("hyphen.pdf")); assert.match(r.text, /hyphenated word/);
});
await t("100 pages OK", async () => { const r = await X.extractText(file("pages-100.pdf")); assert.equal(r.pages, 100); });
await t("101 pages -> E6 w/ count", () => rejects(X.extractText(file("pages-101.pdf")), "E6", /최대 100페이지까지 지원해요\(현재 101페이지\)/));
await t("over 300k chars -> truncated", async () => {
  const r = await X.extractText(file("long-over-cap.pdf"));
  assert.equal(r.truncated, true); assert.ok(r.charCount <= 300000 && r.charCount > 290000, "charCount " + r.charCount);
  assert.ok(r.pagesProcessed < r.pages || r.pagesProcessed === r.pages); assert.equal(r.text.length, r.charCount);
});
await t("image-only -> E4", () => rejects(X.extractText(file("image-only.pdf")), "E4", /스캔/));
await t("image-only w/ throwOnImageOnly:false -> flag", async () => {
  const r = await X.extractText(file("image-only.pdf"), { throwOnImageOnly: false }); assert.equal(r.imageOnly, true);
});
await t("empty -> E5", () => rejects(X.extractText(file("empty.pdf")), "E5", /비어/));
await t("encrypted -> E3", () => rejects(X.extractText(file("encrypted.pdf")), "E3", /비밀번호/));
await t("corrupt truncated -> E2", () => rejects(X.extractText(file("corrupt-truncated.pdf")), "E2", /손상/));
await t("corrupt garbage -> E2", () => rejects(X.extractText(file("corrupt-garbage.pdf")), "E2"));
await t("text renamed .pdf -> E1", () => rejects(X.extractText(file("fake.pdf")), "E1", /PDF 파일만/));
await t(".txt -> E1", () => rejects(X.extractText(file("notes.txt", { type: "text/plain" })), "E1"));
await t("pdf MIME but no ext + valid header passes validate", async () => { assert.equal(await X.validate(file("english.pdf", { as: "download" })), true); });
await t("ext .pdf but wrong MIME passes (header ok)", async () => { assert.equal(await X.validate(file("english.pdf", { type: "" })), true); });
await t("empty file -> E5", () => rejects(X.validate(new File([], "a.pdf", { type: "application/pdf" })), "E5"));
await t(">20MB -> E6 (no read)", async () => {
  const big = new File([new Uint8Array(20 * 1024 * 1024 + 1)], "big.pdf", { type: "application/pdf" });
  await rejects(X.validate(big), "E6", /20MB 이하만 가능해요/);
});
await t("exactly 20MB w/ header passes size check", async () => {
  const b = new Uint8Array(20 * 1024 * 1024); b.set(Buffer.from("%PDF-1.4")); assert.equal(await X.validate(new File([b], "x.pdf", { type: "application/pdf" })), true);
});
await t("pre-aborted signal -> ABORT", async () => {
  const ac = new AbortController(); ac.abort(); const e = await rejects(X.extractText(file("multipage-5.pdf"), { signal: ac.signal }), "ABORT"); assert.equal(e.name, "AbortError");
});
await t("abort mid-extraction", async () => {
  const ac = new AbortController();
  await rejects(X.extractText(file("pages-100.pdf"), { signal: ac.signal, onProgress: (p) => { if (p === 3) ac.abort(); } }), "ABORT");
});
await t("no pdfjsLib -> E_LIB", async () => {
  const keep = globalThis.pdfjsLib; globalThis.pdfjsLib = undefined;
  try { await rejects(X.extractText(file("english.pdf")), "E_LIB"); } finally { globalThis.pdfjsLib = keep; }
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
