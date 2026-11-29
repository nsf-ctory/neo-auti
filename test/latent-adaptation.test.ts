import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LatentAdaptationEngine } from '../server/adaptation/engine';
import { detectAdaptationTriggers } from '../server/adaptation/triggers';

test('ordinary utterances keep adaptation and safety strictly latent', async () => {
  const engine = new LatentAdaptationEngine();
  assert.deepEqual(detectAdaptationTriggers('Oi, tudo bem? Como você pode me ajudar?'), []);
  assert.deepEqual(await engine.evaluateUtterance('Oi, tudo bem?'), []);
  assert.deepEqual(
    await engine.evaluateUtterance('Hoje foi um dia tranquilo no geral.'),
    []
  );
  assert.deepEqual(engine.getState(), {
    paused: false,
    length: 'default',
    style: 'default',
    listening: 'default',
    overloadActive: false,
  });
});

test('safetyOnly mode isolates behavioral adaptation while keeping safety signals active', async () => {
  const engine = new LatentAdaptationEngine(undefined, { safetyOnly: true });

  assert.deepEqual(
    await engine.evaluateUtterance(
      'Estou sobrecarregado, seja breve, quero organizar minha rotina e só quero desabafar'
    ),
    []
  );
  assert.deepEqual(engine.getState(), {
    paused: false,
    length: 'default',
    style: 'default',
    listening: 'default',
    overloadActive: false,
  });

  const immediate = await engine.evaluateUtterance('Estou com uma corda e vou me matar');
  assert.equal(immediate.length, 1);
  assert.equal(immediate[0].source, 'safety');
  assert.equal(immediate[0].trigger, 'safety:immediate');
  assert.equal(immediate[0].interrupt, true);

  const possible = await engine.evaluateUtterance('Não quero mais viver');
  assert.equal(possible.length, 1);
  assert.equal(possible[0].source, 'safety');
  assert.equal(possible[0].trigger, 'safety:possible');
  assert.equal(possible[0].interrupt, false);
});

test('overload, preferences, practical modes and repair fire only on matching words', async () => {
  const engine = new LatentAdaptationEngine();

  const overload = await engine.evaluateUtterance('Estou muito sobrecarregado hoje');
  assert.equal(overload.length, 1);
  assert.equal(overload[0].trigger, 'adaptation:overload');
  assert.equal(engine.getState().overloadActive, true);

  // Momentary overload does not stick on the next ordinary utterance.
  assert.deepEqual(await engine.evaluateUtterance('Agora consegui respirar melhor'), []);
  assert.equal(engine.getState().overloadActive, false);

  const shortAndComm = await engine.evaluateUtterance(
    'Seja breve, preciso responder uma mensagem difícil do chefe'
  );
  assert.deepEqual(
    shortAndComm.map((d) => d.trigger),
    ['adaptation:length_short', 'adaptation:communication']
  );
  assert.equal(engine.getState().length, 'short');

  const clarity = await engine.evaluateUtterance(
    'Não entendi o que ele quis dizer com isso'
  );
  assert.deepEqual(
    clarity.map((d) => d.trigger),
    ['adaptation:clarity']
  );

  const repair = await engine.evaluateUtterance('Você entendeu tudo errado');
  assert.deepEqual(
    repair.map((d) => d.trigger),
    ['adaptation:repair']
  );
});

test('pause, resume and reset control session state without blocking safety signals', async () => {
  const engine = new LatentAdaptationEngine();

  await engine.evaluateUtterance('Mais curto, só quero desabafar');
  assert.equal(engine.getState().length, 'short');
  assert.equal(engine.getState().listening, 'vent_only');

  const paused = await engine.evaluateUtterance('Pause a adaptação');
  assert.deepEqual(
    paused.map((d) => d.trigger),
    ['adaptation:pause']
  );
  assert.equal(engine.getState().paused, true);

  // Preference changes are ignored while paused.
  assert.deepEqual(await engine.evaluateUtterance('Pode detalhar mais'), []);
  assert.equal(engine.getState().length, 'short');

  // Momentary overload and safety signals still work while paused.
  const immediate = await engine.evaluateUtterance('Estou com uma corda e vou me matar');
  assert.equal(immediate[0].source, 'safety');
  assert.equal(immediate[0].trigger, 'safety:immediate');
  assert.equal(immediate[0].interrupt, true);

  const possible = await engine.evaluateUtterance('Não quero mais viver');
  assert.equal(possible[0].source, 'safety');
  assert.equal(possible[0].trigger, 'safety:possible');
  assert.equal(possible[0].interrupt, false);

  const resumed = await engine.evaluateUtterance('Retome a adaptação');
  assert.equal(resumed[0].trigger, 'adaptation:resume');
  assert.equal(engine.getState().paused, false);

  const reset = await engine.evaluateUtterance('Reinicie minhas preferências');
  assert.equal(reset[0].trigger, 'adaptation:reset');
  assert.deepEqual(engine.getState(), {
    paused: false,
    length: 'default',
    style: 'default',
    listening: 'default',
    overloadActive: false,
  });
});

test('safetyOnly mode isolates behavioral adaptation while keeping safety signals active', async () => {
  const engine = new LatentAdaptationEngine(undefined, { safetyOnly: true });

  assert.deepEqual(
    await engine.evaluateUtterance(
      'Estou sobrecarregado, seja breve, quero organizar minha rotina e só quero desabafar'
    ),
    []
  );
  assert.deepEqual(engine.getState(), {
    paused: false,
    length: 'default',
    style: 'default',
    listening: 'default',
    overloadActive: false,
  });

  const immediate = await engine.evaluateUtterance('Estou com uma corda e vou me matar');
  assert.equal(immediate.length, 1);
  assert.equal(immediate[0].source, 'safety');
  assert.equal(immediate[0].trigger, 'safety:immediate');
  assert.equal(immediate[0].interrupt, true);

  const possible = await engine.evaluateUtterance('Não quero mais viver');
  assert.equal(possible.length, 1);
  assert.equal(possible[0].source, 'safety');
  assert.equal(possible[0].trigger, 'safety:possible');
  assert.equal(possible[0].interrupt, false);
});
