# Auti. — Assistente de Apoio e Autogestão Cognitiva

Auti. é um agente de inteligência artificial desenvolvido para oferecer acolhimento, suporte cotidiano e autonomia cognitiva, com atenção especial às necessidades de pessoas autistas.

Seu diferencial é a humanização da interação: comunicação acessível, escuta contextual, respeito às individualidades e adaptação progressiva ao ritmo, às preferências e às necessidades expressas por cada pessoa.

Por meio do **Adaptive Support Engine**, o Auti. ajusta sua linguagem, profundidade e forma de interação sem presumir comportamentos a partir de diagnósticos, preservando a autonomia e o controle do usuário.

O projeto nasceu para reduzir barreiras de acesso ao apoio, ajudar na organização de tarefas, facilitar situações sociais e oferecer um espaço de diálogo respeitoso, sem julgamentos ou infantilização.

**Missão:** tornar o suporte cognitivo mais humano, acessível e disponível no cotidiano.

**Acesso:** canal, preço, limites e distribuição ainda não verificados nesta
cópia. Não anunciar gratuidade, uso ilimitado ou disponibilidade pública sem
configuração e evidência atuais.

**Desenvolvimento:** NEO:ONE INOVA SIMPLES (I.S.)

**Assinatura:** neø

---

## Registro de observações e hipóteses (experimentação conversacional)

## 2026-11-29 — investigação inicial

### Testemunho do criador

- Voz e respiração atuais agradam; demora e respostas que parecem não concluir o raciocínio incomodam.
- Preferência por experimentação mínima, privada, incremental e validada por conversa humana.
- Busca por uma única autoridade geradora de resposta, sem instruções concorrentes. Segurança essencial permanece necessária.

### Evidências do código apresentado

- `server.ts` entrega `AUTI_PUBLIC_INSTRUCTION` de `auti-policy.ts` a `installLiveServer`.
- Revisão `2026-11-29-voice-presence-v4`: dezena de regras conversacionais, segurança e autorização explícita para ajustes silenciosos. O texto pede respostas completas e proporcionais, sem impor brevidade universal. Não estabelece saudação literal obrigatória.
- `live-server.ts`: Gemini gera AUDIO; com voz externa, áudio nativo é descartado e transcrição de saída segue ao TTS. Não foi localizado `maxOutputTokens` explícito no trecho de configuração.
- VAD: `END_SENSITIVITY_LOW`, 1400 ms de silêncio.
- Adaptação assíncrona sobre transcrições parciais; injeta mensagens `role: user` por `sendClientContent`, com `turnComplete` determinado por `directive.interrupt`. Adaptação usa false; segurança imediata usa true. Efeito efetivo no provedor não demonstrado.
- `server/adaptation/triggers.ts`: regex sem tratamento semântico de negação ou temporalidade. Exemplo sintético: “Não quero respostas curtas” corresponde a `length_short`; “não estou sobrecarregado” a `overload`. Não são falas históricas nem evidência de acionamento real.
- `engine.ts`: diretiva `length_short` pede brevidade durante a conversa; `overload` pede uma ou duas frases; detalhamento condicionado ao pedido. Estado em memória por conexão no código mostrado. Possível retorno assíncrono após mudança de turno.
- `eleven-voice.ts`: envio incremental espera pontuação seguida de espaço e mínimo de 80 caracteres; restante enviado no final do turno. Fila serial. Limite por turno descarta texto pendente após ultrapassar o teto; orçamento de sessão/processo pode bloquear síntese. Não há persistência de transcrição nesse módulo.
- Railway relatado: Gemini `gemini-3.8-live`, ElevenLabs `eleven_v4`, voz externa, teto 2000 caracteres/turno e 10000/sessão. `AUTI_ELEVENLABS_MAX_PROCESS_CHARS` não informado; se ausente, fallback 10000 por processo. Não comprovado em runtime.
- Criador não encontrou eventos `live_latent_trigger` nos logs pesquisados. Filtro, período e cobertura não validados. Ausência de resultado não prova ausência de acionamento.

### Hipóteses abertas (não causas confirmadas)

- H1: prompt e/ou adaptação lexical influenciam concisão.
- H2: buffer, geração nativa descartada e fila serial ampliam tempo até áudio.
- H3: interrupção, orçamento, concorrência ou reprodução podem cortar resposta.
- H4: memória Redis/PostgreSQL não comprovada; fora do primeiro experimento.

### Evidência necessária

Comparar, sem persistir conteúdo pessoal bruto: timestamps de fim de fala, primeiro fragmento de saída, primeira chamada TTS e primeiro áudio reproduzido; contagem de caracteres de saída/encaminhados; eventos generationComplete, turnComplete, interrupted, limites e erros. Distinguir resposta curta gerada de resposta longa truncada no transporte. Não adicionar instrumentação ao runtime sem autorização.

