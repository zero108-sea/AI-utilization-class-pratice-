import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { ErrorResponse, RecipesResponse, RecognizeResponse } from '../shared/types.ts';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { ApiError } from './errors.ts';
import { chatWithFallback } from './openrouter.ts';
import { parseModelJson } from './parse.ts';
import * as profiles from './profiles.ts';
import { buildRecipeMessages, normalizeRecipes, validateRecipesInput } from './recipes.ts';
import { buildRecognizeMessages, normalizeIngredients, validateImageDataUrl } from './recognize.ts';

export const MAX_BODY_BYTES = 5 * 1024 * 1024;
const MAX_JSON_BYTES = 256 * 1024;

export interface AppDeps {
  config: Config;
  db: Db;
  fetchImpl?: typeof fetch;
}

function errorBody(err: ApiError): ErrorResponse {
  return { error: { code: err.code, message: err.message, ...(err.fields && { fields: err.fields }) } };
}

async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<unknown> {
  return c.req.json().catch(() => null);
}

export function createApp({ config, db, fetchImpl }: AppDeps) {
  const app = new Hono();

  function requireKey(): string {
    if (!config.apiKey) throw new ApiError(500, 'SERVER_MISCONFIGURED', 'OPENROUTER_API_KEY is not set');
    return config.apiKey;
  }

  app.onError((err, c) => {
    if (err instanceof ApiError) {
      // Log code and message only: never request bodies (images, allergies) or the API key.
      console.error(`[api] ${c.req.method} ${c.req.path} -> ${err.status} ${err.code}: ${err.message}`);
      return c.json(errorBody(err), err.status as ContentfulStatusCode);
    }
    console.error(`[api] ${c.req.method} ${c.req.path} -> 500`, err instanceof Error ? err.message : err);
    return c.json(errorBody(new ApiError(500, 'UPSTREAM_ERROR', 'Unexpected server error')), 500);
  });

  const jsonLimit = bodyLimit({
    maxSize: MAX_JSON_BYTES,
    onError: () => {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Request body is too large');
    },
  });

  // ---------- Step 1: recognize ingredients from a photo ----------

  app.post(
    '/api/recognize',
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: () => {
        throw new ApiError(400, 'INVALID_IMAGE', 'Request body is larger than 5MB');
      },
    }),
    async (c) => {
      const apiKey = requireKey();
      const body = (await readJson(c)) as { image?: unknown } | null;
      const image = validateImageDataUrl(body?.image);

      const result = await chatWithFallback(config.visionModel, config.visionFallbackModel, {
        apiKey,
        messages: buildRecognizeMessages(image),
        timeoutMs: config.timeoutMs,
        temperature: 0.2,
        fetchImpl,
      });

      const ingredients = normalizeIngredients(parseModelJson(result.content));
      return c.json<RecognizeResponse>({ ingredients, model: result.model });
    },
  );

  // ---------- Step 2: generate recipes ----------

  app.post('/api/recipes', jsonLimit, async (c) => {
    const apiKey = requireKey();
    const input = validateRecipesInput(await readJson(c));
    const profile = input.profileId ? profiles.getProfile(db, input.profileId) : null;
    const rules = {
      pantry: input.ingredients,
      options: input.options,
      excludeTitles: input.excludeTitles,
      allergies: profile?.allergies ?? [],
    };

    // If every recipe breaks the rules, ask once more before giving up.
    for (let attempt = 1; attempt <= 2; attempt++) {
      const result = await chatWithFallback(config.textModel, config.textFallbackModel, {
        apiKey,
        messages: buildRecipeMessages(input, profile),
        timeoutMs: config.timeoutMs,
        temperature: 0.7,
        fetchImpl,
      });
      const recipes = normalizeRecipes(parseModelJson(result.content), rules);
      if (recipes.length > 0) return c.json<RecipesResponse>({ recipes, model: result.model });
      console.warn(`[api] /api/recipes attempt ${attempt}: no recipe passed the rules`);
    }
    throw new ApiError(422, 'NO_RECIPES', 'No recipe matched the conditions');
  });

  // ---------- Step 3: profiles and saved recipes ----------

  app.post('/api/profiles', jsonLimit, async (c) => {
    const input = profiles.validateProfileInput(await readJson(c), false);
    return c.json({ profile: profiles.createProfile(db, input) }, 201);
  });

  app.get('/api/profiles/:profileId', (c) => c.json({ profile: profiles.getProfile(db, c.req.param('profileId')) }));

  app.patch('/api/profiles/:profileId', jsonLimit, async (c) => {
    const patch = profiles.validateProfileInput(await readJson(c), true);
    return c.json({ profile: profiles.updateProfile(db, c.req.param('profileId'), patch) });
  });

  app.delete('/api/profiles/:profileId', (c) => {
    profiles.deleteProfile(db, c.req.param('profileId'));
    return c.body(null, 204);
  });

  app.get('/api/profiles/:profileId/recipes', (c) => {
    const recipes = profiles.listSaved(db, c.req.param('profileId'), {
      q: c.req.query('q'),
      cuisine: c.req.query('cuisine'),
    });
    return c.json({ recipes });
  });

  app.post('/api/profiles/:profileId/recipes', jsonLimit, async (c) => {
    const recipe = profiles.validateRecipe(await readJson(c));
    const { created, saved } = profiles.saveRecipe(db, c.req.param('profileId'), recipe);
    return c.json({ saved }, created ? 201 : 200);
  });

  app.get('/api/profiles/:profileId/recipes/:recipeId', (c) =>
    c.json({ saved: profiles.getSaved(db, c.req.param('profileId'), c.req.param('recipeId')) }),
  );

  app.patch('/api/profiles/:profileId/recipes/:recipeId', jsonLimit, async (c) => {
    const patch = profiles.validateSavedPatch(await readJson(c));
    return c.json({ saved: profiles.updateSaved(db, c.req.param('profileId'), c.req.param('recipeId'), patch) });
  });

  app.delete('/api/profiles/:profileId/recipes/:recipeId', (c) => {
    profiles.deleteSaved(db, c.req.param('profileId'), c.req.param('recipeId'));
    return c.body(null, 204);
  });

  app.all('/api/*', () => {
    throw new ApiError(404, 'NOT_FOUND', 'No such API route');
  });

  return app;
}
