export const media = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
export function mediana(a) {
  if (!a.length) return null;
  const o = [...a].sort((x, y) => x - y);
  const m = o.length >> 1;
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
}
export function desvio(a) {
  if (a.length < 2) return 0;
  const m = media(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
}
export const limitar = (x, min, max) => Math.min(max, Math.max(min, x));
/** 1234 -> "1,23" */
export const seg = (ms, casas = 2) => (ms / 1000).toFixed(casas).replace('.', ',');
export function tempoVolta(ms) {
  if (!ms) return '–';
  const m = Math.floor(ms / 60000);
  return `${m}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0')}`;
}
