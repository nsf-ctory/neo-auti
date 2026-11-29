import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUTI_PUBLIC_INSTRUCTION } from '../auti-policy';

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
