// Compara voltas trecho a trecho e explica, em português, onde e por que se perde tempo.
import { PASSO, descreverCurvas, saidasDePista } from './curvas.js';
import { perdaPorDesgaste, tempoDoDesgaste } from './estrategia.js';
import { explicar } from './leigo.js';
import { ruidoTipico } from './aprendizado.js';
import { desvio, mediana, seg } from './util.js';

const m = (indices) => Math.round(indices * PASSO);
const RELEVANTE = 30; // ms: abaixo disso é variação normal

// Limites de pneu travando/patinando (|slip ratio| do pacote MotionEx). Ponto de partida, a calibrar com uso real.
export const LIMITE_TRAVA = 0.18;
export const LIMITE_PATINA = 0.15;

const primeiro = (a, ini, fim, teste) => {
  for (let i = Math.max(0, ini); i <= Math.min(a.length - 1, fim); i++) if (teste(a[i])) return i;
  return null;
};

/** Tudo que descreve como o piloto fez uma curva. Índices da grade de 5 m. */
export function medirCurva(g, c, inicioBusca = c.segIni) {
  const { v, acel, freio } = g;
  let min = c.ini;
  for (let i = Math.max(0, c.ini - 6); i <= Math.min(g.n - 1, c.fim + 4); i++) if (v[i] < v[min]) min = i;
  const freada = primeiro(freio, inicioBusca, Math.max(min, c.apice), (x) => x > 0.1);
  let pressao = 0, soltou = null;
  if (freada !== null) {
    for (let i = freada; i <= Math.min(g.n - 1, c.fim); i++) {
      pressao = Math.max(pressao, freio[i]);
      if (freio[i] > 0.05) soltou = i;
    }
  }
  const pleno = primeiro(acel, min, c.segFim, (x) => x >= 0.95);
  let inercia = 0, acelMin = 1, fora = 0, trava = 0, patina = 0, equilibrio = null;
  for (let i = c.segIni; i <= (pleno ?? c.segFim); i++) if (acel[i] < 0.05 && freio[i] < 0.05) inercia++;
  for (let i = Math.max(0, c.ini - 6); i <= c.fim; i++) acelMin = Math.min(acelMin, acel[i]);
  if (g.fora) for (let i = c.segIni; i <= c.segFim; i++) fora = Math.max(fora, g.fora[i]);
  if (g.desF) {
    if (freada !== null) for (let i = freada; i <= (soltou ?? freada); i++) if (v[i] > 40) trava = Math.max(trava, g.desF[i]);
    for (let i = min; i <= Math.min(g.n - 1, c.fim + 12); i++) if (acel[i] > 0.3) patina = Math.max(patina, g.desT[i]);
    let soma = 0;
    for (let i = c.ini; i <= c.fim; i++) soma += g.escF[i] - g.escT[i];
    equilibrio = soma / (c.fim - c.ini + 1);
  }
  // Maior velocidade logo após a curva: se a próxima freada vier cedo, ela não contamina a medida.
  const saida = Math.min(g.n - 1, c.fim + 6, Math.max(c.fim, c.segFim));
  let vSaida = 0;
  for (let i = c.fim; i <= saida; i++) vSaida = Math.max(vSaida, v[i]);
  return {
    freada, pressao, soltou, min, vMin: v[min], marcha: g.marcha[min], pleno, inercia: m(inercia), acelMin,
    vSaida, fora, trava, patina, equilibrio, semPedais: g.semPedais === true, cambioAutomatico: g.cambioAutomatico === true,
  };
}

