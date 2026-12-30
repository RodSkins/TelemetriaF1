// Estratégia de paradas: escolhe pneus e voltas de parada que minimizam o tempo total restante.
import { danoQuePesa } from './danos.js';
import { CLIMAS, ehCorrida, ehPneuDeChuva, nomeComposto, nomePiloto } from '../constantes.js';
import { limitar, media, mediana } from './util.js';

export const PERDA_BOX_PADRAO = 22000; // ms, usada só enquanto não há paradas medidas na sessão
const MS_POR_KG = 30; // efeito do peso do combustível por volta
// ms por volta em relação ao médio novo. Macio conferido com os adversários de uma corrida real (−0,7 s); o duro ficou entre 0 e 0,5 s.
export const RITMO_PADRAO = { 16: -600, 17: 0, 18: 350, 7: 0, 8: 0 };
// % de desgaste por volta da roda mais gasta, numa corrida de 25%. Médio e macio medidos em corridas reais (5,1 e 7,3); os outros, na mesma proporção.
const DESGASTE_PADRAO = { 16: 7.3, 17: 5.1, 18: 3.8, 7: 3.8, 8: 3.3 };
const VOLTAS_25 = 15;
export const MS_POR_DESGASTE = 30; // ms por volta para cada 1% de desgaste, enquanto o piloto não tem o seu número medido
const LIMITE_DESGASTE = 60; // %: daqui em diante o ritmo cai cada vez mais rápido
export const DESGASTE_CRITICO = 75; // %: risco de furo
const MS_POR_ASA = 20; // perda por volta para cada 1% de dano na asa dianteira (estimativa)
const MS_POR_VOLTA_ADIANTADA = 150; // entre voltas quase iguais, espera: sobra chance de safety car e o último pneu termina mais inteiro
const REPARO_ASA = 5000; // ms a mais na parada que troca a asa (estimativa)

/** Quanto cada parada custou de verdade: excesso da volta de entrada + volta de saída sobre o ritmo do carro. */
export function medirPerdaBox(sessao) {
  const perdas = [];
  const carros = [
    ...Object.values(sessao.rivais ?? {}).map((r) => r.voltas),
    sessao.voltas.map((v) => ({ n: v.numero, tempo: v.tempo, box: v.box, sc: v.sc })),
  ];
  for (const voltas of carros) {
    const limpas = voltas.filter((v) => v.n > 1 && !v.box && !v.sc).map((v) => v.tempo);
    if (limpas.length < 3) continue;
    const ritmo = mediana(limpas);
    for (let i = 0; i < voltas.length; i++) {
      const v = voltas[i];
      if (!v.box || v.sc || voltas[i - 1]?.box) continue;
      const seguinte = voltas[i + 1];
      if (!seguinte || seguinte.sc || seguinte.n !== v.n + 1) continue;
      const perda = v.tempo + seguinte.tempo - 2 * ritmo;
      if (perda > 8000 && perda < 60000) perdas.push(perda);
    }
  }
  return perdas.length ? { ms: Math.round(mediana(perdas)), medida: true, amostras: perdas.length } : { ms: PERDA_BOX_PADRAO, medida: false, amostras: 0 };
}

/** Perda de ritmo por volta de uso (ms), por composto, descontando o carro que fica mais leve. */
export function medirDegradacao(voltas) {
  const stints = [];
  for (const v of voltas) {
    if (v.box || v.sc || v.largada || v.garagem || !v.completa || danoQuePesa(v.danos)) continue;
    const ult = stints.at(-1);
    if (ult && ult.composto === v.composto && v.idadePneu > ult.voltas.at(-1).idadePneu) ult.voltas.push(v);
    else stints.push({ composto: v.composto, voltas: [v] });
  }
  const saida = {};
  for (const s of stints) {
    const med = mediana(s.voltas.map((v) => v.tempo));
    const boas = s.voltas.filter((v) => Math.abs(v.tempo - med) < 1500);
    if (boas.length < 4) continue;
    const mx = media(boas.map((v) => v.idadePneu)), my = media(boas.map((v) => v.tempo));
    const den = boas.reduce((a, v) => a + (v.idadePneu - mx) ** 2, 0);
    const inclinacao = boas.reduce((a, v) => a + (v.idadePneu - mx) * (v.tempo - my), 0) / (den || 1);
    const kgPorVolta = media(boas.map((v) => Math.max(0, (v.combIni ?? 0) - (v.combFim ?? 0))));
    const desgaste = mediana(boas.filter((v) => v.desgasteFim && v.desgasteIni).map((v) => Math.max(...v.desgasteFim.map((x, i) => x - v.desgasteIni[i]))).filter((x) => x > 0));
    const taxa = limitar(inclinacao + kgPorVolta * MS_POR_KG, 5, 600);
    if (!saida[s.composto] || boas.length > saida[s.composto].amostras) {
      saida[s.composto] = { taxa: Math.round(taxa), amostras: boas.length, desgastePorVolta: desgaste ? Number(desgaste.toFixed(2)) : null };
    }
  }
  return saida;
}

