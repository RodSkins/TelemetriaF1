// Quanto dá para acreditar em cada conselho: alta, media ou baixa.
import { erroDaMediana } from './aprendizado.js';
import { mediana } from './util.js';

const PERDA_MINIMA = 60; // ms: abaixo disso não é prova de nada
// Quanto a melhor de n voltas fica à frente da mediana só por acaso, em desvios. É por isso que a volta ideal sempre parece melhor que você.
const ACASO = [0, 0, 0.56, 0.85, 1.03, 1.16, 1.27, 1.35, 1.42, 1.49, 1.54];
const PESO = { alta: 1, media: 0.6, baixa: 0.25 };

export const porAmostras = (n, media, alta) => (n >= alta ? 'alta' : n >= media ? 'media' : 'baixa');

/**
 * Prova de que você perde em cada curva contra uma volta que não saiu destas mesmas voltas (seu recorde em outro dia, um adversário).
 * O que a volta inteira perdeu por igual sai da conta: combustível, pneu e carro diferentes.
 * @param duracao ms de cada curva na volta de comparação
 * @returns Map curva -> { perda, voltas, forca } (0 = pode ser acaso, 1 = provável, 2 = quase certo)
 */
export function provas(comparacoes, duracao) {
  const porCurva = new Map();
  for (const { trechos } of comparacoes) {
    const uteis = trechos.map((t, i) => ({ t, d: duracao[i] })).filter(({ t }) => !t.saiu && !t.especial);
    if (uteis.length < 3) continue;
    const comum = Math.max(0, mediana(uteis.map(({ t, d }) => t.propria / d)));
    for (const { t, d } of uteis) porCurva.set(t.n, [...(porCurva.get(t.n) ?? []), t.propria - comum * d]);
  }
  return new Map([...porCurva].map(([n, l]) => {
    const perda = Math.round(mediana(l)), erro = Math.max(10, erroDaMediana(l));
    return [n, { perda, voltas: l.length, forca: l.length < 3 || perda < PERDA_MINIMA || perda < 2 * erro ? 0 : l.length >= 5 && perda >= 4 * erro ? 2 : 1 }];
  }));
}

const s2 = (ms) => (ms / 1000).toFixed(2).replace('.', ',');

/**
 * Marca cada curva com a confiança e põe na frente o que mais rende e é mais certo.
 * @param tipo referência usada na lista ('ideal', 'rival', 'historica'...)
 * @param recorde, rival { nome, provas } de provas(), ou null
 */
export function comConfianca(prioridades, { tipo, recorde, rival }) {
  return prioridades.map((p) => {
    const h = recorde?.provas.get(p.n), r = rival?.provas.get(p.n);
    const erro = Math.max(10, (1.25 * p.ruido) / Math.sqrt(p.voltas || 1));
    const sobra = p.perda - (tipo === 'ideal' ? p.ruido * ACASO[Math.min(p.voltas, ACASO.length - 1)] : 0);
    const propria = p.voltas >= 3 && sobra >= (tipo === 'ideal' ? 30 : PERDA_MINIMA) && sobra >= 2 * erro;
    // O carro do adversário pode ser melhor naquele tipo de curva: sozinho ele nunca dá certeza.
    const pontos = (h?.forca ?? 0) + (r?.forca && tipo !== 'rival' ? 1 : 0) + (propria ? 1 : 0);
    const confianca = p.voltas < 3 || !pontos ? 'baixa' : pontos >= 2 && p.voltas >= 5 ? 'alta' : 'media';
    const motivos = [h?.forca && `${s2(h.perda)} s mais lento que no ${recorde.nome}`, r?.forca && `${rival.nome} ganha ${s2(r.perda)} s aqui`, propria && !h?.forca && !r?.forca && 'a perda é maior que a sua variação normal'].filter(Boolean);
    return { ...p, confianca, porque: motivos.join('; ') || (p.voltas < 3 ? 'poucas voltas para ter certeza' : 'a perda cabe na sua variação normal entre voltas: ainda não dá para chamar de vício') };
  }).sort((a, b) => b.perda * PESO[b.confianca] - a.perda * PESO[a.confianca]);
}