/** Lista de causas prováveis, da mais para a menos importante. `u` = piloto, `r` = referência. */
export function diagnosticar(u, r) {
  const causas = [];
  const add = (peso, codigo, titulo, detalhe, acao) => causas.push({ peso, codigo, titulo, detalhe, acao });
  const kmh = (x) => Math.round(Math.abs(x));
  const dMin = u.vMin - r.vMin;
  const dSaida = u.vSaida - r.vSaida;

  if (u.freada !== null && r.freada === null) {
    add(80, 'freio-desnecessario', 'Freou onde não precisa', `A referência passa sem usar o freio (mínima de ${kmh(r.vMin)} km/h).`,
      r.acelMin > 0.9 ? 'Tente de pé embaixo, uma volta de cada vez.' : 'Troque a freada por um alívio rápido do acelerador.');
  } else if (u.freada !== null && r.freada !== null) {
    const cedo = m(r.freada - u.freada);
    if (cedo >= 10) {
      add(50 + cedo, 'freou-cedo', `Freou ${cedo} m cedo demais`, `Você freia ${cedo} m antes do ponto da referência.`,
        `Atrase a freada em etapas: comece com ${Math.max(5, Math.round(cedo / 10) * 5)} m mais tarde e mantenha a mesma força no pedal.`);
    } else if (cedo <= -10 && (dMin < -3 || dSaida < -3 || u.fora >= 2)) {
      add(60 - cedo, 'freou-tarde', `Freou ${-cedo} m tarde demais`,
        'Ganhou na entrada, mas perdeu velocidade no meio ou na saída da curva.',
        `Freie uns ${Math.max(5, Math.round(-cedo / 10) * 5)} m antes e priorize sair acelerando.`);
    }
    if (u.pressao < r.pressao - 0.12) {
      add(35 + (r.pressao - u.pressao) * 60, 'freio-fraco', 'Freada fraca',
        `Pico de ${Math.round(u.pressao * 100)}% no pedal contra ${Math.round(r.pressao * 100)}% da referência.`,
        'Bata forte no freio logo no início e vá soltando conforme vira o volante.');
    }
  }
  if (r.freada === null && u.freada === null && r.acelMin > 0.9 && u.acelMin < 0.7) {
    add(65, 'aliviou', 'Tirou o pé sem precisar', `A referência faz esta curva de pé embaixo; você aliviou até ${Math.round(u.acelMin * 100)}%.`,
      'Confie na aderência: mantenha o acelerador cheio com uma linha mais aberta.');
  }
  if (dMin <= -4) {
    add(40 + kmh(dMin) * 2, 'lento-apice', `${kmh(dMin)} km/h mais lento no meio da curva`,
      `Mínima de ${kmh(u.vMin)} km/h contra ${kmh(r.vMin)} km/h.`, 'Solte o freio antes e leve mais velocidade até o ápice.');
  } else if (dMin >= 4 && dSaida <= -4) {
    add(55 + kmh(dSaida) * 2, 'entrou-rapido', 'Entrou rápido demais e saiu lento',
      `${kmh(dMin)} km/h a mais no meio, mas ${kmh(dSaida)} km/h a menos na saída.`,
      'Entre mais devagar e faça o ápice mais tarde, para abrir o volante e acelerar antes.');
  }
  if (r.pleno !== null) {
    const atraso = u.pleno === null ? null : m(u.pleno - r.pleno);
    if (atraso === null) {
      add(45, 'nao-acelerou', 'Não chegou a acelerar tudo', 'A referência usa 100% do acelerador na saída e você não.',
        'Endireite o volante mais cedo para poder pisar fundo.');
    } else if (atraso >= 15) {
      add(38 + atraso, 'acelerou-tarde', `Pé embaixo ${atraso} m mais tarde`, 'Demorou para voltar ao acelerador cheio na saída.',
        'Faça o ápice um pouco mais tarde e aplique o acelerador de forma progressiva assim que apontar para a saída.');
    }
  }
  if (u.trava > LIMITE_TRAVA && u.trava > r.trava + 0.05) {
    add(58, 'travou', 'Travou a roda dianteira', 'O pneu dianteiro escorregou na freada.',
      'Alivie o pedal conforme a velocidade cai. Se repetir, passe o balanço de freio 1% para trás.');
  }
  if (u.patina > LIMITE_PATINA && u.patina > r.patina + 0.05) {
    add(56, 'patinou', 'Patinou na saída', 'As rodas traseiras giraram em falso ao acelerar.',
      'Acelere em rampa e use uma marcha acima na saída.');
  }
  if (u.inercia - r.inercia >= 20) {
    add(30 + (u.inercia - r.inercia) / 2, 'inercia', `${u.inercia - r.inercia} m rolando sem pedal`,
      'Trecho sem freio e sem acelerador além do que a referência usa.', 'Emende freio e acelerador: ou está freando, ou está acelerando.');
  }
  if (!u.cambioAutomatico && u.marcha - r.marcha >= 1 && dSaida < -2) {
    add(25, 'marcha', `Marcha alta (${u.marcha}ª)`, `A referência usa a ${r.marcha}ª.`, `Reduza até a ${r.marcha}ª antes do ápice.`);
  }
  if (!causas.length && dSaida <= -4) {
    add(20, 'saida-lenta', `${kmh(dSaida)} km/h mais lento na saída`, 'A velocidade de saída é carregada pela reta inteira.',
      'Priorize a saída: ápice mais tarde e volante aberto cedo.');
  }
  return causas.sort((a, b) => b.peso - a.peso);
}

