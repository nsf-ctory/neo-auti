import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVoiceBudget, ElevenVoiceTurn, readVoiceConfig } from '../eleven-voice';

const config = { key: 'fake-key', voiceId: 'test-voice', model: 'eleven_flash_v2_5',
  maxTurnChars: 100, maxSessionChars: 200, maxProcessChars: 300 };
test('voice pilot is disabled by default and requires explicit opt-in', () => {
  assert.equal(readVoiceConfig({}), null);
  assert.throws(() => readVoiceConfig({ AUTI_VOICE_PROVIDER: 'elevenlabs' }));
  assert.throws(() => readVoiceConfig({ AUTI_VOICE_PROVIDER: 'elevenlabs', AUTI_ELEVENLABS_PILOT_ACK: 'true' }));
  assert.equal(readVoiceConfig({ AUTI_VOICE_PROVIDER: 'elevenlabs', AUTI_ELEVENLABS_PILOT_ACK: 'true', ELEVENLABS_API_KEY: 'fake' })?.voiceId, 'n2a9VtkZLl8j1FSXHsL7');
});
test('budget reserves attempted characters, never retries automatically', () => {
  const reserve = createVoiceBudget(10);
  assert.equal(reserve(7), true);
  assert.equal(reserve(4), false);
  assert.equal(reserve(3), true);
  assert.equal(reserve(1), false);
});
test('streams only assistant text and emits aligned 24k PCM', async () => {
  const events: any[] = [];
  const fake: typeof fetch = async (url, init) => {
    assert.match(String(url), /output_format=pcm_24000$/);
    assert.equal(JSON.parse(String(init?.body)).text, 'Oi, tudo bem?');
    return new Response(new ReadableStream({ start(c) {
      c.enqueue(Uint8Array.of(1)); c.enqueue(Uint8Array.of(2, 3, 4)); c.close();
    } }));
  };
  const turn = new ElevenVoiceTurn(config, createVoiceBudget(300), e => events.push(e), fake);
  turn.append('Oi, '); turn.append('tudo bem?'); await turn.finish();
  assert.deepEqual(Buffer.concat(events.filter(e => e.audio).map(e => Buffer.from(e.audio, 'base64'))), Buffer.from([1,2,3,4]));
  assert.deepEqual(events.at(-1), { turnComplete: true });
});
test('oversized turn fails without making a request', async () => {
  const events: any[] = [];
  const fake: typeof fetch = async () => { throw new Error('must not call provider'); };
  const turn = new ElevenVoiceTurn(config, createVoiceBudget(300), e => events.push(e), fake);
  turn.append('x'.repeat(101)); await turn.finish();
  assert.equal(events[0]?.error, 'Limite de voz do piloto atingido.');
});
test('interruption cancels an active request and suppresses stale audio', async () => {
  const events: any[] = [];
  let signal: AbortSignal | null | undefined;
  const fake: typeof fetch = async (_url, init) => {
    signal = init?.signal;
    return new Promise<Response>((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  };
  const turn = new ElevenVoiceTurn(config, createVoiceBudget(300), e => events.push(e), fake);
  turn.append('Olá'); const pending = turn.finish(); await Promise.resolve(); turn.interrupt(); await pending;
  assert.equal(signal?.aborted, true);
  assert.deepEqual(events, [{ interrupted: true }]);
});
test('provider error is generic and does not switch voices mid-turn', async () => {
  const events: any[] = [];
  const fake: typeof fetch = async () => new Response('private provider detail', { status: 429 });
  const turn = new ElevenVoiceTurn(config, createVoiceBudget(300), e => events.push(e), fake);
  turn.append('Olá'); await turn.finish();
  // Failure is announced immediately; turn completion is a separate, later event.
  assert.deepEqual(events, [{ interrupted: true, error: 'Voz temporariamente indisponível.' }, { turnComplete: true }]);
});

test('complete sentences stream before turn completion and preserve order', async () => {
  const events: any[] = [];
  const spoken: string[] = [];
  const fake: typeof fetch = async (_url, init) => {
    spoken.push(JSON.parse(String(init?.body)).text);
    return new Response(Uint8Array.of(1, 2));
  };
  const turn = new ElevenVoiceTurn({...config, maxTurnChars: 200}, createVoiceBudget(300), e => events.push(e), fake);
  const first = 'Esta frase tem comprimento suficiente para iniciar a síntese.';
  turn.append(first + ' ');
  await Promise.resolve();
  assert.deepEqual(spoken, [first]);
  assert.equal(events.some(e => e.turnComplete), false);
  turn.append('E agora concluímos o raciocínio.');
  await turn.finish();
  assert.deepEqual(spoken, [first, 'E agora concluímos o raciocínio.']);
  assert.deepEqual(events.at(-1), {turnComplete: true});
});
test('default pilot budgets allow longer responses', () => {
  const c = readVoiceConfig({AUTI_VOICE_PROVIDER:'elevenlabs', AUTI_ELEVENLABS_PILOT_ACK:'true', ELEVENLABS_API_KEY:'fake'});
  assert.equal(c?.maxTurnChars, 2000);
  assert.equal(c?.maxSessionChars, 10000);
});
