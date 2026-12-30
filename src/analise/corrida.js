// O que deu errado na corrida: volta a volta, em tempo perdido.
import { nomeComposto, RODAS } from '../constantes.js';
import { carroInteiro, danoQuePesa } from './danos.js';
import { media, mediana, seg } from './util.js';
import { LIMITE_PATINA } from './voltas.js';
import { PASSO } from './curvas.js';

const ESPERADO_JANELA = 3; // voltas para cada lado

/** Ritmo esperado em cada volta: mediana das voltas limpas vizinhas com o mesmo pneu. */
function ritmoEsperado(voltas, i) {
  const limpa = (v) => v && !v.box && !v.sc && !v.largada && v.completa && !danoQuePesa(v.danos);
  const v = voltas[i];
  const viz = [];
  for (let j = i - ESPERADO_JANELA; j <= i + ESPERADO_JANELA; j++) {
    if (j !== i && limpa(voltas[j]) && voltas[j].composto === v.composto) viz.push(voltas[j].tempo);
  }
  if (viz.length >= 2) return mediana(viz);
  const todas = voltas.filter((x, j) => j !== i && limpa(x)).map((x) => x.tempo);
  return todas.length >= 2 ? mediana(todas) : null;
}

/** @param comparacoes Map numero da volta -> resultado de compararVoltas */
export function analisarCorrida(sessao, comparacoes, mapa, perdaBox) {
  const { voltas, eventos } = sessao;
  const erros = [];
  const nomeCurva = (d) => {
    const i = d / 5;
    const c = mapa?.curvas.find((x) => i >= x.segIni && i <= x.segFim);
    return c ? c.nome : 'reta principal';
  };

  voltas.forEach((v, i) => {
    if (v.box || v.sc) return;
    const doVolta = eventos.filter((e) => e.volta === v.numero);
    const comp = comparacoes.get(v.numero);
    const saiu = comp?.trechos.filter((t) => t.causas.some((c) => c.codigo === 'fora')) ?? [];
    const motivos = [];
    for (const e of doVolta) if (e.tipo === 'colisao') motivos.push(`${e.texto} (${nomeCurva(e.d)})`);
    for (const t of saiu) motivos.push(`Saiu da pista na ${t.nome}`);
    if (v.largada) return;
    const esperado = ritmoEsperado(voltas, i);
    const perda = esperado ? v.tempo - esperado : 0;
    if (perda < 600) {
      if (saiu.length) erros.push({ volta: v.numero, tipo: 'fora', perda: Math.max(0, Math.round(perda)), texto: motivos.join('. ') });
      return;
    }
    const dano = danoQuePesa(v.danos);
    if (dano) {
      motivos.push(`Carro danificado: ${dano.nome} com ${dano.pct}%`);
      erros.push({ volta: v.numero, tipo: 'dano', perda: Math.round(perda), texto: motivos.join('. ') });
      return;
    }
    if (!motivos.length) {
      const pior = comp && [...comp.trechos].sort((a, b) => b.perda - a.perda)[0];
      if (pior && pior.perda > perda * 0.3) motivos.push(`Maior perda na ${pior.nome}${pior.causas[0] ? `: ${pior.causas[0].titulo.toLowerCase()}` : ''}`);
      else if (v.gapFrente > 0 && v.gapFrente < 1200) motivos.push('Preso atrás de outro carro');
      else motivos.push('Ritmo abaixo do normal na volta inteira');
    }
    erros.push({ volta: v.numero, tipo: 'ritmo', perda: Math.round(perda), texto: motivos.join('. ') });
  });

  for (const e of eventos) {
    if (e.tipo !== 'punicao') continue;
    const ms = e.codigo === 0 ? perdaBox.ms : e.codigo === 1 ? perdaBox.ms + 10000 : (e.segundos ?? 0) * 1000;
    erros.push({ volta: e.volta, tipo: 'punicao', perda: ms, texto: `${e.texto} (${nomeCurva(e.d)})` });
  }

  // Paradas mais lentas que o normal da corrida
  const limpas = carroInteiro(voltas.filter((v) => !v.box && !v.sc && !v.largada && v.completa));
  const ritmo = mediana(limpas.map((v) => v.tempo));
  const paradas = [];
  voltas.forEach((v, i) => {
    if (!v.box || voltas[i - 1]?.box) return;
    const prox = voltas[i + 1];
    const custo = ritmo && prox ? v.tempo + prox.tempo - 2 * ritmo : null;
    paradas.push({ volta: v.numero, de: nomeComposto(v.composto), para: prox ? nomeComposto(prox.composto) : null, custo: custo && Math.round(custo), sc: v.sc });
    if (custo && !v.sc && perdaBox.medida && custo - perdaBox.ms > 2500) {
      erros.push({ volta: v.numero, tipo: 'box', perda: Math.round(custo - perdaBox.ms), texto: 'Parada mais lenta que a dos adversários: entrada, saída ou serviço' });
    }
  });
  erros.sort((a, b) => b.perda - a.perda);

  return { erros, paradas, observacoes: observacoes(sessao, limpas, erros), perdaTotal: erros.reduce((s, e) => s + e.perda, 0), ritmo, perdaBox };
}

