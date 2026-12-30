import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Gravador } from '../src/gravador.js';
import { decodificar } from '../src/protocolo.js';
import { TRACADO, simular } from '../src/simulador.js';
import { montar } from './apoio.js';

async function rodar(opcoes, extra) {
  const app = montar();
  const real = await simular({
    ...opcoes,
    enviar: (b) => {
      const p = decodificar(b);
      assert.ok(!p.erro, p.erro);
      app.gravador.processar(p);
      extra?.(app, p);
    },
  });
  return { ...app, real, id: app.gravador.sessao.id };
}

test('flashback descarta o trecho desfeito e a volta continua válida para análise', async (t) => {
  const { gravador, pasta, servico } = montar();
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const gravados = [];
  await simular({ tipo: 18, voltas: 3, hz: 20, enviar: (b) => { gravados.push(decodificar(b)); } });
  // Na 2ª volta, volta no tempo cerca de 5 s duas vezes; a segunda atravessa a linha de chegada.
  const quadros = Map.groupBy(gravados, (p) => p.cab.quadroGeral);
  const lista = [...quadros.values()];
  const volta = (q) => q.find((p) => p.cab.id === 2)?.dados.carros[0];
  const meio = lista.findIndex((q) => volta(q)?.numVolta === 2 && volta(q).distancia > 1500);
  const inicio = lista.findIndex((q) => volta(q)?.numVolta === 3 && volta(q).distancia > 60);
  // Uma batida pouco antes do primeiro flashback deve sumir junto com o trecho desfeito.
  const batida = { cab: { ...lista[meio - 20][0].cab, id: 3 }, dados: { nome: 'COLL', carro: 0, outro: 1 } };
  const antes = lista.slice(0, meio);
  antes[meio - 20] = [...antes[meio - 20], batida];
  const roteiro = [...antes, ...lista.slice(meio - 100, inicio), ...lista.slice(inicio - 100)];
  roteiro.forEach((q, i) => q.forEach((p) => gravador.processar({ cab: { ...p.cab, quadroGeral: i + 1 }, dados: p.dados })));
  const v = gravador.sessao.voltas;
  assert.deepEqual(v.map((x) => x.numero), [1, 2, 3]);
  assert.ok(v[1].completa && v[1].flashback);
  assert.deepEqual(gravador.sessao.eventos.filter((e) => e.tipo === 'colisao'), []);
  const g = servico.grade(gravador.sessao, 2);
  for (let i = 1; i < g.n; i++) assert.ok(g.t[i] > g.t[i - 1]);
  assert.ok(Math.abs(g.t[g.n - 1] - v[1].tempo) < 100);
});

test('reabrir o app no meio da sessão mantém as voltas já gravadas', async (t) => {
  const a = await rodar({ tipo: 1, voltas: 2, hz: 20 });
  t.after(() => fs.rmSync(a.pasta, { recursive: true, force: true }));
  const novo = new Gravador(a.arm);
  novo.processar({ cab: { sessaoUID: BigInt(`0x${a.id}`), quadroGeral: 9e6, jogador: 0, id: 99, formato: 2026 }, dados: {} });
  assert.equal(novo.sessao.voltas.length, 2);
  assert.ok(TRACADO.comprimento > 3000);
});

test('mapa fica na orientação certa mesmo se o jogo usar o eixo espelhado', async (t) => {
  const { gravador, pasta, servico } = montar();
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  await simular({
    tipo: 18, voltas: 1, hz: 20,
    enviar: (b) => {
      const p = decodificar(b);
      if (p.cab.id === 0) for (const c of p.dados.carros) c.z = -c.z;
      gravador.processar(p);
    },
  });
  const mapa = servico.mapa(gravador.sessao);
  assert.equal(mapa.espelhado, true);
  assert.equal(mapa.curvas[0].lado, 'direita');
  assert.ok(Math.max(...mapa.tracado.z) > 700);
});

test('a última volta da corrida não se perde, chegue como chegar o fim', async (t) => {
  const pacotes = [];
  await simular({ formato: 2025, voltas: 3, hz: 20, enviar: (b) => { pacotes.push(decodificar(b)); } });
  const chegada = pacotes.findIndex((p) => p.cab.id === 2 && p.dados.carros[0].resultado === 3);
  assert.ok(chegada > 0);
  const certo = Math.round(pacotes[chegada].dados.carros[0].ultimaVolta);
  const eu = (p, muda) => ({ ...p, dados: { ...p.dados, carros: p.dados.carros.map((c, i) => (i ? c : { ...c, ...muda })) } });
  const casos = {
    // O cronômetro zera e o jogo só diz "terminou" depois.
    zerou: (p, i) => (p.cab.id === 2 && i >= chegada && i < chegada + 60 ? eu(p, { resultado: 2, numVolta: 3, tempoAtual: 10 + i - chegada, distancia: 5 }) : p),
    // Terminou, e em seguida o carro volta a aparecer correndo, na volta de desaceleração.
    voltou: (p, i) => (p.cab.id === 2 && i > chegada ? eu(p, { resultado: 2, numVolta: 3, tempoAtual: 10 + i - chegada, distancia: 5 }) : p),
    // Nunca diz que terminou: só vem o resultado.
    soResultado: (p, i) => (p.cab.id === 2 && i >= chegada ? null : p),
  };
  for (const [nome, muda] of Object.entries(casos)) {
    const { gravador, pasta } = montar();
    t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
    pacotes.forEach((p, i) => { const x = muda(p, i); if (x) gravador.processar(x); });
    const v = gravador.sessao.voltas;
    assert.deepEqual(v.map((x) => x.numero), [1, 2, 3], nome);
    assert.ok(Math.abs(v[2].tempo - certo) < 100, `${nome}: ${v[2].tempo} x ${certo}`);
    assert.ok(gravador.sessao.resultado, nome);
  }
});
