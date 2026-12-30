import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Armazenamento } from '../src/armazenamento.js';
import { Gravador } from '../src/gravador.js';
import { Servico } from '../src/servico.js';

/** Corrida de 14 voltas: médio até a 7 e macio depois, com o macio `macio` ms mais rápido e gastando `taxa`% por volta. */
function corrida(id, pista, { macio, taxa }) {
  const voltas = (k) => Array.from({ length: 14 }, (_, i) => {
    const n = i + 1, composto = n <= 7 ? 17 : 16, idade = n <= 7 ? i : i - 7, box = n === 7 || n === 8;
    return { n, numero: n, composto, idade, idadePneu: idade, box, sc: false, completa: true, valida: true, tempo: 80000 + k * 100 + (composto === 16 ? macio : 0) - 54 * n + (box ? 9000 : 0), desgasteIni: Array(4).fill(idade * taxa), desgasteFim: Array(4).fill((idade + 1) * taxa) };
  });
  return { id, pista, formula: 0, tipo: 15, inicio: 1, clima: 0, comprimento: 5000, totalVoltas: 14, voltas: voltas(0), eventos: [], rivais: Object.fromEntries([1, 2, 3, 4, 5].map((k) => [k, { nome: `P${k}`, voltas: voltas(k) }])) };
}

test('pneus: cada pista usa só as próprias corridas', (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'f1-pista-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const arm = new Armazenamento(pasta), servico = new Servico(arm, new Gravador(arm));
  arm.salvarSessao(corrida('a', 0, { macio: -1500, taxa: 4 }));
  arm.salvarSessao(corrida('b', 3, { macio: 900, taxa: 9 }));
  const ritmo = (pista) => servico.aprendizado({ pista, formula: 0 }).ritmo[16];
  assert.ok(ritmo(0).medido < -1000 && ritmo(3).medido > 0, `${ritmo(0).medido} / ${ritmo(3).medido}`);
  assert.equal(ritmo(0).corridas, 1);
  // Pista nova: nada de outra pista entra, nem o ritmo nem o desgaste.
  arm.salvarSessao({ ...corrida('c', 9, { macio: 0, taxa: 1 }), voltas: [], rivais: {} });
  const e = servico.estrategia('c', {});
  assert.equal(e.aprendido.ritmo[16].medido, null);
  assert.ok(e.desgaste.every((d) => d.fonte === 'tabela'), JSON.stringify(e.desgaste));
  arm.salvarSessao({ ...corrida('d', 3, { macio: 0, taxa: 1 }), voltas: [], rivais: {} });
  assert.ok(servico.estrategia('d', {}).desgaste.every((d) => d.fonte === 'anterior' && d.composto !== 16 || d.porVolta === 9));
});
