// Funções que não dependem de uma corrida inteira: engenheiro, teste A/B, preparo da volta, IA e assistências.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engenheiro } from '../src/analise/engenheiro.js';
import { testeAB } from '../src/analise/acerto.js';
import { assistencias, constancia, nivelIA, preparoVolta } from '../src/analise/piloto.js';
import { calcularCombustivel } from '../src/analise/estrategia.js';
import { analisarLargada } from '../src/analise/corrida.js';

const base = {
  id: 'a', corrida: true, numVolta: 5, totalVoltas: 20, distancia: 100, comprimento: 5000, posicao: 4, gapFrente: 2000, nomeFrente: 'SILVA', gapTras: 3000, nomeTras: 'ROSSI',
  combVoltas: 0.2, consumo: 2, avisos: 0, penalidades: 0, driveThrough: 0, stopGo: 0, invalida: false, danos: { asa: 0, assoalho: 0, difusor: 0, lateral: 0 },
  desgaste: 20, rodaGasta: 2, tempSup: [95, 95, 100, 100], bandeira: 0, plano: null, paradas: 0,
};

test('engenheiro: fica calado ao entrar e fala cada coisa uma vez', () => {
  const e = new Engenheiro();
  assert.deepEqual(e.avaliar({ ...base, avisos: 2, desgaste: 55 }), [], 'o que já tinha acontecido não é novidade');
  assert.deepEqual(e.avaliar({ ...base, avisos: 2, desgaste: 56 }), []);
  const aviso = e.avaliar({ ...base, avisos: 3, desgaste: 56 });
  assert.match(aviso[0].texto, /número 3\. O próximo vira punição/);
  assert.equal(aviso[0].nivel, 'alto');
  assert.deepEqual(e.avaliar({ ...base, avisos: 3, desgaste: 56 }), []);
  const dano = e.avaliar({ ...base, avisos: 3, desgaste: 66, danos: { ...base.danos, asa: 45 } });
  assert.ok(dano.some((m) => /asa dianteira: 45%.*trocar a asa/.test(m.texto)));
  assert.ok(dano.some((m) => /dianteiro esquerdo com 66%/.test(m.texto)));
  assert.equal(e.avaliar({ ...base, avisos: 3, desgaste: 67, danos: { ...base.danos, asa: 47 } }).length, 0);
});

test('engenheiro: distâncias, tendência e combustível na virada da volta', () => {
  const e = new Engenheiro();
  e.avaliar(base);
  const [v6] = e.avaliar({ ...base, numVolta: 6 });
  assert.equal(v6.texto, 'P4. SILVA à frente a 2,0 segundos. ROSSI atrás a 3,0 segundos.');
  const v7 = e.avaliar({ ...base, numVolta: 7, gapFrente: 1500, gapTras: 800, combVoltas: -0.8 });
  assert.match(v7[0].texto, /SILVA à frente a 1,5 segundos, você tirou 0,5\. ROSSI atrás a 0,8 segundos, ele tirou 2,2\. Defenda\./);
  assert.match(v7[1].texto, /falta para 0,8 volta\. Economize 0,11 quilos por volta/);
  assert.equal(e.avaliar({ ...base, numVolta: 8, combVoltas: -0.8 }).length, 1, 'combustível igual não repete');
  const v9 = e.avaliar({ ...base, numVolta: 9, combVoltas: 0.1 });
  assert.ok(v9.some((m) => /Pode parar de economizar/.test(m.texto)));
  assert.match(e.avaliar({ ...base, numVolta: 20 })[0].texto, /Última volta/);
  const so = new Engenheiro();
  so.avaliar({ ...base, gapFrente: 0, gapTras: 0 });
  assert.equal(so.avaliar({ ...base, numVolta: 6, gapFrente: 0, gapTras: 0 })[0].texto, 'P4.');
  assert.deepEqual(so.avaliar({ ...base, numVolta: 7, gapFrente: 0, gapTras: 0 }), [], 'sozinho e na mesma posição: silêncio');
});

test('engenheiro: pneu quente só depois de durar, box na volta do plano e volta anulada no treino', () => {
  const e = new Engenheiro();
  e.avaliar(base);
  const quente = { ...base, tempSup: [95, 95, 118, 120] };
  for (let i = 0; i < 7; i++) assert.deepEqual(e.avaliar(quente), []);
  assert.match(e.avaliar(quente)[0].texto, /dianteiros superaquecendo/);
  assert.deepEqual(e.avaliar(quente), []);
  e.avaliar({ ...base, plano: { tipo: 'ritmo', motivo: null, paradas: [{ volta: 5, nome: 'Duro' }] } });
  assert.match(e.avaliar({ ...base, distancia: 3500, plano: { tipo: 'ritmo', motivo: null, paradas: [{ volta: 5, nome: 'Duro' }] } })[0].texto, /Box nesta volta: coloque duro/);
  const treino = new Engenheiro();
  treino.avaliar({ ...base, corrida: false });
  assert.equal(treino.avaliar({ ...base, corrida: false, invalida: true })[0].texto, 'Volta anulada.');
  assert.deepEqual(treino.avaliar({ ...base, corrida: false, numVolta: 6 }), [], 'fora da corrida não há recado de posição');
});

