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
  return { key, voiceId, model: env.ELEVENLABS_MODEL_ID || 'eleven_flash_v2_5',
    maxTurnChars: positive(env.AUTI_ELEVENLABS_MAX_TURN_CHARS, 600, 2000),
    maxSessionChars: positive(env.AUTI_ELEVENLABS_MAX_SESSION_CHARS, 1800, 10000),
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
export class ElevenVoiceTurn {
  private text = '';
  private overflow = false;
  private used = 0;
  private active: AbortController | null = null;
  private closed = false;
  constructor(private config: VoiceConfig, private reserve: (n: number) => boolean,
    private emit: Emit, private request: Fetcher = fetch) {}
  append(fragment: string) {
    if (this.closed || this.overflow) return;
    if (this.text.length + fragment.length > this.config.maxTurnChars) {
      this.text = ''; this.overflow = true; return;
    }
    this.text += fragment;
  }
  interrupt() {
    if (this.closed) return;
    this.text = ''; this.overflow = false;
    this.active?.abort(); this.active = null;
    this.emit({ interrupted: true });
  }
  // A user transcript may also arrive while external audio is queued in the browser.
  userSpeech() {
    if (this.closed) return;
    if (this.active) { this.active.abort(); this.active = null; }
    this.emit({ interrupted: true });
  }
  close() {
    this.closed = true; this.text = ''; this.overflow = false;
    this.active?.abort(); this.active = null;
  }
  async finish() {
    if (this.closed) return;
    const text = this.text.trim();
    const overflow = this.overflow;
    this.text = ''; this.overflow = false;
    if (!text && !overflow) { this.emit({ turnComplete: true }); return; }
    if (overflow || this.used + text.length > this.config.maxSessionChars || !this.reserve(text.length)) {
      this.emit({ error: 'Limite de voz do piloto atingido.', turnComplete: true }); return;
    }
    this.used += text.length;
    if (this.active) { this.active.abort(); this.emit({ interrupted: true }); }
    const controller = new AbortController();
    this.active = controller;
    const timer = setTimeout(() => controller.abort(), 20000);
    const current = () => !this.closed && this.active === controller;
    try {
      const url = 'https://api.elevenlabs.io/v1/text-to-speech/' + encodeURIComponent(this.config.voiceId) + '/stream?output_format=pcm_24000';
      const response = await this.request(url, {
        method: 'POST', signal: controller.signal, redirect: 'error',
        headers: { 'xi-api-key': this.config.key, 'Content-Type': 'application/json', Accept: 'application/octet-stream' },
        body: JSON.stringify({ text, model_id: this.config.model, language_code: 'pt',
          voice_settings: { stability: 0.48, similarity_boost: 0.75, style: 0, use_speaker_boost: false } }),
      });
      if (!response.ok || !response.body) {
        void response.body?.cancel().catch(() => {});
        throw new Error('TTS unavailable');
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
      } finally {
        void reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      if (current()) this.emit({ turnComplete: true });
    } catch {
      if (current()) this.emit({ interrupted: true, error: 'Voz temporariamente indisponível.', turnComplete: true });
    } finally {
      clearTimeout(timer);
      if (this.active === controller) this.active = null;
    }
  }
}
