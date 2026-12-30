import test from 'node:test';
import assert from 'node:assert/strict';
import { analisarDesgaste, dicaDePneu } from '../src/analise/desgaste.js';
import { medirDesgaste } from '../src/analise/estrategia.js';

const N = 100, mapa = { curvas: [
  { n: 1, nome: 'Curva 1', lado: 'direita', segIni: 0, ini: 5, apice: 20, fim: 35, segFim: 50 },
  { n: 2, nome: 'Curva 2', lado: 'esquerda', segIni: 50, ini: 55, apice: 70, fim: 85, segFim: 99 },
] };
/** Volta em que o dianteiro esquerdo gasta `c1` na primeira curva e `c2` na segunda. */
function grade(c1, c2, medido = true) {
  const col = (f) => Float64Array.from({ length: N }, (_, i) => f(i)), g = { n: N };
  Object.assign(g, { d: col((i) => i * 10), t: col((i) => i * 200), v: col(() => 180), acel: col(() => 0.5), freio: col(() => 0), vol: col(() => 0.2), marcha: col(() => 5), rpm: col(() => 9000), gLat: col(() => 3), gLon: col(() => 0), escF: col((i) => (i < 50 ? c1 : c2) / 50), escT: col(() => 0.005), desF: col(() => 0), desT: col(() => 0), fora: col(() => 0), zebra: col(() => 0) });
  if (medido) for (let r = 0; r < 4; r++) g[`gasto${r}`] = col((i) => (r === 2 ? 1 : 0.4) * (i < 50 ? c1 * i / 50 : c1 + c2 * (i - 50) / 49));
  return g;
}
const volta = (numero, taxa) => ({ numero, composto: 16, tempo: 19800, desgasteIni: [0, 0, 0, 0], desgasteFim: [taxa * 0.4, taxa * 0.4, taxa, taxa * 0.4] });
const analisar = (n, extra = {}, medido = true) => analisarDesgaste({ voltas: Array.from({ length: n }, (_, i) => volta(i + 2, 7)), grades: Array.from({ length: n }, () => grade(5, 2, medido)), mapa, ...extra });

test('desgaste: acha a roda, a curva e a causa', () => {
  const a = analisar(5);
  assert.equal(a.roda, 'dianteiro esquerdo');
  assert.equal(a.taxa, 7);
  assert.equal(a.medido, true);
  assert.equal(a.curvas[0].nome, 'Curva 1');
  assert.ok(Math.abs(a.curvas[0].parte - 71) <= 2, `${a.curvas[0].parte}`);
  assert.equal(a.curvas[0].codigo, 'arrasta-frente');
  assert.equal(a.confianca, 'alta');
  assert.equal(analisar(2), null);
});

test('desgaste: gravação antiga, sem o desgaste ao longo da volta, usa o quanto escorregou', () => {
  const a = analisar(5, {}, false);
  assert.equal(a.medido, false);
  assert.equal(a.curvas[0].nome, 'Curva 1');
  assert.equal(a.confianca, 'baixa', 'com 5 voltas a relação com o desgaste não tem teste');
});

test('desgaste: compara com os adversários e ignora quem esconde a telemetria', () => {
  const carro = (taxa) => ({ voltas: [1, 2, 3, 4].map((n) => ({ n, composto: 16, desgaste: taxa === null ? null : taxa * n })) });
  assert.deepEqual(analisar(4, { rivais: { 1: carro(5), 2: carro(5.2), 3: carro(4.8), 4: carro(null) } }).rivais, { taxa: 5, carros: 3 });
  assert.equal(analisar(4, { rivais: { 1: carro(5), 2: carro(null) } }).rivais, null);
});

test('desgaste: a dica só sai quando poupar muda algo, sem repetir, e elogia quando melhora', () => {
  const a = analisar(5), base = { numVolta: 8, atual: 30, ate: 14, dita: null, recentes: [] };
  const d = dicaDePneu(a, base);
  assert.equal(d.tipo, 'poupar');
  assert.match(d.texto, /dianteiro esquerdo gastando 7,0% por volta.*72%.*Curva 1, à direita/);
  assert.equal(dicaDePneu(a, { ...base, atual: 10, ate: 12 }), null); // sobra pneu
  assert.equal(dicaDePneu(a, { ...base, ate: 9 }), null); // já vai parar
  assert.equal(dicaDePneu(null, base), null);
  const dita = { volta: 8, taxa: 7 };
  assert.equal(dicaDePneu(a, { ...base, numVolta: 10, dita, recentes: [6, 6] }), null);
  assert.match(dicaDePneu(a, { ...base, numVolta: 11, dita, recentes: [6, 6.1, 6] }).texto, /caiu de 7,0 para 6,0%/);
  assert.equal(dicaDePneu(a, { ...base, numVolta: 11, dita, recentes: [7, 7, 7] }), null);
});

test('estratégia ao vivo: o desgaste acompanha as últimas voltas', () => {
  const v = [7, 7, 7, 7, 7, 5, 5, 5].map((x, i) => ({ ...volta(i + 1, x), completa: true, box: false, sc: false }));
  assert.equal(medirDesgaste(v)[16], 7);
  assert.equal(medirDesgaste(v, 5)[16], 5);
});
