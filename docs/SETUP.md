# Setup e operação do `neo-auti`

## Requisitos

- Node.js `>=22.12.0` (o repositório fixa a linha 22 em `.node-version`).
- `pnpm@10.33.0` via Corepack, `fnm` ou gerenciador equivalente.
- Credencial server-side do adaptador de inferência atual.

## Configuração

```bash
cp .env.example .env
pnpm install --frozen-lockfile
pnpm dev
```

O servidor usa a porta `3000` por padrão. Em desenvolvimento, origens
`http://localhost:3000` e `http://127.0.0.1:3000` são aceitas automaticamente.

## Variáveis

| Variável | Padrão | Função |
| --- | --- | --- |
| `GEMINI_API_KEY` | obrigatório | Credencial server-side do adaptador atual. |
| `PORT` | `3000` | Porta HTTP e WebSocket. |
| `AUTI_AI_ENABLED` | habilitado | `false` impede novas sessões de inferência. |
| `AUTI_ALLOWED_ORIGINS` | vazio em produção | Origens públicas exatas, separadas por vírgula. |
| `AUTI_LIVE_VOICE` | `Charon` | Voz selecionada exclusivamente pelo servidor. |
| `AUTI_AI_CONCURRENCY` | `8` | Sessões de voz simultâneas por processo. |
| `AUTI_AI_STARTS_PER_MINUTE` | `30` | Novas sessões por minuto e por processo. |
| `AUTI_LIVE_DURATION_MS` | `300000` | Duração máxima de uma conversa de voz. |
| `AUTI_LIVE_SETUP_TIMEOUT_MS` | `15000` | Prazo para iniciar a sessão de voz. |
| `AUTI_MAX_PAYLOAD_BYTES` | `262144` | Limite de cada mensagem WebSocket. |
| `AUTI_LIVE_MESSAGES_PER_SECOND` | `100` | Limite de mensagens por conexão. |

Em produção, `AUTI_ALLOWED_ORIGINS` deve ser definido explicitamente. Uma lista
vazia rejeita chamadas de IA e evita publicar acidentalmente um endpoint aberto.

## Endpoints

| Rota | Método | Uso |
| --- | --- | --- |
| `/health` | `GET` | Alias público para o health check da Railway. |
| `/api/health` | `GET` | Saúde do processo; não prova inferência nem voz. |
| `/api/live` | WebSocket | Conversa de voz bidirecional. |

Uma requisição HTTP comum para `/api/live` recebe `426`; somente o upgrade
WebSocket abre a sessão. Rotas `/api/*` desconhecidas retornam JSON `404` e não
caem no fallback da SPA.

## Segurança e dados

- Não coloque segredos em variáveis `VITE_*` nem no bundle do frontend.
- O frontend público fica em `dist/client`; o bundle Node permanece fora da
  raiz estática.
- O navegador não envia modelo, voz nem system prompt.
- Origin reduz abuso no navegador, mas não autentica clientes fora dele.
- Os limites são locais ao processo; múltiplas réplicas multiplicam o teto.
- A aplicação atual não implementa banco, conta, billing, storage remoto nem
  memória entre conversas.
- Conteúdo de conversa é enviado ao adaptador de inferência configurado; termos
  e política de privacidade devem refletir o tratamento real antes de publicar.

## PWA e descoberta

- `manifest.webmanifest` identifica a instalação; os ícones declarados precisam
  existir em `public/pwa-192.png` e `public/pwa-512.png`.
- `sw.js` usa um nome de cache versionado. Atualize `CACHE_VERSION` quando o
  shell público mudar; rotas `/api/`, health e o próprio Service Worker nunca
  entram no cache.
- `robots.txt`, `sitemap.xml` e `llms.txt` descrevem apenas superfícies públicas.
  `robots.txt` orienta crawlers, mas não é controle de segurança para a API.

## Validação

```bash
pnpm lint
pnpm test
pnpm build
git diff --check
```

Os testes usam provedores simulados e não consomem credenciais reais.

## Deploy

O `Dockerfile` produz um único serviço Node com frontend estático, HTTP e
WebSocket. Esta cópia não possui destino de produção confirmado. Antes de
publicar, defina serviço, domínio, origem permitida, health check, rollback e
tratamento de dados; valide push, deploy, health e E2E como evidências separadas.

## Piloto de voz ElevenLabs (opt-in, não publicado)

