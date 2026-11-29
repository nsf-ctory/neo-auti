import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createInferenceClient,
  resolveInferenceProvider,
} from '../inference-client';

test('default mode locks vertexai to false even when cloud env vars are present', () => {
  const env = {
    GEMINI_API_KEY: 'test-key-value',
    GOOGLE_CLOUD_PROJECT: 'legacy-project',
    GOOGLE_CLOUD_LOCATION: 'us-central1',
    GOOGLE_GENAI_USE_VERTEXAI: 'true',
  };

  assert.equal(resolveInferenceProvider(env), 'gemini');
  const client = createInferenceClient(env);
  assert.equal(client.vertexai, false);
});

test('explicit vertex mode requires GOOGLE_CLOUD_PROJECT and enables vertexai', () => {
  assert.equal(
    resolveInferenceProvider({ GEMINI_LIVE_PROVIDER: ' vertex ' }),
    'vertex'
  );
  assert.throws(
    () => createInferenceClient({ GEMINI_LIVE_PROVIDER: 'vertex' }),
    /GOOGLE_CLOUD_PROJECT is required/
  );

  const client = createInferenceClient({
    GEMINI_LIVE_PROVIDER: 'vertex',
    GOOGLE_CLOUD_PROJECT: 'test-project',
    GOOGLE_CLOUD_LOCATION: 'us-central1',
  });
  assert.equal(client.vertexai, true);
});

test('default mode throws when GEMINI_API_KEY is missing or blank', () => {
  assert.throws(
    () => createInferenceClient({ GEMINI_API_KEY: '   ' }),
    /GEMINI_API_KEY environment variable is missing/
  );
});
