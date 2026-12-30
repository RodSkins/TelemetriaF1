import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodificar, tamanhoPacote } from '../src/protocolo.js';
import { efeitoDosAuxilios, montarPlacar, mudancasAuxilios } from '../src/analise/tomada.js';
import { simular } from '../src/simulador.js';
import { montar } from './apoio.js';

const base = { direcao: 0, freio: 0, cambio: 1, ers: 0, drs: 1, linha: 2, tracao: 2, abs: 1 };
const rodar = (m, op) => simular({ tipo: 18, voltas: 5, hz: 20, enviar: (b) => m.gravador.processar(decodificar(b)), ...op });
const novo = (t) => { const m = montar(); t.after(() => fs.rmSync(m.pasta, { recursive: true, force: true })); return m; };

test('pacote da tomada de tempo tem o tamanho publicado', () => {
  assert.deepEqual([tamanhoPacote(2025, 14), tamanhoPacote(2026, 14)], [101, 104]);
});

test('só separa por auxílios que mudam o carro', () => {
  assert.deepEqual(mudancasAuxilios(base, { ...base, linha: 0, cambio: 2 }), []);
  assert.equal(mudancasAuxilios(base, { ...base, abs: 0 }).length, 1);
  const v = (tempo, a) => ({ tempo, auxilios: { ...base, ...a } });
  const antes = [90000, 90100, 89950, 90050].map((t) => v(t)), depois = [89000, 89100, 88950, 89050].map((t) => v(t, { abs: 0 }));
  assert.equal(efeitoDosAuxilios(antes).veredito, 'unico');
  assert.equal(efeitoDosAuxilios([...antes, depois[0]]).veredito, 'faltam');
  assert.equal(efeitoDosAuxilios([...antes, ...depois]).veredito, 'melhorou');
  assert.equal(efeitoDosAuxilios([]), null);
});

test('placar: todos os amigos, mesmo sem tempo, e um rival só', () => {
  const eu = { tempo: 90000, s1: 30000, s2: 30000, s3: 30000, auxilios: base };
  const voltas = [{ id: 1, nome: 'Ana', tempo: 89000, s1: 29500, s2: 29500, s3: 30000, tracao: 0, abs: 1, cambio: 0 }, { id: 2, nome: 'ana', tempo: 91000 }, { id: 3, nome: 'Beto', tempo: 88000 }, { id: 4, nome: null, tempo: 87000 }];
  const p = montarPlacar({ eu, voltas, amigos: ['ANA', 'Caio'], rivalId: 4 });
  assert.deepEqual(p.map((x) => x.nome), [null, 'Ana', 'Você', 'Caio']);
  assert.equal(p[1].dif, -1000);
  assert.match(p[1].avisos.join(), /sem controle de tração/);
  assert.equal(p.filter((x) => x.rival).length, 1);
});

for (const formato of [2025, 2026]) test(`tomada de tempo ${formato}: guarda o rival, a volta dele e o seu recorde`, async (t) => {
  const m = novo(t);
  await rodar(m, { formato, fantasmas: { rival: 'Ana' } });
  const s = m.arm.listarSessoes()[0], b = m.arm.lerFantasmas();
  assert.equal(b.voltas.length, 1);
  assert.deepEqual([b.voltas[0].nome, b.voltas[0].temVolta, b.voltas[0].pista], ['Ana', true, s.pista]);
  assert.ok(s.recordeJogo.tempo > 0 && s.recordeVolta);
  assert.equal(Object.keys(s.rivais).length === 0 || !s.rivais[2]?.melhor, true, 'o fantasma não é adversário da sessão');
  m.servico.mudarFantasma({ acao: 'amigo', nome: 'ana', sim: true });
  m.servico.mudarFantasma({ acao: 'anotar', sessao: s.id, nome: 'Caio', tempo: 60000, setores: [] });
  const r = m.servico.tomada(s.id), ana = r.placar.find((p) => p.nome === 'Ana');
  assert.ok(ana.amigo && ana.rival);
  assert.ok(r.placar.some((p) => p.nome === 'Caio' && p.manual));
  assert.equal(r.curvas.nome, 'Ana');
  assert.ok(r.curvas.trechos.length > 3);
  assert.equal(m.servico.analise(s.id, { ref: `fantasma${ana.id}` }).referencia.nome, 'Ana (tomada de tempo)');
  assert.deepEqual([m.servico.pilotagem(s.id).pneus.length, m.servico.pilotagem(s.id).preparo], [0, null]);
  assert.throws(() => m.servico.mudarFantasma({ acao: 'anotar', sessao: s.id, nome: 'X', tempo: 60000, setores: [1, 2, 3] }), /soma/);
  m.servico.mudarFantasma({ acao: 'apagar', id: ana.id });
  assert.equal(m.arm.lerVoltaFantasma(ana.id), null);
  assert.equal(m.servico.tomada(s.id).placar.find((p) => p.nome === 'ana').tempo, null);
});