/**
 * Referência sem pedais (adversário): só dá para falar do que aparece na velocidade. As leituras dele vêm a cada
 * ~40 m e podem pular o ponto mais lento, por isso a margem é larga e o tempo perdido no meio precisa confirmar.
 */
function diagnosticarPorVelocidade(u, r, fases) {
  const causas = [];
  if (u.trava > LIMITE_TRAVA) causas.push({ peso: 58, codigo: 'travou', titulo: 'Travou a roda dianteira', detalhe: 'O pneu dianteiro escorregou na freada.', acao: 'Alivie o pedal conforme a velocidade cai. Se repetir, passe o balanço de freio 1% para trás.' });
  if (u.patina > LIMITE_PATINA) causas.push({ peso: 56, codigo: 'patinou', titulo: 'Patinou na saída', detalhe: 'As rodas traseiras giraram em falso ao acelerar.', acao: 'Acelere em rampa e use uma marcha acima na saída.' });
  const dMin = Math.round(r.vMin - u.vMin);
  if (dMin >= 12 && fases.meio >= RELEVANTE) causas.push({ peso: 50, codigo: 'lento-apice', titulo: 'Mais lento no meio da curva', detalhe: `Mínima de ${Math.round(u.vMin)} km/h contra cerca de ${Math.round(r.vMin)} km/h do adversário.`, acao: 'Solte o freio antes e leve mais velocidade até o ápice.' });
  return causas.sort((a, b) => b.peso - a.peso);
}

/** Erros que costumam jogar o carro para fora. */
const MOTIVOS_DE_SAIDA = ['freou-tarde', 'entrou-rapido', 'travou', 'patinou'];

/** Em que parte da curva o tempo foi embora (ms): até a entrada, no meio e na saída/reta seguinte. */
function perdaPorFase(g, r, c) {
  const entre = (a, b) => Math.round((g.t[b] - g.t[a]) - (r.t[b] - r.t[a]));
  return { entrada: entre(c.segIni, c.ini), meio: entre(c.ini, c.fim), saida: entre(c.fim, c.segFim) };
}
const SEM_CAUSA = {
  entrada: ['Perde tempo na entrada', 'Chegue mais perto do ponto de freada da referência e freie com mais decisão.'],
  meio: ['Perde velocidade no meio da curva', 'Use a pista toda (zebra a zebra) para abrir o raio e carregar mais velocidade.'],
  saida: ['Perde tempo na saída', 'Endireite o volante mais cedo e deixe o carro correr até a zebra de saída.'],
};

export const tempoTrecho = (g, c) => g.t[c.segFim] - g.t[c.segIni];

/**
 * Compara uma volta com a referência. `refDe(curva)` permite usar uma referência diferente por
 * curva (volta ideal); por padrão é sempre a mesma volta.
 * @param volta registro da volta: box, largada e safety car explicam tempo que não é erro de pilotagem
 */