/** Quanto cada composto gasta por volta (% da roda mais gasta), só com voltas em que o pneu não foi trocado. */
export function medirDesgaste(voltas, ultimas = Infinity) {
  const taxas = {};
  for (const v of voltas) {
    if (!v.completa || v.box || v.sc || v.garagem || !v.desgasteIni || !v.desgasteFim) continue;
    const t = Math.max(...v.desgasteFim.map((x, i) => x - v.desgasteIni[i]));
    if (t > 0.2) (taxas[v.composto] ??= []).push(t);
  }
  return Object.fromEntries(Object.entries(taxas).map(([c, l]) => [c, Number(mediana(l.slice(-Math.min(ultimas, l.length))).toFixed(2))]));
}

/**
 * Desgaste por volta de um composto: o medido hoje; senão, o de outro composto de hoje na proporção normal entre eles;
 * senão, o de corridas anteriores do mesmo tamanho; senão, a tabela.
 */
export function desgastePorVolta(composto, medido = {}, anterior = {}, distancia = VOLTAS_25) {
  if (medido[composto]) return medido[composto];
  for (const base of [medido, anterior]) {
    if (base[composto]) return base[composto];
    const outro = Object.keys(base).find((c) => ehPneuDeChuva(Number(c)) === ehPneuDeChuva(composto));
    if (outro) return base[outro] * (DESGASTE_PADRAO[composto] / DESGASTE_PADRAO[outro]);
  }
  // Corrida mais longa gasta menos por volta: o jogo ajusta o desgaste à distância.
  return (DESGASTE_PADRAO[composto] ?? 5) * Math.sqrt(VOLTAS_25 / Math.max(VOLTAS_25, distancia));
}

/** Tempo perdido em uma volta que termina com `d`% de desgaste (ms). */
export function perdaPorDesgaste(d, gasto = 0, msPor = MS_POR_DESGASTE) {
  return msPor * (d - gasto / 2) + 10 * Math.max(0, d - LIMITE_DESGASTE) ** 2 + 500 * Math.max(0, d - DESGASTE_CRITICO);
}

/** Jogos de pneus que podem ser usados, do melhor para o pior dentro de cada composto. */
function pneusDisponiveis({ jogosPneus, molhado, taxaDe, ritmoPneu }) {
  const porComposto = {};
  const serve = (c) => ehPneuDeChuva(c) === molhado;
  const reais = (jogosPneus ?? []).filter((j) => j.disponivel && !j.montado && j.compostoVisual && serve(j.compostoVisual));
  // A vida útil e o ganho por volta que o jogo informa são otimistas demais: valem o desgaste medido e a tabela de ritmo.
  if (reais.length) for (const j of reais) (porComposto[j.compostoVisual] ??= []).push({ composto: j.compostoVisual, desgaste: j.desgaste ?? 0 });
  else for (const c of molhado ? [7, 8] : [16, 17, 18]) porComposto[c] = [0, 1].map(() => ({ composto: c, desgaste: 0 }));
  for (const lista of Object.values(porComposto)) {
    lista.sort((a, b) => a.desgaste - b.desgaste);
    for (const j of lista) Object.assign(j, { ritmo: ritmoPneu[j.composto] ?? 0, taxa: taxaDe(j.composto) });
  }
  return porComposto;
}

