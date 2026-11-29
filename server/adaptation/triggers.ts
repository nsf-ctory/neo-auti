export type AdaptationTrigger =
  | 'pause'
  | 'resume'
  | 'reset'
  | 'overload'
  | 'length_short'
  | 'length_detailed'
  | 'style_direct'
  | 'vent_only'
  | 'repair'
  | 'communication'
  | 'organization'
  | 'clarity';

const TRIGGER_PATTERNS: ReadonlyArray<
  readonly [AdaptationTrigger, RegExp]
> = [
  [
    'pause',
    /\b(?:pause|pausar|parar?)\s+(?:a\s+)?adaptacao\b|\bsem\s+adaptacao\b/,
  ],
  ['resume', /\b(?:retome|retomar|volte|voltar)\s+(?:a\s+)?adaptacao\b/],
  [
    'reset',
    /\b(?:reinicie|reiniciar|resete|resetar|limpe|limpar|esqueca|esquecer)\s+(?:as\s+|minhas\s+)?preferencias\b|\besqueca\s+isso\b/,
  ],
  [
    'overload',
    /\b(?:sobrecarregad[oa]|sobrecarga|cabeca\s+cheia|muito\s+estimulo|muita\s+coisa|nao\s+consigo\s+(?:ler|ouvir|pensar|processar)|so\s+consigo\s+(?:ouvir|ler)\s+uma\s+frase|em\s+(?:meltdown|shutdown)|limite\s+sensorial|exausto\s+demais)\b/,
  ],
  [
    'length_short',
    /\b(?:mais\s+curt[oa]|respostas?\s+curtas?|seja\s+breve|em\s+uma\s+frase|uma\s+linha|bem\s+direto|menos\s+palavras|sem\s+enrolacao)\b/,
  ],
  [
    'length_detailed',
    /\b(?:pode\s+detalhar|mais\s+detalhes|explique\s+melhor|me\s+explique\s+com\s+detalhes|quero\s+mais\s+detalhes)\b/,
  ],
  [
    'style_direct',
    /\b(?:tom\s+mais\s+direto|fale\s+direto|sem\s+rodeios|sem\s+listas|texto\s+corrido)\b/,
  ],
  [
    'vent_only',
    /\b(?:so\s+quero\s+desabafar|nao\s+quero\s+conselho|sem\s+conselhos?|apenas\s+(?:me\s+)?ouca|so\s+me\s+escuta)\b/,
  ],
  [
    'repair',
    /\b(?:voce\s+)?entendeu\s+(?:tudo\s+)?errado\b|\bnao\s+foi\s+isso\b|\bnao\s+e\s+isso\s+que\s+eu\s+quis\s+dizer\b/,
  ],
  [
    'communication',
    /\b(?:responder|escrever|mandar|ensaiar)\s+(?:uma\s+|essa\s+)?(?:mensagem|email|e-mail|resposta|chefe|colega)\b|\bmensagem\s+dificil\b/,
  ],
  [
    'organization',
    /\b(?:nao\s+consigo\s+comecar|travad[oa]\s+(?:pra|para)\s+(?:comecar|fazer|responder)|organizar\s+(?:a\s+|minha\s+)?rotina|destravar\s+(?:uma\s+)?tarefa|por\s+onde\s+comeco)\b/,
  ],
  [
    'clarity',
    /\b(?:nao\s+entendi\s+o\s+que\s+(?:ele|ela|isso|voce|fulano)?\s*quis\s+dizer|situacao\s+social\s+confusa|mensagem\s+ambigua|separar\s+fatos)\b/,
  ],
];

export function normalizePtBr(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function detectAdaptationTriggers(text: string): AdaptationTrigger[] {
  const normalized = normalizePtBr(text);
  const matched: AdaptationTrigger[] = [];
  for (const [trigger, pattern] of TRIGGER_PATTERNS) {
    if (pattern.test(normalized)) {
      matched.push(trigger);
    }
  }
  return matched;
}