function observacoes(sessao, limpas, erros) {
  const { voltas } = sessao;
  const obs = [];
  const add = (nivel, titulo, texto) => obs.push({ nivel, titulo, texto });
  const v1 = voltas[0];
  if (v1?.largada && v1.posIni && v1.posicao) {
    const dif = v1.posIni - v1.posicao;
    if (dif < 0) add('ruim', 'Largada', `Perdeu ${-dif} ${dif === -1 ? 'posição' : 'posições'} na primeira volta (P${v1.posIni} → P${v1.posicao}).`);
    else if (dif > 0) add('bom', 'Largada', `Ganhou ${dif} ${dif === 1 ? 'posição' : 'posições'} na primeira volta (P${v1.posIni} → P${v1.posicao}).`);
  }
  if (limpas.length >= 4) {
    const residuos = limpas.map((v) => {
      const i = voltas.indexOf(v);
      const e = ritmoEsperado(voltas, i);
      return e ? Math.abs(v.tempo - e) : 0;
    });
    // Desvio pela mediana: um erro isolado (já listado à parte) não esconde um ritmo regular.
    const dp = 1.48 * mediana(residuos);
    if (dp > 500) add('ruim', 'Constância', `Suas voltas variam ±${seg(dp)} s. Abaixo de 0,3 s é o alvo: repita os mesmos pontos de freada.`);
    else if (dp < 300) add('bom', 'Constância', `Ritmo muito regular: ±${seg(dp)} s entre voltas.`);
  }
  const ultima = voltas.at(-1);
  const terminou = sessao.totalVoltas && ultima?.numero >= sessao.totalVoltas;
  if (terminou && ultima.voltasCombustivel != null) {
    if (ultima.voltasCombustivel > 0.8) {
      add('ruim', 'Combustível', `Sobrou combustível para ${ultima.voltasCombustivel.toFixed(1).replace('.', ',')} volta(s). Largue mais leve: cada kg custa cerca de 0,03 s por volta.`);
    } else if (ultima.voltasCombustivel < 0) add('ruim', 'Combustível', 'Terminou no limite do combustível. Coloque um pouco mais ou alivie antes das freadas.');
  }
  const ers = limpas.map((v) => v.ersMin).filter((x) => x !== null);
  if (ers.length >= 3 && media(ers) > 1.5) {
    add('ruim', 'Bateria (ERS)', `Em média sobraram ${media(ers).toFixed(1).replace('.', ',')} MJ sem uso no ponto mais baixo da volta. Gaste mais nas saídas de curva lenta para as retas.`);
  }
  const avisos = sessao.eventos.filter((e) => e.tipo === 'punicao' && e.codigo === 5).length;
  if (avisos >= 2) add('ruim', 'Limites de pista', `${avisos} avisos recebidos. O acúmulo vira punição de tempo.`);
  const gasto = voltas.filter((v) => v.desgasteFim).map((v) => ({ v, max: Math.max(...v.desgasteFim) })).sort((a, b) => b.max - a.max)[0];
  if (gasto?.max > 70) {
    const roda = gasto.v.desgasteFim.indexOf(gasto.max);
    add('ruim', 'Pneus', `O ${RODAS[roda]} chegou a ${Math.round(gasto.max)}% de desgaste na volta ${gasto.v.numero}. Acima de 70% o ritmo cai e há risco de furo.`);
  }
  const quebradas = voltas.filter((v) => danoQuePesa(v.danos));
  if (quebradas.length) {
    const pior = quebradas.map((v) => danoQuePesa(v.danos)).reduce((a, b) => (b.pct > a.pct ? b : a)), n = quebradas.length;
    const custo = erros.filter((e) => e.tipo === 'dano').reduce((t, e) => t + e.perda, 0);
    add('ruim', 'Dano', `${pior.nome[0].toUpperCase()}${pior.nome.slice(1)} com ${pior.pct}% de dano, ${n === 1 ? `na volta ${quebradas[0].numero}` : `em ${n} voltas, desde a ${quebradas[0].numero}`}.${custo ? ` Essas voltas custaram ${seg(custo, 1)} s a mais que o seu normal.` : ''} Elas não contam como erro de pilotagem.`);
  }
  return obs;
}