const acerto = (mudancas = {}) => ({ asaDianteira: 25, asaTraseira: 27, barraDianteira: 12, balancoFreio: 55, ...mudancas });
const voltas = (tempos, a, composto = 16) => tempos.map((tempo) => ({ tempo, acerto: a, composto }));

test('teste A/B: melhora real, diferença dentro do ruído e falta de voltas', () => {
  assert.equal(testeAB([]), null);
  assert.ok(testeAB(voltas([90000, 90100], acerto())).faltaMudar);
  const antes = voltas([90000, 90100, 89950, 90050], acerto());
  const melhor = testeAB([...antes, ...voltas([89600, 89650, 89700], acerto({ barraDianteira: 10 }))]);
  assert.equal(melhor.veredito, 'melhorou');
  assert.deepEqual(melhor.mudancas.map((m) => [m.campo, m.de, m.para]), [['barraDianteira', 12, 10]]);
  assert.ok(melhor.delta < -300);
  assert.equal(testeAB([...antes, ...voltas([90020, 90060, 89990], acerto({ asaDianteira: 26 }))]).veredito, 'inconclusivo');
  assert.equal(testeAB([...antes, ...voltas([90500, 90600, 90550], acerto({ asaDianteira: 30 }))]).veredito, 'piorou');
  const pouco = testeAB([...antes, ...voltas([89000], acerto({ asaDianteira: 20 }))]);
  assert.equal(pouco.veredito, 'faltam');
  assert.match(pouco.texto, /mais 2 voltas limpas/);
});

test('preparo da volta rápida: pneus frios e bateria', () => {
  const v = { completa: true, tempIni: [90, 92, 70, 72], ersIni: 2.4, ersFim: 1.5 };
  const itens = preparoVolta(v);
  assert.ok(itens.some((i) => i.nivel === 'ruim' && /dianteiros frios/.test(i.titulo)));
  assert.ok(itens.some((i) => i.nivel === 'bom' && /traseiros na temperatura certa/.test(i.titulo)));
  assert.ok(itens.some((i) => /60% de bateria/.test(i.titulo)));
  assert.ok(itens.some((i) => /Sobraram 1,5 MJ/.test(i.titulo)));
  assert.equal(preparoVolta({ ...v, box: true }), null);
  assert.ok(preparoVolta({ completa: true, tempIni: [95, 95, 95, 95], ersIni: 4, ersFim: 0.1 }).every((i) => i.nivel === 'bom'));
});

test('nível da IA e assistências', () => {
  const rivais = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i, { ia: true, voltas: [{ n: 2, tempo: 91000 + i * 100, completa: true }] }]));
  const ia = nivelIA({ dificuldadeIA: 60, rivais }, [90000, 90500], false);
  assert.equal(ia.diferenca, 1350);
  assert.equal(ia.sugerido, 75, '1,35 s em 90 s são 15 pontos');
  assert.equal(nivelIA({ dificuldadeIA: 60, rivais, online: 1 }, [90000], false), null);
  assert.equal(nivelIA({ dificuldadeIA: 60, rivais: {} }, [90000], false), null);

  assert.equal(constancia([1, 2, 3]), null);
  const a = assistencias({ direcao: 0, freio: 2, cambio: 3, linha: 2, tracao: 2, abs: 1, ers: 0, drs: 0 }, 300, 0);
  assert.ok(a.pronto);
  assert.deepEqual([a.proximo.nome, a.proximo.de, a.proximo.para], ['Assistência de frenagem', 'média', 'desligada']);
  const b = assistencias({ direcao: 0, freio: 0, cambio: 1, linha: 1, tracao: 1, abs: 1, ers: 0, drs: 0 }, 800, 0);
  assert.ok(!b.pronto && /variam/.test(b.motivoEspera));
  assert.equal(b.proximo.nome, 'Linha de corrida');
  assert.equal(assistencias({ direcao: 0, freio: 0, cambio: 1, linha: 0, tracao: 0, abs: 0, ers: 0, drs: 0 }, 200, 0).proximo, null);
  assert.equal(assistencias({}, 200, 0), null);
});