export function compararVoltas(g, ref, mapa, refDe = () => ref, volta = null) {
  const saidas = saidasDePista(g), sobre = descreverCurvas(mapa);
  const trechos = mapa.curvas.map((c) => {
    const r = refDe(c);
    const busca = Math.max(0, c.segIni - 20, mapa.curvas[c.n - 2]?.fim ?? 0);
    const mu = medirCurva(g, c, busca);
    const mr = medirCurva(r, c, busca);
    const perda = Math.round(tempoTrecho(g, c) - tempoTrecho(r, c));
    const fases = perdaPorFase(g, r, c);
    const causas = perda < RELEVANTE ? [] : mr.semPedais ? diagnosticarPorVelocidade(mu, mr, fases) : diagnosticar(mu, mr);
    // Sair da pista explica a perda melhor que qualquer outra medida: vem sempre primeiro.
    const saida = saidas.find((s) => s.ini <= c.segFim && s.fim >= c.segIni);
    const veioDeFora = saida ? saida.ini < c.segIni : saidas.some((s) => s.fim < c.segIni && s.ini >= (mapa.curvas[c.n - 2]?.segIni ?? 0)) && g.v[c.segIni] < r.v[c.segIni] - 15;
    if (perda >= RELEVANTE && veioDeFora) {
      causas.unshift({ peso: 1000, codigo: 'recuperando', titulo: 'Voltando da saída de pista', detalhe: 'O tempo perdido aqui vem da saída de pista na curva anterior.', acao: 'Não mude nada nesta curva: resolva a anterior.' });
    } else if (perda >= RELEVANTE && saida) {
      const motivo = causas.find((x) => MOTIVOS_DE_SAIDA.includes(x.codigo));
      causas.unshift({
        peso: 1000, codigo: 'fora', titulo: 'Saiu da pista', motivo: motivo?.titulo ?? null,
        detalhe: `${saida.rodas} rodas fora do asfalto por ${seg(saida.ms, 1)} s.${motivo ? ` Motivo provável: ${motivo.titulo.toLowerCase()}.` : ''}`,
        acao: motivo?.acao ?? 'Entre um pouco mais devagar e deixe margem na zebra de saída até acertar a linha.',
      });
    }
    if (perda >= RELEVANTE && !causas.length) {
      const [fase, ms] = Object.entries(fases).sort((a, b) => b[1] - a[1])[0];
      const [titulo, acao] = SEM_CAUSA[fase];
      causas.push({ peso: 10, codigo: `fase-${fase}`, titulo, detalhe: ms < perda ? `${seg(ms)} s dos ${seg(perda)} s perdidos ficam nesta fase da curva.` : `Só nesta fase são ${seg(ms)} s; no resto da curva você recupera uma parte.`, acao });
    }
    const especial = perda >= RELEVANTE ? foraDoNormal(volta, c, mapa.curvas.length, perda, Boolean(saida) || veioDeFora) : null;
    if (especial) causas.splice(0, causas.length, { peso: 2000, ...especial });
    const t = { n: c.n, nome: c.nome, lado: c.lado, onde: sobre[c.n - 1]?.onde, perda, fases, especial: Boolean(especial), causas, saiu: Boolean(saida) || veioDeFora, voce: resumir(mu), referencia: resumir(mr) };
    for (const x of causas) x.simples = explicar(x, t, c);
    return t;
  });
  const reta = Math.round((g.t[mapa.reta.fim] - g.t[0]) - (ref.t[mapa.reta.fim] - ref.t[0]));
  const pneu = descontarPneu(trechos, mapa, ref, volta);
  return { trechos, reta, pneu };
}

/**
 * Pneu gasto deixa a volta inteira mais lenta, e isso não é erro em curva nenhuma. Tira de cada trecho a perda que
 * aparece em todos por igual, com folga maior quando ele está no fim: `propria` é o que sobra para o piloto. Devolve o que é do pneu, em ms.
 */
function descontarPneu(trechos, mapa, ref, volta) {
  const duracao = mapa.curvas.map((c) => tempoTrecho(ref, c));
  const normais = trechos.flatMap((t, i) => (t.especial || t.saiu ? [] : [t.perda / duracao[i]]));
  const desgaste = volta?.desgasteFim && !volta.box ? Math.max(...volta.desgasteFim) : 0;
  const total = duracao.reduce((a, b) => a + b, 0);
  const taxa = normais.length >= 3 ? Math.max(0, Math.min(mediana(normais), perdaPorDesgaste(desgaste) / total)) : 0;
  trechos.forEach((t, i) => { t.propria = Math.round(t.perda - taxa * duracao[i]); });
  return Math.round(Math.min(taxa * total, tempoDoDesgaste(desgaste))); // o resto foi a volta toda mais lenta, mas não dá para culpar o pneu
}

export const naAmarela = (volta, c) => Boolean(volta?.amarelas?.some(([de, ate]) => de <= c.segFim * PASSO && ate >= c.segIni * PASSO));

