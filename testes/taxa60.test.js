import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodificar } from '../src/protocolo.js';
import { simular } from '../src/simulador.js';
import { montar } from './apoio.js';

test('a 60 pacotes por segundo as voltas saem inteiras e com o tempo exato', async (t) => {
  const { gravador, pasta } = montar();
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const real = await simular({ tipo: 18, voltas: 3, hz: 60, enviar: (b) => gravador.processar(decodificar(b)) });
  assert.equal(gravador.sessao.voltas.length, 3);
  gravador.sessao.voltas.forEach((v, i) => {
    assert.equal(v.tempo, Math.round(real.carros[0].voltas[i].tempo * 1000));
    assert.ok(v.completa);
  });
});
