// Testes de significância. p = chance de o acaso, sozinho, mostrar uma diferença deste tamanho ou maior.
import { desvio, media } from './util.js';

export const SIGNIFICATIVO = 0.05, FORTE = 0.01;
export const confiancaDoP = (p) => (p === null || p === undefined || !(p < SIGNIFICATIVO) ? 'baixa' : p < FORTE ? 'alta' : 'media');
export const textoP = (p) => (p < 0.001 ? 'p < 0,001' : `p = ${p.toFixed(p < 0.1 ? 3 : 2).replace('.', ',')}`);

const LN_GAMA = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
function lnGama(x) {
  const t = x + 5.5, soma = LN_GAMA.reduce((s, c, i) => s + c / (x + 1 + i), 1.000000000190015);
  return (x + 0.5) * Math.log(t) - t + Math.log((2.5066282746310005 * soma) / x);
}
/** Beta incompleta regularizada, por fração contínua (Lentz). */
function beta(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - beta(1 - x, b, a);
  const naoZero = (v) => (Math.abs(v) < 1e-300 ? 1e-300 : v);
  let c = 1, d = 1 / naoZero(1 - ((a + b) * x) / (a + 1)), h = d;
  for (let m = 1; m <= 300; m++) {
    for (const k of [(m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)), (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1))]) {
      d = 1 / naoZero(1 + k * d);
      c = naoZero(1 + k / c);
      h *= d * c;
    }
    if (Math.abs(d * c - 1) < 1e-12) break;
  }
  return (Math.exp(lnGama(a + b) - lnGama(a) - lnGama(b) + a * Math.log(x) + b * Math.log(1 - x)) * h) / a;
}
/** Chance de um t de Student com `gl` graus de liberdade passar de `t`. */
export function caudaT(t, gl) {
  const p = beta(gl / (gl + t * t), gl / 2, 0.5) / 2;
  return t >= 0 ? p : 1 - p;
}

/** A média de `a` é maior que a de `b`? (Welch, um lado.) `piso` = menor desvio que a medição permite. */
export function maiorQue(a, b, piso = 0) {
  if (a.length < 2 || b.length < 2) return null;
  const va = Math.max(desvio(a), piso) ** 2 / a.length, vb = Math.max(desvio(b), piso) ** 2 / b.length;
  if (!(va + vb)) return null;
  return caudaT((media(a) - media(b)) / Math.sqrt(va + vb), (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1)));
}
/** As médias são diferentes? (Welch, dois lados.) */
export function diferentes(a, b, piso = 0) {
  const p = maiorQue(a, b, piso);
  return p === null ? null : Math.min(1, 2 * Math.min(p, 1 - p));
}
/** `a` fica acima de um único valor medido? A incerteza desse valor também conta: ele pode ter sido sorte. */
export function acimaDeUm(a, valor, piso = 0) {
  const d = Math.max(desvio(a), piso);
  return a.length < 3 || !d ? null : caudaT((media(a) - valor) / (d * Math.sqrt(1 + 1 / a.length)), a.length - 1);
}
/** A média de `a` passa de um limite fixo? */
export function acimaDoLimite(a, limite, piso = 0) {
  const d = Math.max(desvio(a), piso);
  return a.length < 3 || !d ? null : caudaT(((media(a) - limite) / d) * Math.sqrt(a.length), a.length - 1);
}
/** Correlação positiva `r` em `n` pares. */
export const daCorrelacao = (r, n) => (r === null || n < 4 ? null : r >= 1 ? 0 : caudaT(r * Math.sqrt((n - 2) / (1 - r * r)), n - 2));

/** Correção de Holm: testar 14 curvas de uma vez daria quase sempre uma "prova" por acaso. null = não testado. */
export function holm(ps) {
  const ordem = ps.map((p, i) => [p, i]).filter(([p]) => p !== null).sort((a, b) => a[0] - b[0]), saida = ps.map(() => null);
  let maior = 0;
  ordem.forEach(([p, i], k) => { saida[i] = maior = Math.max(maior, Math.min(1, p * (ordem.length - k))); });
  return saida;
}
