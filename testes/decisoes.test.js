// A estratégia reage à corrida, o modo de bateria muda com a situação e os recados trazem o tema.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GuiaEnergia } from '../src/analise/energia.js';
import { Engenheiro } from '../src/analise/engenheiro.js';
import { ajustarAosRivais, custoTrafego, fraseRetorno, janelaDeParada, preverRetorno, planejar, planejarComMudanca } from '../src/analise/estrategia.js';
import { decodificar } from '../src/protocolo.js';
import { simular } from '../src/simulador.js';
import { montar } from './apoio.js';

const base = { totalVoltas: 30, voltasFeitas: 9, atual: { composto: 17, idade: 9 }, perdaBox: 22000, exigeDois: true, usados: [17] };

test('safety car adianta a parada; asa quebrada também', () => {
  const normal = planejar(base)[0].paradas[0].volta;
  assert.ok(normal > 11, `volta ${normal}`);
  assert.equal(planejar({ ...base, perdaPrimeira: 9000 })[0].paradas[0].volta, 10);
  assert.ok(planejar({ ...base, danoAsa: 60 })[0].paradas[0].volta < normal);
});

test('troca de clima: pneu certo de cada lado da mudança, sem perder voltas', () => {
  const chuva = planejarComMudanca(base, { volta: 18, clima: 3 });
  assert.deepEqual(chuva.paradas.filter((p) => p.clima).map((p) => [p.volta, p.composto]), [[18, 7]]);
  assert.equal(chuva.stints.reduce((s, x) => s + x.ate - x.de + 1, 0), 21);
  const seca = planejarComMudanca({ ...base, molhado: true, atual: { composto: 7, idade: 5 } }, { volta: 15, clima: 0 });
  assert.ok([16, 17, 18].includes(seca.paradas.find((p) => p.clima).composto));
  assert.equal(planejarComMudanca(base, { volta: 30, clima: 3 }), null, 'na última volta não adianta');
});

test('adversários mudam a volta da parada', () => {
  const [p] = planejar(base), janela = { ideal: 12, de: 10, ate: 14, voltas: [10, 11, 12, 13, 14].map((v) => ({ volta: v, dif: Math.abs(v - 12) * 300 })) };
  assert.ok(janelaDeParada(base, p).voltas.length > 5);
  const eu = { i: 0, eu: true, gap: 0, pos: 4, ritmo: 90000 };
  const ctx = { voltaAtual: 10, perdaBox: 22000, ritmo: 90000, undercut: [] };
  const ameaca = { i: 1, nome: 'ROSSI', gap: -23500, paradas: 1, idade: 0, ritmo: 90000 };
  assert.deepEqual([ajustarAosRivais(janela, [eu, ameaca], ctx)].map((x) => [x.volta, x.tipo])[0], [10, 'defesa']);
  assert.equal(ajustarAosRivais(janela, [eu, { ...ameaca, noBox: true }], ctx), null);
  assert.equal(ajustarAosRivais(janela, [eu], { ...ctx, undercut: [{ lado: 'frente', nome: 'SILVA' }] }).tipo, 'ataque');
  // Carros lentos que estarão logo à frente agora, mas não daqui a algumas voltas: o plano espera.
  const lentos = [20800, 20000, 19000].map((g, i) => ({ i: i + 2, nome: `LENTO${i}`, gap: -g, ritmo: 91400, paradas: 0, idade: 9 }));
  const trafego = custoTrafego([eu, ...lentos], ctx);
  assert.ok(trafego(10) > trafego(13), `${trafego(10)} x ${trafego(13)}`);
  assert.ok(planejar({ ...base, trafego: (v) => (v >= 16 && v <= 17 ? 3000 : 0) })[0].paradas[0].volta > planejar(base)[0].paradas[0].volta - 3);
  const r = preverRetorno([eu, ...lentos], 10, ctx);
  assert.deepEqual([r.posicao, r.atras, r.folga], [4, 'LENTO0', 1200]);
  assert.equal(fraseRetorno(r), 'Você volta em P4, 1,2 segundos atrás de LENTO0.');
});

