// Corrida simulada de ponta a ponta. Cada formato roda em um arquivo próprio para o Node executar em paralelo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodificar } from '../src/protocolo.js';
import { APICES, simular } from '../src/simulador.js';
import { montar } from './apoio.js';

export function testarCorrida(formato) {
  test(`corrida completa no formato ${formato}`, async (t) => {
    let estrategiaViva = null, vivo = null, pacotes = 0;
    const debriefs = [], radio = [];
    const app = montar();
    app.gravador.on('volta', ({ sessao, volta }) => debriefs.push(app.servico.debrief(sessao, volta)));
    const real = await simular({
      formato, voltas: 12, hz: formato === 2025 ? 20 : 30,
      enviar: (b) => {
        app.gravador.processar(decodificar(b));
        if (++pacotes % 150 === 0) radio.push(...app.servico.radio());
        if (!estrategiaViva && app.gravador.eu.volta?.numVolta === 5 && app.gravador.eu.volta.distancia > 500) {
          estrategiaViva = app.servico.estrategia(app.gravador.sessao.id);
          vivo = app.servico.aoVivo();
        }
      },
    });
    const { servico, gravador, pasta } = app;
    const s = gravador.sessao;
    t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));

    await t.test('todas as voltas gravadas com o tempo exato', () => {
      assert.equal(s.voltas.length, 12);
      s.voltas.forEach((v, i) => {
        assert.equal(v.tempo, Math.round(real.carros[0].voltas[i].tempo * 1000), `volta ${i + 1}`);
        assert.ok(v.completa, `volta ${i + 1} completa`);
        assert.ok(Math.abs(v.s1 + v.s2 + v.s3 - v.tempo) <= 1);
      });
      assert.deepEqual(s.voltas.filter((v) => v.box).map((v) => v.numero), [7]);
      assert.deepEqual(s.voltas.filter((v) => !v.valida).map((v) => v.numero), [4]);
      assert.equal(s.voltas[6].composto, 17);
      assert.equal(s.voltas[7].composto, 18);
      assert.ok(s.resultado.posicao > 0);
      assert.ok(s.voltas[7].desgasteIni[0] < 3, 'pneu novo depois do box');
      for (const d of servico.estrategia(s.id).degradacao) assert.ok(d.desgastePorVolta > 3 && d.desgastePorVolta < 6, `desgaste ${d.desgastePorVolta}`);
    });

    const a = servico.analise(s.id, {});
    const curvaDe = (apice) => a.mapa.curvas.reduce((x, c) => (Math.abs(c.apice * 5 - apice * 2) < Math.abs(x.apice * 5 - apice * 2) ? c : x));

    await t.test('detecta as curvas do traçado', () => {
      assert.ok(Math.abs(a.mapa.curvas.length - APICES.length) <= 1, `${a.mapa.curvas.length} curvas, ${APICES.length} ápices`);
      a.mapa.curvas.forEach((c, i, l) => { assert.ok(c.segIni < c.segFim); if (i) assert.equal(c.segIni, l[i - 1].segFim); });
    });

    await t.test('a soma das perdas por trecho fecha com a diferença de tempo', () => {
      const soma = a.comparacao.reta + a.comparacao.trechos.reduce((x, y) => x + y.perda, 0);
      const v = s.voltas.find((x) => x.numero === a.volta);
      assert.equal(a.referencia.tipo, 'rival');
      assert.ok(Math.abs(soma - (v.tempo - a.referencia.tempo)) < 60, `${soma} x ${v.tempo - a.referencia.tempo}`);
    });

    await t.test('encontra os três erros de pilotagem plantados, com a causa certa', () => {
      const piores = a.prioridades.slice(0, 3).map((p) => p.n);
      const plantados = [real.erros.curvaCedo, real.erros.curvaLenta, real.erros.curvaSaida].map((x) => curvaDe(x).n);
      assert.deepEqual([...piores].sort(), [...plantados].sort());
      for (const t of a.comparacao.trechos) if (t.perda >= 30) assert.ok(t.causas.length, `${t.nome} sem explicação`);
      const causa = (n) => a.prioridades.find((p) => p.n === n).causa.codigo;
      assert.equal(causa(plantados[0]), 'freou-cedo');
      assert.equal(causa(plantados[1]), 'lento-apice');
      assert.equal(causa(plantados[2]), 'acelerou-tarde');
    });

    await t.test('corrida: acha saída de pista, colisão, punição e parada', () => {
      const c = servico.corrida(s.id);
      assert.ok(c.erros.some((e) => e.volta === 4 && /Saiu da pista/.test(e.texto)), JSON.stringify(c.erros));
      assert.ok(c.erros.some((e) => e.tipo === 'punicao' && e.perda === 5000 && /cortou a pista/.test(e.texto)));
      assert.ok(c.eventos.some((e) => e.tipo === 'colisao' && /TANAKA/.test(e.texto)));
      assert.equal(c.paradas.length, 1);
      assert.ok(c.perdaBox.medida && Math.abs(c.perdaBox.ms - 21000) < 1500, `perda no box ${c.perdaBox.ms}`);
    });

    await t.test('acerto: identifica saída de frente e respeita as faixas do jogo', () => {
      const r = servico.acerto(s.id);
      assert.ok(r.sintomas.some((x) => /Sai de frente/.test(x.texto)));
      assert.ok(r.sintomas.some((x) => /dianteiros quentes/.test(x.texto)));
      assert.ok(r.sugestoes.find((x) => x.campo === 'barraDianteira').para < 12);
      for (const x of r.sugestoes) { const [, min, max] = r.campos[x.campo]; assert.ok(x.para >= min && x.para <= max && x.para !== x.de); }
    });

    await t.test('estratégia ao vivo e modo ao vivo', () => {
      assert.ok(estrategiaViva.aoVivo && estrategiaViva.exigeDois);
      const { janela: j, opcoes } = estrategiaViva;
      assert.ok(j.de <= j.ideal && j.ideal <= j.ate && j.voltas.find((v) => v.volta === j.ideal).dif === 0);
      assert.ok(opcoes.length >= 1 && opcoes.every((o) => o.posicao >= 1 && o.posicao <= 10 && o.volta >= 5));
      const [melhor] = estrategiaViva.planos;
      assert.ok(melhor.paradas.length >= 1);
      for (const p of estrategiaViva.planos) {
        assert.ok(new Set(p.stints.map((x) => x.composto)).size >= 2, 'regra dos dois compostos');
        assert.equal(p.stints[0].de, 5);
        assert.equal(p.stints.at(-1).ate, 12);
      }
      assert.ok(estrategiaViva.seParar.posicao >= 1 && estrategiaViva.seParar.posicao <= 10);
      assert.ok(Number.isFinite(vivo.delta) && Math.abs(vivo.delta) < 10000);
      assert.ok(vivo.proxima.nome);
      assert.ok(debriefs.filter(Boolean).length >= 8);
      assert.ok(debriefs.findLast(Boolean).frases.length >= 2);
    });

    await t.test('largada: reação, patinagem e arrancada', () => {
      const { largada } = servico.corrida(s.id);
      assert.ok(Math.abs(largada.reacao - 420) <= 60, `reação ${largada.reacao}`);
      assert.ok(largada.patinagem >= 30, `patinagem ${largada.patinagem}%`);
      assert.ok(largada.t100 > 500 && largada.t100 < 8000, `0 a 100 em ${largada.t100}`);
      assert.ok(largada.t100Rivais > 0);
      assert.equal(largada.grid, 1);
      assert.ok(largada.posCurva1 >= 1);
      assert.ok(largada.dicas.some((d) => /Reação lenta/.test(d.titulo)) && largada.dicas.some((d) => /Patinou/.test(d.titulo)));
    });

    await t.test('duelos: compara com o carro da frente e o de trás', () => {
      const { duelos } = servico.corrida(s.id);
      assert.ok(duelos.length >= 1, 'sem vizinhos');
      for (const d of duelos) {
        assert.ok(d.nome && d.tempo > 60000 && d.conselho.length > 20);
        assert.ok(d.reta.voce > 250 && d.reta.ele > 250);
        const a2 = servico.analise(s.id, { volta: d.minhaVolta, ref: d.lado });
        assert.equal(a2.referencia.tipo, d.lado);
        assert.equal(a2.referencia.tempo, d.tempo);
      }
    });

    await t.test('rádio: avisos de pista, punição e distâncias, sem repetir', () => {
      const textos = radio.map((m) => m.texto);
      assert.equal(textos.filter((x) => /limite de pista número 1/.test(x)).length, 1, textos.join(' | '));
      assert.equal(textos.filter((x) => /Punição de 5 segundos/.test(x)).length, 1);
      assert.ok(textos.some((x) => /^P\d+\. .*(à frente|atrás) a \d+,\d segundos/.test(x)), textos.join(' | '));
      assert.ok(textos.some((x) => /Última volta/.test(x)));
      assert.ok(!textos.some((x) => /^P\d+\.$/.test(x)), 'recado só com a posição não informa nada');
      assert.ok(textos.some((x) => /Combustível sobrando/.test(x)));
      assert.ok(textos.length < 40, `${textos.length} recados em 12 voltas é demais`);
    });

    await t.test('pilotagem: técnica, nível da IA e assistências', () => {
      const p = servico.pilotagem(s.id);
      assert.ok(p.tecnica.freio.zonas >= 5 && p.tecnica.inercia.ms >= 0);
      assert.ok(p.tecnica.cambio.trocas >= 4 && p.tecnica.cambio.giro > 80 && p.tecnica.cambio.giro <= 100, JSON.stringify(p.tecnica.cambio));
      assert.equal(p.preparo, null, 'preparo de volta rápida não vale para corrida');
      assert.equal(p.ia.atual, 70);
      assert.ok(p.ia.sugerido < 70, 'o piloto simulado é mais lento que a IA');
      assert.equal(p.assistencias.proximo.nome, 'Linha de corrida');
      assert.ok(p.assistencias.itens.some((i) => i.nome === 'Controle de tração' && i.atual === 'total'));
    });

    await t.test('combustível: consumo medido e carga recomendada', () => {
      const c = servico.estrategia(s.id).combustivel;
      assert.ok(Math.abs(c.porVolta - 28 / 12) < 0.1, `consumo ${c.porVolta}`);
      assert.ok(c.recomendado > c.exato && Math.abs(c.exato - 28) < 1.2);
    });
  });
}
