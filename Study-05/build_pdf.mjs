// Node 빌드 스크립트: pdf.js(+worker, 한글 CMap) 인라인 + 키 주입 -> 단일 index_pdf.html
// 의존성: pdfjs-dist (npm). 키는 출력하지 않는다.
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const fail = (m) => { console.error(`[build_pdf] ${m}`); process.exit(1); };
const read = (p) => readFileSync(join(root, p), "utf8");

// 1) .env 에서 키 읽기
const envPath = join(root, ".env");
if (!existsSync(envPath)) fail(".env 파일이 없습니다. .env.example을 참고해 GROQ_API_KEY를 설정하세요.");
let key = "";
for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith("#")) continue;
  const m = t.match(/^(?:export\s+)?GROQ_API_KEY\s*=\s*(.*)$/);
  if (m) key = m[1].trim().replace(/^(['"])(.*)\1$/, "$2");
}
if (!key) fail(".env에 GROQ_API_KEY가 비어 있거나 없습니다.");

// 2) pdf.js (표준 minified ESM 빌드). 사용하는 pdfjs-dist 는 npm 설치본.
const pdfDir = join(root, "node_modules/pdfjs-dist");
if (!existsSync(pdfDir)) fail("pdfjs-dist가 없습니다. `npm install` 을 먼저 실행하세요.");
const version = JSON.parse(readFileSync(join(pdfDir, "package.json"), "utf8")).version;

// 메인 라이브러리: ESM -> 전역 pdfjsLib (IIFE로 감싸 전역 오염 방지). export{a as b,c} -> {b:a,c}
let lib = readFileSync(join(pdfDir, "build/pdf.min.mjs"), "utf8");
const exp = lib.match(/export\s*\{([^}]*)\}\s*;?\s*(?:\/\/# sourceMappingURL=.*)?\s*$/);
if (!exp) fail("pdf.min.mjs의 export 구문을 찾지 못했습니다(pdfjs-dist 버전 변경?).");
const props = exp[1].split(",").map(s => s.trim()).filter(Boolean).map(s => {
  const m = s.match(/^(\S+)\s+as\s+(\S+)$/);
  return m ? `${m[2]}:${m[1]}` : s;
});
lib = lib.slice(0, exp.index).replace(/import\.meta\.url/g, '""') + `\nglobalThis.pdfjsLib={${props.join(",")}};`;
if (/\bimport\.meta\b|^\s*import\s/m.test(lib)) fail("pdf.js 라이브러리에 클래식 스크립트에서 쓸 수 없는 구문이 남아 있습니다.");

// Worker: 모듈 워커로 Blob URL 실행 (문자열 리터럴로 넣어 </script, <!-- 안전)
// 클래식 워커로 실행(null origin의 file:// 에서 모듈 Blob 워커가 로드되지 않는 환경 대비): export 제거, import.meta.url 치환
let workerSrc = readFileSync(join(pdfDir, "build/pdf.worker.min.mjs"), "utf8");
const wexp = workerSrc.match(/export\s*\{[^}]*\}\s*;?\s*(?:\/\/# sourceMappingURL=.*)?\s*$/);
if (!wexp) fail("pdf.worker.min.mjs의 export 구문을 찾지 못했습니다.");
workerSrc = workerSrc.slice(0, wexp.index).replace(/import\.meta\.url/g, '""');
if (/\bimport\.meta\b/.test(workerSrc)) fail("worker에 import.meta가 남아 있습니다.");
const jsStr = (s) => JSON.stringify(s).replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");

// 한글 CMap (file:// 에서는 fetch 불가 -> base64 인라인). 일본어/중국어 CMap은 용량상 제외.
const KOREAN = /^(Adobe-Korea1-|KSC|UniKS-)/;
const cmapDir = join(pdfDir, "cmaps");
const cmaps = {};
for (const f of readdirSync(cmapDir).filter(f => f.endsWith(".bcmap") && KOREAN.test(f))) {
  cmaps[f] = readFileSync(join(cmapDir, f)).toString("base64");
}

const bootstrap = `
(function(){
  var L = globalThis.pdfjsLib;
  var src = ${jsStr(workerSrc)};
  var url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));             // 클래식 Worker용
  // 메인스레드 폴백(가짜 워커)은 pdf.js가 import(workerSrc)로 불러오므로 export가 있는 모듈 버전 별도 필요
  L.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([src + "\\nexport { WorkerMessageHandler };"], { type: "text/javascript" }));
  // file:// 은 origin이 "null"이라 pdf.js의 workerSrc 경로는 래퍼 import에서 실패 -> 가짜(메인스레드) 워커로 떨어진다.
  // 그래서 클래식 Worker를 직접 만들어 PDFWorker({port})로 넘긴다. (extract.js가 사용)
  globalThis.PdfJsWorkerFactory = function () { return new Worker(url); };
  globalThis.PdfJsAssets = { cmaps: ${JSON.stringify(cmaps)} };
})();`;

// 3) 조립
const parts = [];
const addScript = (label, code) => parts.push(`<script>\n/* ${label} */\n${code.replace(/<\/script/gi, "<\\/script")}\n</script>`);
addScript(`pdf.js v${version} (Apache-2.0, (c) Mozilla Foundation) - https://github.com/mozilla/pdf.js`, lib);
addScript("pdf.js worker + Korean CMaps bootstrap", bootstrap);
addScript("pdf/extract.js", read("pdf/extract.js"));
if (existsSync(join(root, "pdf/summarize.js"))) {
  addScript("pdf/summarize.js", read("pdf/summarize.js").split("__GROQ_API_KEY__").join(key));
} else {
  console.warn("[build_pdf] 경고: pdf/summarize.js 가 아직 없어 건너뜁니다.");
}

const tpl = read("pdf/index_pdf.template.html");
const MARK = "<!-- PDF_LIBS -->";
if (!tpl.includes(MARK)) fail(`템플릿에 ${MARK} 마커가 없습니다.`);
// 템플릿 자체에 키 자리표시자가 있어도 치환
const out = tpl.split(MARK).join(parts.join("\n")).split("__GROQ_API_KEY__").join(key);
writeFileSync(join(root, "index_pdf.html"), out);
console.log(`[build_pdf] index_pdf.html 생성 완료 (${(out.length / 1024 / 1024).toFixed(2)} MB, pdf.js ${version}, CMap ${Object.keys(cmaps).length}개)`);
