// OpenRouter API smoke test: text (DeepSeek) + image (Gemma).
// Run: node --env-file=.env test-openrouter.mjs

const API_KEY = process.env.OPENROUTER_API_KEY;
if (!API_KEY) {
  console.error('OPENROUTER_API_KEY not set. Run with: node --env-file=.env test-openrouter.mjs');
  process.exit(1);
}

const TEXT_MODEL = process.env.TEXT_MODEL ?? 'deepseek/deepseek-chat-v3.1:free';
const IMAGE_MODEL = process.env.IMAGE_MODEL ?? 'google/gemma-3-27b-it:free';
// Local test image: white background, red circle in the center, blue square top-left.
const IMAGE_PATH = new URL('./test-image.png', import.meta.url);

async function chat(model, content) {
  const started = Date.now();
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model, messages: [{ role: 'user', content }] }),
  });
  const ms = Date.now() - started;
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const msg = data.error?.message ?? res.statusText;
    throw new Error(`HTTP ${res.status} (${ms}ms): ${msg}`);
  }
  return {
    ms,
    model: data.model,
    reply: data.choices?.[0]?.message?.content?.trim(),
    usage: data.usage,
  };
}

async function run(label, model, content) {
  console.log(`\n=== ${label} — ${model} ===`);
  try {
    const r = await chat(model, content);
    console.log(`OK (${r.ms}ms, served by ${r.model})`);
    console.log(`tokens: prompt=${r.usage?.prompt_tokens} completion=${r.usage?.completion_tokens}`);
    console.log(`reply:\n${r.reply}`);
    return true;
  } catch (err) {
    console.log(`FAIL: ${err.message}`);
    return false;
  }
}

const textOk = await run('텍스트 인식', TEXT_MODEL, '대한민국의 수도는 어디인가요? 한 문장으로 답해 주세요.');

// Send the image inline as a base64 data URL (no external host needed).
const { readFile } = await import('node:fs/promises');
const imageDataUrl = `data:image/png;base64,${(await readFile(IMAGE_PATH)).toString('base64')}`;

const imageOk = await run('이미지 인식', IMAGE_MODEL, [
  { type: 'text', text: '이 이미지에 보이는 도형과 색깔을 한국어로 두 문장 이내로 설명해 주세요.' },
  { type: 'image_url', image_url: { url: imageDataUrl } },
]);

console.log(`\n결과: 텍스트 ${textOk ? 'PASS' : 'FAIL'} / 이미지 ${imageOk ? 'PASS' : 'FAIL'}`);
process.exit(textOk && imageOk ? 0 : 1);