test('modo de bateria conforme a situação', () => {
  const retas = [{ depois: 'Curva 9', ini: 3000, metros: 800, nivel: 'forte' }, { depois: 'Curva 2', ini: 500, metros: 200, nivel: 'guardar' }];
  const d = { corrida: true, numVolta: 5, restantes: 10, pct: 60, gapFrente: 3000, gapTras: 3000, nomeFrente: 'SILVA', nomeTras: 'ROSSI', retas, distancia: 100, comprimento: 5000 };
  const g = new GuiaEnergia(), modo = (x) => { const r = g.avaliar({ ...d, ...x }); return `${r.estado} ${r.modo}`; };
  assert.equal(modo({}), 'normal 1');
  assert.equal(modo({ gapFrente: 900 }), 'ataque 1');
  assert.equal(modo({ gapFrente: 1300, distancia: 3200 }), 'ataque 3', 'segue no ataque e está na reta');
  assert.equal(modo({ gapFrente: 1600 }), 'normal 1');
  assert.equal(modo({ gapTras: 700, distancia: 3200, regras2026: true }), 'defesa 2', 'em 2026 a ultrapassagem é só de quem ataca');
  assert.equal(modo({ pct: 80 }), 'sobra 2');
  assert.equal(modo({ pct: 60 }), 'sobra 2');
  assert.equal(modo({ pct: 49 }), 'normal 1');
  assert.equal(modo({ pct: 10, gapFrente: 500 }), 'recarga 0');
  assert.equal(modo({ pct: 30 }), 'recarga 0');
  assert.equal(modo({ sc: true }), 'sc 0');
  assert.equal(modo({ boxNesta: true }), 'box 2');
  assert.equal(modo({ restantes: 1 }), 'fim 2');
  assert.equal(modo({ corrida: false, statusPiloto: 1 }), 'rapida 2');
  assert.equal(modo({ corrida: false, statusPiloto: 3 }), 'preparo 0');
});

const quadro = {
  id: 'a', corrida: true, numVolta: 5, totalVoltas: 20, distancia: 100, comprimento: 5000, posicao: 4, gapFrente: 0, gapTras: 0, combVoltas: 0.2, consumo: 2, avisos: 0, penalidades: 0,
  driveThrough: 0, stopGo: 0, invalida: false, danos: {}, desgaste: 20, rodaGasta: 2, tempSup: [95, 95, 100, 100], bandeira: 0, paradas: 0, chovendo: false, plano: null, guia: null,
};
const plano = (volta, nome, tipo = 'ritmo', motivo = null) => ({ tipo, motivo, paradas: volta ? [{ volta, nome }] : [] });

test('rádio: anuncia o plano uma vez e depois só mudança de verdade', () => {
  const e = new Engenheiro(), dizer = (x) => e.avaliar({ ...quadro, ...x }).filter((m) => m.tema === 'estrategia').map((m) => m.texto);
  dizer({});
  assert.deepEqual(dizer({ plano: plano(10, 'Duro') }), ['Plano: pare na volta 10 e coloque duro.']);
  assert.deepEqual(dizer({ plano: plano(11, 'Duro') }), [], 'uma volta de diferença não é notícia');
  assert.deepEqual(dizer({ plano: plano(14, 'Duro') }), [], 'cedo demais para mudar de novo');
  assert.match(dizer({ numVolta: 7, plano: plano(14, 'Duro') })[0], /^Mudança de plano: pare na volta 14/);
  assert.deepEqual(dizer({ numVolta: 7, plano: plano(7, 'Duro', 'defesa', 'ROSSI parou') }), ['Mudança de plano: pare nesta volta e coloque duro. Motivo: ROSSI parou.']);
  assert.deepEqual(dizer({ numVolta: 7, plano: plano(7, 'Macio', 'sc', 'x') }), [], 'o safety car tem alerta próprio');
  assert.deepEqual(dizer({ numVolta: 8, paradas: 1, plano: plano(null) }), ['Plano: vá até o fim sem parar.']);
  const chuva = { ...plano(9, 'Intermediário', 'clima', 'chuva'), paradas: [{ volta: 9, nome: 'Intermediário', clima: true }] };
  assert.ok(!dizer({ numVolta: 9, paradas: 1, distancia: 4000, plano: chuva }).some((x) => /Box nesta volta/.test(x)), 'não manda parar por previsão');
});

