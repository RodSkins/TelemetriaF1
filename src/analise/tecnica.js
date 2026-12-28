// Técnica de pedal e câmbio: como o piloto freia, acelera e troca de marcha, além de onde perde tempo.
import { PASSO } from './curvas.js';

const metros = (indices) => Math.round(indices * PASSO);
// Giro na troca, em relação ao giro máximo do motor. Ponto de partida, a calibrar com uso real.
const TROCA_CEDO = 0.85, TROCA_TARDE = 0.985;

/** Tempo rolando sem nenhum pedal (ms), no total e por curva. */
function inercia(g, mapa) {
  const livre = (i) => g.acel[i] < 0.05 && g.freio[i] < 0.05 && g.v[i] > 60;
  let total = 0;
  for (let i = 0; i < g.n - 1; i++) if (livre(i)) total += g.t[i + 1] - g.t[i];
  const curvas = mapa.curvas.map((c) => {
    let ms = 0;
    for (let i = c.segIni; i < Math.min(c.segFim, g.n - 1); i++) if (livre(i)) ms += g.t[i + 1] - g.t[i];
    return { n: c.n, nome: c.nome, ms: Math.round(ms) };
  });
  return { ms: Math.round(total), pct: (total / (g.t[g.n - 1] || 1)) * 100, curvas };
}

/** Formato de cada freada: quanto demora a chegar na força máxima e como o pedal é solto. */
function freadas(g, mapa) {
  const zonas = [];
  for (const c of mapa.curvas) {
    let ini = null, fim = null, pico = 0;
    for (let i = c.segIni; i <= Math.min(c.fim, g.n - 1); i++) {
      if (g.freio[i] > 0.1 && ini === null && i <= c.apice) ini = i;
      if (ini !== null && g.freio[i] > 0.05) { fim = i; pico = Math.max(pico, g.freio[i]); }
    }
    if (ini === null || pico < 0.5) continue;
    let chegou = ini, ultimoForte = ini;
    while (chegou < fim && g.freio[chegou] < pico * 0.9) chegou++;
    for (let i = ini; i <= fim; i++) if (g.freio[i] >= pico * 0.8) ultimoForte = i;
    zonas.push({
      n: c.n, nome: c.nome, pico, vMin: g.v[c.apice],
      lenta: g.v[ini] > 180 && metros(chegou - ini) >= 20, // sobe o pedal devagar com o carro ainda rápido
      brusca: g.v[c.apice] < 200 && fim - ultimoForte <= 1, // de quase tudo a nada em 5 m
    });
  }
  return zonas;
}

/** Curvas em que o piloto volta a tirar o pé depois de já ter começado a acelerar. */
function correcoes(g, mapa) {
  const lista = [];
  for (const c of mapa.curvas) {
    let min = c.ini;
    for (let i = c.ini; i <= Math.min(c.fim, g.n - 1); i++) if (g.v[i] < g.v[min]) min = i;
    let maior = 0;
    for (let i = min; i <= Math.min(c.segFim, g.n - 1); i++) {
      if (g.freio[i] > 0.1 && i > c.fim) break; // já é a freada seguinte
      if (maior >= 0.4 && g.acel[i] < maior - 0.25) { lista.push({ n: c.n, nome: c.nome }); break; }
      maior = Math.max(maior, g.acel[i]);
      if (maior >= 0.98) break;
    }
  }
  return lista;
}

function cambio(g, rpmMax) {
  if (!g.rpm) return null;
  const limite = rpmMax || Math.max(...g.rpm);
  const trocas = [];
  for (let i = 3; i < g.n - 1; i++) {
    if (g.marcha[i + 1] <= g.marcha[i] || g.marcha[i] < 1 || g.acel[i] < 0.8) continue;
    trocas.push(Math.max(g.rpm[i], g.rpm[i - 1], g.rpm[i - 2]) / limite);
  }
  if (trocas.length < 4) return null;
  return {
    trocas: trocas.length, giro: Math.round((trocas.reduce((a, b) => a + b, 0) / trocas.length) * 100),
    cedo: trocas.filter((x) => x < TROCA_CEDO).length, tarde: trocas.filter((x) => x >= TROCA_TARDE).length,
  };
}

