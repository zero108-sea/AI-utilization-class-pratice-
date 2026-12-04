export interface Config {
  apiKey: string | undefined;
  visionModel: string;
  visionFallbackModel: string | null;
  textModel: string;
  textFallbackModel: string | null;
  port: number;
  timeoutMs: number;
  dbPath: string;
}

export const DEFAULT_VISION_MODEL = 'google/gemma-3-27b-it:free';
export const DEFAULT_TEXT_MODEL = 'deepseek/deepseek-chat-v3.1:free';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    apiKey: env.OPENROUTER_API_KEY || undefined,
    visionModel: env.VISION_MODEL || DEFAULT_VISION_MODEL,
    visionFallbackModel: env.VISION_FALLBACK_MODEL || null,
    textModel: env.TEXT_MODEL || DEFAULT_TEXT_MODEL,
    textFallbackModel: env.TEXT_FALLBACK_MODEL || null,
    port: Number(env.PORT) || 8787,
    timeoutMs: Number(env.OPENROUTER_TIMEOUT_MS) || 60_000,
    dbPath: env.DB_PATH || 'data/app.db',
  };
}
