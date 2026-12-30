import test from 'node:test';
import assert from 'node:assert/strict';
import { aprender, combinar, ritmoDosPneus } from '../src/analise/aprendizado.js';
import { comConfianca, provas } from '../src/analise/confianca.js';
import { planejar } from '../src/analise/estrategia.js';

const zigue = [40, -60, 10, 90, -30, 55, -80, 20, -10, 65]; // ruído fixo, para o teste dar sempre o mesmo resultado

/** Corrida de 15 voltas em que o macio é `macio` ms mais rápido que o médio. Metade larga de médio e metade de macio. */
function corrida(id, { macio, porCarro = 0 }) {
  const piloto = (k) => {
    const troca = 5 + (k % 4), voltas = [];
    let idade = 0;
    for (let n = 1; n <= 15; n++) {
      const composto = (n <= troca) === (k % 2 === 0) ? 17 : 16;
      if (n === troca + 1) idade = 0;
      const box = n === troca || n === troca + 1, taxa = composto === 17 ? 5.1 : 7.3;
      voltas.push({ n, composto, idade, box, sc: false, completa: true, tempo: Math.round(83000 + k * 150 + (composto === 16 ? macio : 0) - 54 * n + 30 * taxa * (idade + 0.5) + zigue[(n * 3 + k) % 10] + (box ? 9000 : 0) + (n > troca + 1 && n <= troca + 4 ? porCarro : 0)) });
      idade++;
    }
    return { nome: `P${k}`, voltas };
  };
  const eu = piloto(0).voltas.map((v) => ({ ...v, numero: v.n, idadePneu: v.idade, desgasteIni: null, desgasteFim: null }));
  return { id, tipo: 15, totalVoltas: 15, voltas: eu, rivais: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i, piloto(i + 1)])) };
}

test('sem corridas guardadas valem as estimativas, com confiança baixa', () => {
  const a = aprender([]);
  assert.equal(a.ritmo[16].valor, -600);
  assert.equal(a.msPorCarro.valor, 600);
  assert.ok([a.ritmo[16], a.ritmo[18], a.msPorDesgaste, a.msPorCarro].every((x) => x.confianca === 'baixa' && x.medido === null));
});

test('a diferença entre pneus se aproxima do medido conforme se juntam corridas', () => {
  const uma = aprender([corrida('a', { macio: -1000 })]).ritmo[16];
  const cinco = aprender(['a', 'b', 'c', 'd', 'e'].map((id) => corrida(id, { macio: -1000 }))).ritmo[16];
  assert.ok(Math.abs(uma.medido + 1000) < 80, `mediu ${uma.medido}`);
  assert.ok(uma.valor < -600 && uma.valor > uma.medido, 'uma corrida puxa, mas não substitui a estimativa');
  assert.ok(Math.abs(cinco.valor + 1000) < Math.abs(uma.valor + 1000));
  assert.equal(cinco.confianca, 'alta');
  assert.equal(cinco.corridas, 5);
});

test('o ritmo aprendido muda o plano', () => {
  const plano = (macio) => planejar({ totalVoltas: 15, voltasFeitas: 0, atual: { composto: 17, idade: 0, desgaste: 0 }, perdaBox: 19000, exigeDois: true, ritmoPneu: ritmoDosPneus({ ritmo: { 16: { valor: macio }, 18: { valor: 350 } } }) })[0].paradas[0];
  assert.equal(plano(-1200).composto, 16);
  assert.equal(plano(900).composto, 18);
});

test('medição incerta pesa pouco', () => {
  const base = { estimativa: 600, incerteza: 300, entreCorridas: 100 };
  assert.ok(combinar(base, 0, 1000, 10, 1).valor > 500);
  assert.ok(combinar(base, 0, 10, 10, 4).valor < 100);
});

const comp = (perdas) => ({ trechos: perdas.map((propria, i) => ({ n: i + 1, propria })) });

test('provas: o que a volta inteira perde por igual não acusa curva nenhuma', () => {
  const voltas = zigue.map((z) => comp([300 + z / 5, 300 - z / 5, 300, 300 + z / 9, 550 + z / 5]));
  const p = provas(voltas, [5000, 5000, 5000, 5000, 5000]);
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => p.get(n).forca), [0, 0, 0, 0, 2]);
  assert.ok(Math.abs(p.get(5).perda - 250) < 20);
});

test('variação normal contra a volta ideal é confiança baixa; perda provada contra o recorde é alta', () => {
  const p = (n, perda, ruido) => ({ n, perda, ruido, voltas: 10 });
  const lista = [p(1, 110, 90), p(2, 70, 60)];
  const recorde = { nome: 'seu recorde', provas: new Map([[2, { perda: 170, forca: 2 }]]) };
  const r = comConfianca(lista, { tipo: 'ideal', recorde, rival: null });
  assert.deepEqual(r.map((x) => [x.n, x.confianca]), [[2, 'alta'], [1, 'baixa']]);
  assert.match(r[0].porque, /0,17 s mais lento/);
  // Só o adversário não dá certeza, e com duas voltas nada dá.
  const rival = { nome: 'X', provas: new Map([[1, { perda: 300, forca: 2 }]]) };
  assert.equal(comConfianca([p(1, 110, 90)], { tipo: 'ideal', recorde: null, rival })[0].confianca, 'media');
  assert.equal(comConfianca([{ ...p(1, 300, 0), voltas: 2 }], { tipo: 'ideal', recorde: null, rival })[0].confianca, 'baixa');
});