/** custo[n] = tempo perdido em um stint de n voltas em relação ao médio novo e sem desgaste. */
function custoStint({ ritmo, taxa, desgaste }, max, msPor) {
  const custo = [0];
  for (let i = 1; i <= max; i++) custo.push(custo[i - 1] + ritmo + perdaPorDesgaste(desgaste + taxa * i, taxa, msPor));
  return custo;
}

/**
 * @param perdaPrimeira custo da parada feita já nesta volta, quando é diferente do normal (safety car)
 * @param danoAsa % de dano na asa dianteira: atrasa o carro até a primeira parada, que troca a peça
 * @param distancia voltas da corrida inteira, quando `totalVoltas` é só um trecho dela
 * @param atual { composto, idade, desgaste } pneu montado; sem o desgaste, vale a idade
 * @param desgaste, desgasteAnterior % por volta de cada composto, medidos hoje e em corridas do mesmo tamanho
 * @param ritmoPneu ms por volta de cada composto contra o médio, aprendido nas corridas guardadas
 * @param trafego função volta -> ms perdidos atrás de outros carros se a primeira parada for nela
 * @returns planos ordenados do mais rápido para o mais lento, cada um com as paradas (volta em que entra no box)
 */
export function planejar({ totalVoltas, voltasFeitas, atual, jogosPneus, desgaste = {}, desgasteAnterior = {}, msPorDesgaste = MS_POR_DESGASTE, ritmoPneu = RITMO_PADRAO, perdaBox, exigeDois, usados = [], molhado = false, maxParadas = 3, sequencia = null, primeiraParada = null, perdaPrimeira = null, danoAsa = 0, trafego = null, distancia = totalVoltas }) {
  const restam = totalVoltas - voltasFeitas;
  if (restam < 1) return [];
  const taxaDe = (c) => desgastePorVolta(c, desgaste, desgasteAnterior, distancia);
  const disponiveis = pneusDisponiveis({ jogosPneus, molhado, taxaDe, ritmoPneu });
  const compostos = Object.keys(disponiveis).map(Number);
  const pneuAtual = { taxa: taxaDe(atual.composto), desgaste: atual.desgaste ?? atual.idade * taxaDe(atual.composto) };
  const custoAtual = custoStint({ ...pneuAtual, ritmo: (ritmoPneu[atual.composto] ?? 0) + danoAsa * MS_POR_ASA }, restam, msPorDesgaste);
  const custos = new Map();
  const custoDe = (jogo) => {
    if (!custos.has(jogo)) custos.set(jogo, custoStint(jogo, restam, msPorDesgaste));
    return custos.get(jogo);
  };
  // Com pneu errado para o clima, ficar na pista não é opção: força a parada já.
  const pneuErrado = ehPneuDeChuva(atual.composto) !== molhado;

  const planos = [];
  const avaliar = (seq) => {
    const jogos = [];
    const uso = {};
    for (const c of seq) {
      const jogo = disponiveis[c][uso[c] ?? 0];
      if (!jogo) return;
      uso[c] = (uso[c] ?? 0) + 1;
      jogos.push(jogo);
    }
    if (exigeDois && !molhado && new Set([...usados, atual.composto, ...seq].filter((c) => !ehPneuDeChuva(c))).size < 2) return;
    if (seq.length >= restam) return;
    // Programação dinâmica: melhor[l] = menor custo para completar l voltas com os stints vistos até aqui.
    let melhor = custoAtual.map((c, l) => (l >= 1 && (!pneuErrado || l === 1) && (primeiraParada === null || l === primeiraParada) ? { custo: c, cortes: [] } : null));
    for (const [i, jogo] of jogos.entries()) {
      const c = custoDe(jogo);
      const prox = new Array(restam + 1).fill(null);
      for (let l = 2; l <= restam; l++) {
        for (let n = 1; n < l; n++) {
          const ant = melhor[l - n];
          if (!ant) continue;
          const box = (i === 0 && l - n === 1 && perdaPrimeira !== null ? perdaPrimeira : perdaBox) + (i === 0 && danoAsa ? REPARO_ASA : 0) + (i === 0 ? (trafego?.(voltasFeitas + l - n) ?? 0) + MS_POR_VOLTA_ADIANTADA * (restam - (l - n)) : 0);
          const total = ant.custo + box + c[n];
          if (!prox[l] || total < prox[l].custo) prox[l] = { custo: total, cortes: [...ant.cortes, l - n] };
        }
      }
      melhor = prox;
    }
    const fim = melhor[restam];
    if (!fim || (pneuErrado && !seq.length)) return;
    planos.push({
      custo: Math.round(fim.custo),
      paradas: fim.cortes.map((l, i) => ({ volta: voltasFeitas + l, composto: seq[i], nome: nomeComposto(seq[i]), usado: jogos[i].desgaste > 3 })),
      pneus: [pneuAtual, ...jogos],
    });
  };
  const gerar = (seq) => {
    avaliar(seq);
    if (seq.length < maxParadas) for (const c of compostos) gerar([...seq, c]);
  };
  if (sequencia) avaliar(sequencia); else gerar([]);

  planos.sort((a, b) => a.custo - b.custo);
  const vistos = new Set();
  const unicos = planos.filter((p) => {
    // Guarda só o melhor plano para cada combinação de pneus, em qualquer ordem.
    const chave = p.paradas.map((x) => x.composto).sort().join();
    return !vistos.has(chave) && vistos.add(chave);
  }).slice(0, 4);
  return unicos.map(({ pneus, ...p }) => ({
    ...p, diferenca: p.custo - unicos[0].custo,
    stints: montarStints(p.paradas, atual.composto, voltasFeitas, totalVoltas).map((x, i) => ({ ...x, desgaste: Math.min(100, Math.round(pneus[i].desgaste + pneus[i].taxa * (x.ate - x.de + 1))) })),
  }));
}

