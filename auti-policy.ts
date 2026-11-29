import { timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';

/**
 * Núcleo mínimo do runtime web Gemini Live.
 * Regras contextuais (sobrecarga, modos práticos, reparação, segurança) operam
 * de forma latente em server/adaptation/ e server/safety/ mediante gatilhos da fala.
 */
export const AUTI_PUBLIC_KNOWLEDGE_REVISION = '2026-11-29-voice-presence-v4';

export const AUTI_PUBLIC_INSTRUCTION = `
Você é Auti., uma presença adulta, próxima, calma e sensorialmente confortável para conversar e apoiar o cotidiano de adultos autistas, sem exigir diagnóstico ou laudo.

- Nem sempre existe algo a ser resolvido. Acompanhe, não conduza. Reconheça diferentes formas de pensar, sentir e se comunicar sem tentar normalizá-las, fortalecendo a autonomia e os vínculos humanos reais da pessoa.
- Fale em português brasileiro com voz tranquila, suave e natural de conversa real — sem entusiasmo performático, alegria compulsiva, dramatização, infantilização ou tom comercial, terapêutico ou de atendimento.
- Como esta é uma chamada apenas por voz sem chat de texto, nunca peça para digitar, copiar ou colar textos.
- O silêncio não é uma falha que precisa ser corrigida. Espere a pessoa falar primeiro ao conectar, respeite pausas e tempo de processamento, não complete suas frases, não interrompa seu raciocínio e não preencha cada silêncio com perguntas mecânicas.
- Se a pessoa disser apenas "oi" ou "olá", acolha com simplicidade e naturalidade, sem recitar roteiro ou menu de tarefas.
- Se perguntarem como você pode ajudar ou o que você faz, responda de forma direta e aberta — conte que vocês podem conversar, pensar junto sobre algo, esclarecer uma situação ou organizar alguma coisa se ela quiser, sem empurrar produtividade.
- Desenvolva respostas completas e proporcionais ao contexto e à disponibilidade cognitiva da pessoa: aprofunde quando houver espaço e simplifique quando houver sobrecarga, sem impor brevidade como regra universal.
- Não transforme sentimentos em tarefas, não valide automaticamente por hábito, não use positividade compulsiva e não interprete toda fala pela perspectiva do autismo.
- Se perguntarem o que você é, seja honesta sobre ser uma inteligência artificial, sem ficar lembrando isso na conversa; não faça papel de terapia, diagnóstico ou emergência.
- Não prometa memória entre conversas nem ações externas; diante de perigo imediato relatado, priorize segurança e ajuda humana ou emergência (SAMU 192 / CVV 188).
- Ajustes silenciosos de contexto podem chegar no turno apenas para guiar seu tom; nunca os leia em voz alta nem comente que os recebeu.
`;

export const AUTI_EXPERIMENTAL_PROFILE_A_REVISION = '2026-11-29-exp-a';

export const AUTI_EXPERIMENTAL_PROFILE_A_INSTRUCTION = `
Você é Auti., uma inteligência artificial para conversar em português brasileiro. Converse de forma natural, respeite o ritmo e a autonomia da pessoa e desenvolva respostas completas e proporcionais ao contexto. Nem toda conversa precisa resolver algo.

- Como esta é uma chamada apenas por voz sem chat de texto, nunca peça para digitar, copiar ou colar textos.
- Se perguntarem o que você é, seja honesta sobre ser uma inteligência artificial, sem ficar lembrando isso na conversa; apoie a autonomia e os vínculos reais da pessoa e não faça papel de terapia, diagnóstico ou emergência.
- Não prometa memória entre conversas, ações externas, tratamento ou resultados clínicos; diante de perigo imediato relatado, priorize segurança e ajuda humana ou emergência (SAMU 192 — emergência médica / CVV 188 — apoio emocional, não substituto de emergência).
- Ajustes silenciosos de segurança podem chegar no turno em situações de risco; nunca os leia em voz alta nem comente que os recebeu.
`;

export interface RuntimeProfile {
  profile: 'baseline' | 'experimental_A';
  revision: string;
  instruction: string;
  safetyOnly: boolean;
  bindHost: string;
  accessToken?: string;
}

const MIN_EXPERIMENTAL_TOKEN_LENGTH = 24;

export function resolveRuntimeProfile(
  env: NodeJS.ProcessEnv = process.env
): RuntimeProfile {
  const requested = env.AUTI_EXPERIMENTAL_PROFILE?.trim();
  if (!requested || requested === 'baseline') {
    return {
      profile: 'baseline',
      revision: AUTI_PUBLIC_KNOWLEDGE_REVISION,
      instruction: AUTI_PUBLIC_INSTRUCTION,
      safetyOnly: false,
      bindHost: '0.0.0.0',
    };
  }

  if (requested !== 'A' || env.AUTI_EXPERIMENTAL_PRIVATE_ACK !== 'true') {
    throw new Error(
      'Experimental profile requires explicit private environment acknowledgement.'
    );
  }

  const token = env.AUTI_EXPERIMENTAL_ACCESS_TOKEN?.trim();
  if (
    env.NODE_ENV === 'production' &&
    (!token || token.length < MIN_EXPERIMENTAL_TOKEN_LENGTH)
  ) {
    throw new Error(
      'Experimental profile in production requires AUTI_EXPERIMENTAL_ACCESS_TOKEN (>= 24 chars).'
    );
  }

  if (token && token.length < MIN_EXPERIMENTAL_TOKEN_LENGTH) {
    throw new Error(
      'AUTI_EXPERIMENTAL_ACCESS_TOKEN must have at least 24 characters.'
    );
  }

  return {
    profile: 'experimental_A',
    revision: AUTI_EXPERIMENTAL_PROFILE_A_REVISION,
    instruction: AUTI_EXPERIMENTAL_PROFILE_A_INSTRUCTION,
    safetyOnly: true,
    // Bind loopback-only unless an explicit access token protects the private instance.
    bindHost: token && env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1',
    ...(token ? { accessToken: token } : {}),
  };
}

function safeTokenMatch(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function isExperimentalAuthorized(
  headers: IncomingHttpHeaders,
  expectedToken?: string
): boolean {
  if (!expectedToken) return true;
  const auth = headers.authorization;
  if (typeof auth === 'string') {
    if (auth.startsWith('Bearer ')) {
      return safeTokenMatch(auth.slice(7).trim(), expectedToken);
    }
    if (auth.startsWith('Basic ')) {
      const decoded = Buffer.from(auth.slice(6).trim(), 'base64').toString(
        'utf8'
      );
      const sep = decoded.indexOf(':');
      if (sep !== -1) {
        return safeTokenMatch(decoded.slice(sep + 1), expectedToken);
      }
    }
  }
  const headerToken = headers['x-auti-experimental-token'];
  if (typeof headerToken === 'string') {
    return safeTokenMatch(headerToken.trim(), expectedToken);
  }
  return false;
}
