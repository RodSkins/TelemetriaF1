// O piloto, não o carro: preparo da volta rápida, nível da IA e assistências.
import { confiancaDoP, diferentes } from './estatistica.js';
import { limitar, mediana } from './util.js';

const JANELA_PNEU = [85, 105]; // °C no miolo, slicks
const ERS_CHEIO = 4; // MJ
const num = (x, casas = 1) => x.toFixed(casas).replace('.', ',');

/** Como a volta rápida começou e terminou: pneus e bateria. Só faz sentido fora da corrida. */
export function preparoVolta(v) {
  if (!v || v.box || v.garagem || !v.completa) return null;
  const itens = [];
  const add = (nivel, titulo, texto) => itens.push({ nivel, titulo, texto });
  if (v.tempIni) {
    for (const [nome, t] of [['dianteiros', (v.tempIni[2] + v.tempIni[3]) / 2], ['traseiros', (v.tempIni[0] + v.tempIni[1]) / 2]]) {
      const graus = `${Math.round(t)} °C`;
      if (t < JANELA_PNEU[0]) add('ruim', `Pneus ${nome} frios no início: ${graus}`, `Abaixo de ${JANELA_PNEU[0]} °C falta aderência nas primeiras curvas. Na volta de saída, ${nome === 'dianteiros' ? 'freie forte e faça zigue-zague' : 'acelere forte nas saídas de curva'} no último setor.`);
      else if (t > JANELA_PNEU[1]) add('ruim', `Pneus ${nome} quentes demais no início: ${graus}`, `Acima de ${JANELA_PNEU[1]} °C o pneu escorrega no fim da volta. Faça o último setor da volta de saída mais devagar.`);
      else add('bom', `Pneus ${nome} na temperatura certa: ${graus}`, `Dentro da janela de ${JANELA_PNEU[0]} a ${JANELA_PNEU[1]} °C.`);
    }
  }
  if (v.ersIni != null) {
    const pct = Math.round((v.ersIni / ERS_CHEIO) * 100);
    if (pct < 90) add('ruim', `Começou a volta com ${pct}% de bateria`, 'Na volta de saída, use o modo de recarga e não gaste bateria: a volta rápida deve começar com 100%.');
    else add('bom', `Bateria cheia no início (${pct}%)`, 'Boa preparação na volta de saída.');
  }
  if (v.ersFim != null && v.ersIni != null) {
    if (v.ersFim > 0.6) add('ruim', `Sobraram ${num(v.ersFim)} MJ de bateria no fim da volta`, 'Em volta rápida, a bateria deve chegar vazia na linha. Use o modo mais forte desde a saída da última curva da volta anterior.');
    else add('bom', 'Usou toda a bateria na volta', 'Chegou à linha com a bateria no fim.');
  }
  return itens.length ? itens : null;
}

/** Espalhamento do ritmo (ms), sem deixar um erro isolado pesar. */
export function constancia(tempos) {
  if (tempos.length < 4) return null;
  const m = mediana(tempos);
  return Math.round(1.48 * mediana(tempos.map((t) => Math.abs(t - m))));
}

// Cada ponto de dificuldade muda o ritmo da IA em cerca de 0,1% do tempo de volta. Estimativa, a calibrar com uso real.
const POR_PONTO = 0.001;

/** Dificuldade da sessão. Em alguns modos o jogo manda 0: aí vale a que o piloto informou. null = desconhecida. */
export const dificuldadeDe = (sessao) => sessao.dificuldadeIA || (sessao.dificuldadeInformada ?? null);

/** Nível de IA que deixa o meio do pelotão no seu ritmo. Sem a dificuldade atual, só diz quantos pontos mudar. */
export function nivelIA(sessao, minhasLimpas, corrida) {
  if (sessao.online || sessao.contraRelogio || !minhasLimpas.length) return null;
  const metrica = (tempos) => (corrida ? mediana(tempos) : Math.min(...tempos));
  const ias = Object.values(sessao.rivais ?? {}).filter((r) => r.ia)
    .map((r) => r.voltas.filter((v) => v.completa && !v.box && !v.sc && !(corrida && v.n === 1)).map((v) => v.tempo))
    .filter((t) => t.length >= (corrida ? 3 : 1)).map(metrica);
  if (ias.length < 5 || (corrida && minhasLimpas.length < 3)) return null;
  const meu = metrica(minhasLimpas), deles = mediana(ias);
  const pontos = Math.round((deles - meu) / (meu * POR_PONTO));
  // Em treino e classificação só há uma melhor volta de cada lado: não dá para testar.
  const p = corrida ? diferentes(minhasLimpas, ias, 50) : null;
  const passo = limitar(pontos, -15, 15); // mudança grande de uma vez costuma errar o alvo
  const atual = dificuldadeDe(sessao);
  const sugerido = atual === null ? null : limitar(atual + passo, 0, 110);
  // Tempo que o meio do pelotão deve fazer em cada nível, para comparar com o seu.
  const niveis = atual === null ? [] : [...new Set([atual - 10, atual, sugerido, atual + 10].filter((n) => n >= 0 && n <= 110))].sort((a, b) => a - b);
  return {
    atual, sugerido, passo, meu: Math.round(meu), meio: Math.round(deles), previsao: niveis.map((n) => ({ nivel: n, tempo: Math.round(deles * (1 - (n - atual) * POR_PONTO)) })), diferenca: Math.round(deles - meu), pontos, carros: ias.length, p, confianca: confiancaDoP(p),
    medida: corrida ? 'ritmo de corrida (mediana das voltas limpas)' : 'melhor volta',
  };
}