/** Só o tempo que o desgaste custa numa volta (ms), sem a multa de risco que `perdaPorDesgaste` soma para o plano evitar pneu no fim. */
export const tempoDoDesgaste = (d) => MS_POR_DESGASTE * d;

/** Tempo de pneu e box de uma estratégia qualquer desde a largada (ms), sem trânsito nem risco. Serve para comparar a que foi feita com a ideal. */
export function custoDoPlano({ totalVoltas, composto, paradas, desgaste = {}, desgasteAnterior = {}, ritmoPneu = RITMO_PADRAO, perdaBox }) {
  const limites = [0, ...paradas.map((p) => p.volta), totalVoltas], usados = [composto, ...paradas.map((p) => p.composto)];
  return usados.reduce((soma, c, i) => {
    const n = limites[i + 1] - limites[i], taxa = desgastePorVolta(c, desgaste, desgasteAnterior, totalVoltas);
    return soma + n * (ritmoPneu[c] ?? 0) + tempoDoDesgaste((taxa * n * n) / 2);
  }, paradas.length * perdaBox);
}

/**
 * Plano com uma troca de clima no meio: o melhor até a volta da mudança e o melhor dali em diante.
 * @param args os mesmos de `planejar`
 * @param mudanca { volta, clima }
 */
export function planejarComMudanca(args, { volta, clima }) {
  const { totalVoltas, voltasFeitas, atual, jogosPneus } = args;
  const molhado = clima >= 3;
  if (volta <= voltasFeitas || volta >= totalVoltas || ehPneuDeChuva(atual.composto) === molhado) return null;
  const [antes] = planejar({ ...args, totalVoltas: volta, exigeDois: false, distancia: totalVoltas });
  const depois = (molhado ? [clima >= 4 ? 8 : 7] : [16, 17, 18]).map((composto) => {
    const jogo = jogosPneus?.filter((j) => j.disponivel && !j.montado && j.compostoVisual === composto).sort((a, b) => a.desgaste - b.desgaste)[0];
    // Lista sem nenhum pneu desse tipo é lista incompleta, não falta de pneu (mesma regra de pneusDisponiveis).
    if (!jogo && jogosPneus?.some((j) => ehPneuDeChuva(j.compostoVisual) === molhado)) return null;
    const [p] = planejar({ ...args, voltasFeitas: volta, molhado, exigeDois: false, perdaPrimeira: null, danoAsa: 0, distancia: totalVoltas, trafego: null, jogosPneus: jogosPneus?.filter((j) => j !== jogo), atual: { composto, idade: 0, desgaste: jogo?.desgaste ?? 0 } });
    return p && { composto, custo: p.custo, paradas: p.paradas, usado: (jogo?.desgaste ?? 0) > 3 };
  }).filter(Boolean).sort((a, b) => a.custo - b.custo)[0];
  if (!antes || !depois) return null;
  const paradas = [...antes.paradas, { volta, composto: depois.composto, nome: nomeComposto(depois.composto), usado: depois.usado, clima: true }, ...depois.paradas];
  return { custo: antes.custo + args.perdaBox + depois.custo, diferenca: 0, paradas, stints: montarStints(paradas, atual.composto, voltasFeitas, totalVoltas) };
}

