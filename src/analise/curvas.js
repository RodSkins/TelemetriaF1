// Grade por distância e detecção automática das curvas a partir do traçado.
import { media } from './util.js';

export const PASSO = 5; // metros
const POR_DEGRAU = new Set(['marcha', 'fora', 'zebra', 'asa', 'modo']);

/** Converte amostras no tempo em valores a cada 5 m, para comparar voltas ponto a ponto. */
export function reamostrar(amostras, comprimento, tempo) {
  const n = Math.floor(comprimento / PASSO) + 1;
  const { d } = amostras;
  const grade = { n, passo: PASSO, comprimento, tempo };
  for (const c of Object.keys(amostras)) {
    if (c === 'd') continue;
    const orig = amostras[c];
    const saida = new Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const alvo = i * PASSO;
      while (j < d.length - 1 && d[j + 1] < alvo) j++;
      const a = j, b = Math.min(j + 1, d.length - 1);
      if (alvo <= d[0]) saida[i] = c === 't' ? (orig[0] * alvo) / (d[0] || 1) : orig[0];
      else if (alvo >= d[d.length - 1]) {
        const ult = d.length - 1;
        const f = (alvo - d[ult]) / (comprimento - d[ult] || 1);
        saida[i] = c === 't' && tempo ? orig[ult] + Math.max(0, tempo - orig[ult]) * f : orig[ult];
      } else {
        const f = (alvo - d[a]) / (d[b] - d[a] || 1);
        saida[i] = POR_DEGRAU.has(c) ? orig[f < 0.5 ? a : b] : orig[a] + (orig[b] - orig[a]) * f;
      }
    }
    grade[c] = saida;
  }
  // Dos adversários o jogo só manda posição e velocidade, ~2 vezes por segundo: os pedais vêm zerados.
  if (amostras.acel && !amostras.acel.some((x) => x > 0) && !amostras.freio.some((x) => x > 0)) grade.semPedais = true;
  return grade;
}

/** Vezes em que o carro saiu mesmo da pista na volta: 3 rodas fora, ou 2 por meio segundo. Raspar a borda não conta. */
export const saiuMesmo = (rodas, ms) => (rodas >= 3 && ms >= 150) || (rodas >= 2 && ms >= 500);
export function saidasDePista(g) {
  const lista = [];
  if (!g.fora) return lista;
  let s = null;
  for (let i = 0; i < g.n; i++) {
    if (g.fora[i] < 2) continue;
    if (s && i - s.fim <= 3) { s.fim = i; s.rodas = Math.max(s.rodas, g.fora[i]); } else lista.push((s = { ini: i, fim: i, rodas: g.fora[i] }));
  }
  return lista.map((x) => ({ ...x, ms: Math.round(g.t[Math.min(g.n - 1, x.fim + 1)] - g.t[x.ini]) })).filter((x) => saiuMesmo(x.rodas, x.ms));
}

/** Como reconhecer cada curva sem saber o número dela. */
export function descreverCurvas(mapa) {
  const { curvas, comprimento } = mapa;
  return curvas.map((c, i) => {
    const reta = i ? (c.ini - curvas[i - 1].fim) * PASSO : null; // antes da primeira vem a reta dos boxes
    const parte = (c.apice * PASSO) / comprimento;
    const onde = !i ? 'a primeira da volta' : i === curvas.length - 1 ? 'a última da volta'
      : reta >= 300 ? 'no fim de uma reta' : reta <= 60 ? 'colada na curva anterior' : `no ${parte < 1 / 3 ? 'começo' : parte < 2 / 3 ? 'meio' : 'fim'} da volta`;
    const tipo = c.giro >= 150 ? 'retorno fechado' : c.velApice < 120 ? 'lenta' : c.velApice < 200 ? 'média' : 'rápida';
    return { n: c.n, onde, tipo, reta, metros: c.ini * PASSO };
  });
}

const anguloCurto = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function curvatura(g) {
  const { n, x, z } = g;
  const em = (a, i) => a[Math.min(n - 1, Math.max(0, i))];
  const rumo = Array.from({ length: n }, (_, i) => Math.atan2(em(z, i + 2) - em(z, i - 2), em(x, i + 2) - em(x, i - 2)));
  const k = rumo.map((_, i) => anguloCurto(em(rumo, i + 2) - em(rumo, i - 2)) / (4 * PASSO));
  return k.map((_, i) => media(k.slice(Math.max(0, i - 2), i + 3)));
}

const CURVA_MIN = 0.003; // 1/raio: raio abaixo de ~330 m
const GIRO_MIN = 0.2; // rad (~11°)

/** Devolve as curvas numeradas em ordem e os trechos da volta que pertencem a cada uma. */
export function detectarCurvas(g) {
  const k = curvatura(g);
  const regioes = [];
  let atual = null;
  for (let i = 0; i < g.n; i++) {
    const s = Math.abs(k[i]) > CURVA_MIN ? Math.sign(k[i]) : 0;
    if (s && atual && atual.s === s && i - atual.fim <= 6) atual.fim = i;
    else if (s) regioes.push((atual = { s, ini: i, fim: i }));
  }
  const curvas = regioes
    .map((r) => {
      let giro = 0, apice = r.ini;
      for (let i = r.ini; i <= r.fim; i++) {
        giro += Math.abs(k[i]) * PASSO;
        if (g.v[i] < g.v[apice]) apice = i;
      }
      return { ...r, giro, apice };
    })
    .filter((r) => r.giro >= GIRO_MIN);
  if (!curvas.length) return null;

  const segmentos = curvas.map((c, i) => {
    const antes = i ? curvas[i - 1].fim : 0;
    let freada = null;
    for (let j = Math.max(antes, c.ini - 80); j <= c.apice; j++) if (g.freio[j] > 0.1) { freada = j; break; }
    // O trecho começa 80 m antes da freada, mas os primeiros 30 m após uma curva ainda são saída dela.
    const alvo = freada ?? c.ini;
    return Math.max(antes + 1, Math.min(alvo, Math.max(alvo - 80 / PASSO, antes + 6)));
  });
  // O volante diz para que lado a pista vira; se o desenho disser o contrário, o eixo do jogo está espelhado.
  let concorda = 0;
  for (const c of curvas) for (let i = c.ini; i <= c.fim; i++) concorda += k[i] * g.vol[i];
  return {
    comprimento: g.comprimento, espelhado: concorda < 0,
    reta: { ini: 0, fim: segmentos[0] },
    curvas: curvas.map((c, i) => ({
      n: i + 1, nome: `Curva ${i + 1}`,
      lado: media(g.vol.slice(c.ini, c.fim + 1)) < 0 ? 'esquerda' : 'direita', // volante negativo = esquerda
      ini: c.ini, apice: c.apice, fim: c.fim, segIni: segmentos[i], segFim: segmentos[i + 1] ?? g.n - 1,
      velApice: Math.round(g.v[c.apice]), giro: Math.round((c.giro * 180) / Math.PI),
    })),
  };
}
