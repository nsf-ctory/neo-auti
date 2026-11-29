import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextCallStatus, type CallStatus, type LiveServerEvent } from '../src/utils/liveEvents';

const run = (start: CallStatus, events: LiveServerEvent[]) =>
  events.reduce(nextCallStatus, start);

test('turnComplete after a voice failure keeps the error state', () => {
  const afterFailure = run('speaking', [
    { interrupted: true, error: 'Voz temporariamente indisponível.' },
  ]);
  assert.equal(afterFailure, 'error');
  assert.equal(nextCallStatus(afterFailure, { turnComplete: true }), 'error');
});

test('a new valid audio chunk recovers the visual state after an error', () => {
  const status = run('listening', [
    { interrupted: true, error: 'Voz temporariamente indisponível.' },
    { turnComplete: true },
    { audio: 'AAAA' },
  ]);
  assert.equal(status, 'speaking');
  assert.equal(nextCallStatus(status, { turnComplete: true }), 'listening');
});

test('ordinary turn lifecycle is unchanged and error text never drives state', () => {
  assert.equal(run('connecting', [{ ready: true }]), 'listening');
  assert.equal(run('listening', [{ audio: 'AAAA' }, { interrupted: true }]), 'listening');
  assert.equal(run('speaking', [{ turnComplete: true }]), 'listening');
  assert.equal(run('listening', [{ error: 'private provider detail' }]), 'error');
});