A identidade e as instruções da Auti. não são alteradas. O Gemini Live continua recebendo áudio (com VAD configurado para `END_SENSITIVITY_LOW` e `silenceDurationMs: 1400`, preservando pausas e silêncios) e gerando a resposta; o piloto solicita a transcrição de saída, acumula os fragmentos e envia somente esse texto de resposta ao ElevenLabs, sentença a sentença. O áudio nativo do Gemini é descartado nesse modo. A API externa devolve PCM 24 kHz por streaming para o player existente. A síntese é incremental: assim que há uma ou mais sentenças completas (terminadas em pontuação seguida de espaço, com ao menos 80 caracteres acumulados), o lote é enfileirado e sintetizado em ordem, uma requisição por vez, enviando `previous_text` da sentença anterior no mesmo turno para manter continuidade de prosódia; o restante do texto é enviado no `turnComplete`, que só é emitido depois de a fila terminar. Ainda existe o custo de geração nativa do Gemini, e o texto só começa a ser falado depois da primeira sentença completa. Não é equivalente ao Live nativo até validar pausas, sobreposição de turnos e interrupção no navegador.

- Padrão e rollback: `AUTI_VOICE_PROVIDER=gemini`; nenhuma chamada ElevenLabs nesse modo.
- Ativação em ambiente isolado, com controle de acesso: `AUTI_VOICE_PROVIDER=elevenlabs` e `AUTI_ELEVENLABS_PILOT_ACK=true` apenas após revisar tratamento de dados e termos da voz.
- Configure `ELEVENLABS_API_KEY` no gerenciador de segredos do backend, restrita a TTS e com limite de créditos se disponível. OAuth do ChatGPT não fornece essa chave à aplicação. Não coloque em VITE_*, Git ou navegador.
- Modelo de referência: `eleven_v4` (`ELEVENLABS_MODEL_ID`, padrão `eleven_v4`), com `language_code: 'pt'`, `stability: 0.6`, `similarity_boost: 0.75`, `style: 0` e `use_speaker_boost: false`. A voz padrão configurável (`ELEVENLABS_VOICE_ID`, fallback `n2a9VtkZLl8j1FSXHsL7`) e candidatas como Carla (`mPDAoQyGzxBSkE0OAOKw`, reavaliada como incompatível pelo perfil energético) não são identidades vocais definitivas sem aprovação auditiva do criador.
- Limites padrão: 2.000 caracteres por turno, 10.000 por sessão e 10.000 por processo, com tetos configuráveis de 2.000, 10.000 e 100.000 (`AUTI_ELEVENLABS_MAX_TURN_CHARS`, `AUTI_ELEVENLABS_MAX_SESSION_CHARS`, `AUTI_ELEVENLABS_MAX_PROCESS_CHARS`). Cada sentença é reservada antes da chamada e não é devolvida. Cada requisição tem timeout de 45 s e limite de 120 s de áudio PCM. Não são um teto financeiro persistente: reinícios/réplicas reiniciam/multiplicam os limites. Não habilitar publicamente sem controles de abuso e orçamento independentes.
- Cancelamento no encerramento e na interrupção nativa do Gemini (`serverContent.interrupted`); fragmentos de `inputTranscription` não disparam interrupção falsa. Sem retry automático ou alternância de voz no meio da resposta. Falhas exibem erro genérico: o servidor emite primeiro `{ interrupted, error }` e, depois, `{ turnComplete }` como evento separado; o cliente mantém o estado de erro até uma nova resposta válida. Interromper descarta a fila e o áudio ainda não enviado. O teste E2E precisa medir latência, integridade do texto, naturalidade e interrupções durante playback, inclusive depois do turnComplete. Ausência de transcrição pode resultar em silêncio.
- O adaptador não persiste nem registra transcrições; o fornecedor recebe o texto de saída, que pode conter informações sensíveis. Retenção do fornecedor depende do contrato/plano; não afirmar zero retenção. Atualizar política pública e informar o usuário antes de liberar o modo externo.

Validação: `pnpm lint && pnpm test && pnpm build`. Os testes do adaptador usam fetch simulado (zero chamadas reais). Depois, em staging restrito, fazer teste auditivo com conteúdo fictício em português brasileiro, confirmar quota/latência, cancelar no meio da fala e verificar rollback para Gemini. Não fazer merge/deploy de produção antes desse gate.

Referências: https://elevenlabs.io/docs/api-reference/text-to-speech/stream e https://ai.google.dev/gemini-api/docs/live-guide .
