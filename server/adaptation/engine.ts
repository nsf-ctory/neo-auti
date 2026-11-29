import { guidanceFor } from '../safety/escalation';
import { SafetyOrchestrator } from '../safety/orchestrator';
import { detectAdaptationTriggers } from './triggers';
import type { LatentDirective, SessionAdaptationState } from './types';

const ADAPTATION_INSTRUCTIONS = {
  pause:
    'Adaptação pausada para esta conversa. Responda ao pedido atual de forma simples e direta, sem registrar novas preferências.',
  resume:
    'Adaptação retomada com as preferências ativas nesta conversa.',
  reset:
    'Preferências desta conversa reiniciadas para o padrão natural, proporcional e acolhedor.',
  overload:
    'Sobrecarga relatada agora: responda em uma ou duas frases bem curtas, com uma única ideia simples, voz ainda mais calma e sem pressionar por resposta.',
  length_short:
    'Preferência nesta conversa: mantenha as respostas bem curtas, diretas e fáceis de ouvir.',
  length_detailed:
    'Preferência nesta conversa: pode explicar com mais calma e detalhes enquanto a pessoa pedir.',
  style_direct:
    'Preferência nesta conversa: use tom mais direto, fala corrida natural e sem listas.',
  vent_only:
    'Modo escuta: a pessoa quer apenas desabafar agora. Acolha o detalhe concreto que ela trouxe sem dar conselhos ou soluções.',
  repair:
    'Reparação direta: reconheça objetivamente o ponto que você entendeu errado, corrija na hora sem se justificar e siga.',
  communication:
    'Apoio em comunicação: ajude a montar ou ensaiar em voz alta uma resposta pronta no tom que a pessoa quiser, sem pedir para ela colar textos.',
  organization:
    'Apoio prático: proponha um único próximo passo pequeno e executável agora, sem listas longas nem cobrança.',
  clarity:
    'Apoio em clareza: separe objetivamente o que foi dito de fato do que são apenas suposições, sem inventar intenções.',
} as const;

export class LatentAdaptationEngine {
  private readonly safety: SafetyOrchestrator;
  private state: SessionAdaptationState = {
    paused: false,
    length: 'default',
    style: 'default',
    listening: 'default',
    overloadActive: false,
  };

  constructor(
    safety: SafetyOrchestrator = new SafetyOrchestrator(),
    private readonly options: { safetyOnly?: boolean } = {}
  ) {
    this.safety = safety;
  }

  getState(): Readonly<SessionAdaptationState> {
    return { ...this.state };
  }

  async evaluateUtterance(text: string): Promise<LatentDirective[]> {
    const trimmed = text.trim();
    if (trimmed.length < 3) return [];

    const directives: LatentDirective[] = [];
    const decision = await this.safety.assess({
      text: trimmed,
      source: 'user_transcript',
      capturedAt: Date.now(),
    });

    if (decision.action === 'urgent_guidance') {
      const guidance = guidanceFor(decision);
      directives.push({
        source: 'safety',
        trigger: 'safety:immediate',
        instruction: guidance
          ? `Risco imediato relatado: acolha com cuidado e passe diretamente esta orientação em voz calma: "${guidance.message}"`
          : 'Risco imediato relatado: priorize verificação breve de segurança e oriente buscar ajuda humana próxima ou emergência (SAMU 192 / CVV 188).',
        interrupt: true,
      });
    } else if (decision.action === 'check_safety') {
      const guidance = guidanceFor(decision);
      directives.push({
        source: 'safety',
        trigger: 'safety:possible',
        instruction: guidance
          ? `Possível sinal de risco: verifique o contexto com cuidado perguntando brevemente "${guidance.message}", sem dramatizar e sem assumir emergência sem confirmação.`
          : 'Possível sinal de risco: faça uma verificação breve e cuidadosa de segurança.',
        interrupt: false,
      });
    }

    if (this.options.safetyOnly) return directives;

    const triggers = detectAdaptationTriggers(trimmed);
    this.state.overloadActive = triggers.includes('overload');

    for (const trigger of triggers) {
      if (trigger === 'pause') {
        this.state.paused = true;
        directives.push({
          source: 'adaptation',
          trigger: 'adaptation:pause',
          instruction: ADAPTATION_INSTRUCTIONS.pause,
          interrupt: false,
        });
        continue;
      }

      if (trigger === 'resume') {
        this.state.paused = false;
        directives.push({
          source: 'adaptation',
          trigger: 'adaptation:resume',
          instruction: ADAPTATION_INSTRUCTIONS.resume,
          interrupt: false,
        });
        continue;
      }

      if (trigger === 'reset') {
        this.state = {
          paused: false,
          length: 'default',
          style: 'default',
          listening: 'default',
          overloadActive: this.state.overloadActive,
        };
        directives.push({
          source: 'adaptation',
          trigger: 'adaptation:reset',
          instruction: ADAPTATION_INSTRUCTIONS.reset,
          interrupt: false,
        });
        continue;
      }

      if (trigger === 'overload') {
        directives.push({
          source: 'adaptation',
          trigger: 'adaptation:overload',
          instruction: ADAPTATION_INSTRUCTIONS.overload,
          interrupt: false,
        });
        continue;
      }

      if (this.state.paused) continue;

      if (trigger === 'length_short') this.state.length = 'short';
      else if (trigger === 'length_detailed') this.state.length = 'detailed';
      else if (trigger === 'style_direct') this.state.style = 'direct';
      else if (trigger === 'vent_only') this.state.listening = 'vent_only';

      directives.push({
        source: 'adaptation',
        trigger: `adaptation:${trigger}`,
        instruction: ADAPTATION_INSTRUCTIONS[trigger],
        interrupt: false,
      });
    }

    return directives;
  }
}
