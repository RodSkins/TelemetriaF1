// Estratégia de paradas: escolhe pneus e voltas de parada que minimizam o tempo total restante.
import { CLIMAS, ehCorrida, ehPneuDeChuva, nomeComposto } from '../constantes.js';
import { limitar, media, mediana } from './util.js';

export const PERDA_BOX_PADRAO = 22000; // ms, usada só enquanto não há paradas medidas na sessão
const MS_POR_KG = 30; // efeito do peso do combustível por volta
const RITMO_PADRAO = { 16: -600, 17: 0, 18: 500, 7: 0, 8: 0 };
const VIDA_PADRAO = { 16: 0.32, 17: 0.45, 18: 0.6, 7: 0.6, 8: 0.7 }; // fração da corrida
const MS_POR_ASA = 15; // perda por volta para cada 1% de dano na asa dianteira (estimativa)
const REPARO_ASA = 5000; // ms a mais na parada que troca a asa (estimativa)
const PERDA_FIM_DE_VIDA = 1500; // ms/volta acumulados quando o pneu chega ao fim da vida útil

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
    if (v.box || v.sc || v.largada || v.garagem || !v.completa) continue;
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

/** Jogos de pneus que podem ser usados, do melhor para o pior dentro de cada composto. */
function pneusDisponiveis({ jogosPneus, distancia, degradacao, molhado }) {
  const porComposto = {};
  const serve = (c) => ehPneuDeChuva(c) === molhado;
  const reais = (jogosPneus ?? []).filter((j) => j.disponivel && !j.montado && j.compostoVisual && serve(j.compostoVisual));
  // deltaMs vem do jogo em relação ao pneu montado agora; se vier tudo igual, não foi preenchido.
  const relativo = new Set(reais.map((j) => j.deltaMs)).size > 1;
  if (reais.length) {
    for (const j of reais) {
      (porComposto[j.compostoVisual] ??= []).push({
        composto: j.compostoVisual, desgaste: j.desgaste, vida: Math.max(1, Math.min(j.vidaRestante || j.vidaUtil, j.vidaUtil || 99)),
        vidaUtil: j.vidaUtil || 1, ritmo: relativo ? j.deltaMs : RITMO_PADRAO[j.compostoVisual] ?? 0,
      });
    }
  } else {
    for (const c of molhado ? [7, 8] : [16, 17, 18]) {
      const vida = Math.max(2, Math.round(VIDA_PADRAO[c] * distancia));
      porComposto[c] = [0, 1].map(() => ({ composto: c, desgaste: 0, vida, vidaUtil: vida, ritmo: RITMO_PADRAO[c] }));
    }
  }
  for (const lista of Object.values(porComposto)) {
    lista.sort((a, b) => a.desgaste - b.desgaste || a.ritmo - b.ritmo);
    for (const j of lista) j.taxa = degradacao[j.composto]?.taxa ?? PERDA_FIM_DE_VIDA / j.vidaUtil;
  }
  return { disponiveis: porComposto, relativo };
}

/** custo[n] = tempo perdido em um stint de n voltas em relação ao pneu ideal sem desgaste. */
function custoStint({ ritmo, taxa, vida }, idadeInicial, max) {
  const custo = [0];
  for (let i = 1; i <= max; i++) {
    const alem = Math.max(0, i - vida);
    custo.push(custo[i - 1] + ritmo + taxa * (idadeInicial + i - 1) + 250 * alem * alem);
  }
  return custo;
}

/**
 * @param perdaPrimeira custo da parada feita já nesta volta, quando é diferente do normal (safety car)
 * @param danoAsa % de dano na asa dianteira: atrasa o carro até a primeira parada, que troca a peça
 * @param distancia voltas da corrida inteira, quando `totalVoltas` é só um trecho dela
 * @returns planos ordenados do mais rápido para o mais lento, cada um com as paradas (volta em que entra no box)
 */
