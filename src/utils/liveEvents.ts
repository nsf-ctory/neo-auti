export type CallStatus = 'connecting' | 'listening' | 'speaking' | 'error';

export interface LiveServerEvent {
  ready?: boolean;
  interrupted?: boolean;
  audio?: string;
  turnComplete?: boolean;
  error?: unknown;
}

/**
 * Pure status transition for one server message.
 * `turnComplete` never clears `error`: a failed voice turn is followed by a
 * separate turnComplete, and only a ready signal, an interruption or a new
 * valid audio chunk recovers the visual state.
 */
export function nextCallStatus(
  current: CallStatus,
  message: LiveServerEvent
): CallStatus {
  let status = current;
  if (message.ready) status = 'listening';
  if (message.interrupted) status = 'listening';
  if (message.audio) status = 'speaking';
  if (message.turnComplete && status !== 'error') status = 'listening';
  if (message.error) status = 'error';
  return status;
}
