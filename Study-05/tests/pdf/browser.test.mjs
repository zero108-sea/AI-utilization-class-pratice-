// 실제 헤드리스 Chrome에서 file:// 로 빌드된 index_pdf.html 검증 (CDP, 추가 의존성 없음)
// 사전: node build_pdf.mjs && node tests/pdf/make-fixtures.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const page = join(root, "index_pdf.html");
if (!existsSync(page)) { console.error("index_pdf.html 없음: node build_pdf.mjs 먼저"); process.exit(1); }
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(CHROME, [`--remote-debugging-port=${port}`, "--headless=new", "--disable-gpu", "--no-first-run",
  `--user-data-dir=${mkdtempSync(join(tmpdir(), "pdfchrome-"))}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let wsUrl;
for (let i = 0; i < 60 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === "page")?.webSocketDebuggerUrl; } catch {} if (!wsUrl) await sleep(250); }
if (!wsUrl) { chrome.kill(); throw new Error("Chrome CDP 연결 실패"); }
const ws = new WebSocket(wsUrl); await new Promise(r => ws.addEventListener("open", r));
let id = 0; const pending = new Map(); const requests = []; const consoleErrs = [];
ws.addEventListener("message", (m) => { const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(JSON.stringify(d.error))) : res(d.result); }
  else if (d.method === "Network.requestWillBeSent") requests.push(d.params.request.url);
  else if (d.method === "Runtime.exceptionThrown") consoleErrs.push(d.params.exceptionDetails.text + " " + (d.params.exceptionDetails.exception?.description || ""));
});
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Page.enable"); await send("Runtime.enable"); await send("DOM.enable"); await send("Network.enable");
await send("Page.navigate", { url: pathToFileURL(page).href }); await sleep(1500);
const evalJs = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result.value;
// 앱 UI의 입력(#pdf-file)은 변경 시 자동 요약이 시작되므로, 테스트 전용 file input 을 따로 주입한다.
await evalJs(`document.body.appendChild(Object.assign(document.createElement("input"),{type:"file",id:"file"})),1`);

// 페이지 내에서 직접 extractText 호출 (File 은 setFileInputFiles 로 만든 input.files 에서 획득)
async function run(name, opts = "{}") {
  const { root: r } = await send("DOM.getDocument");
  const { nodeId } = await send("DOM.querySelector", { nodeId: r.nodeId, selector: "#file" });
  await send("DOM.setFileInputFiles", { nodeId, files: [join(here, "fixtures", name)] });
  return evalJs(`(async()=>{ const f=document.getElementById('file').files[0]; const t0=performance.now(); const prog=[];
    try{ const r=await PdfExtractor.extractText(f,Object.assign({onProgress:(p,n)=>prog.push(p+'/'+n)},${opts}));
      return {ok:true,ms:Math.round(performance.now()-t0),pages:r.pages,text:r.text,trunc:r.truncated,imageOnly:r.imageOnly,prog:prog.length};
    }catch(e){ return {ok:false,code:e.code,msg:e.userMessage,detail:e.message}; } })()`);
}
let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log("  ok  ", name); } catch (e) { fail++; console.log("  FAIL", name, "-", e.message); } }

await t("globals present (pdfjsLib, PdfExtractor, worker blob URL, CMaps)", async () => {
  const g = await evalJs(`({lib:typeof pdfjsLib.getDocument, ex:typeof PdfExtractor.extractText, w:pdfjsLib.GlobalWorkerOptions.workerSrc.slice(0,5), cm:Object.keys(PdfJsAssets.cmaps).length, origin:location.protocol})`);
  assert.deepEqual([g.lib, g.ex, g.w, g.origin], ["function", "function", "blob:", "file:"]); assert.ok(g.cm > 10);
});
await t("english", async () => { const r = await run("english.pdf"); assert.ok(r.ok && /Transformer/.test(r.text), JSON.stringify(r)); });
await t("korean embedded", async () => { const r = await run("korean-embedded.pdf"); assert.ok(r.ok && r.text.includes("인공지능 기반 문서 요약 서비스"), JSON.stringify(r)); });
await t("korean non-embedded (CMap, file://)", async () => { const r = await run("korean-cmap-nonembedded.pdf"); assert.ok(r.ok && r.text.includes("한글 글꼴과 CMap 처리가 올바른지"), JSON.stringify(r)); });
await t("multipage progress", async () => { const r = await run("multipage-5.pdf"); assert.ok(r.ok && r.pages === 5 && r.prog === 5, JSON.stringify(r)); });
await t("100 pages timing < 5s", async () => { const r = await run("pages-100.pdf"); assert.ok(r.ok && r.pages === 100, JSON.stringify(r)); console.log("        100p ms:", r.ms); assert.ok(r.ms < 5000); });
await t("truncate >300k", async () => { const r = await run("long-over-cap.pdf"); assert.ok(r.ok && r.trunc && r.text.length <= 300000, JSON.stringify({ ...r, text: r.text?.length })); });
for (const [f, code] of [["pages-101.pdf", "E6"], ["image-only.pdf", "E4"], ["empty.pdf", "E5"], ["encrypted.pdf", "E3"], ["corrupt-truncated.pdf", "E2"], ["corrupt-garbage.pdf", "E2"], ["fake.pdf", "E1"]])
  await t(`${f} -> ${code}`, async () => { const r = await run(f); assert.ok(!r.ok && r.code === code && r.msg, JSON.stringify(r)); });
await t("abort mid-extraction", async () => {
  const { root: r } = await send("DOM.getDocument"); const { nodeId } = await send("DOM.querySelector", { nodeId: r.nodeId, selector: "#file" });
  await send("DOM.setFileInputFiles", { nodeId, files: [join(here, "fixtures", "pages-100.pdf")] });
  const v = await evalJs(`(async()=>{const ac=new AbortController();try{await PdfExtractor.extractText(document.getElementById('file').files[0],{signal:ac.signal,onProgress:p=>{if(p===3)ac.abort()}});return 'no-abort'}catch(e){return e.code}})()`);
  assert.equal(v, "ABORT");
});
await t("ran in a real Web Worker (fake-worker fallback would define globalThis.pdfjsWorker on main thread)", async () => {
  assert.equal(await evalJs("typeof globalThis.pdfjsWorker"), "undefined");
});
await t("broken worker -> falls back to main-thread worker and still extracts", async () => {
  await evalJs(`globalThis.__orig=PdfJsWorkerFactory; PdfJsWorkerFactory=()=>new Worker(URL.createObjectURL(new Blob(['throw new Error("x")'])))`);
  const r = await run("english.pdf"); await evalJs(`PdfJsWorkerFactory=globalThis.__orig`);
  assert.ok(r.ok && /Transformer/.test(r.text), JSON.stringify(r));
});
await t("no network requests besides file:/blob:/data:", async () => {
  const bad = requests.filter(u => !/^(file|blob|data|about):/.test(u)); assert.deepEqual(bad, []);
});
await t("no uncaught page exceptions", async () => assert.deepEqual(consoleErrs, []));

ws.close(); chrome.kill();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
