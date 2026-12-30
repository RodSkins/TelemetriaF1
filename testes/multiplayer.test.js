// Corrida online simulada como o jogo envia de verdade: adversários a 2 leituras por segundo, sem pedais, e parte deles com telemetria restrita.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ID, codificar, decodificar } from '../src/protocolo.js';
import { simular } from '../src/simulador.js';
import { montar } from './apoio.js';

test('corrida online', async (t) => {
  const app = montar();
  t.after(() => fs.rmSync(app.pasta, { recursive: true, force: true }));
  const { gravador, servico } = app;
  const radio = [], fotos = {}, botoes = [];
  gravador.on('botao', (n) => botoes.push(n));
  let n = 0;
  await simular({
    formato: 2026, voltas: 12, hz: 20, online: true, realista: true,
    enviar: (b) => {
      gravador.processar(decodificar(b));
      if (++n % 100 === 0) radio.push(...servico.radio());
      const v = gravador.eu.volta;
      if (v?.numVolta === 6 && v.distancia > 900 && !fotos.tabela) {
        const id = gravador.sessao.id;
        Object.assign(fotos, { tabela: servico.rivais(id), estrategia: servico.estrategia(id), vivo: servico.aoVivo() });
        fotos.relatorios = Object.fromEntries(['geral', 'frente', 'tras', 'estrategia', 'clima', 'energia'].map((k) => [k, servico.relatorio(k)]));
      }
    },
  });
  const s = gravador.sessao;

  await t.test('dá para comparar a volta com qualquer piloto da sessão', () => {
    const { referencias } = servico.analise(s.id, { ref: 'auto' });
    assert.equal(referencias.pilotos.length, 9);
    for (const p of referencias.pilotos) {
      const a = servico.analise(s.id, { ref: p.ref });
      assert.ok(a.referencia.nome.startsWith(p.nome), a.referencia.nome);
      assert.equal(a.referencia.tempo, p.tempo);
      assert.ok(a.comparacao.trechos.length);
    }
    const r = s.rivais[referencias.pilotos[0].ref.slice(5)];
    assert.equal(r.melhor.tempo, Math.min(...r.voltas.filter((v) => v.tempo >= r.melhor.tempo).map((v) => v.tempo)));
    assert.notEqual(servico.analise(s.id, { ref: 'carro77' }).referencia.tipo, 'carro77', 'piloto que não existe cai na automática');
  });

  await t.test('a corrida tem a linha do tempo em ordem e o resultado de todos', () => {
    const c = servico.corrida(s.id), tipos = c.eventos.map((e) => e.tipo);
    assert.equal(tipos[0], 'largada');
    assert.equal(tipos.at(-1), 'chegada');
    assert.ok(tipos.includes('box'));
    assert.deepEqual(c.eventos.map((e) => e.volta), c.eventos.map((e) => e.volta).sort((a, b) => a - b));
    assert.equal(c.classificacao.length, 10);
    assert.equal(c.classificacao.filter((x) => x.eu).length, 1);
  });

  await t.test('tabela: mostra o que é público e marca o que está oculto', () => {
    const { tabela, online } = fotos.tabela;
    assert.ok(online);
    assert.equal(tabela.length, 10);
    assert.deepEqual(tabela.map((c) => c.pos), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const c2 = tabela.find((c) => c.i === 2), c3 = tabela.find((c) => c.i === 3), c1 = tabela.find((c) => c.i === 1);
    assert.deepEqual([c2.aberto, c2.bateria, c2.desgaste], [false, null, null]);
    assert.ok(c2.nomePneu && c2.idade !== null, 'pneu é sempre visível');
    assert.ok(c3.aberto && c3.bateria > 0 && c3.desgaste > 0);
    assert.equal(c1.nome, 'Carro 2', 'quem esconde o nome aparece pelo número');
    for (const c of tabela) if (!c.eu && c.pos < tabela.find((x) => x.eu).pos) assert.ok(c.gap >= 0, `${c.nome} ${c.gap}`);
  });

  await t.test('adversário sem pedais não gera conselho sobre pedal', () => {
    const a = servico.analise(s.id, { ref: 'rival' });
    assert.equal(a.referencia.tipo, 'rival');
    const proibidas = /freio|freou|pedal|acelerou|marcha|Tirou o pé/i;
    for (const x of a.comparacao.trechos) for (const c of x.causas) assert.ok(!proibidas.test(c.titulo), c.titulo);
    assert.ok(a.graficos.ref.freio.every((x) => x === null));
    assert.notEqual(servico.analise(s.id, {}).referencia.tipo, 'rival', 'a automática usa as suas voltas');
    assert.ok(!fotos.vivo.proxima.semAlvo);
  });

  await t.test('rádio fala dos adversários sem exagerar', () => {
    const textos = radio.map((m) => m.texto);
    assert.ok(textos.some((x) => /entrou no box/.test(x)), textos.join(' | '));
    assert.ok(textos.some((x) => /voltou em P\d+ de duro/.test(x)), textos.join(' | '));
    assert.ok(textos.length < 45, `${textos.length} recados`);
    assert.ok(!textos.some((x) => /undefined|null|NaN/.test(x)));
  });

  await t.test('relatórios a pedido', () => {
    for (const [k, f] of Object.entries(fotos.relatorios)) { assert.ok(f.length, k); assert.ok(!/undefined|null|NaN/.test(f.join(' ')), `${k}: ${f.join(' ')}`); }
    assert.match(fotos.relatorios.geral[0], /^P\d+, volta 6 de 12\.$/);
    assert.match(fotos.relatorios.estrategia[0], /Pare na volta \d+/);
    assert.match(fotos.relatorios.clima.join(' '), /Se chover/);
    assert.deepEqual(servico.relatorio('geral'), ['Nenhuma sessão em andamento.'], 'depois da bandeirada');
  });

  await t.test('estratégia: chuva prevista e energia', () => {
    const e = fotos.estrategia;
    // Chuva a 55% dentro da corrida: o plano passa a esperar por ela.
    assert.equal(e.decisao.tipo, 'clima');
    const chuva = e.planos[0].paradas.find((p) => p.clima);
    assert.ok(chuva.composto === 7 && chuva.volta > 6 && chuva.volta < 12);
    assert.equal(e.planos[0].stints.reduce((x, y) => x + y.ate - y.de + 1, 0), 7);
    assert.equal(e.planos[1].rotulo, 'Se não chover');
    assert.ok(e.clima.cenarios.length >= 2 && e.clima.aproximada);
    assert.ok(e.energia.retas.length >= 2);
  });

  await t.test('botões do volante', () => {
    const cab = { formato: 2026, anoJogo: 25, versaoMaior: 1, versaoPacote: 1, id: ID.evento, sessaoUID: BigInt(`0x${s.uid}`), tempoSessao: 1, quadro: 1e6, quadroGeral: 1e6, jogador: 0, jogador2: 255 };
    const apertar = (bits) => { const b = new Uint8Array(12); new DataView(b.buffer).setUint32(0, bits, true); gravador.processar(decodificar(codificar(cab, { codigo: [...'BUTN'].map((c) => c.charCodeAt(0)), dados: [...b] }))); };
    apertar(0x00100000); apertar(0x00100001); apertar(0); apertar(0x80000000); apertar(1);
    assert.deepEqual(botoes, [1, 12], 'só conta quando aperta');
  });
});