test('na tomada de tempo o engenheiro não fala de pneu, combustível nem bateria', async (t) => {
  const m = novo(t), falas = [], perguntas = new Set();
  let k = 0;
  await rodar(m, { formato: 2026, fantasmas: { rival: 'Ana' }, aoAndar: () => { if (k++ % 5 === 0) { falas.push(...m.servico.radio()); assert.ok(!m.servico.aoVivo()?.guia); if (m.servico.sessao(m.gravador.sessao?.id)) perguntas.add(m.servico.relatorio('geral')[0].replace(/[\d,]+/, 'X')); } } });
  assert.deepEqual(falas.filter((f) => ['energia', 'pneus', 'combustivel', 'clima'].includes(f.tema)), []);
  assert.ok(perguntas.has('Faltam X segundos para passar Ana.'), [...perguntas].join(' | '));
});

test('mudou os auxílios: a volta guarda os dela e as contas se separam', async (t) => {
  const m = novo(t);
  await rodar(m, { formato: 2025, voltas: 8, fantasmas: { rival: 'Ana' }, auxiliosNaVolta: (l) => (l > 4 ? { controleTracao: 0 } : {}) });
  const s = m.arm.listarSessoes()[0], limpas = s.voltas.filter((v) => m.servico.limpa(v));
  assert.deepEqual([...new Set(limpas.map((v) => v.auxilios.tracao))], [2, 0]);
  assert.equal(m.servico.tomada(s.id).efeito.linhas.length, 2);
  const a = m.servico.acerto(s.id);
  assert.equal(a.comparacao.reduce((n, c) => n + c.voltas, 0), limpas.filter((v) => v.auxilios.tracao === 0).length);
  assert.ok(a.comparadoCom.deFora >= 2);
});

test('auxílio trocado no meio da volta: ela não conta para nenhum dos lados', async (t) => {
  const m = novo(t);
  let k = 0;
  await rodar(m, { formato: 2025, voltas: 3, aoAndar: () => { k++; }, auxiliosNaVolta: (l) => ({ abs: l > 2 || (l === 2 && k > 68 * 20 + 600) ? 0 : 1 }) });
  const v = m.arm.listarSessoes()[0].voltas;
  assert.deepEqual(v.map((x) => Boolean(x.auxiliosMudaram)), [false, true, false]);
  assert.deepEqual(v.map((x) => m.servico.limpa(x)), [true, false, true]);
});

test('acerto não compara tomada de tempo com corrida', async (t) => {
  const m = novo(t);
  await rodar(m, { formato: 2025, voltas: 4 });
  await rodar(m, { formato: 2025, voltas: 5, tipo: 15, semente: 9 });
  const corrida = m.arm.listarSessoes().find((s) => s.tipo === 15), a = m.servico.acerto(corrida.id);
  assert.equal(a.comparacao.reduce((n, c) => n + c.voltas, 0), corrida.voltas.filter((v) => m.servico.limpa(v)).length);
  assert.ok(a.comparadoCom.deFora >= 2);
});
