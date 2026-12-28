// Bandeiras no rádio: só as que duram, e a verde depois de cada amarela dita.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engenheiro } from '../src/analise/engenheiro.js';

const base = { id: 'a', corrida: true, numVolta: 5, totalVoltas: 20, distancia: 100, comprimento: 5000, posicao: 4, gapFrente: 0, gapTras: 0, combVoltas: 0.2, consumo: 2, avisos: 0, penalidades: 0,
  driveThrough: 0, stopGo: 0, invalida: false, danos: { asa: 0 }, desgaste: 20, rodaGasta: 2, bandeira: 0, sc: false, paradas: 0, chovendo: false, plano: null, guia: null, retornos: 0 };
/** Trechos [ms, mudanças], avaliados a cada 250 ms como no app; devolve o que foi dito. */
function ouvir(...trechos) {
  const e = new Engenheiro(), ditos = [];
  let agora = 0;
  e.avaliar({ ...base, agora });
  for (const [ms, muda] of trechos) for (const fim = agora + ms; agora < fim;) { agora += 250; ditos.push(...e.avaliar({ ...base, ...muda, agora }).map((m) => m.texto.split(':')[0])); }
  return ditos;
}
const AM = { bandeira: 3 }, V = 'Bandeira verde', A = 'Bandeira amarela';

test('amarela rápida não é dita, nem a verde dela', () => assert.deepEqual(ouvir([1000, AM], [5000, {}]), []));
test('amarela que dura é dita uma vez, e a verde vem depois', () => {
  assert.deepEqual(ouvir([6000, AM], [5000, {}]), [A, V]);
  assert.deepEqual(ouvir([6000, AM], [5000, { bandeira: 1 }]), [A, V]);
  assert.deepEqual(ouvir([4000, AM], [4000, {}], [4000, AM], [4000, {}]), [A, V, A, V], 'no mesmo ponto da pista também');
});
test('amarela que pisca entre trechos não repete', () => assert.deepEqual(ouvir([4000, AM], [750, {}], [4000, AM], [4000, {}]), [A, V]));
test('atrás do safety car a verde espera ele sair', () => {
  assert.deepEqual(ouvir([4000, AM], [9000, { sc: true }]), [A]);
  assert.deepEqual(ouvir([4000, AM], [9000, { sc: true }], [1000, {}]), [A, V]);
});
test('voltar no tempo para antes da amarela não gera verde', () => assert.deepEqual(ouvir([4000, AM], [5000, { retornos: 1 }]), [A]));
test('azul rápida também não é dita', () => {
  assert.deepEqual(ouvir([1000, { bandeira: 2 }], [3000, {}]), []);
  assert.deepEqual(ouvir([4000, { bandeira: 2 }], [3000, {}]), ['Bandeira azul']);
});
