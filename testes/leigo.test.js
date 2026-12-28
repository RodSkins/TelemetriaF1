// Saída de pista, bateria na última volta, dificuldade informada e linguagem simples.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { descreverCurvas, saidasDePista } from '../src/analise/curvas.js';
import { GuiaEnergia } from '../src/analise/energia.js';
import { Engenheiro } from '../src/analise/engenheiro.js';
import { explicar } from '../src/analise/leigo.js';
import { nivelIA } from '../src/analise/piloto.js';
import { compararVoltas, diagnosticar, prioridades, resumoRadio } from '../src/analise/voltas.js';
import { decodificar } from '../src/protocolo.js';
import { simular } from '../src/simulador.js';
import { montar } from './apoio.js';

// Pista de 1000 m com duas curvas; 5 m a cada 100 ms.
const grade = (extra = {}) => {
  const n = 201, cheia = (x) => new Array(n).fill(x);
  return { n, t: Array.from({ length: n }, (_, i) => i * 100), v: cheia(180), acel: cheia(1), freio: cheia(0), marcha: cheia(5), fora: cheia(0), ...extra };
};
const curva = (n, segIni, ini, apice, fim, segFim) => ({ n, nome: `Curva ${n}`, lado: 'direita', segIni, ini, apice, fim, segFim, velApice: 100, giro: 60 });
const mapa = { comprimento: 1000, reta: { ini: 0, fim: 20 }, curvas: [curva(1, 20, 40, 45, 50, 100), curva(2, 100, 130, 140, 150, 200)] };
const comSaida = (rodas = 2, trechos = 7) => {
  const fora = new Array(201).fill(0); for (let i = 52; i < 52 + trechos; i++) fora[i] = rodas;
  return grade({ fora, t: Array.from({ length: 201 }, (_, i) => i * 100 + (i > 52 ? 900 : 0)), acel: Array.from({ length: 201 }, (_, i) => (i > 40 && i < 70 ? 0.3 : 1)) });
};

test('duas rodas fora por meio segundo é saída de pista; raspar a borda não é', () => {
  assert.equal(saidasDePista(comSaida()).length, 1);
  const raspou = new Array(201).fill(0); raspou[52] = raspou[53] = 2;
  assert.equal(saidasDePista(grade({ fora: raspou })).length, 0);
});

test('a saída de pista vem antes de qualquer outra causa e é dita no rádio', () => {
  const ref = grade(), c = compararVoltas(comSaida(), ref, mapa);
  assert.equal(c.trechos[0].causas[0].codigo, 'fora');
  assert.ok(c.trechos[0].causas.length > 1, 'as outras causas continuam na lista');
  const normal = resumoRadio({ tempo: 20900 }, c, { tempo: 20000 }), simples = resumoRadio({ tempo: 20900 }, c, { tempo: 20000 }, true);
  assert.match(normal[1], /^Você saiu da pista\. Curva 1: perdeu 0,9 segundos/);
  assert.match(simples[1], /Curva 1, à direita, a primeira da volta: perdeu/);
});

test('uma saída isolada não vira vício; repetida, vira', () => {
  const ref = grade(), boa = compararVoltas(grade(), ref, mapa), ruim = compararVoltas(comSaida(), ref, mapa);
  assert.equal(prioridades([boa, ruim], mapa).find((p) => p.n === 1).perda, 0);
  assert.equal(prioridades([boa, ruim, ruim], mapa).find((p) => p.n === 1).causa.codigo, 'fora');
});

test('ao vivo: avisa a saída uma vez, com a curva, e reconhece a repetição', () => {
  const e = new Engenheiro();
  const q = { id: 'x', corrida: true, numVolta: 3, totalVoltas: 9, distancia: 500, comprimento: 5000, posicao: 5, avisos: 0, penalidades: 0, driveThrough: 0, stopGo: 0, desgaste: 5, bandeira: 0, clima: 1 };
  const diz = (saidaPista) => e.avaliar({ ...q, saidaPista }).filter((m) => /saiu da pista/.test(m.texto)).map((m) => m.texto);
  diz(null);
  assert.match(diz({ n: 1, curva: 'Curva 4' })[0], /Curva 4/);
  assert.deepEqual(diz({ n: 1, curva: 'Curva 4' }), []);
  assert.match(diz({ n: 2, curva: 'Curva 4' })[0], /2ª vez/);
});

test('na última volta ele nunca manda guardar bateria', () => {
  const g = new GuiaEnergia(), d = { corrida: true, numVolta: 5, restantes: 1, gapFrente: 0, gapTras: 0, distancia: 100, comprimento: 5000 };
  for (const pct of [60, 20, 10, 4, 1, 0, 12]) {
    const r = g.avaliar({ ...d, pct });
    assert.equal(r.estado, 'fim', `com ${pct}%`);
    assert.doesNotMatch(r.texto, /recarregue|nenhum/i);
  }
});

