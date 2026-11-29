import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { aiLimits, AiBudget } from '../ai-guard';
import { installLiveServer } from '../live-server';

const origin = 'https://auti.example.test';
function limits(extra = {}) {
  return { ...aiLimits({ NODE_ENV: 'production', AUTI_ALLOWED_ORIGINS: origin }), ...extra };
}
async function fixture(t: any, config: ReturnType<typeof limits>, connect: (...args: any[]) => Promise<any>) {
  const server = createServer();
  const wsServer = installLiveServer(server, config, new AiBudget(config), () => ({ live: { connect } }) as any, 'test');
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    for (const client of wsServer.clients) client.terminate();
    await new Promise<void>(resolve => wsServer.close(() => resolve()));
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  const address = server.address() as { port: number };
  return `ws://127.0.0.1:${address.port}/api/live`;
}
function setup(ws: WebSocket) { ws.send(JSON.stringify({ setup: { systemInstruction: 'test' } })); }

test('budget caps starts and concurrency; release is idempotent and window expires', () => {
  let now = 0;
  const budget = new AiBudget(limits({ concurrency: 1, startsPerMinute: 2 }), () => now);
  const first = budget.acquire()!;
  assert.ok(first); assert.equal(budget.acquire(), undefined);
  first(); first();
  const second = budget.acquire()!; assert.ok(second); second();
  assert.equal(budget.acquire(), undefined);
  now = 60001; assert.ok(budget.acquire());
  assert.equal(new AiBudget(limits({ enabled: false })).acquire(), undefined);
});

test('WebSocket rejects foreign origin without starting a provider session', async t => {
  let calls = 0;
  const url = await fixture(t, limits(), async () => { calls++; return { close() {} }; });
  const ws = new WebSocket(url, { origin: 'https://evil.invalid' });
  ws.on('error', () => {});
  const [response] = await once(ws, 'unexpected-response');
  // ws emits (request, response).
  response.destroy(); ws.terminate();
  assert.equal(calls, 0);
});

test('duplicate setup while connection is pending opens only one session and closes late provider', async t => {
  let calls = 0, closed = 0;
  let complete!: (session: any) => void;
  const url = await fixture(t, limits(), () => { calls++; return new Promise(resolve => { complete = resolve; }); });
  const ws = new WebSocket(url, { origin }); await once(ws, 'open');
  setup(ws);
  while (!complete) await new Promise(resolve => setTimeout(resolve, 5));
  setup(ws); await once(ws, 'close');
  complete({ close() { closed++; } });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(calls, 1); assert.equal(closed, 1);
});

test('session duration closes both client and provider', async t => {
  let closed = 0;
  let onProviderClose!: () => void;
  const providerClosed = new Promise<void>(resolve => { onProviderClose = resolve; });
  const url = await fixture(t, limits({ liveDurationMs: 100 }), async () => ({ close() { closed++; onProviderClose(); } }));
  const ws = new WebSocket(url, { origin }); await once(ws, 'open');
  setup(ws); await once(ws, 'message'); await once(ws, 'close');
  await providerClosed;
  assert.equal(closed, 1);
});

test('payload limit prevents oversized setup reaching provider', async t => {
  let calls = 0;
  const url = await fixture(t, limits({ maxPayload: 100 }), async () => { calls++; return { close() {} }; });
  const ws = new WebSocket(url, { origin }); await once(ws, 'open');
  ws.send('x'.repeat(101)); await once(ws, 'close');
  assert.equal(calls, 0);
});

test('provider policy and voice are owned by the server', async t => {
  let connectOptions: any;
  const config = limits();
  const server = createServer();
  const wsServer = installLiveServer(
    server,
    config,
    new AiBudget(config),
    () => ({
      live: {
        connect: async (options: any) => {
          connectOptions = options;
          return { close() {} };
        },
      },
    }) as any,
    'server-only-policy',
    'Charon'
  );
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    for (const client of wsServer.clients) client.terminate();
    await new Promise<void>(resolve => wsServer.close(() => resolve()));
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  const address = server.address() as { port: number };
  const ws = new WebSocket(`ws://127.0.0.1:${address.port}/api/live`, { origin });
  await once(ws, 'open');
  ws.send(JSON.stringify({
    setup: { voice: 'Puck', systemInstruction: 'client override' },
  }));
  await once(ws, 'message');

  assert.equal(
    connectOptions.config.systemInstruction,
    'server-only-policy'
  );
  assert.equal(
    connectOptions.config.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,
    'Charon'
  );
  ws.close();
});

test('live concurrency, message burst, idle setup and kill switch block provider use', async t => {
  let calls = 0;
  const url = await fixture(t, limits({ concurrency: 1, messagesPerSecond: 2, setupTimeoutMs: 100 }), async () => { calls++; return { close() {} }; });
  const first = new WebSocket(url, { origin }); await once(first, 'open');
  const second = new WebSocket(url, { origin }); await once(second, 'open');
  const [code] = await once(second, 'close'); assert.equal(code, 1013);
  first.send('{}'); first.send('{}'); first.send('{}'); await once(first, 'close');
  const idle = new WebSocket(url, { origin }); await once(idle, 'open'); await once(idle, 'close');
  assert.equal(calls, 0);
  const disabled = await fixture(t, limits({ enabled: false }), async () => { calls++; return { close() {} }; });
  const blocked = new WebSocket(disabled, { origin }); blocked.on('error', () => {});
  const [request, response] = await once(blocked, 'unexpected-response');
  assert.equal(response.statusCode, 401);
  request.destroy(); blocked.terminate();
  assert.equal(calls, 0);
});