/** Tempo que não é culpa da pilotagem: box, largada, safety car e bandeira amarela. */
function foraDoNormal(volta, c, curvas, perda, saiu) {
  if (!volta) return null;
  const { n } = c;
  const nada = 'Nada a corrigir aqui: esta volta não serve para avaliar a curva.';
  if (volta.sc) return { codigo: 'sc', titulo: 'Safety car na pista', detalhe: 'Todos andam devagar atrás dele.', acao: nada };
  if (volta.box && perda >= 400 && n >= curvas - 1) return { codigo: 'box', titulo: 'Entrada no box', detalhe: 'O tempo vem do limite de velocidade e da parada.', acao: nada };
  if (volta.box && perda >= 400 && n <= 2) return { codigo: 'box', titulo: 'Saída do box', detalhe: 'O carro sai do limite de velocidade com pneu frio.', acao: nada };
  if (volta.largada && n <= 2) return { codigo: 'largada', titulo: 'Largada', detalhe: 'O carro parte parado e com o pelotão junto.', acao: nada };
  if (!saiu && naAmarela(volta, c)) return { codigo: 'amarela', titulo: 'Bandeira amarela', detalhe: 'Havia bandeira amarela neste trecho: tirar o pé aqui é o certo.', acao: nada };
  return null;
}

function resumir(x) {
  return {
    freada: x.freada === null ? null : m(x.freada), pressao: Math.round(x.pressao * 100), vMin: Math.round(x.vMin),
    vSaida: Math.round(x.vSaida), marcha: x.marcha, pleno: x.pleno === null ? null : m(x.pleno), semPedais: x.semPedais,
  };
}

/** Melhor passagem de cada trecho entre várias voltas: a volta que você já provou que consegue fazer. */
export function voltaIdeal(grades, mapa) {
  const melhores = new Map();
  let total = Math.min(...grades.map((g) => g.t[mapa.reta.fim] - g.t[0]));
  for (const c of mapa.curvas) {
    const melhor = grades.reduce((a, b) => (tempoTrecho(b, c) < tempoTrecho(a, c) ? b : a));
    melhores.set(c.n, melhor);
    total += tempoTrecho(melhor, c);
  }
  return { tempo: Math.round(total), refDe: (c) => melhores.get(c.n) };
}

const PERDA_QUE_CONTA = 60; // ms: a partir daqui a passagem conta como erro na curva
const VALE_FALAR = 100; // ms: abaixo disso não compensa ocupar o rádio
const ERRO_GRANDE = 300; // ms além do normal do piloto naquela curva: foi um erro daquela volta

/**
 * Ranking de curvas a melhorar, juntando várias voltas para separar vício de erro isolado.
 * `constante`: a perda aparece em pelo menos metade das voltas. `pontuais`: voltas em que você perdeu bem mais que o seu normal ali.
 * @param numeros número da volta de cada comparação
 */
export function prioridades(comparacoes, mapa, numeros = []) {
  return mapa.curvas.map((c, i) => {
    const passagens = comparacoes.map((x, k) => ({ volta: numeros[k] ?? k + 1, ...x.trechos[i] })), livres = passagens.filter((t) => t.causas[0]?.codigo !== 'amarela');
    const todos = livres.length ? livres : passagens;
    const limpos = todos.filter((t) => !t.saiu);
    // Uma saída isolada é acidente, não vício: só entra na conta quando se repete.
    const trechos = limpos.length && todos.length - limpos.length < 2 ? limpos : todos;
    const perdas = trechos.map((t) => t.propria);
    const perda = Math.round(mediana(perdas));
    const contagem = new Map();
    for (const t of trechos) t.causas.slice(0, 2).forEach((causa, ordem) => {
      const atual = contagem.get(causa.codigo) ?? { vezes: 0, peso: 0, exemplo: causa, longe: Infinity };
      atual.vezes++;
      atual.peso += ordem ? 1 : 2;
      // O exemplo mostrado é o da passagem mais parecida com o normal, não o da pior: um erro isolado não descreve o hábito.
      const longe = Math.abs(t.propria - perda);
      if (longe < atual.longe) Object.assign(atual, { exemplo: causa, longe });
      contagem.set(causa.codigo, atual);
    });
    const [principal] = [...contagem.values()].sort((a, b) => b.peso - a.peso || a.longe - b.longe);
    const variacao = Math.round(desvio(perdas));
    const repetiu = perdas.filter((p) => p >= PERDA_QUE_CONTA).length;
    return {
      n: c.n, nome: c.nome, lado: c.lado, perda, variacao, ruido: Math.round(ruidoTipico(perdas)), voltas: perdas.length, repetiu,
      constante: perdas.length >= 3 && repetiu >= perdas.length / 2,
      pontuais: todos.length < 3 ? [] : todos.filter((t) => t.propria - Math.max(0, perda) >= ERRO_GRANDE).map((t) => ({ volta: t.volta, perda: t.propria - Math.max(0, perda), codigo: t.causas[0]?.codigo ?? null, titulo: t.causas[0]?.titulo ?? null })),
      causa: principal ? { ...principal.exemplo, vezes: principal.vezes } : null,
      inconstante: perdas.length >= 3 && variacao > 120 && variacao > perda,
    };
  }).sort((a, b) => b.perda - a.perda);
}