test('rádio: modo de bateria na hora em que muda e só se for diferente do atual', () => {
  const e = new Engenheiro(), dizer = (estado, modo, atual, numVolta = 5) => e.avaliar({ ...quadro, numVolta, guia: { estado, modo, atual, texto: `T ${estado}` } }).filter((m) => m.tema === 'energia').map((m) => m.texto);
  dizer('normal', 1, 1);
  assert.deepEqual([1, 2, 3, 4].map(() => dizer('sobra', 2, 1)), [['T sobra'], [], [], []]);
  assert.deepEqual([1, 2, 3].flatMap(() => dizer('recarga', 0, 0)), [], 'já está no modo certo');
  assert.deepEqual([1, 2, 3].flatMap(() => dizer('sobra', 2, 1, 6)), ['T sobra'], 'voltou a ser hora de trocar: fala de novo');
  assert.deepEqual([1, 2, 3].flatMap(() => dizer('ataque', 1, 1, 6)), ['T ataque'], 'na disputa fala mesmo no normal');
  assert.deepEqual([1, 2, 3].flatMap(() => dizer('normal', 1, 2, 6)), ['T normal']);
  assert.deepEqual([1, 2, 3].flatMap(() => dizer('ataque', 1, 1, 6)), [], 'a mesma disputa não repete na mesma volta');
  assert.deepEqual([1, 2, 3].flatMap(() => dizer('ataque', 1, 1, 7)), ['T ataque']);
});

test('corrida simulada: safety car e asa quebrada mudam o plano ao vivo, e todo recado tem tema', async (t) => {
  const { gravador, servico, pasta } = montar();
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const radio = [], temas = ['posicao', 'rivais', 'estrategia', 'energia', 'combustivel', 'clima', 'pneus', 'avisos'];
  let n = 0, foto = null;
  await simular({
    formato: 2025, voltas: 12, hz: 20, enviar: (b) => {
      gravador.processar(decodificar(b));
      if (++n % 100 === 0) radio.push(...servico.radio());
      if (!foto && gravador.eu.volta?.numVolta === 5 && gravador.eu.volta.distancia > 500) {
        const id = gravador.sessao.id, antes = servico.estrategia(id);
        gravador.info.safetyCar = 1;
        const sc = servico.estrategia(id), vivo = servico.aoVivo();
        gravador.info.safetyCar = 0;
        foto = { antes, sc, vivo };
      }
    },
  });
  assert.ok(radio.length && radio.every((m) => temas.includes(m.tema)), JSON.stringify(radio.find((m) => !temas.includes(m.tema))));
  assert.ok(!radio.some((m) => /undefined|null|NaN/.test(m.texto)));
  assert.ok(radio.some((m) => /^Plano: /.test(m.texto)), radio.map((m) => m.texto).join(' | '));
  assert.ok(foto.antes.planos[0].paradas[0].volta > 5 && foto.antes.decisao.tipo !== 'sc');
  assert.equal(foto.sc.decisao.tipo, 'sc');
  assert.equal(foto.sc.planos[0].paradas[0].volta, 5);
  assert.match(foto.sc.alertas[0].texto, /pare agora/);
  assert.equal(foto.vivo.guia.estado, 'sc');
});