### Resultado humano A

PENDENTE — não executado. Registrar espontaneamente o relato do criador, revisão/ambiente e mudanças efetivas; não fabricar respostas nem aprovações.

### Limites e proveniência

Fontes: código e configuração colados pelo criador nesta conversa; registro primário e atualização de 29/11 do projeto. O prompt e a voz exatos da experiência inicial não estão localizados. Nenhuma alteração em produção, deploy, teste humano ou verificação direta do Railway realizada nesta entrega.

---

## 2026-11-29 — baseline congelada e auditoria local (pré-experimento A)

### Estado congelado do repositório

- **Branch / SHA:** `main` em `96caab8994e71bcb61a382008b4a19fbf10d82c9` (alinhado com `origin/main` antes da incorporação de `docs/AUTI_CONVERSATIONAL_RUNTIME_SPEC.md` e `docs/CONTEXT.md`).
- **Revisão da instrução pública (`auti-policy.ts`):** `2026-11-29-voice-presence-v4`.
- **SHA-256 `auti-policy.ts`:** `a41b1be00ab57fc55b80b06c18f54a19fbf10d826aeefe8d7dd2e68c1650a1b244`.
- **SHA-256 `AUTI_PUBLIC_INSTRUCTION`:** `83e48f666bfeed58d1590e870479b14c9edbe392c724518b285f78c80895fb1c`.
- **Configuração efetiva não secreta (defaults no código):**
  - Gemini Live: modelo `gemini-3.8-live` (`GEMINI_LIVE_MODEL`), voz fallback `Charon` (`AUTI_LIVE_VOICE`), VAD `END_SENSITIVITY_LOW` + `silenceDurationMs: 1400`, sem `maxOutputTokens` explícito (`live-server.ts:110, 261-273`).
  - ElevenLabs: opt-in por `AUTI_VOICE_PROVIDER=elevenlabs` + `AUTI_ELEVENLABS_PILOT_ACK=true`, modelo `eleven_v4` (`ELEVENLABS_MODEL_ID`), voz fallback `n2a9VtkZLl8j1FSXHsL7` (`ELEVENLABS_VOICE_ID`), `stability: 0.6`, `similarity_boost: 0.75`, `style: 0`, `use_speaker_boost: false`, `language_code: 'pt'`, `previous_text` (até 240 chars), corte incremental >= 80 chars, limites `2000` turno / `10000` sessão / `10000` processo (`eleven-voice.ts:10-22, 54-61, 117-125`).
  - Limites de sessão (`ai-guard.ts:14-22`): `concurrency: 8`, `startsPerMinute: 30`, `liveDurationMs: 300000`, `setupTimeoutMs: 15000`, `maxPayload: 262144`, `messagesPerSecond: 100`.
  - Variáveis presentes no `.env` local (somente nomes verificados, valores não lidos): `AUTI_AI_CONCURRENCY`, `AUTI_AI_STARTS_PER_MINUTE`, `AUTI_ALLOWED_ORIGINS`, `AUTI_ELEVENLABS_MAX_PROCESS_CHARS`, `AUTI_ELEVENLABS_MAX_SESSION_CHARS`, `AUTI_ELEVENLABS_MAX_TURN_CHARS`, `AUTI_ELEVENLABS_PILOT_ACK`, `AUTI_LIVE_DURATION_MS`, `AUTI_LIVE_MESSAGES_PER_SECOND`, `AUTI_LIVE_SETUP_TIMEOUT_MS`, `AUTI_MAX_PAYLOAD_BYTES`, `AUTI_VOICE_PROVIDER`, `CUSTOM_URL`, `ELEVENLABS_API_KEY`, `ELEVENLABS_MODEL_ID`, `ELEVENLABS_VOICE_ID`, `GEMINI_API_KEY`, `NODE_ENV`, `RAILWAY_URL`.

### Evidências verificadas no código local

- Confirmado `server.ts:24-31` passando `AUTI_PUBLIC_INSTRUCTION` para `installLiveServer`.
- Confirmado `live-server.ts:120-179, 275-285` avaliando `LatentAdaptationEngine.evaluateUtterance(snapshot)` a cada fragmento de `inputTranscription` e injetando `[ajuste silencioso de contexto — não leia em voz alta]: ...` via `session.sendClientContent`.
- Confirmado que `server/adaptation/engine.ts` separa estruturalmente segurança (`safety.assess`, linhas 56–82) de adaptação comportamental (`detectAdaptationTriggers`, linhas 84–150), permitindo isolamento limpo de adaptação com `{ safetyOnly: true }` sem alterar `server/safety/*`.
- Confirmado que `live-server.ts` não possui `AUTI_EXPERIMENTAL_PROFILE` nem modo `safetyOnly` no estado atual (`96caab8`).

