// O que dá para saber de cada carro da sessão, inclusive no multiplayer.
import { nomeComposto, nomePiloto } from '../constantes.js';
import { mediana } from './util.js';

const VIDA_TIPICA = { 16: 0.32, 17: 0.45, 18: 0.6, 7: 0.6, 8: 0.7 }; // fração da corrida, estimativa
const lider = (v) => v.liderMin * 60000 + v.liderMs;

/** Ritmo recente: mediana das últimas 3 voltas normais. */
export function ritmoRecente(voltas) {
  const boas = (voltas ?? []).filter((v) => v.completa && !v.box && !v.sc && v.n > 1).slice(-3).map((v) => v.tempo);
  return boas.length ? Math.round(mediana(boas)) : null;
}

/** Volta em que o pneu de hoje deve chegar ao fim da vida útil típica. Null = vai até o fim. */
export function previsaoParada(composto, idade, numVolta, totalVoltas) {
  const vida = VIDA_TIPICA[composto];
  if (!vida || !totalVoltas) return null;
  const volta = numVolta + Math.max(0, Math.round(vida * totalVoltas) - (idade ?? 0));
  return volta >= totalVoltas ? null : volta;
}

/**
 * Tabela da sessão ao vivo. `gap` é a diferença para você: positivo = está à sua frente.
 * No multiplayer, bateria, combustível, desgaste e dano de quem deixou a telemetria "Restrita" vêm zerados: saem como null.
 */
export function tabelaRivais(carros, eu, sessao) {
  const meu = carros[eu]?.volta;
  if (!meu) return [];
  return carros.map((c, i) => {
    const v = c?.volta;
    if (!v?.posicao || v.resultado < 2) return null;
    const souEu = i === eu;
    // Offline o jogo mostra tudo, qualquer que seja a opção de cada carro.
    const aberto = souEu || !sessao.online || c.part?.ia === 1 || c.part?.telemetriaPublica === 1;
    const st = c.status, da = c.danos;
    const minhas = souEu ? sessao.voltas.map((x) => ({ n: x.numero, ...x })) : sessao.rivais[i]?.voltas;
    const validas = (minhas ?? []).filter((x) => x.completa && !x.box);
    return {
      i, nome: souEu ? 'Você' : nomePiloto(c.part, i), eu: souEu, ia: c.part?.ia === 1, pos: v.posicao, fora: v.resultado > 3,
      gap: souEu ? 0 : lider(meu) - lider(v), voltasDif: v.numVolta - meu.numVolta, ultima: v.ultimaVolta || null,
      melhor: validas.length ? Math.min(...validas.map((x) => x.tempo)) : null, ritmo: ritmoRecente(minhas),
      composto: st?.compostoVisual ?? null, nomePneu: st?.compostoVisual ? nomeComposto(st.compostoVisual) : null, idade: st?.idadePneu ?? null,
      paradas: v.paradas, noBox: v.statusBox > 0, pena: v.penalidades, avisos: v.avisosCorte, pendentes: v.driveThrough + v.stopGo,
      paraAte: v.resultado === 2 ? previsaoParada(st?.compostoVisual, st?.idadePneu, v.numVolta, sessao.totalVoltas) : null,
      aberto, bateria: aberto && st ? Math.round(st.ersEnergia / 4e4) : null,
      desgaste: aberto && da ? Math.round(Math.max(...da.desgaste)) : null, asa: aberto && da ? Math.max(da.asaDE, da.asaDD) : null,
    };
  }).filter(Boolean).sort((a, b) => a.pos - b.pos);
}

/** Resumo de uma sessão já encerrada, pelas voltas gravadas de cada carro. */
export function resumoRivais(sessao) {
  const linha = (nome, voltas, eu = false, ref = null) => {
    const boas = voltas.filter((v) => v.completa && !v.box && !v.sc && v.n > 1);
    const stints = [];
    for (const v of voltas) {
      const u = stints.at(-1);
      if (u && u.composto === v.composto && !u.fechado) u.ate = v.n; else stints.push({ composto: v.composto, nome: nomeComposto(v.composto), de: v.n, ate: v.n });
      if (v.box) stints.at(-1).fechado = true;
    }
    return {
      nome, eu, ref, voltas: voltas.length, melhor: boas.length ? Math.min(...boas.map((v) => v.tempo)) : null, ritmo: boas.length ? Math.round(mediana(boas.map((v) => v.tempo))) : null,
      pos: voltas.at(-1)?.pos ?? null, stints: stints.map(({ fechado, ...s }) => s),
    };
  };
  const minhas = sessao.voltas.map((v) => ({ n: v.numero, ...v, pos: v.posicao }));
  return [linha('Você', minhas, true), ...Object.entries(sessao.rivais).filter(([, r]) => r.voltas.length).map(([i, r]) => linha(r.nome, r.voltas, false, r.melhor ? `carro${i}` : null))]
    .sort((a, b) => (a.pos ?? 99) - (b.pos ?? 99) || (a.melhor ?? Infinity) - (b.melhor ?? Infinity));
}
