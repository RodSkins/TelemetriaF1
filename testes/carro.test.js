// Desenho do carro no Ao vivo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTES, desenhoCarro } from '../public/carro.js';

test('só a parte danificada muda de cor, e toda parte e roda tem dica', () => {
  const svg = desenhoCarro((k) => (k === 'asaDE' ? 'critico' : k === 2 ? 'aviso' : ''), (k) => `v${k}`);
  assert.equal(svg.match(/critico/g).length, 1);
  assert.equal(svg.match(/class="roda aviso"/g).length, 1);
  assert.equal(svg.match(/<title>/g).length, PARTES.length + 4);
  assert.ok(!/undefined|NaN/.test(svg));
});
