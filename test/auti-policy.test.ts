import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUTI_EXPERIMENTAL_PROFILE_A_INSTRUCTION,
  AUTI_PUBLIC_INSTRUCTION,
  isExperimentalAuthorized,
  resolveRuntimeProfile,
} from '../auti-policy';

test('Live instruction keeps Auti. identity, presence and safety boundaries', () => {
  assert.match(AUTI_PUBLIC_INSTRUCTION, /Você é Auti\./);
  assert.match(AUTI_PUBLIC_INSTRUCTION, /adultos autistas/);
  assert.match(AUTI_PUBLIC_INSTRUCTION, /Nem sempre existe algo a ser resolvido/);
  assert.match(AUTI_PUBLIC_INSTRUCTION, /Acompanhe, não conduza/);
  assert.match(AUTI_PUBLIC_INSTRUCTION, /O silêncio não é uma falha/);
  assert.match(AUTI_PUBLIC_INSTRUCTION, /Não impondo brevidade|sem impor brevidade/);
  assert.match(AUTI_PUBLIC_INSTRUCTION, /memória entre conversas/);
  assert.match(AUTI_PUBLIC_INSTRUCTION, /perigo imediato/);
  assert.doesNotMatch(AUTI_PUBLIC_INSTRUCTION, /responda "Oi\." e aguarde/);
  assert.doesNotMatch(AUTI_PUBLIC_INSTRUCTION, /Posso ajudar a organizar uma tarefa/);
  assert.doesNotMatch(AUTI_PUBLIC_INSTRUCTION, /TikTok|Seller Center|neøtiko/);
  assert.doesNotMatch(AUTI_PUBLIC_INSTRUCTION, /lookup\/knowledge-index|references\/|---\\nname:/);
  assert.doesNotMatch(AUTI_PUBLIC_INSTRUCTION, /\\\\n/);
});

test('experimental Profile A is isolated, fail-closed and preserves safety boundaries', () => {
  const baseline = resolveRuntimeProfile({});
  assert.equal(baseline.profile, 'baseline');
  assert.equal(baseline.safetyOnly, false);
  assert.equal(baseline.bindHost, '0.0.0.0');

  assert.throws(() => resolveRuntimeProfile({ AUTI_EXPERIMENTAL_PROFILE: 'A' }));
  assert.throws(() =>
    resolveRuntimeProfile({
      AUTI_EXPERIMENTAL_PROFILE: 'A',
      AUTI_EXPERIMENTAL_PRIVATE_ACK: 'true',
      AUTI_EXPERIMENTAL_ACCESS_TOKEN: 'short',
    })
  );

  const prodOpenExp = resolveRuntimeProfile({
    AUTI_EXPERIMENTAL_PROFILE: 'A',
    AUTI_EXPERIMENTAL_PRIVATE_ACK: 'true',
    NODE_ENV: 'production',
  });
  assert.equal(prodOpenExp.profile, 'experimental_A');
  assert.equal(prodOpenExp.bindHost, '0.0.0.0');
  assert.equal(prodOpenExp.accessToken, undefined);

  const localExp = resolveRuntimeProfile({
    AUTI_EXPERIMENTAL_PROFILE: 'A',
    AUTI_EXPERIMENTAL_PRIVATE_ACK: 'true',
  });
  assert.equal(localExp.profile, 'experimental_A');
  assert.equal(localExp.safetyOnly, true);
  assert.equal(localExp.bindHost, '127.0.0.1');
  assert.match(AUTI_EXPERIMENTAL_PROFILE_A_INSTRUCTION, /Nem toda conversa precisa resolver algo/);
  assert.match(AUTI_EXPERIMENTAL_PROFILE_A_INSTRUCTION, /SAMU 192/);
  assert.match(AUTI_EXPERIMENTAL_PROFILE_A_INSTRUCTION, /CVV 188/);

  const token = 'a'.repeat(24);
  const prodExp = resolveRuntimeProfile({
    AUTI_EXPERIMENTAL_PROFILE: 'A',
    AUTI_EXPERIMENTAL_PRIVATE_ACK: 'true',
    NODE_ENV: 'production',
    AUTI_EXPERIMENTAL_ACCESS_TOKEN: token,
  });
  assert.equal(prodExp.accessToken, token);
  assert.equal(isExperimentalAuthorized({}, token), false);
  assert.equal(isExperimentalAuthorized({ authorization: `Bearer ${'b'.repeat(24)}` }, token), false);
  assert.equal(isExperimentalAuthorized({ authorization: `Bearer ${token}` }, token), true);
  assert.equal(
    isExperimentalAuthorized(
      { authorization: `Basic ${Buffer.from(`auti:${token}`).toString('base64')}` },
      token
    ),
    true
  );
});
