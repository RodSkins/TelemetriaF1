// Plano de energia (ERS): quanto dá para gastar por volta e em quais retas rende mais.
import { PASSO } from './curvas.js';
import { limitar, mediana } from './util.js';

export const ERS_CHEIO = 4; // MJ
const POTENCIA_PADRAO = 120; // kW
const RESERVA = 0.4; // MJ guardados para se defender

/** Retas da volta: do pé embaixo na saída de uma curva até tirar o pé para a próxima. */
function retas(g, mapa) {
  const lista = [];
  mapa.curvas.forEach((c, k) => {
    const prox = mapa.curvas[k + 1];
    let ini = null;
    for (let i = c.apice; i <= c.segFim; i++) if (g.acel[i] >= 0.95) { ini = i; break; }
    if (ini === null) return;
    // A última reta continua depois da linha de chegada, até a primeira freada da volta.
    const limite = prox ? prox.apice : g.n - 1 + mapa.curvas[0].apice;
    const em = (i) => (i >= g.n ? i - g.n + 1 : i);
    let fim = ini, ms = 0, gasto = 0;
    while (fim < limite && g.acel[em(fim + 1)] >= 0.9) {
      const a = em(fim), b = em(fim + 1);
      if (b > a) { ms += g.t[b] - g.t[a]; gasto += Math.max(0, g.ers[a] - g.ers[b]); }
      fim++;
    }
    if (ms >= 2000) lista.push({ depois: c.nome, n: c.n, ini: ini * PASSO, metros: (fim - ini) * PASSO, ms, vIni: g.v[ini], gasto });
  });
  return lista;
}

/** Potência que a bateria entrega de verdade: maior queda de carga em ~1 s, entre as voltas medidas. */
function potencia(grades) {
  let maior = 0;
  for (const g of grades) {
    for (let a = 0, b = 0; b < g.n; b++) {
      while (g.t[b] - g.t[a] > 1000) a++;
      const dt = g.t[b] - g.t[a];
      if (dt > 700) maior = Math.max(maior, ((g.ers[a] - g.ers[b]) / dt) * 1e6);
    }
  }
  return maior > 60 ? limitar(Math.round(maior), 60, 400) : POTENCIA_PADRAO;
}

/**
 * @param grades voltas completas suas, da mais antiga para a mais nova
 * @param restantes voltas que faltam (corrida ao vivo); null = plano por volta, para quando não há corrida em curso
 */
export function planoEnergia(grades, mapa, { atual = null, restantes = null, automatico = false } = {}) {
  const uteis = grades.filter((g) => g.ers?.some((x) => x > 0)).slice(-5);
  if (!uteis.length || !mapa) return null;
  const medida = uteis.map((g) => {
    let gasto = 0, recuperado = 0;
    // Passos de 50 m: abaixo disso é ruído de arredondamento.
    for (let i = 10; i < g.n; i += 10) { const d = g.ers[i - 10] - g.ers[i]; if (d > 0) gasto += d; else recuperado -= d; }
    return { gasto, recuperado, minimo: Math.min(...g.ers) };
  });
  const recupera = mediana(medida.map((m) => m.recuperado)), gasta = mediana(medida.map((m) => m.gasto)), minimo = mediana(medida.map((m) => m.minimo));
  const kw = potencia(uteis);
  const g = uteis.at(-1);
  // Corrida: chega ao fim com a bateria vazia. Sem corrida: gasta o que recupera, sem descarregar.
  const extra = restantes && atual !== null ? Math.max(0, atual - (restantes > 1 ? RESERVA : 0)) / restantes : 0;
  const orcamento = Math.min(ERS_CHEIO, recupera + extra);
  let resta = orcamento;
  // Gastar rende mais onde o carro está lento e a reta que vem é longa.
  const lista = retas(g, mapa).sort((a, b) => b.ms / b.vIni ** 2 - a.ms / a.vIni ** 2).map((r) => {
    const max = (kw * r.ms) / 1e6;
    const mj = Math.min(max, resta);
    resta -= mj;
    const parte = mj / max;
    return {
      depois: r.depois, n: r.n, ini: r.ini, metros: r.metros, segundos: Number(((mj * 1000) / kw).toFixed(1)), duracao: Number((r.ms / 1000).toFixed(1)),
      mj: Number(mj.toFixed(2)), gastoHoje: Number(r.gasto.toFixed(2)), nivel: parte >= 0.7 ? 'forte' : parte >= 0.15 ? 'parcial' : 'guardar',
    };
  });
  const n2 = (x) => x.toFixed(1).replace('.', ',');
  const dicas = [];
  if (automatico) dicas.push('A assistência de ERS está ligada: o jogo decide sozinho quando gastar. O plano serve para quando você passar para o manual.');
  else {
    if (minimo > 1.2) dicas.push(`Sobram pelo menos ${n2(minimo)} MJ em todo ponto da volta. É potência parada: ${restantes ? 'gaste mais nas retas marcadas como "gastar".' : `numa volta rápida isolada, dá para gastar até ${n2(Math.min(ERS_CHEIO, recupera + minimo))} MJ. A tabela abaixo é o ritmo que você consegue repetir em toda volta.`}`);
    if (gasta > recupera + 0.8 && minimo < 0.6 && restantes !== 1) dicas.push(`Você gasta ${n2(gasta)} MJ e recupera ${n2(recupera)} MJ por volta. Assim a bateria acaba: guarde nas retas curtas.`);
    const [melhor] = lista;
    if (melhor && melhor.nivel !== 'guardar' && melhor.gastoHoje < melhor.mj * 0.5) dicas.push(`A reta depois da ${melhor.depois} é onde a bateria mais rende, e você usa pouco ali.`);
  }
  return {
    recupera: Number(recupera.toFixed(2)), gasta: Number(gasta.toFixed(2)), minimo: Number(minimo.toFixed(2)), orcamento: Number(orcamento.toFixed(2)),
    potencia: kw, voltas: uteis.length, automatico, atual: atual === null ? null : Number(atual.toFixed(2)), restantes, retas: lista, dicas,
  };
}

