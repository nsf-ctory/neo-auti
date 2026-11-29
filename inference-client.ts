import { GoogleGenAI } from '@google/genai';

export type InferenceProvider = 'gemini' | 'vertex';

export function resolveInferenceProvider(
  env: NodeJS.ProcessEnv = process.env
): InferenceProvider {
  return env.GEMINI_LIVE_PROVIDER?.trim().toLowerCase() === 'vertex'
    ? 'vertex'
    : 'gemini';
}

export function createInferenceClient(
  env: NodeJS.ProcessEnv = process.env
): GoogleGenAI {
  if (resolveInferenceProvider(env) === 'vertex') {
    const project = env.GOOGLE_CLOUD_PROJECT?.trim();
    if (!project) {
      throw new Error('GOOGLE_CLOUD_PROJECT is required for Vertex Live');
    }
    return new GoogleGenAI({
      vertexai: true,
      project,
      location: env.GOOGLE_CLOUD_LOCATION?.trim() || 'us-central1',
    });
  }

  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY environment variable is missing');
  }

  // Explicitly lock vertexai: false so ambient GOOGLE_CLOUD_* / GOOGLE_GENAI_USE_* env vars never hijack API-key mode.
  return new GoogleGenAI({
    vertexai: false,
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'neo-auti' } },
  });
}