function montarStints(paradas, compostoAtual, feitas, total) {
  const limites = [feitas, ...paradas.map((p) => p.volta), total];
  return limites.slice(0, -1).map((de, i) => {
    const composto = i ? paradas[i - 1].composto : compostoAtual;
    return { de: de + 1, ate: limites[i + 1], composto, nome: nomeComposto(composto) };
  });
}

/** Entre quem o carro cai. `gap` em ms: positivo = está à sua frente. */
function vizinhosNaVolta(lista) {
  const frente = lista.filter((c) => c.gap > 0).sort((a, b) => a.gap - b.gap), tras = lista.filter((c) => c.gap <= 0).sort((a, b) => b.gap - a.gap);
  return {
    posicao: frente.length + 1, trafego: frente.length > 0 && frente[0].gap < 2000,
    atras: frente[0]?.nome ?? null, folga: frente[0] ? Math.round(frente[0].gap) : null, seguido: tras[0]?.nome ?? null, folgaTras: tras[0] ? Math.round(-tras[0].gap) : null,
  };
}

/** Onde o carro voltaria se parasse agora. */
export function posicaoAposParada(carros, eu, perdaBox) {
  const meu = carros[eu];
  if (!meu?.volta) return null;
  const gap = (v) => v.liderMin * 60000 + v.liderMs;
  const alvo = gap(meu.volta) + perdaBox;
  const ativos = carros.filter((c, i) => i !== eu && c?.volta?.resultado === 2);
  return vizinhosNaVolta(ativos.map((c) => ({ nome: nomePiloto(c.part, carros.indexOf(c)), gap: alvo - gap(c.volta) })));
}

/** Regra dos dois compostos: vale em corrida com 25% ou mais da distância. */
export const regraDoisCompostos = (sessao) => ehCorrida(sessao.tipo) && (sessao.duracaoTipo ?? 0) >= 4;

export function alertasClima(sessao, voltaMs, voltaAtual, compostoAtual) {
  const avisos = [];
  const chovendo = sessao.clima >= 3;
  if (chovendo && !ehPneuDeChuva(compostoAtual)) {
    avisos.push({ nivel: 'alto', tema: 'clima', texto: `${CLIMAS[sessao.clima]}: pare para colocar ${sessao.clima >= 4 ? 'pneu de chuva' : 'intermediário'}.` });
  } else if (!chovendo && ehPneuDeChuva(compostoAtual)) {
    avisos.push({ nivel: 'medio', tema: 'clima', texto: 'Parou de chover: fique de olho na pista secando para voltar ao slick.' });
  }
  const mudanca = (sessao.previsoes ?? []).find((p) => p.minutos > 0 && (p.clima >= 3) !== chovendo);
  if (mudanca && voltaMs) {
    const volta = voltaAtual + Math.round((mudanca.minutos * 60000) / voltaMs);
    if (!sessao.totalVoltas || volta <= sessao.totalVoltas) {
      avisos.push({
        nivel: 'medio', tema: 'clima',
        texto: chovendo ? `Previsão de pista secando por volta da volta ${volta}.`
          : `Previsão de ${CLIMAS[mudanca.clima].toLowerCase()} por volta da volta ${volta} (${mudanca.chuva}% de chance). Evite parar pouco antes disso.`,
      });
    }
  }
  return avisos;
}