/**
 * Largada: reação, arrancada e posições até a primeira curva.
 * @param b amostras dos primeiros segundos (t em ms desde o apagar das luzes)
 */
export function analisarLargada(b, meta, mapa) {
  if (!b?.t.length || b.v[0] > 30) return null;
  const quando = (teste, de = 0) => { for (let i = de; i < b.t.length; i++) if (teste(i)) return i; return -1; };
  const saiu = quando((i) => b.v[i] >= 3);
  if (saiu < 0) return null;
  const reacao = b.t[saiu];
  const ate = (kmh) => { const i = quando((k) => b.v[k] >= kmh, saiu); return i < 0 ? null : b.t[i] - reacao; };
  let amostras = 0, falso = 0, pico = 0;
  for (let i = saiu; i < b.t.length && b.t[i] <= reacao + 4000; i++) {
    amostras++;
    if (b.desT[i] > LIMITE_PATINA) falso++;
    pico = Math.max(pico, b.desT[i]);
  }
  const fimCurva1 = mapa ? mapa.curvas[0].fim * PASSO : null;
  const naCurva1 = fimCurva1 === null ? -1 : quando((i) => b.d[i] >= fimCurva1);
  const r = {
    reacao, t100: ate(100), t200: ate(200), patinagem: amostras ? Math.round((falso / amostras) * 100) : 0, picoPatinagem: pico,
    grid: meta?.grid ?? b.pos[0], posCurva1: naCurva1 < 0 ? null : b.pos[naCurva1], curva1: mapa?.curvas[0].nome ?? null,
    t100Rivais: meta?.rivais100?.length >= 3 ? Math.round(mediana(meta.rivais100)) : null,
  };
  const dicas = [];
  const s = (ms) => seg(ms, 2);
  if (reacao > 400) dicas.push({ nivel: 'ruim', titulo: `Reação lenta: ${s(reacao)} s`, texto: 'Saia no instante em que as luzes apagam. Abaixo de 0,30 s é uma boa reação.' });
  else if (reacao >= 100) dicas.push({ nivel: 'bom', titulo: `Boa reação: ${s(reacao)} s`, texto: 'Dentro do alvo de 0,30 a 0,40 s.' });
  if (r.patinagem >= 30) dicas.push({ nivel: 'ruim', titulo: `Patinou em ${r.patinagem}% dos primeiros 4 segundos`, texto: 'Segure o acelerador em uns 60 a 70% até a terceira marcha e só então pise tudo. Roda em falso não empurra o carro.' });
  if (r.t100 && r.t100Rivais && r.t100 - r.t100Rivais > 250) dicas.push({ nivel: 'ruim', titulo: `Arrancada ${s(r.t100 - r.t100Rivais)} s mais lenta que a dos adversários`, texto: `Você levou ${s(r.t100)} s para chegar a 100 km/h; eles, ${s(r.t100Rivais)} s.` });
  if (r.posCurva1) {
    const dif = r.grid - r.posCurva1;
    if (dif < 0) dicas.push({ nivel: 'ruim', titulo: `Perdeu ${-dif} ${dif === -1 ? 'posição' : 'posições'} até a ${r.curva1}`, texto: 'Na primeira freada, escolha um lado cedo e freie um pouco antes do normal: com o pelotão junto, o carro tem menos aderência.' });
    else if (dif > 0) dicas.push({ nivel: 'bom', titulo: `Ganhou ${dif} ${dif === 1 ? 'posição' : 'posições'} até a ${r.curva1}`, texto: 'Boa largada e boa primeira freada.' });
  }
  return { ...r, dicas };
}
