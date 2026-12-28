// Compara voltas trecho a trecho e explica, em português, onde e por que se perde tempo.
import { PASSO, descreverCurvas, saidasDePista } from './curvas.js';
import { explicar } from './leigo.js';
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

const tempoTrecho = (g, c) => g.t[c.segFim] - g.t[c.segIni];

/**
 * Compara uma volta com a referência. `refDe(curva)` permite usar uma referência diferente por
 * curva (volta ideal); por padrão é sempre a mesma volta.
 */
export function compararVoltas(g, ref, mapa, refDe = () => ref) {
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
      causas.push({ peso: 10, codigo: `fase-${fase}`, titulo, detalhe: `${seg(ms)} s dos ${seg(perda)} s perdidos ficam nesta fase da curva.`, acao });
    }
    const t = { n: c.n, nome: c.nome, lado: c.lado, onde: sobre[c.n - 1]?.onde, perda, fases, causas, saiu: Boolean(saida) || veioDeFora, voce: resumir(mu), referencia: resumir(mr) };
    for (const x of causas) x.simples = explicar(x, t, c);
    return t;
  });
  const reta = Math.round((g.t[mapa.reta.fim] - g.t[0]) - (ref.t[mapa.reta.fim] - ref.t[0]));
  return { trechos, reta };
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

/** Ranking de curvas a melhorar, juntando várias voltas para separar vício de erro isolado. */
export function prioridades(comparacoes, mapa) {
  return mapa.curvas.map((c, i) => {
    const todos = comparacoes.map((x) => x.trechos[i]);
    const limpos = todos.filter((t) => !t.saiu);
    // Uma saída isolada é acidente, não vício: só entra na conta quando se repete.
    const trechos = limpos.length && todos.length - limpos.length < 2 ? limpos : todos;
    const perdas = trechos.map((t) => t.perda);
    const contagem = new Map();
    for (const t of trechos) t.causas.slice(0, 2).forEach((causa, ordem) => {
      const atual = contagem.get(causa.codigo) ?? { vezes: 0, peso: 0, exemplo: causa, perda: -Infinity };
      atual.vezes++;
      atual.peso += ordem ? 1 : 2;
      if (t.perda > atual.perda) Object.assign(atual, { exemplo: causa, perda: t.perda });
      contagem.set(causa.codigo, atual);
    });
    const [principal] = [...contagem.values()].sort((a, b) => b.peso - a.peso || b.perda - a.perda);
    const perda = Math.round(mediana(perdas));
    const variacao = Math.round(desvio(perdas));
    return {
      n: c.n, nome: c.nome, lado: c.lado, perda, variacao, voltas: perdas.length,
      causa: principal ? { ...principal.exemplo, vezes: principal.vezes } : null,
      inconstante: perdas.length >= 3 && variacao > 120 && variacao > perda,
    };
  }).sort((a, b) => b.perda - a.perda);
}

/** Frases curtas para o rádio: no máximo três, só o que vale a pena. `simples` = para quem não conhece os termos nem os números das curvas. */
export function resumoRadio(volta, comparacao, referencia, simples = false) {
  const frases = [];
  const dif = volta.tempo - referencia.tempo;
  frases.push(dif <= 0 ? 'Volta mais rápida que a referência. Muito bom.' : `Volta ${seg(dif, 1)} segundos acima da referência.`);
  const piores = comparacao.trechos.filter((t) => t.perda >= 60 && t.causas.length).sort((a, b) => b.perda - a.perda).slice(0, 2);
  const saiu = (t) => t.causas[0].codigo === 'fora';
  piores.sort((a, b) => saiu(b) - saiu(a));
  for (const t of piores) {
    const c = t.causas[0], qual = simples ? `${t.nome}, à ${t.lado}, ${t.onde}` : t.nome;
    const fazer = simples ? c.simples.curto : c.acao.split(/[.:]/)[0];
    frases.push(saiu(t) ? `Você saiu da pista. ${qual}: perdeu ${seg(t.perda, 1)} segundos.${c.motivo ? ` Motivo provável: ${c.motivo.toLowerCase()}.` : ''} ${fazer}.`
      : `${qual}: perdeu ${seg(t.perda, 1)} segundos. ${c.titulo}. ${fazer}.`);
  }
  return frases;
}
