// Sessão visível desde o começo, apagar sessões e voltar no tempo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Engenheiro } from '../src/analise/engenheiro.js';
import { decodificar } from '../src/protocolo.js';
import { simular } from '../src/simulador.js';
import { montar } from './apoio.js';

test('sessão aparece antes da primeira volta, todas as telas respondem, e só dá para apagar depois de sair dela', async (t) => {
  const { gravador, servico, arm, pasta } = montar();
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  let visto = null;
  await simular({ voltas: 2, hz: 20, enviar: (b) => {
    gravador.processar(decodificar(b));
    if (visto || !(gravador.eu.volta?.distancia > 300)) return;
    const [s] = servico.sessoes();
    visto = s;
    assert.equal(arm.listarSessoes().length, 0, 'ainda nada no disco');
    for (const f of ['analise', 'acerto', 'corrida', 'rivais', 'estrategia', 'pilotagem']) assert.ok(servico[f](s.id, {}), f);
    const q = servico.aoVivo();
    assert.ok(q.danos && (q.frente ?? q.tras).nome && q.setor === 0);
    assert.throws(() => servico.apagarSessoes([s.id]), /aberta no jogo/);
  } });
  assert.ok(visto.aoVivo && visto.voltas === 0);
  const { id } = visto, [s] = servico.sessoes();
  assert.ok(!s.aoVivo && s.voltas === 2 && s.tamanho > 1000);
  gravador.ultimoPacote = 0; // o jogo parou de enviar
  servico.apagarSessoes([id]);
  gravador.finalizar();
  assert.deepEqual(servico.sessoes(), []);
  assert.ok(!fs.existsSync(path.join(pasta, 'sessoes', id)), 'não volta ao fechar o app');
  for (const ruim of [[], null, ['../pistas'], ['..']]) assert.throws(() => servico.apagarSessoes(ruim));
  assert.ok(fs.existsSync(path.join(pasta, 'pistas')));
});

test('voltar no tempo desfaz box e voltas gravadas, e avisa o painel', async (t) => {
  const { gravador, pasta } = montar();
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const quadros = [];
  await simular({ tipo: 15, voltas: 3, hz: 20, enviar: (b) => { const p = decodificar(b); (quadros[p.cab.quadroGeral] ??= []).push(p); } });
  const lista = quadros.filter(Boolean), volta = (q) => q.find((p) => p.cab.id === 2)?.dados.carros[0];
  const meio = lista.findIndex((q) => volta(q)?.numVolta === 2 && volta(q).distancia > 1500), tres = lista.findIndex((q) => volta(q)?.numVolta === 3 && volta(q).distancia > 60);
  for (let i = meio - 30; i < meio; i++) lista[i] = lista[i].map((p) => (p.cab.id === 2 ? { ...p, dados: { ...p.dados, carros: p.dados.carros.map((c, k) => (k ? c : { ...c, statusBox: 1 })) } } : p));
  const limpo = lista.map((q) => q.map((p) => (p.cab.id === 2 ? { ...p, dados: { ...p.dados, carros: p.dados.carros.map((c, k) => (k ? c : { ...c, statusBox: 0 })) } } : p)));
  const avisos = [];
  gravador.on('retorno', (r) => avisos.push([r.volta, gravador.sessao.voltas.length]));
  const roteiro = [...lista.slice(0, meio), ...limpo.slice(meio - 60, tres), ...limpo.slice(tres - 100)];
  roteiro.forEach((q, i) => q.forEach((p) => gravador.processar({ cab: { ...p.cab, quadroGeral: i + 1 }, dados: p.dados })));
  assert.deepEqual(avisos, [[2, 1], [2, 1]], 'a volta 2 gravada some quando ele volta para ela');
  assert.deepEqual(gravador.sessao.voltas.map((v) => [v.numero, v.box, v.completa]), [[1, false, true], [2, false, true], [3, false, true]]);
});

test('engenheiro: depois de voltar no tempo, o que acontecer de novo é dito de novo', () => {
  const e = new Engenheiro();
  const base = { id: 'a', corrida: true, numVolta: 5, totalVoltas: 20, distancia: 100, comprimento: 5000, posicao: 4, gapFrente: 0, gapTras: 0, combVoltas: 0.2, consumo: 2, avisos: 0, penalidades: 0,
    driveThrough: 0, stopGo: 0, invalida: false, danos: { asa: 0 }, desgaste: 20, rodaGasta: 2, bandeira: 0, paradas: 0, chovendo: false, plano: null, guia: null, retornos: 0 };
  e.avaliar(base);
  const batida = { ...base, penalidades: 5, danos: { asa: 45 } };
  assert.equal(e.avaliar(batida).length, 2);
  assert.deepEqual(e.avaliar({ ...base, retornos: 1 }), [], 'voltar no tempo não é notícia');
  assert.equal(e.avaliar({ ...batida, retornos: 1 }).length, 2);
});
