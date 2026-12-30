import test from 'node:test';
import assert from 'node:assert/strict';
import { escapadas, soltaMais, sugerirAcerto } from '../src/analise/acerto.js';

const mapa = { curvas: [{ n: 1, segIni: 0, segFim: 99 }, { n: 2, segIni: 100, segFim: 199 }] };
/** Volta em curva o tempo todo; `picos`: [índice, aceleração] em que a traseira escapa por 15 m. */
function volta(picos, extra = {}) {
  const n = 200, col = (f) => Array.from({ length: n }, (_, i) => f(i));
  const g = { n, v: col(() => 150), gLat: col(() => 2), acel: col(() => 0), escF: col(() => 0.05), escT: col(() => 0.03), fora: col(() => 0), ...extra };
  for (const [i, a] of picos) for (let k = i; k < i + 3; k++) { g.escT[k] = 0.13; g.acel[k] = a; }
  return g;
}
const acerto = { asaDianteira: 21, asaTraseira: 17, difAcelerando: 60, difSoltando: 45, barraDianteira: 12, barraTraseira: 21, balancoFreio: 54, pressaoFreio: 100 };
const voltas = Array.from({ length: 5 }, () => ({ composto: 16 }));
const sugerir = (picos, op = {}) => sugerirAcerto({ voltas, medidas: [], acerto, soltas: picos.map((p) => escapadas(volta(p), mapa)), auxilios: { tracao: 2, abs: 1 }, ...op });

test('conta cada escapada uma vez e diz a curva e a fase', () => {
  const l = escapadas(volta([[40, 0.8], [45, 0.8], [150, 0]]), mapa);
  assert.deepEqual(l.map((x) => [x.curva, x.saida]), [[1, true], [2, false]]);
  assert.deepEqual(escapadas(volta([[40, 1]], { fora: Array(200).fill(4) }), mapa), [], 'fora da pista não conta');
  assert.deepEqual(escapadas({ n: 3 }, mapa), []);
});

test('traseira escapando na saída: abre o diferencial, mesmo com controle de tração total', () => {
  const r = sugerir([[[20, 1], [60, 1], [150, 1]], [[20, 1], [60, 1], [150, 1], [180, 1]], [[20, 1], [60, 1], [150, 1]], [[20, 1], [60, 1], [120, 1], [150, 1]], [[20, 1], [60, 1], [150, 1]]]);
  assert.match(r.sintomas[0].texto, /escapando na saída/);
  assert.equal(r.traseira.naSaida, true);
  const de = Object.fromEntries(r.sugestoes.map((s) => [s.campo, s.para - s.de]));
  assert.ok(de.difAcelerando < 0 && de.barraTraseira < 0 && de.asaTraseira > 0, JSON.stringify(de));
  assert.notEqual(r.traseira.confianca, 'baixa');
});

test('na entrada, mexe no diferencial sem acelerar e no balanço de freio', () => {
  const r = sugerir(Array(5).fill([[20, 0], [60, 0], [150, 0]]));
  assert.equal(r.traseira.naSaida, false);
  assert.ok(r.sugestoes.some((s) => s.campo === 'difSoltando' && s.para > s.de) && r.sugestoes.some((s) => s.campo === 'balancoFreio' && s.para > s.de));
});

test('poucas escapadas não acusam nada; o que era raro e ficou comum, sim', () => {
  assert.equal(sugerir([[[20, 1]], [], [[20, 1]], [], []]).traseira, null);
  const picos = [[[20, 1]], [[20, 1], [60, 1]], [[20, 1]], [[20, 1], [60, 1]], [[20, 1]]];
  assert.equal(sugerir(picos).traseira, null);
  assert.equal(sugerir(picos, { soltasAntes: Array(10).fill([]) }).traseira.confianca !== 'baixa', true);
});

test('com a traseira escapando, nada do que a solta mais é sugerido', () => {
  const r = sugerir(Array(5).fill([[20, 1], [60, 1], [150, 1]]), { voltas: voltas.map((v) => ({ ...v, radar: 300 })), radarRivais: [320, 321, 322, 323, 324, 325] });
  assert.ok(r.sintomas.some((s) => s.texto === 'Lento de reta'));
  assert.ok(!r.sugestoes.some((s) => (s.campo === 'asaTraseira' && s.para < s.de) || (s.campo === 'difAcelerando' && s.para > s.de)));
});

test('avisa quando o ponto de partida é bem mais solto que o acerto de hoje', () => {
  assert.equal(soltaMais(acerto, { ...acerto, asaTraseira: 23, barraTraseira: 9 }), true);
  assert.equal(soltaMais(acerto, acerto), false);
  assert.equal(soltaMais(null, acerto), false);
});
