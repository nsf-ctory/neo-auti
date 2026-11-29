import {
  EndSensitivity,
  Modality,
  type GoogleGenAI,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import type { IncomingMessage, Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { AiBudget, aiLimits, isOriginAllowed } from './ai-guard';
import { isExperimentalAuthorized } from './auti-policy';
import { LatentAdaptationEngine } from './server/adaptation/engine';

const CLIENT_ERROR_MESSAGE = 'Falha temporária no atendimento.';
const MAX_LOG_TEXT_LENGTH = 240;
const MAX_INPUT_TRANSCRIPT_CHARS = 2000;

function sanitizeLogText(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  const raw = typeof value === 'string' ? value : String(value);
  const redacted = raw
    .replace(/([?&](?:key|access_token)=)[^&\s]+/gi, '$1<redacted>')
    .replace(/(Bearer\s+)\S+/gi, '$1<redacted>')
    .replace(/\bAIza[A-Za-z0-9_-]{10,}\b/g, '<redacted>')
    .replace(/\bAQ\.[A-Za-z0-9_.-]{10,}\b/g, '<redacted>')
    .replace(/\s+/g, ' ')
    .trim();
  if (!redacted) return undefined;
  return redacted.length > MAX_LOG_TEXT_LENGTH
    ? `${redacted.slice(0, MAX_LOG_TEXT_LENGTH - 3)}...`
    : redacted;
}

function describeError(err: unknown): {
  errorName?: string;
  errorCode?: string | number;
  errorMessage?: string;
} {
  if (!err || typeof err !== 'object') {
    return { errorMessage: sanitizeLogText(err) };
  }
  const record = err as Record<string, unknown>;
  const nested =
    record.error && typeof record.error === 'object'
      ? (record.error as Record<string, unknown>)
      : undefined;
  const rawName = record.name ?? nested?.name;
  const rawCode = record.code ?? nested?.code ?? record.status ?? nested?.status;
  const rawMessage = record.message ?? nested?.message ?? err;

  return {
    ...(typeof rawName === 'string' && rawName ? { errorName: rawName } : {}),
    ...(typeof rawCode === 'string' || typeof rawCode === 'number'
      ? { errorCode: rawCode }
      : {}),
    errorMessage: sanitizeLogText(rawMessage),
  };
}
import { createVoiceBudget, ElevenVoiceTurn, readVoiceConfig } from './eleven-voice';

const MAX_CLIENT_SEND_QUEUE_BYTES = 256 * 1024;

export function installLiveServer(
  httpServer: Server,
  limits: ReturnType<typeof aiLimits>,
  aiBudget: AiBudget,
  getGeminiClient: () => GoogleGenAI,
  publicInstruction: string,
  liveVoice = 'Charon',
  voiceConfig = readVoiceConfig(),
  options: { safetyOnly?: boolean; accessToken?: string; warningLeadMs?: number } = {}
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
    verifyClient: (info: { origin: string; req: IncomingMessage }) =>
      limits.enabled &&
      isOriginAllowed(info.origin, limits.origins) &&
      isExperimentalAuthorized(info.req.headers, options.accessToken),
  });

  wss.on('connection', (clientWs: WebSocket) => {
    clientWs.on('error', () => clientWs.terminate());
    const release = aiBudget.acquire();
    if (!release) {
      clientWs.close(1013, 'Atendimento ocupado.');
      return;
    }
    let session: any = null;
    let sessionClosed = false;
    let isClosed = false;
    const send = (message: object) => {
      if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;
      if (clientWs.bufferedAmount >= MAX_CLIENT_SEND_QUEUE_BYTES) {
        clientWs.terminate();
        return;
      }
      clientWs.send(JSON.stringify(message));
    };
    let wrapUpInjected = false;
    const injectWrapUpHint = (reason: 'duration' | 'voice_budget') => {
      if (wrapUpInjected || isClosed || !session || typeof session.sendClientContent !== 'function') {
        return;
      }
      wrapUpInjected = true;
      console.info(JSON.stringify({ event: 'live_wrapup_hint', reason }));
      try {
        session.sendClientContent({
          turns: [
            {
              role: 'user',
              parts: [
                {
                  text: '[ajuste silencioso de contexto — não leia em voz alta]: O tempo desta chamada está chegando perto do fim. Quando fizer sentido na conversa, encaminhe com calma e acolhimento um fechamento natural para que a própria pessoa encerre a ligação no seu tempo.',
                },
              ],
            },
          ],
          turnComplete: false,
        });
      } catch {
        console.error(JSON.stringify({ event: 'live_wrapup_inject_error', reason }));
      }
    };
    const externalVoice = voiceConfig
      ? new ElevenVoiceTurn(voiceConfig, reserveVoice, send, fetch, {
          onBudgetWarning: () => injectWrapUpHint('voice_budget'),
          onBudgetBlocked: (scope) =>
            console.warn(JSON.stringify({ event: 'live_voice_budget_blocked', scope })),
          onSynthesizeError: (reason) =>
            console.error(
              JSON.stringify({ event: 'live_voice_tts_error', reason: sanitizeLogText(reason) })
            ),
        })
      : null;
    let setupStarted = false;
    let setupPending = false;
    let setupFailed = false;
    let model = process.env.GEMINI_LIVE_MODEL?.trim() || 'gemini-3.8-live';
    let setupAbortReject: ((err: Error) => void) | null = null;
    let messageWindow = Date.now();
    let messages = 0;
    const latentEngine = new LatentAdaptationEngine(undefined, {
      safetyOnly: Boolean(options.safetyOnly),
    });
    let inputTranscriptBuffer = '';
    let turnInputChars = 0;
    let turnOutputChars = 0;
    let turnNativeAudioChunks = 0;
    const dispatchedTriggersInTurn = new Set<string>();
    let latentEvalInFlight = false;
    let latentEvalPending = false;

    const runLatentEvaluation = async () => {
      if (latentEvalInFlight) {
        latentEvalPending = true;
        return;
      }
      latentEvalInFlight = true;
      try {
        do {
          latentEvalPending = false;
          const snapshot = inputTranscriptBuffer;
          if (!snapshot || isClosed || !session) continue;
          const directives = await latentEngine.evaluateUtterance(snapshot);
          for (const directive of directives) {
            if (isClosed || !session) break;
            if (dispatchedTriggersInTurn.has(directive.trigger)) continue;
            dispatchedTriggersInTurn.add(directive.trigger);
            console.info(
              JSON.stringify({
                event: 'live_latent_trigger',
                source: directive.source,
                trigger: directive.trigger,
              })
            );
            if (typeof session.sendClientContent === 'function') {
              try {
                session.sendClientContent({
                  turns: [
                    {
                      role: 'user',
                      parts: [
                        {
                          text: `[ajuste silencioso de contexto — não leia em voz alta]: ${directive.instruction}`,
                        },
                      ],
                    },
                  ],
                  turnComplete: directive.interrupt,
                });
              } catch {
                console.error(
                  JSON.stringify({
                    event: 'live_latent_inject_error',
                    trigger: directive.trigger,
                  })
                );
              }
            }
          }
        } while (latentEvalPending && !isClosed && session);
      } catch (err) {
        console.error(
          JSON.stringify({
            event: 'live_latent_eval_error',
            ...describeError(err),
          })
        );
      } finally {
        latentEvalInFlight = false;
      }
    };

    const closeSessionOnce = (target: any) => {
      if (!target || sessionClosed) return;
      sessionClosed = true;
      try {
        target.close();
      } catch {
        console.error(JSON.stringify({ event: 'live_close_error' }));
      }
    };

    const sendClientError = () => {
      if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ error: CLIENT_ERROR_MESSAGE }));
      }
    };

    const setupTimer = setTimeout(() => {
      console.error(
        JSON.stringify({
          event: 'live_setup_timeout',
          setupPending,
          model,
          timeoutMs: limits.setupTimeoutMs,
        })
      );
      if (setupPending && !isClosed) {
        setupFailed = true;
        sendClientError();
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.close(1011, CLIENT_ERROR_MESSAGE);
        }
        setupAbortReject?.(new Error('Live setup timeout'));
        setupAbortReject = null;
        return;
      }
      clientWs.terminate();
    }, limits.setupTimeoutMs);

    const warningLeadMs =
      options.warningLeadMs ??
      (limits.liveDurationMs > 30_000
        ? Math.min(90_000, Math.floor(limits.liveDurationMs * 0.2))
        : 0);
    const durationWarningTimer =
      warningLeadMs > 0 && limits.liveDurationMs > warningLeadMs
        ? setTimeout(
            () => injectWrapUpHint('duration'),
            limits.liveDurationMs - warningLeadMs
          )
        : null;

    const durationTimer = setTimeout(() => {
      console.info(
        JSON.stringify({
          event: 'live_duration_close',
          durationMs: limits.liveDurationMs,
        })
      );
      clientWs.terminate();
    }, limits.liveDurationMs);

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
          model = process.env.GEMINI_LIVE_MODEL?.trim() || 'gemini-3.8-live';
          const ai = getGeminiClient();

          setupPending = true;
          const setupAbortPromise = new Promise<never>((_, reject) => {
            setupAbortReject = reject;
          });
          setupAbortPromise.catch(() => {});

          try {
            const connectPromise = ai.live.connect({
              model,
              config: {
                responseModalities: [Modality.AUDIO],
                inputAudioTranscription: {},
                realtimeInputConfig: {
                  automaticActivityDetection: {
                    endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
                    silenceDurationMs: 1400,
                  },
                },
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: selectedVoice },
                  },
                },
                systemInstruction: publicInstruction,
                ...(externalVoice ? { outputAudioTranscription: {} } : {}),
              },
              callbacks: {
                onmessage: (message: LiveServerMessage) => {
                  const inputChunk =
                    message.serverContent?.inputTranscription?.text;
                  if (typeof inputChunk === 'string' && inputChunk.length > 0) {
                    turnInputChars += inputChunk.length;
                    inputTranscriptBuffer = (
                      inputTranscriptBuffer + inputChunk
                    ).slice(-MAX_INPUT_TRANSCRIPT_CHARS);
                    if (inputTranscriptBuffer.trim()) {
                      void runLatentEvaluation();
                    }
                  }

                  const outputChunk =
                    message.serverContent?.outputTranscription?.text;
                  if (typeof outputChunk === 'string' && outputChunk.length > 0) {
                    turnOutputChars += outputChunk.length;
                  }

                  const parts = message.serverContent?.modelTurn?.parts ?? [];
                  const audioChunks: string[] = [];
                  for (const part of parts) {
                    const data = part?.inlineData?.data;
                    if (typeof data === 'string' && data.length > 0) {
                      audioChunks.push(data);
                    }
                  }
                  turnNativeAudioChunks += audioChunks.length;

                  const interrupted = message.serverContent?.interrupted;
                  const turnComplete = message.serverContent?.turnComplete;
                  const generationComplete =
                    message.serverContent?.generationComplete;
                  if (turnComplete || generationComplete) {
                    console.info(
                      JSON.stringify({
                        event: 'live_turn_summary',
                        inputChars: turnInputChars,
                        outputChars: turnOutputChars,
                        nativeAudioChunks: turnNativeAudioChunks,
                        turnComplete: Boolean(turnComplete),
                        generationComplete: Boolean(generationComplete),
                      })
                    );
                    inputTranscriptBuffer = '';
                    turnInputChars = 0;
                    turnOutputChars = 0;
                    turnNativeAudioChunks = 0;
                    dispatchedTriggersInTurn.clear();
                  }

                  if (isClosed || clientWs.readyState !== WebSocket.OPEN)
                    return;

                  if (externalVoice) {
                    const content = message.serverContent;
                    if (content?.interrupted) {
                      externalVoice.interrupt();
                      return;
                    }
                    if (content?.outputTranscription?.text)
                      externalVoice.append(content.outputTranscription.text);
                    if (content?.turnComplete) void externalVoice.finish();
                    return; // Never forward Gemini audio while the external voice is selected.
                  }

                  if (audioChunks.length > 0) {
                    for (let i = 0; i < audioChunks.length; i++) {
                      const isLast = i === audioChunks.length - 1;
                      send({
                        audio: audioChunks[i],
                        ...(isLast ? { interrupted, turnComplete } : {}),
                      });
                    }
                    return;
                  }

                  if (
                    interrupted !== undefined ||
                    turnComplete !== undefined
                  ) {
                    send({ interrupted, turnComplete });
                  }
                },
                onclose: (event: any) => {
                  externalVoice?.close();
                  const code = event?.code;
                  const reason = sanitizeLogText(event?.reason);
                  if (setupPending || (code !== undefined && code !== 1000)) {
                    console.error(
                      JSON.stringify({
                        event: 'live_provider_close',
                        phase: setupPending ? 'setup' : 'active',
                        model,
                        ...(code !== undefined ? { code } : {}),
                        ...(reason ? { reason } : {}),
                      })
                    );
                  }
                  if (setupPending && setupAbortReject) {
                    const detail = [
                      code !== undefined ? `code=${code}` : '',
                      reason ? `reason=${reason}` : '',
                    ]
                      .filter(Boolean)
                      .join(' ');
                    setupAbortReject(
                      new Error(
                        detail
                          ? `Upstream closed during setup (${detail})`
                          : 'Upstream closed during setup'
                      )
                    );
                    setupAbortReject = null;
                    return;
                  }
                  if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
                    send({ closed: true });
                  }
                },
                onerror: (event: any) => {
                  externalVoice?.close();
                  const details = describeError(event?.error ?? event);
                  console.error(
                    JSON.stringify({
                      event: 'live_provider_error',
                      phase: setupPending ? 'setup' : 'active',
                      model,
                      ...details,
                    })
                  );
                  if (setupPending && setupAbortReject) {
                    setupAbortReject(
                      new Error(
                        details.errorMessage ||
                          'Upstream error during setup'
                      )
                    );
                    setupAbortReject = null;
                    return;
                  }
                  sendClientError();
                },
              },
            });

            const guardedConnect = connectPromise.then((resolvedSession) => {
              if (isClosed || setupFailed) {
                closeSessionOnce(resolvedSession);
              }
              return resolvedSession;
            });
            guardedConnect.catch(() => {});

            session = await Promise.race([guardedConnect, setupAbortPromise]);
          } finally {
            setupPending = false;
            setupAbortReject = null;
            if (isClosed) release();
          }

          clearTimeout(setupTimer);
          if (isClosed) {
            closeSessionOnce(session);
            return;
          }
          console.info(
            JSON.stringify({
              event: 'live_session_open',
              model,
              externalVoice: Boolean(externalVoice),
              safetyOnly: Boolean(options.safetyOnly),
            })
          );
          send({ ready: true });
          return;
        }

        if (typeof msg.audio === 'string' && session) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch (err: unknown) {
        const isSetupError = setupStarted && !session;
        if (isSetupError) {
          clearTimeout(setupTimer);
        }
        console.error(
          JSON.stringify({
            event: isSetupError ? 'live_setup_error' : 'live_message_error',
            model,
            ...describeError(err),
          })
        );
        if (!setupFailed) {
          if (isSetupError) setupFailed = true;
          sendClientError();
          if (isSetupError && clientWs.readyState === WebSocket.OPEN) {
            clientWs.close(1011, CLIENT_ERROR_MESSAGE);
          }
        }
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      externalVoice?.close();
      clearTimeout(setupTimer);
      if (durationWarningTimer) clearTimeout(durationWarningTimer);
      clearTimeout(durationTimer);
      setupAbortReject = null;
      if (!setupPending) release();
      closeSessionOnce(session);
    });
  });

  return wss;
}
