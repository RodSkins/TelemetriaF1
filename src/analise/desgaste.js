// Como o seu jeito de pilotar gasta o pneu: qual roda sofre mais, em que curvas e o que mudar.
import { confiancaDoP, daCorrelacao } from './estatistica.js';
import { nomeComposto } from '../constantes.js';
import { LIMITE_PATINA, LIMITE_TRAVA, medirCurva } from './voltas.js';
import { SAI_DE_FRENTE, SAI_DE_TRASEIRA } from './acerto.js';
import { media, mediana } from './util.js';

// Ordem do jogo: traseira esquerda, traseira direita, dianteira esquerda, dianteira direita.
export const RODAS = ['traseiro esquerdo', 'traseiro direito', 'dianteiro esquerdo', 'dianteiro direito'];
export const COLUNAS_GASTO = ['gasto0', 'gasto1', 'gasto2', 'gasto3'];
const MIN_VOLTAS = 3;
const OUTRO_LADO = 0.35; // a roda de dentro da curva trabalha bem menos (estimativa)
const pct = (x) => x.toFixed(1).replace('.', ',');

const gastos = (v) => v.desgasteFim.map((x, i) => x - v.desgasteIni[i]);

/** Quanto um eixo escorrega de lado em um trecho, vezes a carga na curva: é o que mais explica o gasto medido nas voltas reais. */
function arrasto(g, ini, fim, frente) {
  const esc = frente ? g.escF : g.escT;
  let soma = 0;
  for (let i = ini; i < Math.min(fim, g.n - 1); i++) soma += Math.abs(esc[i] * g.gLat[i]) * (g.v[i] / 3.6) * ((g.t[i + 1] - g.t[i]) / 1000);
  return soma;
}

function correlacao(a, b) {
  const ma = media(a), mb = media(b);
  let s = 0, u = 0, w = 0;
  a.forEach((x, i) => { s += (x - ma) * (b[i] - mb); u += (x - ma) ** 2; w += (b[i] - mb) ** 2; });
  return u && w ? s / Math.sqrt(u * w) : 0;
}

function conselho(frente, medidas) {
  const vezes = (f) => medidas.filter(f).length / medidas.length, eq = mediana(medidas.map((x) => x.equilibrio ?? 0));
  if (frente) {
    if (vezes((x) => x.trava > LIMITE_TRAVA) >= 0.4) return { codigo: 'trava', causa: 'A roda da frente trava na freada.', faca: 'Pise um pouco menos no freio e vá soltando enquanto vira' };
    if (eq > SAI_DE_FRENTE) return { codigo: 'arrasta-frente', causa: 'A frente escorrega: o volante vira mais do que o pneu aguenta.', faca: 'Entre um pouco mais devagar e vire menos o volante' };
    return { codigo: 'carga-frente', causa: 'É uma curva que pesa muito na roda da frente.', faca: 'Vire o volante com suavidade, de uma vez só, sem corrigir' };
  }
  if (vezes((x) => x.patina > LIMITE_PATINA) >= 0.4) return { codigo: 'patina', causa: 'As rodas de trás patinam na saída.', faca: 'Acelere mais devagar na saída, com o volante já quase reto' };
  if (eq < SAI_DE_TRASEIRA) return { codigo: 'arrasta-tras', causa: 'A traseira escorrega de lado.', faca: 'Solte o freio aos poucos e acelere só com o carro apontado para a saída' };
  return { codigo: 'carga-tras', causa: 'É uma curva que pesa muito nas rodas de trás.', faca: 'Aperte o acelerador aos poucos na saída' };
}

/** Desgaste por volta dos adversários com o mesmo pneu; no online só existe para quem deixou a telemetria pública. */
function gastoDosRivais(rivais, composto) {
  const taxas = Object.values(rivais ?? {}).map(({ voltas }) => {
    const l = voltas.flatMap((v, i) => {
      const a = voltas[i - 1];
      return a && v.desgaste && a.desgaste != null && v.composto === composto && a.composto === composto && !v.box && !a.box && !v.sc && v.desgaste > a.desgaste ? [v.desgaste - a.desgaste] : [];
    });
    return l.length >= 2 ? mediana(l) : null;
  }).filter((x) => x !== null);
  return taxas.length >= 3 ? { taxa: Number(mediana(taxas).toFixed(2)), carros: taxas.length } : null;
}

/**
 * @param voltas da sessão, só as normais (sem box, largada nem safety car) e com o mesmo pneu
 * @param grades uma por volta, na mesma ordem
 * @returns null com poucas voltas
 */