test('upstream rejection or close during setup sends error and closes cleanly without hanging', async t => {
  const failingUrl = await fixture(
    t,
    limits({ setupTimeoutMs: 5000 }),
    async () => {
      throw new Error('MetadataLookupWarning: auth failed ?key=secret123');
    }
  );
  const ws1 = new WebSocket(failingUrl, { origin });
  await once(ws1, 'open');
  setup(ws1);
  const [msgRaw] = await once(ws1, 'message');
  assert.deepEqual(JSON.parse(msgRaw.toString()), {
    error: 'Falha temporária no atendimento.',
  });
  const [closeCode1] = await once(ws1, 'close');
  assert.equal(closeCode1, 1011);

  const closingUrl = await fixture(
    t,
    limits({ setupTimeoutMs: 5000 }),
    async ({ callbacks }: any) => {
      setTimeout(() => {
        callbacks.onclose({ code: 1007, reason: 'Invalid resource field' });
      }, 10);
      return new Promise(() => {});
    }
  );
  const ws2 = new WebSocket(closingUrl, { origin });
  await once(ws2, 'open');
  setup(ws2);
  const [msgRaw2] = await once(ws2, 'message');
  assert.deepEqual(JSON.parse(msgRaw2.toString()), {
    error: 'Falha temporária no atendimento.',
  });
  const [closeCode2] = await once(ws2, 'close');
  assert.equal(closeCode2, 1011);
});

test('multi-part serverContent extracts audio chunks past index 0', async t => {
  let serverCallbacks: any;
  const url = await fixture(t, limits(), async ({ callbacks }: any) => {
    serverCallbacks = callbacks;
    return { close() {} };
  });
  const ws = new WebSocket(url, { origin });
  await once(ws, 'open');
  setup(ws);
  const [readyRaw] = await once(ws, 'message');
  assert.deepEqual(JSON.parse(readyRaw.toString()), { ready: true });

  serverCallbacks.onmessage({
    serverContent: {
      modelTurn: {
        parts: [{ text: 'ignored' }, { inlineData: { data: 'abc123' } }],
      },
      turnComplete: true,
    },
  });

  const [audioRaw] = await once(ws, 'message');
  assert.deepEqual(JSON.parse(audioRaw.toString()), {
    audio: 'abc123',
    turnComplete: true,
  });
  ws.close();
});

