import {
  Modality,
  type GoogleGenAI,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { AiBudget, aiLimits, isOriginAllowed } from './ai-guard';
import { createVoiceBudget, ElevenVoiceTurn, readVoiceConfig } from './eleven-voice';

const MAX_CLIENT_SEND_QUEUE_BYTES = 256 * 1024;

export function installLiveServer(
  httpServer: Server,
  limits: ReturnType<typeof aiLimits>,
  aiBudget: AiBudget,
  getGeminiClient: () => GoogleGenAI,
  publicInstruction: string,
  liveVoice = 'Charon',
  voiceConfig = readVoiceConfig()
) {
  const allowedVoices = new Set([
    'Kore',
    'Puck',
    'Fenrir',
    'Zephyr',
    'Charon',
  ]);
  const selectedVoice = allowedVoices.has(liveVoice) ? liveVoice : 'Charon';

  const reserveVoice = createVoiceBudget(voiceConfig?.maxProcessChars ?? 0);
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/api/live',
    maxPayload: limits.maxPayload,
    verifyClient: (info: { origin: string }) =>
      limits.enabled && isOriginAllowed(info.origin, limits.origins),
  });

  wss.on('connection', (clientWs: WebSocket) => {
    clientWs.on('error', () => clientWs.terminate());
    const release = aiBudget.acquire();
    if (!release) {
      clientWs.close(1013, 'Atendimento ocupado.');
      return;
    }
    let session: Session | null = null;
    let isClosed = false;
    const send = (message: object) => {
      if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;
      if (clientWs.bufferedAmount >= MAX_CLIENT_SEND_QUEUE_BYTES) {
        clientWs.terminate();
        return;
      }
      clientWs.send(JSON.stringify(message));
    };
    const externalVoice = voiceConfig ? new ElevenVoiceTurn(voiceConfig, reserveVoice, send) : null;
    let setupStarted = false;
    let setupPending = false;
    let messageWindow = Date.now();
    let messages = 0;
    const setupTimer = setTimeout(
      () => clientWs.terminate(),
      limits.setupTimeoutMs
    );
    const durationTimer = setTimeout(
      () => clientWs.terminate(),
      limits.liveDurationMs
    );

    clientWs.on('message', async (raw) => {
      try {
        if (isClosed) return;
        if (Date.now() - messageWindow >= 1000) {
          messageWindow = Date.now();
          messages = 0;
        }
        if (++messages > limits.messagesPerSecond) {
          clientWs.terminate();
          return;
        }
        const msg = JSON.parse(raw.toString());
        if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
          clientWs.terminate();
          return;
        }

        if (msg.setup) {
          if (setupStarted) {
            clientWs.terminate();
            return;
          }
          setupStarted = true; // Reserve before awaiting the provider connection.
          if (typeof msg.setup !== 'object' || Array.isArray(msg.setup)) {
            clientWs.terminate();
            return;
          }
          const ai = getGeminiClient();

          setupPending = true;
          try {
            session = await ai.live.connect({
              model: process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live',
              config: {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: selectedVoice },
                  },
                },
                systemInstruction: publicInstruction,
                ...(externalVoice ? { outputAudioTranscription: {}, inputAudioTranscription: {} } : {}),
              },
              callbacks: {
                onmessage: (message: LiveServerMessage) => {
                  if (isClosed || clientWs.readyState !== WebSocket.OPEN)
                    return;

                  if (externalVoice) {
                    const content = message.serverContent;
                    if (content?.interrupted) { externalVoice.interrupt(); return; }
                    if (content?.inputTranscription?.text) externalVoice.userSpeech();
                    if (content?.outputTranscription?.text) externalVoice.append(content.outputTranscription.text);
                    if (content?.turnComplete) void externalVoice.finish();
                    return; // Never forward Gemini audio while the external voice is selected.
                  }

                  const audio =
                    message.serverContent?.modelTurn?.parts?.[0]?.inlineData
                      ?.data;
                  const interrupted = message.serverContent?.interrupted;
                  const turnComplete = message.serverContent?.turnComplete;

                  send({ audio, interrupted, turnComplete });
                },
                onclose: () => {
                  externalVoice?.close();
                  if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
                    send({ closed: true });
                    clientWs.close(1000);
                  }
                },
                onerror: () => {
                  externalVoice?.close();
                  console.error(
                    JSON.stringify({ event: 'live_provider_error' })
                  );
                  if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
                    send({ error: 'Falha temporária no atendimento.' });
                    clientWs.close(1011);
                  }
                },
              },
            });
          } finally {
            setupPending = false;
            if (isClosed) release();
          }
          clearTimeout(setupTimer);
          if (isClosed) {
            session.close();
            return;
          }
          send({ ready: true });
          return;
        }

        if (typeof msg.audio === 'string' && session) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch {
        console.error(JSON.stringify({ event: 'live_message_error' }));
        if (clientWs.readyState === WebSocket.OPEN) {
          send({ error: 'Falha temporária no atendimento.' });
          clientWs.close(1011);
        }
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      externalVoice?.close();
      clearTimeout(setupTimer);
      clearTimeout(durationTimer);
      if (!setupPending) release();
      if (session) {
        try {
          session.close();
        } catch {
          console.error(JSON.stringify({ event: 'live_close_error' }));
        }
      }
    });
  });

  return wss;
}