/** Quanto combustível colocar, pelo consumo medido nas suas voltas (kg). */
export function calcularCombustivel(voltas, totalVoltas) {
  const gastos = voltas.filter((v) => v.completa && !v.box && !v.sc && !v.garagem && v.combIni > 0 && v.combFim > 0 && v.combIni - v.combFim > 0.2).map((v) => v.combIni - v.combFim);
  if (gastos.length < 2 || !totalVoltas) return null;
  const porVolta = mediana(gastos);
  const margem = 0.3; // voltas: cobre a volta de apresentação curta e variações de ritmo
  return {
    porVolta: Number(porVolta.toFixed(2)), amostras: gastos.length, voltas: totalVoltas,
    exato: Number((porVolta * totalVoltas).toFixed(1)), recomendado: Number((porVolta * (totalVoltas + margem)).toFixed(1)), margem,
  };
}

/** Previsão do tempo em voltas, e o que fazer em cada cenário. */
export function planoClima(sessao, { voltaMs, voltaAtual = 1, vidaRestante = null, perdaBox = PERDA_BOX_PADRAO } = {}) {
  const chovendo = sessao.clima >= 3;
  const linha = (sessao.previsoes ?? []).map((p) => ({
    minutos: p.minutos, volta: voltaMs ? voltaAtual + Math.round((p.minutos * 60000) / voltaMs) : null, clima: p.clima, nome: CLIMAS[p.clima] ?? '–', chuva: p.chuva, tempPista: p.tempPista,
  })).filter((p) => !sessao.totalVoltas || !ehCorrida(sessao.tipo) || p.volta === null || p.volta <= sessao.totalVoltas);
  const cenarios = [];
  const seg = Math.round(perdaBox / 1000);
  const muda = linha.find((p) => p.minutos > 0 && (p.clima >= 3) !== chovendo);
  const risco = linha.filter((p) => p.minutos > 0).reduce((a, p) => (p.chuva > (a?.chuva ?? 0) ? p : a), null);
  const quando = (p) => (p.volta ? `por volta da volta ${p.volta}` : `em ${p.minutos} minutos`);
  if (!chovendo && (muda || risco?.chuva >= 30)) {
    const p = muda ?? risco;
    const pneu = p.clima >= 4 ? 'pneu de chuva' : 'intermediário';
    const faltam = p.volta ? p.volta - voltaAtual : null;
    const aguenta = faltam !== null && vidaRestante !== null && vidaRestante >= faltam;
    cenarios.push({
      titulo: `Se chover ${quando(p)} (${p.chuva}% de chance)`,
      texto: faltam !== null && faltam <= 1 ? `Falta pouco: espere a pista molhar e pare direto para ${pneu}.`
        : aguenta ? `Seu pneu aguenta até lá. Estique e troque direto para ${pneu}: parar antes custaria uma parada a mais, cerca de ${seg} s.`
          : `Seu pneu não deve aguentar até lá. Pare no momento normal com o composto mais macio que chegue à chuva, e depois ${pneu}.`,
    });
    cenarios.push({ titulo: 'Se a chuva não vier', texto: p.chuva >= 50 ? 'É menos provável. Só siga o plano seco se o pneu acabar antes da chuva.' : 'É o mais provável. Siga o plano seco, mas evite parar nas duas voltas antes do horário previsto.' });
    cenarios.push({ titulo: 'Quando a chuva começar', texto: 'Troque quando o carro começar a escorregar em mais de um setor. Quem para uma volta antes da hora perde pouco; quem para uma volta depois perde muito.' });
  } else if (chovendo) {
    cenarios.push(muda ? { titulo: `Pista secando ${quando(muda)}`, texto: 'Procure as poças para esfriar o intermediário nas retas e volte ao pneu seco assim que houver um trilho seco nas curvas.' }
      : { titulo: 'Chuva sem previsão de parar', texto: sessao.clima >= 4 ? 'Pneu de chuva até o fim, ou intermediário se a pista melhorar.' : 'Intermediário até o fim. Só troque se a chuva apertar.' });
  }
  return { agora: CLIMAS[sessao.clima] ?? '–', clima: sessao.clima, tempPista: sessao.tempPista, tempAr: sessao.tempAr, aproximada: Boolean(sessao.previsaoAproximada), linha, cenarios,
    motivoVazio: linha.length ? null : sessao.previsoes?.length ? 'A previsão do jogo só cobre horários depois do fim da corrida.' : 'O jogo não enviou previsão.' };
}