const nomes = (lista) => lista.slice(0, 4).map((x) => x.nome).join(', ') + (lista.length > 4 ? ` e mais ${lista.length - 4}` : '');
const seg = (ms, casas = 1) => (ms / 1000).toFixed(casas).replace('.', ',');

/**
 * @param g grade da volta do piloto; `ref` grade da referência (pode não ter giro do motor)
 */
export function analisarTecnica(g, mapa, { ref = null, rpmMax = 0, cambioAutomatico = false } = {}) {
  const rola = inercia(g, mapa);
  const rolaRef = ref ? inercia(ref, mapa) : null;
  const zonas = freadas(g, mapa);
  const zonasRef = ref ? freadas(ref, mapa) : [];
  const bruscasRef = new Set(zonasRef.filter((z) => z.brusca).map((z) => z.n));
  const bruscas = zonas.filter((z) => z.brusca && !bruscasRef.has(z.n)); // se a referência faz igual, não é vício seu
  const lentas = zonas.filter((z) => z.lenta);
  const corrige = correcoes(g, mapa);
  const marchas = cambioAutomatico ? null : cambio(g, rpmMax);

  const dicas = [];
  const add = (peso, titulo, detalhe, acao) => dicas.push({ peso, titulo, detalhe, acao });
  const excesso = rolaRef ? rola.ms - rolaRef.ms : rola.ms - 0.03 * g.t[g.n - 1];
  if (excesso >= 300) {
    const piores = rola.curvas.map((c, i) => ({ ...c, ms: c.ms - (rolaRef?.curvas[i].ms ?? 0) })).filter((c) => c.ms >= 100).sort((a, b) => b.ms - a.ms);
    add(40 + excesso / 50, `Rola ${seg(rola.ms)} s por volta sem nenhum pedal`,
      `${rolaRef ? `A referência rola ${seg(rolaRef.ms)} s. ` : ''}${piores.length ? `Mais na ${nomes(piores)}.` : ''}`,
      'Emende freio e acelerador: ou está freando, ou está acelerando. Carro rolando não ganha tempo nem aderência.');
  }
  if (bruscas.length >= 2) {
    add(50 + bruscas.length * 3, `Solta o freio de uma vez em ${bruscas.length} curvas`, `${nomes(bruscas)}.`,
      'Alivie o pedal aos poucos enquanto vira o volante: a frente continua carregada e o carro aponta para o ápice.');
  }
  if (lentas.length >= 2) {
    add(45 + lentas.length * 3, `Demora para chegar na força máxima do freio em ${lentas.length} curvas`, `${nomes(lentas)}.`,
      'Bata forte no primeiro instante, quando o carro está rápido e tem mais pressão aerodinâmica. Depois vá aliviando.');
  }
  if (corrige.length >= 2) {
    add(42 + corrige.length * 3, `Tira o pé depois de começar a acelerar em ${corrige.length} curvas`, `${nomes(corrige)}.`,
      'Você acelera cedo demais e precisa corrigir. Espere o carro apontar para a saída e acelere uma vez só, em rampa.');
  }
  if (marchas?.cedo >= 3) {
    add(30 + marchas.cedo, `Troca de marcha cedo em ${marchas.cedo} de ${marchas.trocas} subidas`, `Em média você troca a ${marchas.giro}% do giro máximo.`,
      'Em aceleração plena, espere as luzes do volante chegarem ao fim antes de subir a marcha.');
  } else if (marchas?.tarde >= 3) {
    add(30 + marchas.tarde, `Bate no limite de giro em ${marchas.tarde} de ${marchas.trocas} subidas`, 'O motor para de empurrar quando chega no corte.',
      'Suba a marcha um instante antes, quando a última luz acender.');
  }
  return {
    inercia: { ms: rola.ms, pct: Number(rola.pct.toFixed(1)), refMs: rolaRef?.ms ?? null },
    freio: { zonas: zonas.length, bruscas: bruscas.length, lentas: lentas.length, pico: zonas.length ? Math.round((zonas.reduce((a, z) => a + z.pico, 0) / zonas.length) * 100) : null },
    acelerador: { correcoes: corrige.length },
    cambio: marchas,
    dicas: dicas.sort((a, b) => b.peso - a.peso).map(({ peso, ...d }) => d),
  };
}
