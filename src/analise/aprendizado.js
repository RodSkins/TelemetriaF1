// O que as corridas guardadas de uma pista ensinam: diferença entre os pneus, peso do desgaste e custo do trânsito.
// Cada número começa na estimativa e se aproxima do medido conforme a medição fica mais certa.
import { ehCorrida, ehPneuDeChuva } from '../constantes.js';
import { MS_POR_CARRO, MS_POR_DESGASTE, RITMO_PADRAO, desgastePorVolta, medirDegradacao, medirDesgaste } from './estrategia.js';
import { limitar, mediana } from './util.js';

export const MS_COMBUSTIVEL = 54; // ms que cada volta ganha com o tanque mais leve (1,8 kg por volta, 30 ms por kg)
const ALCANCE = 8000; // ms: o mesmo alcance de trânsito usado no plano
const VOLTAS_DEPOIS = 3; // voltas depois do box em que o trânsito pesa

/** Desvio típico resistente a voltas ruins, a partir da mediana dos desvios. */
export function ruidoTipico(lista) {
  const m = mediana(lista);
  return 1.48 * mediana(lista.map((x) => Math.abs(x - m)));
}
/** Erro provável da mediana de uma lista. */
export const erroDaMediana = (lista) => (1.25 * ruidoTipico(lista)) / Math.sqrt(lista.length);

/**
 * Média entre a estimativa e o medido, cada um pesando pela sua certeza.
 * @param incerteza quanto a estimativa pode estar errada
 * @param entreCorridas quanto o número muda de uma corrida para outra: sem isto, muitos carros da mesma corrida pareceriam muitas provas
 */
export function combinar({ estimativa, incerteza, entreCorridas }, medido, erro, amostras, corridas) {
  if (medido === null) return { valor: estimativa, estimativa, medido: null, amostras, corridas, confianca: 'baixa' };
  const ep = Math.hypot(erro, entreCorridas / Math.sqrt(corridas)), a = 1 / incerteza ** 2, b = 1 / ep ** 2, peso = b / (a + b);
  return { valor: Math.round(estimativa * (1 - peso) + medido * peso), estimativa, medido: Math.round(medido), amostras, corridas, confianca: peso >= 0.75 ? 'alta' : peso >= 0.4 ? 'media' : 'baixa' };
}

function pilotos(s) {
  const eu = { voltas: s.voltas.map((v) => ({ n: v.numero, tempo: v.tempo, composto: v.composto, idade: v.idadePneu ?? 0, box: v.box, sc: v.sc, completa: v.completa })) };
  return [eu, ...Object.values(s.rivais ?? {})].filter((p) => p.voltas.length).map(({ voltas }) => {
    const total = new Map();
    let soma = 0;
    // Só dá para saber quem está na frente de quem com todas as voltas desde a largada.
    if (voltas.every((v, i) => v.n === i + 1)) for (const v of voltas) total.set(v.n, soma += v.tempo);
    return { voltas, total };
  });
}

/** Inclinação resistente (Theil-Sen) e o erro provável dela. */
function inclinacao(pontos) {
  const l = [];
  pontos.forEach(([x, y], i) => pontos.slice(i + 1).forEach(([u, w]) => { if (u !== x) l.push((w - y) / (u - x)); }));
  if (!l.length) return null;
  const k = mediana(l), mx = pontos.reduce((a, [x]) => a + x, 0) / pontos.length;
  const sx = Math.sqrt(pontos.reduce((a, [x]) => a + (x - mx) ** 2, 0));
  return { k, erro: (1.25 * ruidoTipico(pontos.map(([x, y]) => y - k * x))) / sx };
}

/** @param sessoes as gravadas na mesma pista e com o mesmo tipo de carro; as que não servem são puladas */
export function aprender(sessoes) {
  const pares = { 16: [], 18: [] }, deCorrida = { 16: new Set(), 18: new Set() }, gasto = [], transito = [], corridasTransito = new Set();
  for (const s of sessoes) {
    if (!ehCorrida(s.tipo) || !s.totalVoltas || !s.voltas.length) continue;
    const medido = medirDesgaste(s.voltas), todos = pilotos(s);
    // Tempo sem o peso do combustível nem o desgaste: sobra o ritmo do pneu e o do piloto.
    const limpo = (v) => v.tempo + MS_COMBUSTIVEL * v.n - MS_POR_DESGASTE * desgastePorVolta(v.composto, medido, {}, s.totalVoltas) * (v.idade + 0.5);
    for (const d of Object.values(medirDegradacao(s.voltas))) if (d.amostras >= 5 && d.desgastePorVolta > 1) gasto.push(limitar(d.taxa / d.desgastePorVolta, 5, 100));
    for (const p of todos) {
      // A volta de saída do box já vem marcada; se só a de entrada veio, a seguinte também não serve.
      const saindo = (i) => p.voltas[i - 1]?.box && !p.voltas[i - 2]?.box;
      const normais = p.voltas.filter((v, i) => v.n > 1 && v.completa && !v.box && !v.sc && !saindo(i) && !ehPneuDeChuva(v.composto));
      const por = Object.groupBy(normais, (v) => v.composto), ritmo = (c) => (por[c]?.length >= 3 ? mediana(por[c].map(limpo)) : null);
      const medio = ritmo(17);
      // O mesmo piloto na mesma corrida: a diferença entre os carros não entra na conta.
      for (const c of [16, 18]) if (medio !== null && ritmo(c) !== null) { pares[c].push(ritmo(c) - medio); deCorrida[c].add(s.id); }

      const saida = p.voltas.findLast((v) => v.box)?.n, tempo = p.total.get(saida);
      const depois = normais.filter((v) => v.n > saida);
      if (tempo && !p.voltas.some((v) => v.sc) && depois.length >= VOLTAS_DEPOIS + 3) {
        const resto = mediana(depois.slice(VOLTAS_DEPOIS).map(limpo));
        const perdido = depois.slice(0, VOLTAS_DEPOIS).reduce((a, v) => a + limpo(v) - resto, 0);
        const aFrente = todos.filter((o) => { const g = tempo - (o.total.get(saida) ?? Infinity); return o !== p && g > 0 && g < ALCANCE; }).length;
        transito.push([aFrente, perdido]);
        corridasTransito.add(s.id);
      }
    }
  }
  const lista = (base, l, corridas) => (l.length >= 3 ? combinar(base, mediana(l), erroDaMediana(l), l.length, corridas) : combinar(base, null, 0, l.length, corridas));
  const reta = transito.length >= 8 ? inclinacao(transito) : null;
  return {
    ritmo: Object.fromEntries([16, 18].map((c) => [c, lista({ estimativa: RITMO_PADRAO[c], incerteza: 300, entreCorridas: 200 }, pares[c], deCorrida[c].size)])),
    msPorDesgaste: gasto.length ? combinar({ estimativa: MS_POR_DESGASTE, incerteza: 12, entreCorridas: 10 }, mediana(gasto), 0, gasto.length, gasto.length) : combinar({ estimativa: MS_POR_DESGASTE }, null, 0, 0, 0),
    msPorCarro: combinar({ estimativa: MS_POR_CARRO, incerteza: 300, entreCorridas: 300 }, reta && limitar(reta.k, 0, 2000), reta?.erro ?? 0, transito.length, corridasTransito.size),
  };
}

/** Ritmo de todos os pneus para o plano, em ms por volta contra o médio. */
export const ritmoDosPneus = (a) => ({ ...RITMO_PADRAO, 16: a.ritmo[16].valor, 18: a.ritmo[18].valor });
