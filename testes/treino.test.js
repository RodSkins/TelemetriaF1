import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { avaliarTreino, falaTreino, naCurva, tempoTipico, voltasBastam } from '../src/analise/treino.js';
import { decodificar } from '../src/protocolo.js';
import { simular } from '../src/simulador.js';
import { montar } from './apoio.js';

function sorteio(semente) {
  const u = () => { semente = (semente + 0x6d2b79f5) | 0; let t = Math.imul(semente ^ (semente >>> 15), 1 | semente); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}
const lista = (g, n, media, desvio) => Array.from({ length: n }, () => media + desvio * g());

test('a volta inteira mais lenta não conta contra a curva treinada', () => {
  const tipico = tempoTipico([[5000, 4000, 6000], [5000, 4000, 6000], [5000, 4000, 6000]]);
  assert.ok(Math.abs(naCurva([5100, 4080, 6120], tipico, 1)) < 1);
  assert.ok(Math.abs(naCurva([5000, 3850, 6000], tipico, 1) + 150) < 1);
});

test('o veredito só sai na 4ª, 8ª ou 12ª volta', () => {
  const g = sorteio(3), antes = lista(g, 12, 0, 60), depois = lista(g, 12, -300, 60);
  assert.deepEqual([avaliarTreino(antes, depois.slice(0, 3)).veredito, avaliarTreino(antes, depois.slice(0, 3)).faltam], ['faltam', 1]);
  assert.equal(avaliarTreino(antes, depois.slice(0, 4)).veredito, 'melhorou');
  assert.equal(avaliarTreino(antes, depois.slice(0, 4).map((x) => -x)).veredito, 'piorou');
  assert.equal(avaliarTreino(antes, []).ganho, null);
  assert.equal(avaliarTreino(antes, lista(g, 5, 0, 60)).faltam, 3);
});

test('sem mudança de verdade, quase nunca diz que mudou; com mudança, percebe', () => {
  const g = sorteio(11), conta = (efeito) => { const r = {}; for (let k = 0; k < 1000; k++) { const v = avaliarTreino(lista(g, 10, 0, 80), lista(g, 12, efeito, 80)).veredito; r[v] = (r[v] ?? 0) + 1; } return r; };
  const nada = conta(0), ganhou = conta(-130);
  assert.ok((nada.melhorou ?? 0) <= 60, JSON.stringify(nada));
  assert.ok((nada.piorou ?? 0) <= 60, JSON.stringify(nada));
  assert.ok(ganhou.melhorou > 850, JSON.stringify(ganhou));
});

test('fala do treino: curta, e cala quando a volta não serve', () => {
  const r = { veredito: 'faltam', faltam: 2, voltas: 2 };
  assert.equal(falaTreino(r, 'Curva 3', -80), 'Curva 3: 0,08 segundos mais rápido que o seu normal. Faltam 2 voltas para conferir.');
  assert.equal(falaTreino({ ...r, faltam: 3 }, 'Curva 3', 5), 'Curva 3: igual ao seu normal.');
  assert.equal(falaTreino(r, 'Curva 3', null), null);
});

test('recomenda mais voltas a quem varia mais, e avisa quando falta com quem comparar', () => {
  const poucas = voltasBastam(3, [], true), firme = voltasBastam(9, [60, 70, 65], true), varia = voltasBastam(9, [130, 120, 140], true);
  assert.deepEqual([poucas.suficiente, poucas.alvo, poucas.faltam], [false, 12, 9]);
  assert.match(poucas.texto, /3 voltas limpas.*mais 9/);
  assert.equal(firme.suficiente, true);
  assert.ok(varia.alvo > 12 && !varia.suficiente);
  assert.equal(voltasBastam(15, [60], false).suficiente, false);
  assert.match(voltasBastam(15, [60], false).texto, /quem comparar/);
});

test('treino completo: começa, recebe voltas, termina sozinho e fica guardado', async (t) => {
  const { pasta, arm, gravador, servico } = montar();
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const falas = [];
  let aberto = null, curva;
  gravador.on('volta', ({ sessao, volta }) => {
    if (aberto) { const r = servico.recadoTreino(sessao, volta); if (r) falas.push(r); } else if (volta.numero === 5) {
      curva = servico.analise(sessao.id).prioridades[0].n;
      aberto = servico.comecarTreino(sessao.id, curva).ativo;
      assert.throws(() => servico.comecarTreino(sessao.id, curva), /Já existe/);
    }
  });
  await simular({ formato: 2025, voltas: 20, hz: 20, enviar: (b) => gravador.processar(decodificar(b)) });
  assert.equal(aberto.curva, curva);
  assert.equal(aberto.resultado.voltas, 0);
  assert.ok(falas.length >= 4, `${falas.length} falas`);
  assert.ok(falas.every((f) => f.tema === 'treino'));
  assert.match(falas.at(-1).texto, /^Treino concluído/);
  const id = arm.listarSessoes()[0].id, depois = servico.treino(id);
  assert.equal(depois.ativo, null);
  assert.equal(depois.feitos.length, 1);
  assert.throws(() => servico.encerrarTreino(aberto.id), /não encontrado/);
});
