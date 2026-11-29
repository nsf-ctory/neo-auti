// Opt-in TTS pilot: no transcript persistence, no retries, bounded usage.
const MAX_PCM_BYTES = 24_000 * 2 * 120;
export type VoiceConfig = { key: string; voiceId: string; model: string; maxTurnChars: number; maxSessionChars: number; maxProcessChars: number };
function positive(raw: string | undefined, fallback: number, cap: number) {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1 || n > cap) throw new Error('Invalid ElevenLabs pilot limit');
  return n;
}
export function readVoiceConfig(env: NodeJS.ProcessEnv = process.env): VoiceConfig | null {
  const provider = env.AUTI_VOICE_PROVIDER || 'gemini';
  if (provider === 'gemini') return null;
  if (provider !== 'elevenlabs' || env.AUTI_ELEVENLABS_PILOT_ACK !== 'true')
    throw new Error('ElevenLabs pilot requires explicit configuration and privacy review');
  const key = env.ELEVENLABS_API_KEY?.trim();
  const voiceId = env.ELEVENLABS_VOICE_ID?.trim() || 'n2a9VtkZLl8j1FSXHsL7';
  if (!key || !/^[a-zA-Z0-9_-]{1,80}$/.test(voiceId)) throw new Error('Invalid ElevenLabs pilot credentials');
  return { key, voiceId, model: env.ELEVENLABS_MODEL_ID || 'eleven_v4',
    maxTurnChars: positive(env.AUTI_ELEVENLABS_MAX_TURN_CHARS, 2000, 2000),
    maxSessionChars: positive(env.AUTI_ELEVENLABS_MAX_SESSION_CHARS, 10000, 10000),
    maxProcessChars: positive(env.AUTI_ELEVENLABS_MAX_PROCESS_CHARS, 10000, 100000) };
}
export function createVoiceBudget(limit: number) {
  let used = 0;
  return (chars: number) => {
    if (!Number.isSafeInteger(chars) || chars < 1 || used + chars > limit) return false;
    used += chars;
    return true;
  };
}
type Emit = (message: { audio?: string; interrupted?: boolean; turnComplete?: boolean; error?: string }) => void;
type Fetcher = typeof fetch;
export interface ElevenVoiceHooks {
  onBudgetWarning?: () => void;
  onBudgetBlocked?: (scope: 'turn' | 'session' | 'process') => void;
  onSynthesizeError?: (reason: string) => void;
}
export class ElevenVoiceTurn {
  private text = '';
  private overflow = false;
  private turnChars = 0;
  private generation = 0;
  private queue: Promise<void> = Promise.resolve();
  private failed = false;
  private providerFailed = false;
  private used = 0;
  private warningSent = false;
  private previousText = '';
  private active: AbortController | null = null;
  private closed = false;
  constructor(private config: VoiceConfig, private reserve: (n: number) => boolean,
    private emit: Emit, private request: Fetcher = fetch, private hooks: ElevenVoiceHooks = {}) {}
  append(fragment: string) {
    if (this.closed || this.overflow || this.failed) return;
    this.turnChars += fragment.length;
    if (this.turnChars > this.config.maxTurnChars) {
      this.text = ''; this.overflow = true; return;
    }
    this.text += fragment;
    // Wait for whitespace after punctuation to avoid splitting a partial token or short clause.
    const boundary = /[.!?…](?:["”’)]*)\s+/g;
    let match: RegExpExecArray | null;
    let end = 0;
    while ((match = boundary.exec(this.text))) end = match.index + match[0].length;
    if (end && this.text.slice(0, end).trim().length >= 80) {
      this.enqueue(this.text.slice(0, end).trim());
      this.text = this.text.slice(end);
    }
  }
  private enqueue(text: string) {
    if (!text) return;
    const generation = this.generation;
    const run = () => this.synthesize(text, generation);
    this.queue = this.queue.then(run);
  }
  interrupt() {
    if (this.closed) return;
    this.generation++; this.queue = Promise.resolve(); this.turnChars = 0; this.failed = false; this.providerFailed = false;
    this.text = ''; this.previousText = ''; this.overflow = false;
    this.active?.abort(); this.active = null;
    this.emit({ interrupted: true });
  }
  // A user transcript may also arrive while external audio is queued in the browser.
  userSpeech() {
    if (this.closed) return;
    this.interrupt();
  }
  close() {
    this.generation++; this.closed = true; this.text = ''; this.previousText = ''; this.overflow = false;
    this.active?.abort(); this.active = null;
  }
  async finish() {
    if (this.closed) return;
    const generation = this.generation;
    const overflow = this.overflow;
    if (!overflow) this.enqueue(this.text.trim());
    this.text = ''; this.overflow = false; this.turnChars = 0;
    await this.queue;
    if (this.closed || generation !== this.generation) return;
    if (overflow && !this.failed) {
      this.hooks.onBudgetBlocked?.('turn');
      this.emit({ error: 'Limite de voz do piloto atingido.' });
    }
    const providerFailed = this.providerFailed;
    this.failed = false; this.providerFailed = false; this.previousText = '';
    if (providerFailed) {
      this.emit({ interrupted: true, error: 'Voz temporariamente indisponível.' });
    }
    this.emit({ turnComplete: true });
  }
  private async synthesize(text: string, generation: number) {
    if (this.closed || generation !== this.generation || this.failed) return;
    if (this.used + text.length > this.config.maxSessionChars) {
      this.failed = true;
      this.hooks.onBudgetBlocked?.('session');
      this.emit({ error: 'Limite de voz do piloto atingido.' }); return;
    }
    if (!this.reserve(text.length)) {
      this.failed = true;
      this.hooks.onBudgetBlocked?.('process');
      this.emit({ error: 'Limite de voz do piloto atingido.' }); return;
    }
    this.used += text.length;
    if (!this.warningSent && this.used >= this.config.maxSessionChars * 0.85) {
      this.warningSent = true;
      this.hooks.onBudgetWarning?.();
    }
    const previousText = this.previousText;
    const controller = new AbortController();
    this.active = controller;
    const timer = setTimeout(() => controller.abort(), 45000);
    const current = () => !this.closed && this.active === controller;
    try {
      const url = 'https://api.elevenlabs.io/v1/text-to-speech/' + encodeURIComponent(this.config.voiceId) + '/stream?output_format=pcm_24000';
      const response = await this.request(url, {
        method: 'POST', signal: controller.signal, redirect: 'error',
        headers: { 'xi-api-key': this.config.key, 'Content-Type': 'application/json', Accept: 'application/octet-stream' },
        body: JSON.stringify({
          text,
          model_id: this.config.model,
          language_code: 'pt',
          ...(previousText ? { previous_text: previousText } : {}),
          voice_settings: { stability: 0.6, similarity_boost: 0.75, style: 0, use_speaker_boost: false },
        }),
      });
      if (!response.ok || !response.body) {
        void response.body?.cancel().catch(() => {});
        throw new Error(`TTS unavailable (status=${response.status})`);
      }
      const reader = response.body.getReader();
      let carry = Buffer.alloc(0);
      let received = 0;
      try {
        while (current() && !controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!current() || controller.signal.aborted) break;
          received += value.byteLength;
          if (received > MAX_PCM_BYTES) throw new Error('PCM limit exceeded');
          const bytes = Buffer.concat([carry, Buffer.from(value)]);
          const even = bytes.length - bytes.length % 2;
          carry = Buffer.from(bytes.subarray(even));
          // Keep WebSocket frames small; never split an int16 sample.
          for (let i = 0; i < even && current() && !controller.signal.aborted; i += 9600)
            this.emit({ audio: bytes.subarray(i, Math.min(i + 9600, even)).toString('base64') });
        }
        if (current() && (!received || carry.length || controller.signal.aborted)) throw new Error('Incomplete PCM');
        if (current()) this.previousText = text.slice(-240);
      } finally {
        void reader.cancel().catch(() => {});
        reader.releaseLock();
      }

    } catch (err) {
      if (current()) {
        this.failed = true;
        this.providerFailed = true;
        this.hooks.onSynthesizeError?.(err instanceof Error ? err.message : 'tts_error');
      }
    } finally {
      clearTimeout(timer);
      if (this.active === controller) this.active = null;
    }
  }
}