export function planejar({ totalVoltas, voltasFeitas, atual, jogosPneus, degradacao = {}, perdaBox, exigeDois, usados = [], molhado = false, maxParadas = 3, sequencia = null, primeiraParada = null, perdaPrimeira = null, danoAsa = 0, distancia = totalVoltas }) {
  const restam = totalVoltas - voltasFeitas;
  if (restam < 1) return [];
  const { disponiveis, relativo } = pneusDisponiveis({ jogosPneus, distancia, degradacao, molhado });
  const compostos = Object.keys(disponiveis).map(Number);
  const vidaPadrao = Math.max(2, (VIDA_PADRAO[atual.composto] ?? 0.45) * distancia);
  const taxaAtual = degradacao[atual.composto]?.taxa ?? PERDA_FIM_DE_VIDA / (atual.vidaUtil || vidaPadrao);
  const custoAtual = custoStint({
    ritmo: (relativo ? 0 : RITMO_PADRAO[atual.composto] ?? 0) + danoAsa * MS_POR_ASA, taxa: taxaAtual, vida: atual.vida ?? Math.max(1, vidaPadrao - atual.idade),
  }, relativo ? 0 : atual.idade, restam);
  const custos = new Map();
  const custoDe = (jogo) => {
    if (!custos.has(jogo)) custos.set(jogo, custoStint(jogo, 0, restam));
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
          const box = (i === 0 && l - n === 1 && perdaPrimeira !== null ? perdaPrimeira : perdaBox) + (i === 0 && danoAsa ? REPARO_ASA : 0);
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
  return unicos.map((p) => ({
    ...p, diferenca: p.custo - unicos[0].custo,
    stints: montarStints(p.paradas, atual.composto, voltasFeitas, totalVoltas),
  }));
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
    const [p] = planejar({ ...args, voltasFeitas: volta, molhado, exigeDois: false, perdaPrimeira: null, danoAsa: 0, distancia: totalVoltas, jogosPneus: jogosPneus?.filter((j) => j !== jogo), atual: { composto, idade: 0, vidaUtil: jogo?.vidaUtil, vida: jogo?.vidaRestante || undefined } });
    // Sem o pneu atual como medida, o ritmo entre compostos vem da tabela padrão.
    return p && { composto, custo: p.custo + (jogosPneus?.length ? (RITMO_PADRAO[composto] ?? 0) * (totalVoltas - volta) : 0), paradas: p.paradas, usado: (jogo?.desgaste ?? 0) > 3 };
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

/** Onde o carro voltaria se parasse agora. */
export function posicaoAposParada(carros, eu, perdaBox) {
  const meu = carros[eu];
  if (!meu?.volta) return null;
  const gap = (v) => v.liderMin * 60000 + v.liderMs;
  const alvo = gap(meu.volta) + perdaBox;
  const ativos = carros.filter((c, i) => i !== eu && c?.volta?.resultado === 2);
  const aFrente = ativos.filter((c) => gap(c.volta) < alvo);
  const vizinho = aFrente.sort((a, b) => gap(b.volta) - gap(a.volta))[0];
  return { posicao: aFrente.length + 1, atras: vizinho?.part?.nome ?? null, folga: vizinho ? Math.round(alvo - gap(vizinho.volta)) : null };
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

/** Posição estimada na volta à pista, parando em uma volta futura. */
function preverRetorno(tabela, volta, { voltaAtual, perdaBox, ritmo }) {
  if (!tabela.some((c) => c.eu)) return null;
  const n = Math.max(0, volta - voltaAtual);
  // Quem é mais rápido ou mais lento que você segue mudando a diferença até lá.
  const gaps = tabela.filter((c) => !c.eu && !c.fora).map((c) => c.gap + (c.ritmo && ritmo ? (ritmo - c.ritmo) * n : 0) + perdaBox).filter((g) => g > 0);
  return { posicao: gaps.length + 1, trafego: gaps.length > 0 && Math.min(...gaps) < 2000 };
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
    if (ameaca && custo(voltaAtual) <= 2500) return { volta: voltaAtual, tipo: 'defesa', motivo: `${ameaca.nome} parou e está de pneu novo para tomar a sua posição` };
    const ataque = ctx.undercut.find((u) => u.lado === 'frente');
    if (ataque && janela.ideal - voltaAtual <= 3 && custo(voltaAtual) <= 1000) return { volta: voltaAtual, tipo: 'ataque', motivo: `dá para passar ${ataque.nome} parando antes` };
  }
  if (janela.ideal - voltaAtual <= 3 && preverRetorno(tabela, janela.ideal, ctx)?.trafego) {
    const livre = janela.voltas.filter((v) => v.volta >= voltaAtual && v.dif <= 1000 && !preverRetorno(tabela, v.volta, ctx).trafego)
      .sort((a, b) => Math.abs(a.volta - janela.ideal) - Math.abs(b.volta - janela.ideal))[0];
    if (livre) return { volta: livre.volta, tipo: 'transito', motivo: 'assim você volta com pista livre' };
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