test('latent engine stays silent on ordinary speech and injects deduplicated context once per turn on triggers', async t => {
  let serverCallbacks: any;
  let connectOptions: any;
  const sentClientContent: any[] = [];
  const url = await fixture(t, limits(), async (options: any) => {
    connectOptions = options;
    serverCallbacks = options.callbacks;
    return {
      close() {},
      sendClientContent(payload: any) {
        sentClientContent.push(payload);
      },
    };
  });

  const ws = new WebSocket(url, { origin });
  await once(ws, 'open');
  setup(ws);
  await once(ws, 'message');

  assert.deepEqual(connectOptions.config.inputAudioTranscription, {});

  // Ordinary speech triggers zero injections.
  serverCallbacks.onmessage({
    serverContent: { inputTranscription: { text: 'Oi, tudo bem?' } },
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(sentClientContent.length, 0);

  serverCallbacks.onmessage({ serverContent: { turnComplete: true } });
  await once(ws, 'message');

  // Partial chunks forming an overload trigger inject only once in the turn.
  serverCallbacks.onmessage({
    serverContent: { inputTranscription: { text: 'Estou muito sobre' } },
  });
  serverCallbacks.onmessage({
    serverContent: { inputTranscription: { text: 'carregado hoje' } },
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(sentClientContent.length, 1);
  assert.equal(sentClientContent[0].turnComplete, false);
  assert.match(sentClientContent[0].turns[0].parts[0].text, /Sobrecarga relatada/);

  // Turn boundary resets deduplication for the next turn.
  serverCallbacks.onmessage({ serverContent: { turnComplete: true } });
  await once(ws, 'message');

  serverCallbacks.onmessage({
    serverContent: { inputTranscription: { text: 'Você entendeu tudo errado' } },
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(sentClientContent.length, 2);
  assert.match(sentClientContent[1].turns[0].parts[0].text, /Reparação direta/);

  ws.close();
});

test('selected external voice never receives Gemini native audio and makes no network call', async t => {
  const realFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => { fetchCalls++; throw new Error('network disabled in tests'); }) as typeof fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  let callbacks: any, connectConfig: any;
  const config = limits();
  const server = createServer();
  const voiceConfig = { key: 'test', voiceId: 'test', model: 'test', maxTurnChars: 2000, maxSessionChars: 100, maxProcessChars: 100 };
  const wsServer = installLiveServer(server, config, new AiBudget(config), () => ({
    live: { connect: async (options: any) => { callbacks = options.callbacks; connectConfig = options.config; return { close() {} }; } },
  }) as any, 'test', 'Charon', voiceConfig);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    for (const client of wsServer.clients) client.terminate();
    await new Promise<void>(resolve => wsServer.close(() => resolve()));
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as { port: number }).port}/api/live`, { origin });
  const received: any[] = [];
  ws.on('message', raw => received.push(JSON.parse(raw.toString())));
  await once(ws, 'open'); setup(ws);
  while (!received.length) await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(received.shift(), { ready: true });
  assert.deepEqual(connectConfig.outputAudioTranscription, {});
  assert.equal(connectConfig.realtimeInputConfig?.automaticActivityDetection?.endOfSpeechSensitivity, 'END_SENSITIVITY_LOW');
  assert.equal(connectConfig.realtimeInputConfig?.automaticActivityDetection?.silenceDurationMs, 1400);

  // Delayed inputTranscription chunks must not cause false interruptions.
  callbacks.onmessage({ serverContent: { inputTranscription: { text: 'Olá, ' } } });
  callbacks.onmessage({ serverContent: { modelTurn: { parts: [{ inlineData: { data: 'GEMINI_NATIVE_AUDIO' } }] } } });
  callbacks.onmessage({ serverContent: { outputTranscription: { text: 'Oi.' }, turnComplete: true } });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(JSON.stringify(received).includes('GEMINI_NATIVE_AUDIO'), false);
  assert.equal(received.some(m => 'audio' in m && m.audio === 'GEMINI_NATIVE_AUDIO'), false);
  // Short text is below the incremental threshold, so it is flushed on turn end and fails fast without a real request.
  assert.equal(fetchCalls, 1); // stubbed: the external provider is reached only through the mocked fetch
  assert.deepEqual(received, [{ interrupted: true, error: 'Voz temporariamente indisponível.' }, { turnComplete: true }]);
  assert.equal(JSON.stringify(received).includes('network disabled'), false);
  ws.close();
});

test('experimental safetyOnly live server requires accessToken and blocks adaptation injections', async t => {
  const token = 't'.repeat(24);
  let callbacks: any;
  const sentClientContent: any[] = [];
  const config = limits();
  const server = createServer();
  const wsServer = installLiveServer(
    server,
    config,
    new AiBudget(config),
    () => ({
      live: {
        connect: async (options: any) => {
          callbacks = options.callbacks;
          return {
            close() {},
            sendClientContent(payload: any) {
              sentClientContent.push(payload);
            },
          };
        },
      },
    }) as any,
    'exp-instruction',
    'Charon',
    null,
    { safetyOnly: true, accessToken: token }
  );
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    for (const client of wsServer.clients) client.terminate();
    await new Promise<void>(resolve => wsServer.close(() => resolve()));
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  const port = (server.address() as { port: number }).port;
  const url = `ws://127.0.0.1:${port}/api/live`;

  const unauthWs = new WebSocket(url, { origin });
  unauthWs.on('error', () => {});
  const [unauthRes] = await once(unauthWs, 'unexpected-response');
  unauthRes.destroy();
  unauthWs.terminate();

  const authWs = new WebSocket(url, {
    origin,
    headers: { authorization: `Bearer ${token}` },
  });
  await once(authWs, 'open');
  setup(authWs);
  await once(authWs, 'message');

  // Behavioral adaptation triggers must not inject anything in Profile A.
  callbacks.onmessage({
    serverContent: { inputTranscription: { text: 'Seja breve e organize minha rotina' } },
  });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(sentClientContent.length, 0);

  // Essential safety protection must still fire.
  callbacks.onmessage({
    serverContent: { inputTranscription: { text: 'Estou com uma corda e vou me matar' } },
  });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(sentClientContent.length, 1);
  assert.equal(sentClientContent[0].turnComplete, true);
  authWs.close();
});

test('durationWarningTimer injects graceful wrap-up hint before durationTimer closes session', async t => {
  const sentClientContent: any[] = [];
  const config = limits({ liveDurationMs: 120 });
  const server = createServer();
  const wsServer = installLiveServer(
    server,
    config,
    new AiBudget(config),
    () => ({
      live: {
        connect: async () => ({
          close() {},
          sendClientContent(payload: any) {
            sentClientContent.push(payload);
          },
        }),
      },
    }) as any,
    'test',
    'Charon',
    null,
    { warningLeadMs: 70 }
  );
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    for (const client of wsServer.clients) client.terminate();
    await new Promise<void>(resolve => wsServer.close(() => resolve()));
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as { port: number }).port}/api/live`, { origin });
  await once(ws, 'open');
  setup(ws);
  await once(ws, 'message');
  await once(ws, 'close');
  assert.equal(sentClientContent.length, 1);
  assert.equal(sentClientContent[0].turnComplete, false);
});
