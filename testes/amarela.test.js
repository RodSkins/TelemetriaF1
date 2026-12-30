import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodificar } from '../src/protocolo.js';
import { simular } from '../src/simulador.js';
import { compararVoltas, prioridades } from '../src/analise/voltas.js';
import { montar } from './apoio.js';

test('bandeira amarela fica gravada e não vira erro na análise da corrida', async (t) => {
  const { gravador, servico, pasta } = montar();
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  let volta = null;
  await simular({ tipo: 15, voltas: 5, hz: 20, enviar: (b) => {
    const p = decodificar(b), eu = p.cab.carroJogador ?? 0;
    if (p.cab.id === 2) volta = p.dados.carros[eu];
    // Volta 3: amarela longa. Volta 4: pisca por poucos metros e não conta.
    if (p.cab.id === 7) p.dados.carros[eu].bandeira = (volta?.numVolta === 3 && volta.distancia > 1000 && volta.distancia < 1800) || (volta?.numVolta === 4 && volta.distancia > 1000 && volta.distancia < 1040) ? 3 : 0;
    gravador.processar(p);
  } });
  const s = gravador.sessao, [de, ate] = s.voltas[2].amarelas[0];
  assert.ok(de >= 1000 && de < 1100 && ate > 1700 && ate <= 1810, `${de} a ${ate}`);
  assert.deepEqual([0, 1, 3].map((i) => s.voltas[i].amarelas.length), [0, 0, 0]);
  const c = servico.corrida(s.id);
  assert.match(c.eventos.find((e) => e.tipo === 'amarela').texto, /^Bandeira amarela, (na|da) /);

  // Tempo perdido dentro do trecho amarelo não conta contra a curva; fora dele, conta.
  const mapa = servico.mapa(s), ref = servico.grade(s, 2), curva = mapa.curvas.find((x) => x.segIni * 5 < 1600 && x.segFim * 5 > 1200);
  const lenta = { ...ref, t: ref.t.map((x, i) => x + 1500 * Math.min(1, Math.max(0, (i - curva.segIni) / (curva.segFim - curva.segIni)))) };
  const comparar = (v) => compararVoltas(lenta, ref, mapa, undefined, v), i = curva.n - 1;
  const com = comparar({ amarelas: [[curva.segIni * 5, curva.segFim * 5]] }), sem = comparar({ amarelas: [] });
  assert.equal(com.trechos[i].causas[0].codigo, 'amarela');
  assert.notEqual(sem.trechos[i].causas[0].codigo, 'amarela');
  const normal = compararVoltas(ref, ref, mapa, undefined, {}), deslizes = (x) => prioridades([normal, normal, normal, x], mapa).find((y) => y.n === curva.n).pontuais.length;
  assert.deepEqual([deslizes(com), deslizes(sem)], [0, 1]);
});