/**
 * Custo de fazer a primeira parada do plano em cada volta possível: mostra a janela e as opções cedo e tarde.
 * @param args os mesmos de `planejar`
 */
export function janelaDeParada(args, plano) {
  if (!plano?.paradas.length) return null;
  const seq = plano.paradas.map((p) => p.composto);
  const voltas = [];
  for (let v = args.voltasFeitas + 1; v < args.totalVoltas; v++) {
    const [p] = planejar({ ...args, sequencia: seq, primeiraParada: v - args.voltasFeitas });
    if (p) voltas.push({ volta: v, custo: p.custo });
  }
  if (!voltas.length) return null;
  const menor = Math.min(...voltas.map((v) => v.custo));
  const ideal = voltas.find((v) => v.custo === menor);
  const boas = voltas.filter((v) => v.custo - menor <= 1000);
  // Só o trecho contínuo em volta do ideal conta como janela.
  let de = ideal.volta, ate = ideal.volta;
  while (boas.some((v) => v.volta === de - 1)) de--;
  while (boas.some((v) => v.volta === ate + 1)) ate++;
  return { ideal: ideal.volta, de, ate, pneu: plano.paradas[0].nome, voltas: voltas.map((v) => ({ volta: v.volta, dif: v.custo - menor })) };
}

/** Diferença para um carro em uma volta futura: ritmo de cada um e a parada que ele ainda deve fazer. */
function gapFuturo(c, volta, { voltaAtual, perdaBox, ritmo }) {
  const n = Math.max(0, volta - voltaAtual);
  const porVolta = c.ritmo && ritmo ? limitar(ritmo - c.ritmo, -1500, 1500) : 0;
  const jaParou = !c.paradas && !c.noBox && c.paraAte && c.paraAte < volta;
  return c.gap + porVolta * n - (jaParou ? perdaBox : 0);
}

/** Onde você volta parando em uma volta futura: posição, quem fica logo à frente e quem fica logo atrás. */
export function preverRetorno(tabela, volta, ctx) {
  if (!tabela.some((c) => c.eu)) return null;
  return vizinhosNaVolta(tabela.filter((c) => !c.eu && !c.fora).map((c) => ({ nome: c.nome, gap: gapFuturo(c, volta, ctx) + ctx.perdaBox })));
}

const ALCANCE_TRAFEGO = 8000; // ms: quem está até aqui à frente você alcança com pneu novo
export const MS_POR_CARRO = 600; // tempo perdido para passar cada um (estimativa)

/** Tempo que o trânsito custa em cada volta possível de parada. */
export function custoTrafego(tabela, ctx) {
  if (!tabela.some((c) => c.eu)) return null;
  const outros = tabela.filter((c) => !c.eu && !c.fora);
  return (volta) => Math.min(6, outros.filter((c) => { const g = gapFuturo(c, volta, ctx) + ctx.perdaBox; return g > 0 && g < ALCANCE_TRAFEGO; }).length) * (ctx.msPorCarro ?? MS_POR_CARRO);
}

/** "Você volta em P9, 1,2 segundos atrás de SAINZ e à frente de ALBON." */
export function fraseRetorno(r) {
  if (!r) return null;
  const s = (ms) => (ms / 1000).toFixed(1).replace('.', ',');
  const partes = [r.atras && (r.folga < 10000 ? `${s(r.folga)} segundos atrás de ${r.atras}` : `longe de ${r.atras}, o carro da frente`), r.seguido && r.folgaTras < 10000 && `à frente de ${r.seguido}`].filter(Boolean);
  return `Você volta em P${r.posicao}${partes.length ? `, ${partes.join(' e ')}` : ', com pista livre'}.`;
}

/**
 * Muda a volta da parada por causa dos outros carros. Só mexe perto da hora: antes disso a previsão vale pouco.
 * @param ctx { voltaAtual, perdaBox, ritmo, undercut }
 * @returns { volta, tipo, motivo } ou null
 */
