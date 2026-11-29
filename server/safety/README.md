# Auti. Safety Orchestrator — latent runtime foundation

**LATENT INTEGRATION ACTIVE (NON-BLOCKING).** `SafetyOrchestrator` is evaluated by `server/adaptation/engine.ts` inside `live-server.ts` whenever Gemini Live emits `inputAudioTranscription` text. On ordinary speech with no risk signal, it stays dormant and injects nothing into the conversation.

## Design boundaries
- No form, login, new UI or automatic WhatsApp contact.
- No external calls, audio storage or persistent sensitive transcript in this foundation.
- Rules are imperfect and can miss indirect expressions or misread quotations, history and negation.
- The independent verifier (`UnavailableVerifier`) remains an explicit unavailable stub, **not** a second working agent.
- When verification fails, never clear risk. A risk signal is not downgraded by an outage.
- `guidanceFor` only returns text. It never sends a notification or calls emergency services.

## Remaining hardening gates
1. Evaluate transcription accuracy, latency, and false-positive handling on real Brazilian Portuguese voice audio.
2. Connect an independent verifier with bounded latency, timeout, budget, and fail-safe behavior when ready.
3. Add clinical/accessibility review of crisis-resource phrasing and define retention/incident handling before any persistence or external alerting.

Run `pnpm test` and `pnpm lint` in CI before merging.
