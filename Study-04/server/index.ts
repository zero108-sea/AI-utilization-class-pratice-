import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db.ts';

const config = loadConfig();
if (!config.apiKey) {
  console.warn('[api] OPENROUTER_API_KEY is not set. Start with: node --env-file=.env server/index.ts');
}

const db = openDb(config.dbPath);
const app = createApp({ config, db });

// In production the API server also serves the built frontend.
if (process.env.NODE_ENV === 'production') {
  app.use('/*', serveStatic({ root: './dist' }));
  app.get('*', serveStatic({ path: './dist/index.html' }));
}

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`[api] listening on http://localhost:${info.port}`);
  const fallback = (m: string | null) => (m ? ` (fallback: ${m})` : '');
  console.log(`[api] vision model: ${config.visionModel}${fallback(config.visionFallbackModel)}`);
  console.log(`[api] text model:   ${config.textModel}${fallback(config.textFallbackModel)}`);
  console.log(`[api] database:     ${config.dbPath}`);
});
