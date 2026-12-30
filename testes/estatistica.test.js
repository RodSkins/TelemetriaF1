import test from 'node:test';
import assert from 'node:assert/strict';
import { acimaDeUm, caudaT, daCorrelacao, diferentes, holm, maiorQue } from '../src/analise/estatistica.js';
import { comConfianca, corrigir, provas } from '../src/analise/confianca.js';

const perto = (a, b, tol = 1e-4) => assert.ok(Math.abs(a - b) < tol, `${a} x ${b}`);

test('p-valores batem com a tabela t de Student', () => {
  perto(caudaT(2.262157, 9), 0.025);
  perto(caudaT(4.302653, 2), 0.025);
  perto(caudaT(-1.812461, 10), 0.95);
  perto(diferentes([1, 2, 3, 4, 5], [2, 3, 4, 5, 6]), 0.3466);
  perto(daCorrelacao(0.666384, 9), 0.025);
  assert.equal(acimaDeUm([1, 2], 0), null);
  assert.equal(maiorQue([1], [1, 2]), null);
});

test('Holm: corrige em degraus, sem inverter a ordem, e pula o que não foi testado', () => {
  const p = holm([0.01, null, 0.04, 0.03]);
  perto(p[0], 0.03); perto(p[2], 0.06); perto(p[3], 0.06);
  assert.equal(p[1], null);
});

// Sorteio com semente: o teste dá sempre o mesmo resultado.
function sorteio(semente) {
  const u = () => { semente = (semente + 0x6d2b79f5) | 0; let t = Math.imul(semente ^ (semente >>> 15), 1 | semente); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}
const CURVAS = 14, DUR = Array(CURVAS).fill(5000);
/** Fração de 600 corridas em que alguma curva é dada como comprovada. `real` = perda de verdade na curva 1. */
function acusa(real, outras) {
  const g = sorteio(7);
  let vezes = 0;
  for (let k = 0; k < 600; k++) {
    const ref = DUR.map(() => 80 * g()), volta = (extra) => ({ trechos: DUR.map((_, i) => ({ n: i + 1, propria: 80 * g() - ref[i] + (i ? 0 : extra) })) });
    const p = provas(Array.from({ length: 10 }, () => volta(real)), DUR, Array.from({ length: outras }, () => volta(0)));
    corrigir(p);
    if (real ? p.get(1).forca : [...p.values()].some((x) => x.forca)) vezes++;
  }
  return vezes / 600;
}

test('sem perda de verdade, quase nunca acusa uma curva', () => {
  assert.ok(acusa(0, 0) <= 0.07, 'contra uma volta só');
  assert.ok(acusa(0, 8) <= 0.07, 'contra um grupo de voltas');
});

test('perda de verdade aparece, e um grupo de voltas prova muito mais que uma', () => {
  const uma = acusa(200, 0), grupo = acusa(200, 8);
  assert.ok(grupo > 0.9, `grupo ${grupo}`);
  assert.ok(grupo > uma + 0.3, `uma ${uma}`);
});

test('curva comprovada vem antes de uma suspeita maior', () => {
  const m = new Map([[1, { perda: 170, p: 0.004, forca: 2 }], [2, { perda: 300, p: 0.4, forca: 0 }]]);
  const r = comConfianca([{ n: 2, perda: 300 }, { n: 1, perda: 40 }], { recorde: { nome: 'dia do recorde', provas: m }, rival: null });
  assert.deepEqual(r.map((x) => [x.n, x.confianca, x.ganho]), [[1, 'alta', 170], [2, 'baixa', 300]]);
  assert.match(r[0].porque, /p = 0,004/);
});
