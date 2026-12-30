// Quanto dá para acreditar em cada conselho, pelo p-valor: alta (p < 0,01), media (p < 0,05) ou baixa (pode ser acaso).
import { FORTE, SIGNIFICATIVO, acimaDeUm, holm, maiorQue, textoP } from './estatistica.js';
import { mediana } from './util.js';

const PERDA_MINIMA = 60; // ms: abaixo disso não vale mexer, mesmo que seja certo
const PISO = 20; // ms: a medição por curva não é mais fina que isto
const ORDEM = { alta: 0, media: 1, baixa: 2 };

/** Tempo de cada volta em cada curva contra a mesma referência, sem o que a volta inteira perdeu por igual (combustível, pneu, carro). */
function residuos(comparacoes, duracao, minimo) {
  const porCurva = new Map();
  for (const { trechos } of comparacoes) {
    const uteis = trechos.map((t, i) => ({ t, d: duracao[i] })).filter(({ t }) => !t.saiu && !t.especial);
    if (uteis.length < 3) continue;
    const comum = Math.max(minimo, mediana(uteis.map(({ t, d }) => t.propria / d)));
    for (const { t, d } of uteis) porCurva.set(t.n, [...(porCurva.get(t.n) ?? []), t.propria - comum * d]);
  }
  return porCurva;
}

/**
 * Você perde nesta curva, ou pode ser acaso?
 * @param minhas suas voltas comparadas com uma volta de referência que não é delas
 * @param outras voltas do outro lado (as do dia do recorde, as dos outros pilotos) contra a mesma referência. Com menos de 3,
 *   vale só a volta de referência, e o teste conta que ela pode ter sido sorte.
 * @returns Map curva -> { perda, voltas, bruto }; passe por corrigir() antes de usar
 */
export function provas(minhas, duracao, outras = []) {
  const vistas = residuos(minhas, duracao, 0), a = residuos(minhas, duracao, -Infinity), b = residuos(outras, duracao, -Infinity);
  return new Map([...vistas].map(([n, l]) => {
    const deles = b.get(n) ?? [], grupo = deles.length >= 3;
    const perda = Math.round(grupo ? mediana(a.get(n)) - mediana(deles) : mediana(l));
    return [n, { perda, voltas: l.length, bruto: l.length < 3 ? null : grupo ? maiorQue(a.get(n), deles, PISO) : acimaDeUm(l, 0, PISO) }];
  }));
}

/** Corrige os p-valores de todas as curvas e comparações juntas. forca: 0 = pode ser acaso, 1 = significativo, 2 = muito significativo. */
export function corrigir(...mapas) {
  const itens = mapas.filter(Boolean).flatMap((m) => [...m.values()]), ps = holm(itens.map((x) => x.bruto));
  itens.forEach((x, i) => { x.p = ps[i]; x.forca = x.p === null || x.perda < PERDA_MINIMA || x.p >= SIGNIFICATIVO ? 0 : x.p < FORTE ? 2 : 1; });
}

const s2 = (ms) => (ms / 1000).toFixed(2).replace('.', ',');

/**
 * Marca cada curva com o p-valor e a confiança, e põe na frente as comprovadas.
 * @param recorde, rival { nome, provas } já corrigidas, ou null. rival.grupo = vários pilotos, e não um só
 */
export function comConfianca(prioridades, { recorde, rival }) {
  return prioridades.map((p) => {
    const h = recorde?.provas.get(p.n), r = rival?.provas.get(p.n), testes = [h, r].filter((x) => x && x.p !== null && x.p !== undefined);
    const boa = Math.max(h?.forca ?? 0, r?.forca ?? 0), usados = boa ? testes.filter((x) => x.forca) : testes;
    const valor = usados.length ? Math.min(...usados.map((x) => x.p)) : null;
    // O carro de um adversário pode ser melhor naquele tipo de curva: um só nunca dá certeza.
    const confianca = !boa ? 'baixa' : (h?.forca === 2 || (rival?.grupo && r?.forca === 2)) ? 'alta' : 'media';
    const motivos = [h?.forca && `${s2(h.perda)} s mais lento que no ${recorde.nome}`, r?.forca && `${rival.nome}: ${s2(r.perda)} s mais rápido aqui`].filter(Boolean);
    const porque = motivos.length ? `${motivos.join('; ')} (${textoP(valor)})`
      : valor === null ? 'Sem teste: faltam 3 voltas limpas suas e uma volta de outro dia ou de outro piloto para comparar'
        : valor < SIGNIFICATIVO ? `A diferença existe (${textoP(valor)}), mas é pequena demais para valer a mudança` : `Pode ser acaso (${textoP(valor)}): a perda cabe na variação normal entre voltas`;
    // O que vale a pena ganhar aqui: a perda comprovada, que pode ser maior que a perda contra a referência da tela.
    return { ...p, ganho: Math.max(p.perda, h?.forca ? h.perda : 0, r?.forca ? r.perda : 0), p: valor, confianca, porque };
  }).sort((a, b) => ORDEM[a.confianca] - ORDEM[b.confianca] || b.ganho - a.ganho);
}
