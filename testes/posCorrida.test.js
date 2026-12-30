import test from 'node:test';
import assert from 'node:assert/strict';
import { avaliarEstrategia, relatorioCorrida, stintsDaCorrida } from '../src/analise/posCorrida.js';
import { PERFIS, proximoPerfil } from '../public/fala.js';

// 15 voltas como na corrida que motivou o relatório: médio até a volta 4 e macio por 11 voltas.
function corrida() {
  const voltas = [];
  let gasto = 0, idade = 0;
  for (let n = 1; n <= 15; n++) {
    const composto = n <= 4 ? 17 : 16, taxa = composto === 17 ? 5 : 7.4;
    if (n === 5) { gasto = 0; idade = 0; }
    const ini = gasto; gasto += taxa; idade++;
    const box = n === 4 || n === 5;
    voltas.push({ numero: n, composto, idadePneu: idade, completa: true, valida: true, box, sc: false, largada: n === 1, posicao: n < 4 ? 1 : 14 - Math.min(12, n - 4), gapFrente: 5000,
      tempo: Math.round(82000 + 30 * gasto - 54 * n + (n === 1 ? 4000 : 0) + (n === 4 ? 14000 : n === 5 ? 5000 : 0) + (n === 12 ? 1800 : 0)), desgasteIni: [ini, ini, ini, ini], desgasteFim: [gasto, gasto, gasto, gasto], voltasCombustivel: 0.2 });
  }
  const rivais = Object.fromEntries([7, 8, 9].map((b, i) => [i, { nome: `Rival ${i}`, voltas: Array.from({ length: 15 }, (_, k) => ({ n: k + 1, tempo: 83000, completa: true, box: k + 1 === b, sc: false, pos: i + 2 })) }]));
  return { totalVoltas: 15, voltas, rivais, eventos: [], planos: [] };
}
const curvas = [
  { n: 3, nome: 'Curva 3', lado: 'direita', perda: 120, voltas: 10, repetiu: 8, constante: true, causa: { titulo: 'Freou cedo', acao: 'Freie depois.' }, pontuais: [] },
  { n: 5, nome: 'Curva 5', lado: 'esquerda', perda: 5, voltas: 10, repetiu: 1, constante: false, causa: { titulo: 'x', acao: 'y' }, pontuais: [{ volta: 12, perda: 1500, codigo: 'fora', titulo: 'Saiu da pista' }] },
];
const montar = (s, extra) => relatorioCorrida({ sessao: s, curvas, contraRival: null, perdaBox: { ms: 19000 }, exigeDois: true, desgasteAnterior: {}, combustivel: null, ia: null, erros: [], ...extra });

test('o relatório aponta a parada cedo demais e o pneu que terminou gasto', () => {
  const s = corrida(), e = avaliarEstrategia({ sessao: s, stints: stintsDaCorrida(s.voltas), perdaBox: { ms: 19000 }, exigeDois: true, desgasteAnterior: {} });
  assert.match(e.notas[0].titulo, /Parou \d voltas cedo demais/);
  assert.ok(e.notas.some((n) => /Terminou com o macio a 81%/.test(n.titulo)));
  assert.ok(e.melhor.stints.at(-1).desgaste < 65, 'o plano ideal não pode acabar com o pneu no fim');
  assert.ok(e.perdeu > 0 && e.perdeu < 6000, `o risco de furo não é tempo perdido: ${e.perdeu}`);
  assert.equal(montar(s).proximos[0].plano, true);
});

test('volta de box e largada não viram erro, e saída de pista vira', () => {
  const tipos = montar(corrida()).voltas.map((v) => v.tipo);
  assert.equal(tipos[0], 'largada');
  assert.deepEqual(tipos.slice(3, 5), ['box', 'box']);
  assert.equal(tipos[11], 'erro');
  assert.ok(tipos.filter((t, i) => ![0, 3, 4, 11].includes(i)).every((t) => t === 'normal'), 'pneu gasto não é erro');
});

test('erro que se repete e deslize ficam separados', () => {
  const r = montar(corrida());
  assert.deepEqual(r.constantes.map((c) => c.n), [3]);
  assert.equal(r.constantes[0].total, 1200);
  assert.deepEqual(r.pontuais.map((p) => [p.volta, p.n]), [[12, 5]]);
});

test('corrida incompleta ou com safety car não recebe nota de estratégia', () => {
  const s = corrida(); s.voltas[7].sc = true;
  assert.equal(montar(s).estrategia, null);
  const t = corrida(); t.voltas.pop();
  assert.equal(montar(t).estrategia, null);
});

test('o botão do volante percorre os níveis de fala e volta ao começo', () => {
  let p = PERFIS.find((x) => x.id === 'maxima'); const ordem = [];
  for (let i = 0; i < 4; i++) ordem.push((p = proximoPerfil(p)).id);
  assert.deepEqual(ordem, ['normal', 'baixa', 'minima', 'maxima']);
  assert.equal(proximoPerfil(undefined).id, 'normal');
  assert.equal(proximoPerfil(PERFIS.find((x) => x.id === 'treino')).id, 'normal');
});
