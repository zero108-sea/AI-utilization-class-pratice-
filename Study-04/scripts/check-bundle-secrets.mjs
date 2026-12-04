// Fails the build if the OpenRouter API key ended up in the browser bundle.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const envText = await readFile('.env', 'utf8').catch(() => '');
const key = /^OPENROUTER_API_KEY=(.*)$/m.exec(envText)?.[1]?.trim().replace(/^["']|["']$/g, '');

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

const leaks = [];
for await (const file of walk('dist')) {
  const text = await readFile(file, 'utf8');
  if ((key && text.includes(key)) || /sk-or-v1-[0-9a-f]{16,}/.test(text) || text.includes('OPENROUTER_API_KEY')) {
    leaks.push(file);
  }
}

if (leaks.length) {
  console.error(`[check-bundle-secrets] API key or key name found in: ${leaks.join(', ')}`);
  process.exit(1);
}
console.log('[check-bundle-secrets] OK: no API key in dist/');
