// Voz local do rádio. Os testes com áudio só rodam se o Piper estiver instalado em voz/.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { VozLocal } from '../src/voz.js';

test('sem o Piper instalado a lista vem vazia e nada quebra', async () => {
  const v = new VozLocal(os.tmpdir());
  assert.deepEqual(v.vozes(), []);
  await assert.rejects(v.falar('pt_BR-faber-medium', 'Oi'), /não instalada/);
});

const instalada = new VozLocal();
test('gera um WAV por frase, na ordem, e se recupera se o processo cair', { skip: !instalada.vozes().length && 'Piper não instalado' }, async (t) => {
  t.after(() => instalada.encerrar());
  const [{ id }] = instalada.vozes();
  await assert.rejects(instalada.falar('../src/index', 'Oi'), /não instalada/);
  await assert.rejects(instalada.falar(id, 'a'.repeat(401)), /longo demais/);
  await assert.rejects(instalada.falar(id, ' '), /vazio/);
  const [longa, curta] = await Promise.all([instalada.falar(id, 'Curva 5: freou 30 metros cedo demais. Você tirou meio segundo.'), instalada.falar(id, 'Última volta.')]);
  for (const a of [longa, curta]) assert.equal(a.toString('latin1', 0, 4) + a.toString('latin1', 8, 12), 'RIFFWAVE');
  assert.ok(longa.length > curta.length * 1.5, 'cada pedido recebe o seu áudio');
  assert.ok(curta.length > 15000, 'tem som');
  const pendente = instalada.falar(id, 'Vai cair.');
  instalada.encerrar();
  await assert.rejects(pendente, /parou/);
  assert.ok((await instalada.falar(id, 'Voltou.')).length > 10000);
});