test('combustível e largada com dados insuficientes', () => {
  assert.equal(calcularCombustivel([{ completa: true, combIni: 10, combFim: 8 }], 20), null);
  const c = calcularCombustivel([1, 2, 3].map(() => ({ completa: true, combIni: 10, combFim: 8 })), 20);
  assert.deepEqual([c.porVolta, c.exato, c.recomendado], [2, 40, 40.6]);
  assert.equal(analisarLargada({ t: [0], v: [200], acel: [1], desT: [0], pos: [3], d: [0] }, {}, null), null, 'corrida já andando');
  const l = analisarLargada({ t: [0, 100, 200, 300, 2000, 5000], v: [0, 0, 0, 5, 110, 210], acel: [1, 1, 1, 1, 1, 1], desT: [0, 0, 0, 0.05, 0.05, 0.05], pos: [3, 3, 3, 3, 2, 2], d: [-20, -20, -20, -19, 30, 200] },
    { grid: 3, rivais100: [1500, 1600, 1700] }, { curvas: [{ fim: 30, nome: 'Curva 1' }] });
  assert.deepEqual([l.reacao, l.t100, l.t200, l.patinagem, l.posCurva1, l.t100Rivais], [300, 1700, 4700, 0, 2, 1600]);
  assert.ok(l.dicas.some((d) => /Ganhou 1 posição/.test(d.titulo)));
});

test('energia: reparte a carga pelas retas e aponta sobra', async () => {
  const { planoEnergia } = await import('../src/analise/energia.js');
  // 5 km: curva lenta em 1000 m com reta longa, curva rápida em 3000 m com reta curta.
  const n = 1001, acel = [], v = [], ers = [], t = [];
  for (let i = 0; i < n; i++) {
    const m = i * 5, reta = (m >= 1050 && m < 2800) || (m >= 3100 && m < 4000) || m < 850;
    acel.push(reta ? 1 : 0.2); v.push(m > 950 && m < 1100 ? 90 : m > 2900 && m < 3150 ? 220 : 280); t.push(i * 65); ers.push(3.5 - (m < 2500 ? m / 5000 : (5000 - m) / 5000));
  }
  const g = { n, acel, v, ers, t };
  const mapa = { curvas: [{ n: 1, nome: 'Curva 1', apice: 200, segFim: 560 }, { n: 2, nome: 'Curva 2', apice: 600, segFim: 1000 }] };
  const p = planoEnergia([g], mapa, { atual: 3.4, restantes: 3 });
  assert.equal(p.retas[0].depois, 'Curva 1', 'saída lenta e reta longa vêm primeiro');
  assert.ok(Math.abs(p.orcamento - (0.5 + 1)) < 0.05, `orçamento ${p.orcamento}`);
  assert.ok(p.retas.reduce((a, r) => a + r.mj, 0) <= p.orcamento + 0.02);
  assert.ok(p.dicas.some((d) => /Sobram pelo menos 3,0 MJ/.test(d)));
  assert.ok(planoEnergia([g], mapa, { automatico: true }).dicas[0].includes('assistência'));
  assert.equal(planoEnergia([], mapa), null);
});

test('clima: esticar até a chuva só se o pneu aguentar', async () => {
  const { planoClima } = await import('../src/analise/estrategia.js');
  const s = { clima: 0, tipo: 15, totalVoltas: 20, previsoes: [{ minutos: 0, clima: 0, chuva: 5 }, { minutos: 10, clima: 3, chuva: 70 }] };
  const com = planoClima(s, { voltaMs: 90000, voltaAtual: 5, vidaRestante: 9, perdaBox: 21000 });
  assert.match(com.cenarios[0].titulo, /volta 12 \(70%/);
  assert.match(com.cenarios[0].texto, /aguenta até lá/);
  assert.match(planoClima(s, { voltaMs: 90000, voltaAtual: 5, vidaRestante: 3 }).cenarios[0].texto, /não deve aguentar/);
  assert.equal(planoClima({ ...s, previsoes: [{ minutos: 10, clima: 1, chuva: 5 }] }, { voltaMs: 90000 }).cenarios.length, 0);
  assert.match(planoClima({ ...s, clima: 3, previsoes: [{ minutos: 5, clima: 1, chuva: 10 }] }, { voltaMs: 90000 }).cenarios[0].titulo, /secando/);
});

test('engenheiro: chuva, bateria e vizinhos no box', () => {
  const e = new Engenheiro();
  const carro = (pos, extra = {}) => ({ i: pos, pos, nome: `C${pos}`, gap: (4 - pos) * 1500, pena: 0, noBox: false, fora: false, paradas: 0, idade: 5, nomePneu: 'Médio', eu: pos === 4, ...extra });
  const b = { ...base, chovendo: false, mudancaClima: null, carros: [2, 3, 4, 5].map((p) => carro(p)) };
  e.avaliar(b);
  const box = e.avaliar({ ...b, carros: [carro(2), carro(3), carro(4), carro(5, { noBox: true })] });
  assert.match(box[0].texto, /C5, atrás de você, entrou no box\. Ele pode tentar o undercut/);
  const chuva = e.avaliar({ ...b, mudancaClima: { minutos: 12, volta: 11, clima: 3, chuva: 60 } });
  assert.ok(chuva.some((m) => /Previsão de chuva em cerca de 12 minutos, volta 11\. Chance de 60%/.test(m.texto)));
  assert.ok(e.avaliar({ ...b, chovendo: true }).some((m) => m.nivel === 'alto' && /Começou a chover/.test(m.texto)));
});