export const NIVEIS = {
  direcao: ['Assistência de direção', ['desligada', 'ligada']],
  freio: ['Assistência de frenagem', ['desligada', 'baixa', 'média', 'alta']],
  linha: ['Linha de corrida', ['desligada', 'só nas curvas', 'completa']],
  cambio: ['Câmbio', ['', 'manual', 'manual com sugestão', 'automático']],
  tracao: ['Controle de tração', ['desligado', 'médio', 'total']],
  ers: ['Bateria (ERS)', ['manual', 'automática']],
  drs: ['Asa móvel', ['manual', 'automática']],
  abs: ['Freio ABS', ['desligado', 'ligado']],
};
// Ordem em que vale a pena tirar: [item, valor a partir do qual o passo se aplica, valor seguinte, por quê]
const PASSOS = [
  ['direcao', 1, 0, 'Ela vira o carro por você e impede que você escolha a linha.'],
  ['freio', 1, 0, 'É a assistência que mais custa tempo: freia cedo e forte demais em todas as curvas.'],
  ['linha', 2, 1, 'Deixe a linha só nas curvas: nas retas ela não ajuda e tira a atenção das referências da pista.'],
  ['cambio', 3, 1, 'No manual você escolhe a marcha da curva e segura a tração na saída.'],
  ['tracao', 2, 1, 'No médio o carro acelera mais forte na saída; o pé precisa ser progressivo.'],
  ['ers', 1, 0, 'No manual você guarda bateria para atacar e defender.'],
  ['drs', 1, 0, 'É só apertar um botão na reta, e evita abrir a asa na hora errada.'],
  ['linha', 1, 0, 'Sem a linha, você passa a usar placas e zebras como referência de freada, que não mudam de lugar.'],
  ['tracao', 1, 0, 'Sem controle de tração, é onde se ganha mais tempo nas saídas de curva lenta.'],
  ['abs', 1, 0, 'Sem ABS dá para frear mais tarde, mas a roda trava se você não aliviar o pedal.'],
];

/**
 * Próxima assistência a desligar. Só recomenda o passo quando o ritmo já é regular.
 * @param uso { tracao, abs, ...sessao.assistencias }; `dp` constância em ms; `anuladas` fração de voltas anuladas
 */
export function assistencias(uso, dp, anuladas) {
  const conhecidas = Object.keys(NIVEIS).filter((k) => uso[k] != null);
  if (!conhecidas.length) return null;
  const pronto = dp != null && dp < 500 && anuladas <= 0.25;
  const pendentes = PASSOS.filter(([k, de]) => uso[k] != null && uso[k] >= de && !(k === 'linha' && de === 1 && uso.linha === 2) && !(k === 'tracao' && de === 1 && uso.tracao === 2));
  const [proximo] = pendentes;
  return {
    pronto, constancia: dp, anuladas,
    itens: conhecidas.map((k) => ({ nome: NIVEIS[k][0], atual: NIVEIS[k][1][uso[k]] ?? String(uso[k]), ligada: pendentes.some(([p]) => p === k) })),
    proximo: proximo ? { nome: NIVEIS[proximo[0]][0], de: NIVEIS[proximo[0]][1][uso[proximo[0]]], para: NIVEIS[proximo[0]][1][proximo[2]], motivo: proximo[3] } : null,
    motivoEspera: pronto ? null : dp == null ? 'Faça pelo menos 4 voltas limpas para o app medir a sua regularidade.'
      : dp >= 500 ? `Suas voltas ainda variam ±${num(dp / 1000, 2)} s. Chegue a menos de 0,5 s antes de tirar a próxima ajuda.` : 'Muitas voltas anuladas: acerte primeiro os limites de pista.',
  };
}