export function analisarDesgaste({ voltas, grades, mapa, rivais }) {
  const pares = voltas.map((v, i) => ({ v, g: grades[i] })).filter(({ v, g }) => g?.escF && g.gLat && v.desgasteIni && v.desgasteFim && Math.max(...gastos(v)) > 0.2);
  if (pares.length < MIN_VOLTAS || !mapa) return null;
  const porRoda = RODAS.map((_, i) => mediana(pares.map(({ v }) => gastos(v)[i])));
  const pior = porRoda.indexOf(Math.max(...porRoda)), taxa = porRoda[pior], frente = pior >= 2, esquerda = pior % 2 === 0;
  const gasto = pares.map(({ v }) => gastos(v)[pior]);
  // Gravações novas têm o desgaste ao longo da volta; nas antigas, vale o quanto o eixo escorregou.
  const medido = pares.every(({ g }) => g[COLUNAS_GASTO[pior]]?.at(-1) - g[COLUNAS_GASTO[pior]]?.[0] > 0.2);
  const trabalho = (g, c) => {
    const fim = Math.min(c.segFim, g.n - 1);
    if (medido) return Math.max(0, g[COLUNAS_GASTO[pior]][fim] - g[COLUNAS_GASTO[pior]][c.segIni]);
    return arrasto(g, c.segIni, fim, frente) * ((c.lado === 'direita') === esquerda ? 1 : OUTRO_LADO);
  };
  const porVolta = pares.map(({ g }) => mapa.curvas.map((c) => trabalho(g, c))), totais = porVolta.map((l) => l.reduce((a, b) => a + b, 0));
  const total = medido ? taxa : mediana(totais);
  const curvas = mapa.curvas.map((c, k) => {
    const l = porVolta.map((x) => x[k]), passagens = pares.map(({ g }, i) => ({ peso: l[i], ritmo: (g.t[Math.min(c.segFim, g.n - 1)] - g.t[c.segIni]) / g.t[g.n - 1] }));
    // Metade das passagens que mais gastaram contra a outra metade: gastar mais deu tempo?
    let economia = 0;
    if (passagens.length >= 6) {
      passagens.sort((a, b) => a.peso - b.peso);
      const meio = passagens.length >> 1, leves = passagens.slice(0, meio), fortes = passagens.slice(-meio);
      const ganhou = (mediana(leves.map((p) => p.ritmo)) - mediana(fortes.map((p) => p.ritmo))) * mediana(pares.map(({ v }) => v.tempo));
      if (ganhou < 20) economia = Math.max(0, mediana(fortes.map((p) => p.peso)) - mediana(leves.map((p) => p.peso))) / total;
    }
    return { n: c.n, nome: c.nome, lado: c.lado, parte: Math.round((mediana(l) / total) * 100), economia: Math.round(economia * 100), ...conselho(frente, pares.map(({ g }) => medirCurva(g, c))) };
  }).sort((a, b) => b.parte - a.parte).slice(0, 3);
  const r = pares.length >= 6 && !medido ? correlacao(totais, gasto) : null, normal = mediana(gasto), p = daCorrelacao(r, pares.length);
  return {
    composto: pares[0].v.composto, nomePneu: nomeComposto(pares[0].v.composto), voltas: pares.length, taxa: Number(taxa.toFixed(2)), pior, roda: RODAS[pior], frente, medido, curvas,
    rodas: porRoda.map((x) => Number(x.toFixed(1))), rivais: gastoDosRivais(rivais, pares[0].v.composto),
    // Uma volta que gastou bem mais que as outras: só conta quando passa de 10%.
    exageros: pares.map(({ v }, i) => ({ volta: v.numero, gasto: Number(gasto[i].toFixed(1)), pct: Math.round((gasto[i] / normal - 1) * 100) })).filter((x) => x.pct >= 10),
    // Medido pelo jogo curva a curva não precisa de teste; estimado pelo escorregamento, só vale se andar junto com o desgaste.
    p, confianca: medido ? (pares.length >= 5 ? 'alta' : 'media') : confiancaDoP(p),
  };
}

/**
 * Dica falada durante a corrida, só quando poupar muda alguma coisa.
 * @param e { numVolta, atual (% da roda mais gasta), ate (última volta com este pneu), dita: { volta, taxa } | null, recentes: gasto das últimas voltas }
 */
export function dicaDePneu(a, { numVolta, atual, ate, dita, recentes }) {
  const faltam = ate - numVolta;
  if (!a || faltam < 2) return null;
  if (dita && numVolta - dita.volta < 3) return null;
  if (dita && !dita.fechada && recentes.length >= 3) {
    const agora = mediana(recentes.slice(-3));
    if (agora <= dita.taxa * 0.94) return { tipo: 'melhorou', texto: `Boa: o desgaste caiu de ${pct(dita.taxa)} para ${pct(agora)}% por volta. Continue assim.` };
  }
  if (dita && numVolta - dita.volta < 5) return null;
  const fim = Math.min(100, Math.round(atual + a.taxa * faltam)), acimaDosOutros = a.rivais && a.taxa > a.rivais.taxa * 1.12;
  if (fim < 62 && !acimaDosOutros) return null;
  const motivo = fim >= 62 ? `Nesse ritmo termina com ${fim}%.` : `Os outros gastam ${pct(a.rivais.taxa)}%.`, c = a.curvas[0];
  return { tipo: 'poupar', texto: `Pneu ${a.roda} gastando ${pct(a.taxa)}% por volta. ${motivo}${a.confianca === 'baixa' || !c ? ` Poupe: ${a.frente ? 'vire o volante com mais suavidade' : 'acelere mais devagar nas saídas'}.` : ` Onde mais gasta: ${c.nome}, à ${c.lado}. ${c.faca}.`}` };
}