/** Modos de bateria do jogo, na ordem em que a telemetria os numera. */
export const MODOS_ERS = ['nenhum', 'normal', 'volta rápida', 'ultrapassagem'];
const COLADO = 1000, SOLTOU = 1500; // ms: entra e sai da disputa em pontos diferentes, para não ficar trocando

/** Escolhe o modo de bateria do momento. Guarda o estado anterior para não oscilar perto dos limites. */
export class GuiaEnergia {
  constructor() { this.estado = 'normal'; }

  /**
   * @param d { corrida, numVolta, restantes, pct, gapFrente, gapTras, nomeFrente, nomeTras, sc, boxNesta, statusPiloto, retas, distancia, comprimento, regras2026, ultrapassagemDisponivel }
   * @returns { estado, modo (índice de MODOS_ERS), texto }
   */
  avaliar(d) {
    const e = this.estado = this.#proximo(d);
    const boas = (d.retas ?? []).filter((r) => r.nivel !== 'guardar').slice(0, 2);
    const onde = boas.length ? `na reta depois da ${boas.map((r) => r.depois).join(' e da ')}` : 'na reta principal';
    // Nos carros de 2026 a ultrapassagem só é liberada para quem ataca.
    const forte = d.regras2026 && (e === 'defesa' || !d.ultrapassagemDisponivel) ? 2 : 3;
    const naReta = boas.some((r) => (d.distancia >= r.ini && d.distancia <= r.ini + r.metros) || d.distancia + d.comprimento <= r.ini + r.metros);
    const resto = 'No resto da volta, normal.';
    // O modo vem primeiro e em frase própria: é o que o rádio já tem pronto e o piloto precisa ouvir antes.
    switch (e) {
      case 'sc': return { estado: e, modo: 0, texto: 'Modo nenhum. Safety car: recarregue a bateria.' };
      case 'fim': return { estado: e, modo: 2, texto: `Modo volta rápida. Última volta: ${d.pct >= 5 ? `gaste os ${d.pct}% de bateria` : 'use toda a bateria que entrar'}.` };
      case 'box': return { estado: e, modo: 2, texto: 'Modo volta rápida. Você entra no box nesta volta.' };
      case 'ataque': return { estado: e, modo: naReta ? forte : 1, alvo: d.nomeFrente, texto: `Modo ${MODOS_ERS[forte]} ${onde}. Ataque ${d.nomeFrente ?? 'o carro da frente'}. ${resto}` };
      case 'defesa': return { estado: e, modo: naReta ? forte : 1, alvo: d.nomeTras, texto: `Modo ${MODOS_ERS[forte]} ${onde}. Defenda-se de ${d.nomeTras ?? 'quem vem atrás'}. ${resto}` };
      case 'recarga': return { estado: e, modo: 0, texto: `Modo nenhum. Bateria em ${d.pct}%: recarregue até passar de 35%.` };
      case 'sobra': return { estado: e, modo: 2, texto: `Modo volta rápida. Bateria em ${d.pct}%: gaste até baixar de 50%.` };
      case 'rapida': return { estado: e, modo: 2, texto: 'Modo volta rápida. Volta lançada.' };
      case 'preparo': return { estado: e, modo: 0, texto: 'Modo nenhum. Volta de preparação: comece a volta rápida com a bateria cheia.' };
      default: return { estado: e, modo: 1, texto: 'Modo normal. Bateria no alvo.' };
    }
  }

  #proximo(d) {
    const a = this.estado;
    if (!d.corrida) return d.statusPiloto === 1 ? 'rapida' : d.statusPiloto === 2 || d.statusPiloto === 3 ? 'preparo' : 'normal';
    if (d.sc) return 'sc';
    if (d.numVolta <= 1) return 'normal';
    // Na última volta não há para que guardar: vale até a bandeirada, mesmo com a bateria no fim.
    if (d.restantes !== null && d.restantes <= 1) return 'fim';
    if (d.boxNesta && d.pct >= 15) return 'box';
    const colado = (gap, estado) => gap > 0 && gap < (a === estado ? SOLTOU : COLADO) && d.pct >= (a === estado ? 12 : 25);
    if (colado(d.gapFrente, 'ataque')) return 'ataque';
    if (colado(d.gapTras, 'defesa')) return 'defesa';
    if (d.pct < (a === 'recarga' ? 35 : 15)) return 'recarga';
    if (d.pct > (a === 'sobra' ? 50 : 75)) return 'sobra';
    return 'normal';
  }
}
