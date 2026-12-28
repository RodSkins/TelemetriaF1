// Perfis de comunicação do engenheiro: o que cada um deixa falar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PADRAO, PERFIS, dividirFrases, escolherRecado, perfilAtual, prioridade, recadosFalados, resumoFalado } from '../public/fala.js';

const todos = PERFIS[0].assuntos;
const fora = (p) => new Set(todos.filter((t) => !p.assuntos.includes(t)));
const recados = [
  { tema: 'posicao', nivel: 'info', rotina: true, texto: 'rotina' }, { tema: 'posicao', nivel: 'info', rotina: false, texto: 'disputa' },
  { tema: 'rivais', nivel: 'info', texto: 'rival' }, { tema: 'energia', nivel: 'info', texto: 'bateria' },
  { tema: 'estrategia', nivel: 'info', texto: 'plano' }, { tema: 'estrategia', nivel: 'alto', texto: 'box' },
];
const falados = (id, volta) => { const p = PERFIS.find((x) => x.id === id); return recadosFalados(recados, { desligados: fora(p), quanto: p.quanto, volta }).map((m) => m.texto).join(' '); };

test('cada perfil é reconhecido pelas próprias escolhas, e mudar uma chave vira combinação própria', () => {
  for (const p of PERFIS) assert.equal(perfilAtual(fora(p), p.quanto), p);
  assert.equal(perfilAtual(new Set(), PADRAO.quanto).id, 'normal', 'sem nada salvo, vale o Normal');
  assert.equal(perfilAtual(new Set(['rivais']), 'tudo'), undefined);
});
test('o que cada perfil fala', () => {
  assert.equal(falados('maxima', 4), 'rotina disputa rival bateria plano box');
  assert.equal(falados('normal', 4), 'disputa rival bateria plano box');
  assert.equal(falados('normal', 6), 'rotina disputa rival bateria plano box');
  assert.equal(falados('baixa', 6), 'plano box');
  assert.equal(falados('minima', 6), 'box');
  assert.equal(falados('treino', 6), 'bateria');
  assert.deepEqual(['tudo', 'resumido', 'urgente'].map((q) => resumoFalado(['tempo', 'c1', 'c2'], q).length), [3, 2, 0]);
});
test('cada frase vira um áudio, sem quebrar números', () => {
  assert.deepEqual(dividirFrases(['P4. SILVA à frente a 1,5 segundos, você tirou 0,5. Defenda.', 'Volta 3']), ['P4.', 'SILVA à frente a 1,5 segundos, você tirou 0,5.', 'Defenda.', 'Volta 3']);
});

test('fila do rádio: o mais importante para a corrida vem primeiro', () => {
  const chegada = [['info', 'curvas', 'Curva 5'], ['info', 'rivais', 'ROSSI entrou no box'], ['info', 'pneus', 'Desgaste'], ['info', 'energia', 'Modo normal'], ['alto', 'avisos', 'Punição'], ['alto', 'estrategia', 'Box nesta volta'], ['alto', 'avisos', 'Bandeira amarela']];
  let fila = chegada.map(([nivel, tema, texto], ordem) => ({ texto, ordem, chegou: 0, iniciado: false, prioridade: prioridade({ nivel, tema, texto }) }));
  const ditos = [];
  for (let x; (x = escolherRecado(fila, 1000));) { ditos.push(x.texto); fila = fila.filter((y) => y !== x); }
  assert.deepEqual(ditos, ['Box nesta volta', 'Bandeira amarela', 'Punição', 'Modo normal', 'Desgaste', 'ROSSI entrou no box', 'Curva 5']);
});
test('fila do rádio: só o urgente interrompe, e recado velho é descartado', () => {
  const item = (p, extra) => ({ prioridade: p, ordem: 0, chegou: 0, iniciado: false, ...extra });
  const resumo = item(5, { iniciado: true });
  assert.equal(escolherRecado([resumo, item(3)], 0), resumo, 'desgaste espera o resumo acabar');
  const bateria = item(2);
  assert.equal(escolherRecado([resumo, bateria], 0), bateria);
  assert.equal(escolherRecado([resumo], 99000), resumo, 'o que já começou vai até o fim');
  assert.equal(escolherRecado([item(4)], 21000), undefined, 'posição de 21 s atrás já mudou');
  assert.ok(escolherRecado([item(0)], 99000), 'box e bandeira não vencem');
});