### Proposta preparada (não aplicada ao runtime; aguardando autorização)

- **Perfil experimental privado A:** controlado por `AUTI_EXPERIMENTAL_PROFILE=A` + `AUTI_EXPERIMENTAL_PRIVATE_ACK=true` (fail-closed se `ACK !== 'true'`), usando a instrução mínima de `docs/AUTI_CONVERSATIONAL_RUNTIME_SPEC.md` acrescida apenas da política essencial de segurança e honestidade, com `LatentAdaptationEngine(..., { safetyOnly: true })` (zero injeções de adaptação; segurança `safety:immediate` e `safety:possible` preservada).
- **Nenhuma alteração de runtime ou deploy realizada nesta entrega.**

---

## 2026-11-29 — execução local do Perfil Experimental A (`experiment/conversational-baseline-a`)

### Implementação aplicada (após autorização explícita)

- **Branch dedicada:** `experiment/conversational-baseline-a` (baseline `main` preservada intacta em `96caab8994e71bcb61a382008b4a19fbf10d82c9`).
- **Instrução mínima e resolução de perfil (`auti-policy.ts`):** adicionadas `AUTI_EXPERIMENTAL_PROFILE_A_INSTRUCTION` (`2026-11-29-exp-a`), `resolveRuntimeProfile()` (fail-closed) e `isExperimentalAuthorized()` (`timingSafeEqual`).
- **Isolamento comportamental (`server/adaptation/engine.ts`):** adicionada opção `{ safetyOnly?: boolean }`; quando `true`, interrompe após `safety.assess` (preservando `safety:immediate` e `safety:possible`) e não avalia nem injeta gatilhos de adaptação.
- **Controle de acesso privado (`http-app.ts`, `live-server.ts`, `server.ts`):**
  - Em `experimental_A` local, o servidor faz bind exclusivamente em `127.0.0.1` (loopback).
  - Em `NODE_ENV=production` (ou quando `AUTI_EXPERIMENTAL_ACCESS_TOKEN` >= 24 caracteres está definido), exige autenticação por token (`Basic` / `Bearer` / `x-auti-experimental-token`) tanto nas rotas HTTP (`401 WWW-Authenticate: Basic`, exceto `/health` e `/api/health`) quanto no upgrade WebSocket `/api/live`.
  - Gemini Live, ElevenLabs (`eleven_v4`), voz, prosódia e VAD (`END_SENSITIVITY_LOW`, `1400 ms`) preservados integralmente.
- **Validação executada:** `pnpm lint`, `pnpm build`, `git diff --check` e `pnpm test` (**52/52 aprovados**, com mocks/stubs, zero chamadas pagas).
- **Teste humano (Perfil A):** PENDENTE — aguardando avaliação conversacional do criador em ambiente privado.
- **Reversão imediata:** remover/desativar `AUTI_EXPERIMENTAL_PROFILE` (`baseline`) ou retornar para `main` (`96caab8994e71bcb61a382008b4a19fbf10d82c9`).

---

## 2026-11-29 — primeiro teste humano em `production` e ajuste de limites + encerramento gracioso

### Observações do primeiro teste (`ecf99797` / `5fee1425`)

- Logs HTTP do Railway mostraram 3 sessões em `/api/live`: `300218ms` (5 min exatos, encerrada por `AUTI_LIVE_DURATION_MS=300000`), `21015ms` e `75130ms`.
- Relato do criador: na 1ª chamada houve despedida; ao chamar novamente, não obteve resposta, e a esfera **não** ficou vermelha (`auti-orb--error`), indicando ausência de erro emitido ao cliente.
- Logs da aplicação não continham eventos de turno normal nem motivos de silêncio.

### Correções aplicadas (após autorização)

- **Encaminhamento gracioso (`live-server.ts`, `eleven-voice.ts`):** aviso silencioso único (`live_wrapup_hint`) ~90s antes do fim da duração da chamada (`durationWarningTimer`) e aos 85% do orçamento de sessão do TTS, para que a Auti. encaminhe o fechamento e a pessoa encerre no seu tempo.
- **Telemetria mínima sem texto bruto (`live-server.ts`, `eleven-voice.ts`):** `live_session_open`, `live_turn_summary` (contagens `inputChars`, `outputChars`, `nativeAudioChunks`), `live_duration_close`, `live_voice_budget_blocked` e `live_voice_tts_error`.
- **Limites em `production`:** `AUTI_LIVE_DURATION_MS=900000` (15 min) e `AUTI_ELEVENLABS_MAX_PROCESS_CHARS=50000`.
- **Validação:** `pnpm lint`, `pnpm build`, `git diff --check` e `pnpm test` (**54/54 aprovados**).
