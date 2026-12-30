import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { danoQuePesa } from '../src/analise/danos.js';
import { Engenheiro } from '../src/analise/engenheiro.js';
import { analisarCorrida } from '../src/analise/corrida.js';
import { explicarVoltas, stintsDaCorrida } from '../src/analise/posCorrida.js';
import { montar } from './apoio.js';

const inteiro = { asaD: 0, asaT: 0, assoalho: 0, difusor: 0, lateral: 0 }, quebrado = { ...inteiro, asaD: 45 };
const volta = (numero, tempo, danos = inteiro, extra) => ({ numero, tempo, danos, completa: true, valida: true, box: false, sc: false, largada: numero === 1, composto: 16, idadePneu: numero, gapFrente: 0, desgasteFim: [5, 5, 5, 5], ...extra });
const sessao = () => ({ id: 's1', tipo: 15, totalVoltas: 10, eventos: [], rivais: {}, voltas: [volta(1, 85000), volta(2, 80000), volta(3, 80100), volta(4, 79900), volta(5, 82500, quebrado), volta(6, 81500, quebrado), volta(7, 95000, inteiro, { box: true }), volta(8, 80000)] });

test('só o dano que pesa conta, e vale a pior peça', () => {
  assert.equal(danoQuePesa(null), null);
  assert.equal(danoQuePesa({ ...inteiro, asaD: 9, lateral: 14 }), null);
  assert.deepEqual(danoQuePesa({ ...quebrado, assoalho: 20 }), { peca: 'asaD', nome: 'asa dianteira', pct: 45 });
});

test('com a asa quebrada o engenheiro fala do carro uma vez e não cobra curva', (t) => {
  const { pasta, servico } = montar();
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const s = sessao(), [v5, v6, v7] = s.voltas.slice(4, 7);
  assert.equal(servico.limpa(v5), false);
  assert.equal(servico.valeTempo(v5), true, 'o tempo continua valendo como melhor volta');
  const fala = servico.debrief({ ...s, voltas: s.voltas.slice(0, 5) }, v5).frases.join(' ');
  assert.match(fala, /Asa dianteira com 45% de dano/);
  assert.doesNotMatch(fala, /Curva|perdeu/);
  assert.equal(servico.debrief({ ...s, voltas: s.voltas.slice(0, 6) }, v6), null, 'mesmo dano não repete');
  assert.ok(servico.debrief(s, { ...v6, danos: { ...inteiro, asaD: 70 } }), 'dano maior é novidade');
  assert.equal(servico.debrief(s, { ...v7, danos: quebrado }), null);
});

test('depois da corrida, as voltas lentas são do dano e não mexem no ritmo normal', () => {
  const s = sessao(), r = analisarCorrida(s, new Map(), null, { ms: 20000 });
  assert.deepEqual(r.erros.filter((e) => e.tipo === 'dano').map((e) => e.volta), [5, 6]);
  assert.ok(!r.erros.some((e) => e.tipo === 'ritmo'));
  assert.equal(r.ritmo, 80000);
  assert.match(r.observacoes.find((o) => o.titulo === 'Dano').texto, /45% de dano, em 2 voltas, desde a 5\. Essas voltas custaram 4,0 s/);
  const tipos = explicarVoltas({ voltas: s.voltas, eventos: [], curvas: [], stints: stintsDaCorrida(s.voltas) });
  assert.deepEqual(tipos.slice(4, 6).map((v) => v.tipo), ['dano', 'dano']);
  assert.match(tipos[4].motivo, /a partir desta volta/);
});

test('voltar no tempo não esconde o dano que continuou, e a troca da asa é avisada', () => {
  const base = { id: 1, corrida: true, numVolta: 4, totalVoltas: 10, distancia: 900, comprimento: 5000, posicao: 2, gapFrente: 0, gapTras: 0, nomeFrente: null, nomeTras: null, combVoltas: 0.2, consumo: 2, avisos: 0, penalidades: 0,
    driveThrough: 0, stopGo: 0, invalida: false, danos: { asa: 0 }, desgaste: 20, rodaGasta: 2, bandeira: 0, sc: false, paradas: 0, chovendo: false, plano: null, guia: null, retornos: 0 };
  const da = (m) => m.filter((x) => /[Aa]sa dianteira/.test(x.texto)).map((x) => x.texto);
  const e = new Engenheiro(), ferido = { ...base, danos: { asa: 45 }, retornos: 1 };
  e.avaliar(base);
  e.avaliar(ferido); // o dano chega junto com o retorno
  assert.match(da(e.avaliar(ferido))[0], /45%/);
  e.avaliar({ ...ferido, retornos: 2 });
  assert.deepEqual(da(e.avaliar({ ...ferido, retornos: 2 })), [], 'já dito não repete');
  assert.match(da(e.avaliar({ ...base, retornos: 2 }))[0], /nova/);
  assert.match(da(e.avaliar({ ...ferido, retornos: 2 }))[0], /45%/, 'quebrou de novo');
});
