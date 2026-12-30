// Gráficos em SVG. Funções puras: recebem dados e devolvem texto.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const f1 = (x) => Math.round(x * 10) / 10;

export const CORES_PNEU = { 16: '#ef5350', 17: '#f5c542', 18: '#e8e8e8', 7: '#4cc35e', 8: '#4a9df0', 9: '#e8e8e8', 10: '#4a9df0', 15: '#4a9df0', 19: '#c77dff', 20: '#ef5350', 21: '#f5c542', 22: '#e8e8e8' };

export function marcas(min, max, alvo = 4) {
  const bruto = (max - min) / alvo || 1;
  const p = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= bruto);
  const lista = [];
  for (let v = Math.ceil(min / passo) * passo; v <= max + passo * 1e-6; v += passo) lista.push(Number(v.toFixed(6)));
  return lista;
}

export const MARGEM = { esq: 52, dir: 16, topo: 24, base: 22 };

/**
 * Linhas sobre um eixo X compartilhado.
 * series: [{ cor, y: number[] (null = falha) }]; x: number[]; faixas: [{ de, ate, texto }]
 */
export function linhas({ largura, altura, titulo, x, series, yMin, yMax, formatoY = String, formatoX = String, marcasY, marcasX, faixas = [], zero, pontos = [], inverter, base = true }) {
  const m = { ...MARGEM, base: base ? MARGEM.base : 6 };
  const todos = series.flatMap((s) => s.y).filter((v) => v !== null && Number.isFinite(v));
  if (!todos.length) return '';
  let lo = yMin ?? todos.reduce((a, b) => Math.min(a, b), Infinity), hi = yMax ?? todos.reduce((a, b) => Math.max(a, b), -Infinity);
  if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
  const x0 = x[0], x1 = x[x.length - 1] === x0 ? x0 + 1 : x[x.length - 1];
  const px = (v) => m.esq + ((v - x0) / (x1 - x0)) * (largura - m.esq - m.dir);
  const py = (v) => { const f = (v - lo) / (hi - lo); return m.topo + (inverter ? f : 1 - f) * (altura - m.topo - m.base); };
  const partes = [`<text class="forte" x="${m.esq}" y="14">${esc(titulo)}</text>`];
  for (const v of marcasY ?? marcas(lo, hi, altura < 110 ? 2 : 4)) {
    partes.push(`<line x1="${m.esq}" x2="${largura - m.dir}" y1="${f1(py(v))}" y2="${f1(py(v))}" stroke="var(--grade)"/><text x="${m.esq - 8}" y="${f1(py(v) + 4)}" text-anchor="end">${esc(formatoY(v))}</text>`);
  }
  let ultimo = -Infinity;
  for (const fx of faixas) {
    if (fx.ate < x0 || fx.de > x1) continue;
    const a = px(Math.max(x0, fx.de)), b = px(Math.min(x1, fx.ate));
    partes.push(`<rect x="${f1(a)}" y="${m.topo}" width="${f1(Math.max(1, b - a))}" height="${altura - m.topo - m.base}" fill="#fff" opacity=".05"/>`);
    const meio = (a + b) / 2;
    if (fx.texto && base && meio - ultimo > 18) { partes.push(`<text x="${f1(meio)}" y="${altura - 6}" text-anchor="middle">${esc(fx.texto)}</text>`); ultimo = meio; }
  }
  if (base && !faixas.length) {
    for (const v of marcasX ?? marcas(x0, x1, Math.max(2, Math.floor(largura / 110)))) partes.push(`<text x="${f1(px(v))}" y="${altura - 6}" text-anchor="middle">${esc(formatoX(v))}</text>`);
  }
  if (zero !== undefined && zero >= lo && zero <= hi) partes.push(`<line x1="${m.esq}" x2="${largura - m.dir}" y1="${f1(py(zero))}" y2="${f1(py(zero))}" stroke="var(--eixo)"/>`);
  for (const s of series) {
    let d = '', aberto = false;
    s.y.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) { aberto = false; return; }
      d += `${aberto ? 'L' : 'M'}${f1(px(x[i]))} ${f1(py(v))}`;
      aberto = true;
    });
    partes.push(`<path d="${d}" fill="none" stroke="${s.cor}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
  }
  for (const p of pontos) partes.push(`<circle cx="${f1(px(p.x))}" cy="${f1(py(p.y))}" r="5" fill="${p.cor}" stroke="var(--cartao)" stroke-width="2"/>`);
  return `<svg width="${largura}" height="${altura}" viewBox="0 0 ${largura} ${altura}" role="img" aria-label="${esc(titulo)}">${partes.join('')}</svg>`;
}

const mistura = (a, b, f) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * f)).join()})`;
/** Azul = mais rápido que a referência, cinza = igual, vermelho = perde tempo. */
export function corPerda(ms, limite) {
  const f = Math.min(1, Math.abs(ms) / limite);
  return mistura([110, 110, 110], ms > 0 ? [235, 98, 99] : [51, 140, 237], f < 0.12 ? 0 : f);
}

/** Desenho da pista pintado pela perda em cada trecho. */
export function mapaPista({ largura, altura, mapa, perdas, selecionada }) {
  const { x, z } = mapa.tracado;
  const min = (a) => a.reduce((p, q) => Math.min(p, q), Infinity), max = (a) => a.reduce((p, q) => Math.max(p, q), -Infinity);
  const [x0, x1, z0, z1] = [min(x), max(x), min(z), max(z)];
  const borda = 34;
  const e = Math.min((largura - 2 * borda) / (x1 - x0 || 1), (altura - 2 * borda) / (z1 - z0 || 1));
  const ox = (largura - (x1 - x0) * e) / 2, oz = (altura - (z1 - z0) * e) / 2;
  const X = (i) => f1(ox + (x[i] - x0) * e), Z = (i) => f1(oz + (z[i] - z0) * e);
  const caminho = (a, b) => { let d = ''; for (let i = a; i <= Math.min(b, x.length - 1); i++) d += `${i === a ? 'M' : 'L'}${X(i)} ${Z(i)}`; return d; };
  const limite = Math.max(100, ...Object.values(perdas).map(Math.abs));
  const partes = [`<path d="${caminho(0, x.length - 1)}Z" fill="none" stroke="#6e6e6e" stroke-width="5" stroke-linejoin="round"/>`];
  for (const c of mapa.curvas) {
    const perda = perdas[c.n] ?? 0;
    const sel = c.n === selecionada;
    partes.push(`<path data-curva="${c.n}" d="${caminho(c.segIni, c.segFim)}" fill="none" stroke="${corPerda(perda, limite)}" stroke-width="${sel ? 11 : 7}" stroke-linejoin="round" stroke-linecap="round"/>`);
    // Rótulo do lado de fora da curva: oposto ao meio da corda entre um ponto antes e um depois do ápice.
    const a = Math.max(0, c.apice - 10), b = Math.min(x.length - 1, c.apice + 10);
    const dx = x[c.apice] - (x[a] + x[b]) / 2, dz = z[c.apice] - (z[a] + z[b]) / 2, l = Math.hypot(dx, dz) || 1;
    partes.push(`<text class="${sel ? 'forte' : ''}" data-curva="${c.n}" x="${f1(X(c.apice) + (dx / l) * 19)}" y="${f1(Z(c.apice) + (dz / l) * 19 + 4)}" text-anchor="middle">${c.n}</text>`);
  }
  for (const c of mapa.curvas) partes.push(`<path data-curva="${c.n}" d="${caminho(c.segIni, c.segFim)}" fill="none" stroke="transparent" stroke-width="26" style="cursor:pointer"/>`);
  partes.push(`<circle cx="${X(0)}" cy="${Z(0)}" r="5" fill="var(--texto)" stroke="var(--cartao)" stroke-width="2"/>`);
  return `<svg width="${largura}" height="${altura}" viewBox="0 0 ${largura} ${altura}" role="img" aria-label="Mapa da pista com a perda de tempo por curva">${partes.join('')}</svg>`;
}

/** Mapa pequeno: a curva em destaque e, ao vivo, onde você está. O traçado só é montado uma vez por mapa. */
const tracados = new WeakMap();
export function miniMapa({ mapa, passo, curva, distancia }) {
  let base = tracados.get(mapa);
  if (!base) {
    const { x, z } = mapa.tracado;
    const [x0, x1, z0, z1] = [Math.min(...x), Math.max(...x), Math.min(...z), Math.max(...z)];
    const e = 100 / Math.max(x1 - x0, z1 - z0, 1);
    const ponto = (i) => { const k = Math.max(0, Math.min(x.length - 1, Math.round(i))); return [f1((x[k] - x0) * e + 8), f1((z[k] - z0) * e + 8)]; };
    const trecho = (a, b) => { let d = ''; for (let i = a; i < b; i += 3) d += `${d ? 'L' : 'M'}${ponto(i).join(' ')}`; return `${d}L${ponto(b).join(' ')}`; };
    base = { ponto, trecho, todo: `${trecho(0, x.length - 1)}Z`, l: f1((x1 - x0) * e + 16), a: f1((z1 - z0) * e + 16) };
    tracados.set(mapa, base);
  }
  const c = mapa.curvas.find((k) => k.n === curva), [ix, iy] = base.ponto(0);
  const eu = distancia >= 0 ? base.ponto(distancia / passo) : null;
  return `<svg class="mini-mapa" viewBox="0 0 ${base.l} ${base.a}" role="img" aria-label="${c ? `${esc(c.nome)} no mapa da pista` : 'Mapa da pista'}"><path d="${base.todo}" class="pista"/>
    ${c ? `<path d="${base.trecho(Math.max(0, c.ini - 6), c.fim + 4)}" class="destaque"/>` : ''}<circle cx="${ix}" cy="${iy}" r="2.6" class="largada"/>${eu ? `<circle cx="${eu[0]}" cy="${eu[1]}" r="4.6" class="eu"/>` : ''}</svg>`;
}

export function barraStints(stints) {
  const total = stints.reduce((s, x) => s + x.ate - x.de + 1, 0);
  return `<div class="stints" role="img" aria-label="${esc(stints.map((s) => `${s.nome} da volta ${s.de} à ${s.ate}`).join(', '))}">${stints.map((s) => {
    const n = s.ate - s.de + 1;
    return `<span style="flex:${n};background:${CORES_PNEU[s.composto] ?? '#999'}">${n / total > 0.14 ? `${esc(s.nome)} · ${n}` : n / total > 0.05 ? n : ''}</span>`;
  }).join('')}</div>`;
}

/** Barras a partir do zero: vermelho à direita perde tempo, azul à esquerda ganha. itens: [{ rotulo, sub, valor (ms), texto, dica, dados }] */
export function barrasZero(itens, { esquerda = 'ganha tempo', direita = 'perde tempo' } = {}) {
  const lim = Math.max(1, ...itens.map((x) => Math.abs(x.valor))), so = itens.every((x) => x.valor >= 0);
  return `<div class="bz ${so ? 'so-perda' : ''}">${so ? '' : `<div class="bz-eixo" aria-hidden="true"><span></span><span class="nota">${esquerda}</span><span class="nota">${direita}</span><span></span></div>`}${itens.map((x) => {
    const w = (Math.abs(x.valor) / lim) * 100, tag = x.dados ? 'button type="button"' : 'div';
    return `<${tag} class="bz-linha ${x.ativa ? 'ativa' : ''}" ${x.dados ?? ''} ${x.dica ? `data-dica="${esc(x.dica)}"` : ''}><span class="bz-nome">${esc(x.rotulo)}${x.sub ? ` <span class="nota">${esc(x.sub)}</span>` : ''}</span><span class="bz-esq" aria-hidden="true">${x.valor < 0 ? `<i style="width:${w}%"></i>` : ''}</span><span class="bz-dir" aria-hidden="true">${x.valor > 0 ? `<i style="width:${w}%"></i>` : ''}</span><span class="bz-valor num">${esc(x.texto)}</span></${x.dados ? 'button' : 'div'}>`;
  }).join('')}</div>`;
}

/** Uma coluna por volta, acima do zero quando perdeu tempo. itens: [{ n, valor, classe, dica, composto }]. O que passa do limite é cortado e leva o número. */
export function colunasVolta(itens, limite, rotulo) {
  return `<div class="colunas" role="group" aria-label="${esc(rotulo)}">${itens.map((x) => {
    const h = (Math.min(Math.abs(x.valor), limite) / limite) * 100, passou = Math.abs(x.valor) > limite;
    return `<button type="button" class="coluna ${x.classe}" data-volta="${x.n}" data-dica="${esc(x.dica)}" aria-label="${esc(x.dica)}"><span class="cima">${x.valor > 0 ? `${passou ? `<em>${esc(x.curto)}</em>` : ''}<i style="height:${h}%"></i>` : ''}</span><span class="baixo">${x.valor < 0 ? `<i style="height:${h}%"></i>` : ''}</span><b>${x.n}</b><i class="bolinha" style="background:${CORES_PNEU[x.composto] ?? '#999'}"></i></button>`;
  }).join('')}</div>`;
}

/** Trocas de pneu na escala das voltas; várias linhas com o mesmo `total` se comparam de cima a baixo. */
export function linhaStints(stints, total, texto = (s, n) => `${s.nome}, ${n} v`) {
  return `<div class="stints" role="img" aria-label="${esc(stints.map((s) => `${s.nome} da volta ${s.de} à ${s.ate}`).join(', '))}">${stints.map((s) => {
    const n = s.ate - s.de + 1;
    return `<span title="${esc(`${s.nome}: volta ${s.de} à ${s.ate}`)}" style="width:${(n / total) * 100}%;background:${CORES_PNEU[s.composto] ?? '#999'}">${n / total > 0.2 ? esc(texto(s, n)) : n / total > 0.06 ? n : ''}</span>`;
  }).join('')}</div>`;
}

/** Barra dividida em partes, com nome e porcentagem embaixo. itens: [{ nome, pct, cor }] */
export function barraPartes(itens, rotulo) {
  return `<div class="bp" role="img" aria-label="${esc(`${rotulo}: ${itens.map((x) => `${x.nome} ${Math.round(x.pct)}%`).join(', ')}`)}"><div class="bp-barra">${itens.map((x) => `<i style="flex:${Math.max(x.pct, 0.5)};background:${x.cor}"></i>`).join('')}</div><ul class="bp-legenda">${itens.map((x) => `<li><i style="background:${x.cor}"></i>${esc(x.nome)} <b class="num">${Math.round(x.pct)}%</b></li>`).join('')}</ul></div>`;
}