/**
 * O que é hábito e o que foi só desta volta, pelas últimas passagens em cada curva.
 * @param comparacoes das voltas recentes, a última é a de agora
 * @returns Map curva -> { vezes, de }
 */
export function habitos(comparacoes) {
  const recentes = comparacoes.slice(-4), mapa = new Map();
  for (const t of recentes.at(-1)?.trechos ?? []) mapa.set(t.n, { vezes: recentes.filter((x) => x.trechos.find((y) => y.n === t.n)?.propria >= PERDA_QUE_CONTA).length, de: recentes.length });
  return mapa;
}

/** Frases curtas para o rádio: no máximo três, só o que vale a pena. `simples` = para quem não conhece os termos nem os números das curvas.
 * `vezes` = saída de habitos(): com ela, o que se repete vem primeiro e o deslize de uma volta só não vira conselho.
 * `evitar` = curvas de que ele acabou de falar.
 * `confiancas` = Map curva -> confiança: o que pode ser só acaso não vira conselho. */
export function resumoRadio(volta, comparacao, referencia, simples = false, vezes = null, evitar = new Set(), confiancas = null) {
  const frases = [];
  const dif = volta.tempo - referencia.tempo;
  const dePneu = comparacao.pneu >= 500 && dif > 0 ? `, ${seg(Math.min(dif, comparacao.pneu), 1)} por causa do pneu gasto` : '';
  frases.push(dif <= 0 ? 'Volta mais rápida que a referência. Muito bom.' : `Volta ${seg(dif, 1)} segundos acima da referência${dePneu}.`);
  const saiu = (t) => t.causas[0].codigo === 'fora';
  const h = (t) => vezes?.get(t.n);
  const repete = (t) => !h(t) || h(t).de < 3 || h(t).vezes >= h(t).de - 1;
  const comPerda = comparacao.trechos.map((t) => ({ ...t, perda: t.propria ?? t.perda })).filter((t) => t.perda >= VALE_FALAR && t.causas.length && !t.especial && t.causas[0].codigo !== 'recuperando').sort((a, b) => b.perda - a.perda);
  const piores = comPerda.filter((t) => saiu(t) || (repete(t) && !evitar.has(t.n) && confiancas?.get(t.n) !== 'baixa')).slice(0, 2);
  const deslize = comPerda.find((t) => !repete(t) && !saiu(t) && t.perda >= ERRO_GRANDE);
  piores.sort((a, b) => saiu(b) - saiu(a));
  for (const t of piores) {
    const c = t.causas[0], qual = simples ? `${t.nome}, à ${t.lado}, ${t.onde}` : t.nome;
    const fazer = simples ? c.simples.curto : c.acao.split(/[.:]/)[0];
    frases.push(saiu(t) ? `Você saiu da pista. ${qual}: perdeu ${seg(t.perda, 1)} segundos.${c.motivo ? ` Motivo provável: ${c.motivo.toLowerCase()}.` : ''} ${fazer}.`
      : `${qual}: perdeu ${seg(t.perda, 1)} segundos${h(t)?.de >= 3 ? `, e já são ${h(t).vezes} das últimas ${h(t).de} voltas` : ''}. ${c.titulo}. ${fazer}.`);
  }
  if (deslize && piores.length < 2) frases.push(`${deslize.nome}: perdeu ${seg(deslize.perda, 1)} segundos só nesta volta. Foi um deslize, siga no seu normal.`);
  return frases;
}