const rivais = Object.fromEntries(Array.from({ length: 6 }, (_, k) => [k, { ia: true, voltas: [2, 3, 4].map((n) => ({ n, completa: true, tempo: 82000 })) }]));
test('dificuldade: usa a informada quando o jogo manda 0 e, sem nenhuma, só diz quanto mudar', () => {
  const meus = [81180, 81180, 81180];
  assert.equal(nivelIA({ dificuldadeIA: 0, rivais }, meus, true).sugerido, null);
  const r = nivelIA({ dificuldadeIA: 0, dificuldadeInformada: 70, rivais }, meus, true);
  assert.equal(r.sugerido, 80);
  assert.ok(Math.abs(r.previsao.find((p) => p.nivel === 80).tempo - r.meu) < 100);
  assert.equal(nivelIA({ dificuldadeIA: 60, dificuldadeInformada: 70, rivais }, meus, true).atual, 60);
});

test('toda causa tem explicação simples, sem jargão nem valor vazio', () => {
  const x = { freada: 150, pressao: 60, vMin: 90, vSaida: 150, marcha: 3, pleno: 300 };
  for (const codigo of ['fora', 'recuperando', 'freio-desnecessario', 'freou-cedo', 'freou-tarde', 'freio-fraco', 'aliviou', 'lento-apice', 'entrou-rapido', 'nao-acelerou', 'acelerou-tarde', 'travou', 'patinou', 'inercia', 'marcha', 'saida-lenta', 'fase-entrada', 'fase-meio', 'fase-saida']) {
    for (const freada of [150, null]) {
      const e = Object.values(explicar({ codigo }, { voce: { ...x, freada }, referencia: x }, { ini: 50 }));
      assert.equal(e.length, 4);
      for (const t of e) { assert.ok(t); assert.doesNotMatch(t, /ápice|undefined|null|NaN/); }
    }
  }
});

test('cada curva tem um jeito de ser reconhecida', () => {
  const d = descreverCurvas(mapa);
  assert.deepEqual(d.map((c) => c.onde), ['a primeira da volta', 'a última da volta']);
  assert.ok(d.every((c) => c.tipo));
});

test('replay depois da bandeirada não apaga a última volta nem o resultado', async (t) => {
  const { gravador, pasta, servico } = montar();
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const pacotes = [];
  await simular({ tipo: 15, voltas: 4, hz: 20, enviar: (b) => { const p = decodificar(b); pacotes.push(p); gravador.processar(p); } });
  const antes = gravador.sessao.voltas.length, resultado = gravador.sessao.resultado;
  assert.ok(gravador.acabou);
  // O jogo volta o relógio e repassa a última volta.
  const ultima = pacotes.filter((p) => p.cab.id === 2 && p.dados.carros[0].numVolta === antes)[0].cab.quadroGeral;
  for (const p of pacotes) if (p.cab.quadroGeral >= ultima && p.cab.quadroGeral < ultima + 200) gravador.processar(p);
  assert.equal(gravador.sessao.voltas.length, antes);
  assert.deepEqual(gravador.sessao.resultado, resultado);
  assert.deepEqual(servico.radio(), []);
});

test('informar a dificuldade vale para a sessão e para as próximas', async (t) => {
  const { gravador, pasta, servico, arm } = montar();
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  await simular({ tipo: 1, voltas: 1, hz: 20, enviar: (b) => { const p = decodificar(b); if (p.cab.id === 1) p.dados.dificuldadeIA = 0; gravador.processar(p); } });
  const { id } = gravador.sessao;
  assert.equal(servico.dificuldade(id).atual, null);
  assert.equal(servico.informarDificuldade(id, 65).atual, 65);
  assert.equal(arm.lerSessao(id).dificuldadeInformada, 65);
  assert.equal(arm.lerPreferencias().dificuldade, 65);
  for (const ruim of [-1, 111, 5.5, '70', null]) assert.throws(() => servico.informarDificuldade(id, ruim));
});

test('com câmbio automático, não manda trocar de marcha', () => {
  const base = { freada: null, pressao: 0, vMin: 100, acelMin: 1, vSaida: 150, pleno: 50, fora: 0, trava: 0, patina: 0, inercia: 0, marcha: 3 };
  const u = { ...base, marcha: 4, vSaida: 146 };
  assert.ok(diagnosticar(u, base).some((c) => c.codigo === 'marcha'));
  assert.ok(!diagnosticar({ ...u, cambioAutomatico: true }, base).some((c) => c.codigo === 'marcha'));
});
