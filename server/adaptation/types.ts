export type LengthPreference = 'default' | 'short' | 'detailed';
export type StylePreference = 'default' | 'direct' | 'gentle';
export type ListeningMode = 'default' | 'vent_only';

export interface SessionAdaptationState {
  paused: boolean;
  length: LengthPreference;
  style: StylePreference;
  listening: ListeningMode;
  overloadActive: boolean;
}

export interface LatentDirective {
  source: 'safety' | 'adaptation';
  trigger: string;
  instruction: string;
  interrupt: boolean;
}