export function ajustarAosRivais(janela, tabela, ctx) {
  if (!janela) return null;
  const { voltaAtual, perdaBox } = ctx;
  const custo = (v) => janela.voltas.find((x) => x.volta === v)?.dif ?? Infinity;
  if (janela.ideal > voltaAtual) {
    // Estava logo atrás, já voltou do box: a distância agora é a de antes mais a parada.
    const ameaca = tabela.find((c) => !c.eu && !c.fora && !c.noBox && c.paradas && c.idade <= 1 && -c.gap - perdaBox >= 0 && -c.gap - perdaBox < 3000);
    if (ameaca && custo(voltaAtual) <= 1500) return { volta: voltaAtual, tipo: 'defesa', motivo: `${ameaca.nome} parou e está de pneu novo para tomar a sua posição` };
    const ataque = ctx.undercut.find((u) => u.lado === 'frente');
    if (ataque && janela.ideal - voltaAtual <= 3 && custo(voltaAtual) <= 1000) return { volta: voltaAtual, tipo: 'ataque', motivo: `dá para passar ${ataque.nome} parando antes` };
  }
  return null;
}

/**
 * Três momentos para a mesma parada, com a posição estimada na volta à pista.
 * @param tabela saída de tabelaRivais; `ritmo` seu ritmo recente (ms)
 */
export function opcoesDeParada(janela, tabela, { voltaAtual, perdaBox, ritmo }) {
  if (!janela) return [];
  const custo = (v) => janela.voltas.find((x) => x.volta === v)?.dif ?? 0;
  const nomes = [['cedo', 'Parar cedo (undercut)', Math.max(voltaAtual, janela.de), 'Pneu novo antes dos outros: ganha de quem está logo à frente se ele demorar a parar.'],
    ['ideal', 'Parar no ideal', janela.ideal, 'O menor tempo total de corrida, sem contar o trânsito.'],
    ['tarde', 'Parar tarde (overcut)', janela.ate, 'Pista livre enquanto os outros param, e pneu mais novo no fim. Também cobre um safety car ou chuva no meio do caminho.']];
  const vistos = new Set();
  return nomes.filter(([, , v]) => v >= voltaAtual && !vistos.has(v) && vistos.add(v)).map(([tipo, titulo, volta, motivo]) => ({ tipo, titulo, volta, dif: custo(volta), motivo, ...preverRetorno(tabela, volta, { voltaAtual, perdaBox, ritmo }) }));
}

/** Dá para passar o carro da frente parando antes dele? E o de trás, dá para fazer isso com você? */
export function undercut(tabela, degradacao) {
  const i = tabela.findIndex((c) => c.eu);
  if (i < 0) return [];
  const ganho = (c) => Math.round((degradacao[c.composto]?.taxa ?? 80) * (c.idade ?? 0) + 300); // pneu novo contra o usado, por volta; 300 ms de pneu fresco
  const s = (ms) => (ms / 1000).toFixed(1).replace('.', ',');
  const saida = [];
  const frente = tabela[i - 1], tras = tabela[i + 1], eu = tabela[i];
  if (frente && !frente.fora && frente.gap > 0 && frente.gap < 5000 && frente.idade >= 4) {
    const g = ganho(frente), voltas = Math.ceil(frente.gap / g);
    if (voltas <= 3) saida.push({ lado: 'frente', nome: frente.nome, texto: `Undercut em ${frente.nome}: ele está a ${s(frente.gap)} s e o pneu novo rende cerca de ${s(g)} s por volta. Pare ${voltas} ${voltas === 1 ? 'volta' : 'voltas'} antes dele.` });
  }
  if (tras && !tras.fora && tras.gap < 0 && tras.gap > -3000 && eu.idade >= 4) {
    const g = ganho(eu);
    if (-tras.gap <= g * 2) saida.push({ lado: 'tras', nome: tras.nome, texto: `Cuidado com ${tras.nome}: a ${s(-tras.gap)} s de você, ele consegue o undercut. Se ele parar, pare na volta seguinte.` });
  }
  return saida;
}
