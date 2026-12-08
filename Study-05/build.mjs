// Node 빌드 스크립트: .env의 키를 주입해 단일 index.html 생성 (의존성 없음)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const envPath = join(root, ".env");
if (!existsSync(envPath)) { console.error("[build] .env 파일이 없습니다. .env.example을 참고해 GROQ_API_KEY를 설정하세요."); process.exit(1); }

let key = "";
for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith("#")) continue;
  const m = t.match(/^(?:export\s+)?GROQ_API_KEY\s*=\s*(.*)$/);
  if (m) key = m[1].trim().replace(/^(['"])(.*)\1$/, "$2");
}
if (!key) { console.error("[build] .env에 GROQ_API_KEY가 비어 있거나 없습니다."); process.exit(1); }

const script = readFileSync(join(root, "src/diary-ai.js"), "utf8").split("__GROQ_API_KEY__").join(key);
const tpl = readFileSync(join(root, "src/index.template.html"), "utf8");
const MARK = "<!-- DIARY_AI_SCRIPT -->";
if (!tpl.includes(MARK)) { console.error(`[build] 템플릿에 ${MARK} 마커가 없습니다.`); process.exit(1); }
const out = tpl.split(MARK).join(`<script>\n${script.replace(/<\/script/gi, "<\\/script")}\n</script>`);
writeFileSync(join(root, "index.html"), out);
console.log(`[build] index.html 생성 완료 (${out.length} bytes)`);
