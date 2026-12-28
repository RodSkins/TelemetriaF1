import test from 'node:test';
import assert from 'node:assert/strict';
import { alertasClima, medirDegradacao, planejar } from '../src/analise/estrategia.js';

const base = { totalVoltas: 50, voltasFeitas: 0, atual: { composto: 17, idade: 0 }, perdaBox: 22000 };

test('corrida longa com regra dos dois compostos', () => {
  const planos = planejar({ ...base, exigeDois: true });
  for (const p of planos) {
    assert.ok(new Set(p.stints.map((s) => s.composto)).size >= 2);
    assert.equal(p.stints.reduce((s, x) => s + x.ate - x.de + 1, 0), 50);
    p.stints.forEach((s) => assert.ok(s.ate >= s.de));
  }
  assert.equal(planos[0].diferenca, 0);
});
test('box mais caro nunca pede mais paradas; degradação alta pede pelo menos tantas', () => {
  const n = (x) => planejar({ ...base, exigeDois: true, ...x })[0].paradas.length;
  assert.ok(n({ perdaBox: 45000 }) <= n({ perdaBox: 12000 }));
  const alta = Object.fromEntries([16, 17, 18].map((c) => [c, { taxa: 250 }]));
  assert.ok(n({ degradacao: alta }) >= n({}));
  assert.ok(n({ degradacao: alta }) >= 2);
});
test('corrida de 5 voltas sem regra: não para', () => {
  assert.equal(planejar({ ...base, totalVoltas: 5, exigeDois: false })[0].paradas.length, 0);
});
test('chuva com slick: para já, e só com pneu de chuva', () => {
  const [p] = planejar({ ...base, voltasFeitas: 20, molhado: true });
  assert.equal(p.paradas[0].volta, 21);
  assert.ok([7, 8].includes(p.paradas[0].composto));
  assert.match(alertasClima({ clima: 3, previsoes: [] }, 90000, 21, 16)[0].texto, /intermediário/);
});
test('última volta não quebra', () => {
  assert.ok(Array.isArray(planejar({ ...base, voltasFeitas: 49 })));
  assert.deepEqual(planejar({ ...base, voltasFeitas: 50 }), []);
});
test('mede a degradação descontando o peso do combustível', () => {
  const voltas = Array.from({ length: 10 }, (_, i) => ({ completa: true, composto: 17, idadePneu: i, tempo: 90000 + i * 50, combIni: 50 - i * 2, combFim: 48 - i * 2 }));
  assert.equal(medirDegradacao(voltas)[17].taxa, 110); // 50 ms medidos + 2 kg × 30 ms
});
test('78 voltas são planejadas rápido o bastante para o modo ao vivo', () => {
  const t = performance.now();
  planejar({ ...base, totalVoltas: 78, exigeDois: true });
  const ms = performance.now() - t;
  assert.ok(ms < 1000, `${ms} ms`);
  console.log(`planejamento de 78 voltas: ${Math.round(ms)} ms`);
});
