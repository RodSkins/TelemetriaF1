import { CORES_PNEU, MARGEM, barraStints, esc, linhas, mapaPista } from './graficos.js';
import { ordenarVozes, textoFalado } from './fala.js';

const $ = (s, raiz = document) => raiz.querySelector(s);
const conteudo = $('#conteudo'), dica = $('#dica');
const est = { aba: null, id: null, sessoes: [], volta: '', ref: 'auto', curva: null, conexao: null, quadro: null, debrief: null, estrategia: null, voltasPlano: 20, pedido: 0 };

const tempo = (ms) => (ms ? `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0')}` : '–');
const num = (x, casas = 0) => (x == null ? '–' : x.toFixed(casas).replace('.', ','));
const dif = (ms, casas = 3) => {
  if (ms == null) return '–';
  const zero = Math.abs(ms) / 1000 < 0.5 * 10 ** -casas;
  return `${zero ? '' : ms > 0 ? '+' : '−'}${num(Math.abs(ms) / 1000, casas)}`;
};
const classeDif = (ms) => (ms > 0 ? 'ruim' : ms < 0 ? 'bom' : '');
const vazio = (titulo, texto) => `<div class="vazio"><b>${esc(titulo)}</b>${esc(texto)}</div>`;
const quadroNum = (rotulo, valor, extra = '', classe = '') => `<div class="cartao c3"><div class="rotulo">${esc(rotulo)}</div><div class="numero ${classe}">${valor}</div><div class="nota">${extra}</div></div>`;
const larguraDe = (el) => Math.max(280, Math.floor(el.clientWidth || 800));

async function api(caminho, corpo) {
  const r = await fetch(`/api/${caminho}`, corpo && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const dados = await r.json();
  if (!r.ok) throw new Error(dados.erro ?? 'Falha na comunicação com o app');
  return dados;
}

// ---------- Navegação ----------
function abrirAba(aba) {
  est.aba = aba;
  for (const b of document.querySelectorAll('nav [data-aba]')) b.setAttribute('aria-selected', b.dataset.aba === aba);
  dica.hidden = true;
  desenhar();
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-aba]'); if (b) abrirAba(b.dataset.aba); });
$('#sessao').addEventListener('change', (e) => { est.id = e.target.value; est.volta = ''; est.curva = null; desenhar(); });

async function carregarSessoes(selecionar) {
  est.sessoes = await api('sessoes');
  if (selecionar && est.sessoes.some((s) => s.id === selecionar)) est.id = selecionar;
  if (!est.sessoes.some((s) => s.id === est.id)) est.id = est.sessoes[0]?.id ?? null;
  $('#sessao').innerHTML = est.sessoes.map((s) => {
    const quando = new Date(s.inicio).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    return `<option value="${esc(s.id)}" ${s.id === est.id ? 'selected' : ''}>${esc(`${s.pista} · ${s.tipo} · ${quando} · ${s.voltas} voltas${s.melhor ? ` · ${tempo(s.melhor)}` : ''}`)}</option>`;
  }).join('') || '<option>Nenhuma sessão gravada</option>';
}

const telas = { vivo: telaVivo, voltas: telaVoltas, acerto: telaAcerto, corrida: telaCorrida, estrategia: telaEstrategia, conexao: telaConexao };
async function desenhar() {
  const pedido = ++est.pedido, aba = est.aba;
  conteudo.classList.add('carregando');
  try {
    if (!est.id && !['vivo', 'conexao'].includes(aba)) conteudo.innerHTML = vazio('Nenhuma volta gravada ainda', 'Conecte o jogo na aba Conexão e complete uma volta.');
    else await telas[aba](() => pedido === est.pedido);
  } catch (e) {
    if (pedido === est.pedido) conteudo.innerHTML = vazio('Não foi possível carregar', e.message);
  } finally {
    if (pedido === est.pedido) conteudo.classList.remove('carregando');
  }
}

// ---------- Ao vivo ----------
const RODAS = [[2, 'Diant. esq.'], [3, 'Diant. dir.'], [0, 'Tras. esq.'], [1, 'Tras. dir.']];
const nivel = (x, aviso, critico) => (x >= critico ? 'critico' : x >= aviso ? 'aviso' : '');
const medidor = (pct, classe = '') => `<div class="medidor ${classe}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></div>`;

function telaVivo() {
  conteudo.innerHTML = `<div id="alertas"></div><div class="grade"><div class="c8"><div class="grade" id="painel"></div></div>
    <div class="c4"><div class="cartao" id="engenheiro"></div></div></div>`;
  pintarVivo(); pintarEngenheiro();
}
function pintarVivo() {
  const painel = $('#painel');
  if (!painel) return;
  const q = est.quadro;
  if (!q) { painel.innerHTML = `<div class="c12">${vazio('Aguardando o jogo', 'Entre na pista com a telemetria ligada. A aba Conexão mostra o passo a passo.')}</div>`; return; }
  const p = q.proxima;
  painel.innerHTML = `
    <div class="cartao c6"><div class="rotulo">Diferença para ${esc(q.refNome ?? 'a referência')}</div>
      <div class="heroi ${classeDif(q.delta)}">${q.delta == null ? '–' : dif(q.delta, 2)}</div>
      <div class="nota">${q.delta == null ? 'Aparece depois da primeira volta limpa' : q.delta > 0 ? 'atrás da referência' : 'à frente da referência'}${q.invalida ? ' · <span class="ruim">volta anulada</span>' : ''}</div></div>
    <div class="cartao c6"><div class="rotulo">Próxima curva</div>
      <div class="numero">${p ? `${esc(p.nome)} <span class="rotulo">à ${esc(p.lado)}</span>` : '–'}</div>
      <div>${!p ? '' : p.semFreio ? 'Sem freio' : p.freadaEm > 0 ? `Freie em <b>${p.freadaEm} m</b>` : '<b>Freie</b>'}${p ? ` · ${p.marcha}ª · mínima de ${p.vMin} km/h` : ''}</div></div>
    ${quadroNum(`Volta${q.totalVoltas ? ` de ${q.totalVoltas}` : ''}`, q.numVolta, `Agora ${tempo(q.tempo)}`)}
    ${quadroNum('Posição', `P${q.posicao}`, q.gapFrente ? `${num(q.gapFrente / 1000, 1)} s para o da frente` : q.posicao === 1 ? 'na frente' : '')}
    ${quadroNum('Última volta', tempo(q.ultima), `Melhor ${tempo(q.melhor)}`)}
    ${quadroNum('Combustível', q.combustivel == null ? '–' : `${q.combustivel >= 0 ? '+' : '−'}${num(Math.abs(q.combustivel), 1)}`, 'voltas além do necessário', q.combustivel < 0 ? 'ruim' : '')}
    <div class="cartao c6"><div class="linha"><div><span class="numero">${q.velocidade}</span> <span class="rotulo">km/h</span></div>
      <div><span class="rotulo">marcha</span> <span class="numero">${q.marcha === 0 ? 'N' : q.marcha < 0 ? 'R' : q.marcha}</span></div></div>
      <div class="pedais"><span class="rotulo">Acelerador</span>${medidor(q.acel * 100)}<span>${Math.round(q.acel * 100)}%</span>
        <span class="rotulo">Freio</span>${medidor(q.freio * 100, q.freio > 0 ? 'critico' : '')}<span>${Math.round(q.freio * 100)}%</span>
        <span class="rotulo">Bateria</span>${medidor((q.ers ?? 0) * 100)}<span>${Math.round((q.ers ?? 0) * 100)}%</span></div></div>
    <div class="cartao c6"><div class="linha"><span class="rotulo">Pneus: ${esc(q.composto ?? '–')}, ${q.idadePneu ?? 0} voltas</span></div>
      <div class="pneus">${RODAS.map(([i, nome]) => { const g = q.desgaste?.[i] ?? 0; return `<div><div class="linha"><span class="rotulo">${nome}</span><b>${q.tempInt[i]} °C</b></div>${medidor(100 - g, nivel(g, 45, 70))}<span class="nota">${Math.round(g)}% gasto</span></div>`; }).join('')}</div></div>`;
}
function pintarEngenheiro() {
  const el = $('#engenheiro');
  if (!el) return;
  const d = est.debrief;
  const e = est.estrategia;
  el.innerHTML = `<h2>Engenheiro</h2>${d ? `<p>Volta ${d.volta}: <b>${tempo(d.tempo)}</b> <span class="${classeDif(d.tempo - d.referencia.tempo)}">${dif(d.tempo - d.referencia.tempo)}</span>${d.valida ? '' : ' <span class="ruim">(anulada)</span>'}</p>
    <ul class="lista">${d.trechos.map(itemTrecho).join('') || '<li>Nada relevante a corrigir nesta volta.</li>'}</ul>` : '<p class="nota">O recado aparece ao fim de cada volta completa.</p>'}
    ${e?.aoVivo && e.planos[0] ? `<h2 style="margin-top:16px">Plano de paradas</h2>${barraStints(e.planos[0].stints)}<p>${textoParadas(e.planos[0])}</p>${e.seParar ? `<p class="nota">Parando agora, volta em P${e.seParar.posicao}.</p>` : ''}` : ''}`;
  const alertas = $('#alertas');
  if (alertas) alertas.innerHTML = (e?.aoVivo ? e.alertas : []).map(cartaoAlerta).join('');
}
const cartaoAlerta = (a) => `<div class="cartao alerta ${a.nivel}" style="margin-bottom:14px"><b>${a.nivel === 'alto' ? 'Urgente' : 'Atenção'}:</b> ${esc(a.texto)}</div>`;
const itemTrecho = (t) => `<li><div class="linha"><b>${esc(t.nome)}</b><span class="ruim">${dif(t.perda, 2)} s</span></div>
  ${t.causas[0] ? `<div>${esc(t.causas[0].titulo)}</div><div class="nota">${esc(t.causas[0].detalhe)}</div><p class="acao">${esc(t.causas[0].acao)}</p>` : ''}</li>`;

// ---------- Voltas e curvas ----------
async function telaVoltas(vigente) {
  const a = await api(`analise?${new URLSearchParams({ id: est.id, volta: est.volta, ref: est.ref })}`);
  if (!vigente()) return;
  const opVoltas = a.voltas.filter((v) => v.completa).map((v) => `<option value="${v.numero}" ${v.numero === a.volta ? 'selected' : ''}>Volta ${v.numero} · ${tempo(v.tempo)}${v.limpa ? '' : v.box ? ' · box' : v.valida ? '' : ' · anulada'}</option>`).join('');
  const nomesRef = [['auto', 'Automática', true], ['rival', 'Adversário mais rápido', a.referencias?.rival], ['historica', 'Seu recorde na pista', a.referencias?.historica], ['ideal', 'Sua volta ideal', a.referencias?.ideal]];
  const filtros = opVoltas ? `<div class="filtros"><label>Volta analisada<select id="fVolta">${opVoltas}</select></label>
    <label>Comparar com<select id="fRef">${nomesRef.map(([v, n, ok]) => `<option value="${v}" ${v === est.ref ? 'selected' : ''} ${ok ? '' : 'disabled'}>${n}</option>`).join('')}</select></label></div>` : '';
  if (a.vazio) { conteudo.innerHTML = filtros + vazio('Ainda não dá para comparar', a.vazio) + `<div class="cartao">${tabelaVoltas(a)}</div>`; ligarFiltros(); return; }

  const v = a.voltas.find((x) => x.numero === a.volta);
  const delta = v.tempo - a.referencia.tempo;
  const porCurva = Object.fromEntries(a.comparacao.trechos.map((t) => [t.n, t]));
  const topo = a.prioridades.filter((p) => p.perda >= 30 && p.causa).slice(0, 3);
  const ganho = topo.reduce((s, p) => s + p.perda, 0);
  const diferenteOficial = a.mapa.oficiais && a.mapa.oficiais !== a.mapa.curvas.length;
  conteudo.innerHTML = `${filtros}<div class="grade">
    ${quadroNum(`Volta ${v.numero}`, tempo(v.tempo), `Setores ${[v.s1, v.s2, v.s3].map((s) => num(s / 1000, 3)).join(' · ')}`)}
    ${quadroNum('Referência', tempo(a.referencia.tempo), esc(a.referencia.nome))}
    ${quadroNum('Diferença', `${dif(delta)} s`, delta > 0 ? 'a recuperar' : 'você está na frente', classeDif(delta))}
    ${quadroNum('Sua volta ideal', tempo(a.ideal), a.ideal ? 'somando o seu melhor em cada trecho' : 'precisa de duas voltas limpas')}
    <section class="cartao c5"><h2>Onde melhorar primeiro</h2>
      ${topo.length ? `<p class="nota">Pela mediana das suas voltas limpas. Corrigindo ${topo.length === 1 ? 'esta curva' : `estas ${topo.length} curvas`}: até ${num(ganho / 1000, 2)} s por volta.</p>
      <ol class="lista">${topo.map((p) => `<li><div class="linha"><button class="link" data-curva="${p.n}"><b>${esc(p.nome)}</b></button><span class="ruim">${dif(p.perda, 2)} s</span></div>
        <div>${esc(p.causa.titulo)} <span class="nota">(em ${p.causa.vezes} de ${p.voltas} voltas)</span></div><p class="acao">${esc(p.causa.acao)}</p></li>`).join('')}</ol>` : '<p>Nenhuma curva com perda relevante contra esta referência.</p>'}</section>
    <section class="cartao c7"><h2>Mapa da volta ${v.numero}</h2>
      <div class="legenda"><span><i style="background:#eb6263"></i>perde tempo</span><span><i style="background:#6e6e6e"></i>igual</span><span><i style="background:var(--voce)"></i>ganha tempo</span><span>Clique em uma curva para ampliar</span></div><div id="mapa"></div></section>
    <section class="cartao c12"><div class="linha"><h2 id="tituloGraf"></h2><button id="inteira" hidden>Ver volta inteira</button></div>
      <div class="legenda"><span><i style="background:var(--voce)"></i>Você (volta ${v.numero})</span><span><i style="background:var(--ref)"></i>${esc(a.graficos.refNome)}</span></div>
      <div class="graficos" id="graf" tabindex="0" aria-label="Gráficos da volta. Use as setas para percorrer."></div><div id="detalhe"></div></section>
    <section class="cartao c12"><h2>Todas as curvas</h2>
      ${diferenteOficial ? `<p class="nota">O app detectou ${a.mapa.curvas.length} curvas pelo traçado e a pista tem ${a.mapa.oficiais} oficiais: curvas coladas viram uma só. Ajuste os nomes se quiser.</p>` : ''}
      <div class="rolagem"><table><thead><tr><th>Curva</th><th class="n">Nesta volta</th><th class="n">Mediana</th><th class="n">Variação</th><th class="n">Mínima (ref.)</th><th>Causa principal</th><th></th></tr></thead><tbody>
      ${[...a.prioridades].sort((x, y) => x.n - y.n).map((p) => { const t = porCurva[p.n]; const c = t.causas[0] ?? p.causa; return `<tr data-curva="${p.n}"><td><button class="link">${esc(p.nome)}</button> <span class="nota">${p.lado}</span></td>
        <td class="n ${classeDif(t.perda)}">${dif(t.perda)}</td><td class="n">${dif(p.perda)}</td><td class="n">±${num(p.variacao / 1000, 2)}${p.inconstante ? ' <span class="selo medio">irregular</span>' : ''}</td>
        <td class="n">${t.voce.vMin} (${t.referencia.vMin})</td><td class="livre">${c ? esc(c.titulo) : '–'}</td><td><button class="link" data-renomear="${p.n}">renomear</button></td></tr>`; }).join('')}
      </tbody></table></div><p style="margin-top:10px"><button id="recalcular">Detectar as curvas de novo</button></p></section>
    <section class="cartao c12"><h2>Voltas da sessão</h2>${tabelaVoltas(a)}</section></div>`;
  ligarFiltros();
  const pintar = () => { pintarMapa(a, porCurva); pintarGraficos(a, porCurva); };
  pintar();
  est.repintar = pintar;
  const escolher = (n) => { est.curva = est.curva === n ? null : n; pintar(); $('#graf').scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  $('#mapa').addEventListener('click', (e) => { const c = e.target.closest('[data-curva]'); if (c) escolher(Number(c.dataset.curva)); });
  $('#inteira').onclick = () => { est.curva = null; pintar(); };
  $('#recalcular').onclick = async () => { await api('recalcular-curvas', { pista: a.sessao.pistaId }); est.curva = null; desenhar(); };
  for (const el of conteudo.querySelectorAll('tr[data-curva], ol [data-curva]')) el.addEventListener('click', async (e) => {
    const r = e.target.closest('[data-renomear]');
    if (!r) return escolher(Number(el.dataset.curva));
    const atual = a.mapa.curvas.find((c) => c.n === Number(r.dataset.renomear));
    const nome = prompt('Nome da curva', atual.nome);
    if (nome === null) return;
    try { await api('curva', { pista: a.sessao.pistaId, n: atual.n, nome }); desenhar(); } catch (erro) { alert(erro.message); }
  });
}
function ligarFiltros() {
  $('#fVolta')?.addEventListener('change', (e) => { est.volta = e.target.value; desenhar(); });
  $('#fRef')?.addEventListener('change', (e) => { est.ref = e.target.value; desenhar(); });
  for (const tr of conteudo.querySelectorAll('tr[data-volta]')) tr.addEventListener('click', () => { est.volta = tr.dataset.volta; desenhar(); scrollTo(0, 0); });
}
const tabelaVoltas = (a) => `<div class="rolagem"><table><thead><tr><th>Volta</th><th class="n">Tempo</th><th class="n">S1</th><th class="n">S2</th><th class="n">S3</th><th>Pneu</th><th class="n">Desgaste</th><th class="n">Máxima</th><th>Situação</th></tr></thead><tbody>${a.voltas.map((v) => `
  <tr ${v.completa ? `data-volta="${v.numero}"` : ''} class="${v.numero === a.volta ? 'atual' : ''}"><td>${v.completa ? `<button class="link">${v.numero}</button>` : v.numero}</td><td class="n">${tempo(v.tempo)}</td>${[v.s1, v.s2, v.s3].map((s) => `<td class="n">${s ? num(s / 1000, 3) : '–'}</td>`).join('')}
  <td>${esc(v.nomeComposto)} (${v.idadePneu ?? 0} v)</td><td class="n">${v.desgasteFim ? `${Math.round(Math.max(...v.desgasteFim))}%` : '–'}</td><td class="n">${v.velMax} km/h</td>
  <td>${[!v.completa && 'incompleta', v.box && 'box', v.largada && 'largada', v.sc && 'safety car', !v.valida && 'anulada', v.flashback && 'flashback'].filter(Boolean).join(', ') || 'limpa'}</td></tr>`).join('')}</tbody></table></div>`;

function pintarMapa(a, porCurva) {
  const el = $('#mapa');
  if (!el) return;
  el.innerHTML = mapaPista({ largura: larguraDe(el), altura: 380, mapa: a.mapa, perdas: Object.fromEntries(Object.values(porCurva).map((t) => [t.n, t.perda])), selecionada: est.curva });
}
function pintarGraficos(a, porCurva) {
  const el = $('#graf');
  if (!el) return;
  const { voce, ref } = a.graficos;
  const curva = a.mapa.curvas.find((c) => c.n === est.curva);
  const n = voce.t.length;
  const ini = curva ? Math.max(0, curva.segIni - 6) : 0, fim = curva ? Math.min(n, curva.segFim + 7) : n;
  const corte = (y) => y.slice(ini, fim);
  const x = Array.from({ length: fim - ini }, (_, i) => (i + ini) * a.passo);
  const base0 = curva ? voce.t[ini] - ref.t[ini] : 0;
  const delta = corte(voce.t).map((t, i) => (t - ref.t[i + ini] - base0) / 1000);
  const faixas = a.mapa.curvas.map((c) => ({ de: c.ini * a.passo, ate: c.fim * a.passo, texto: String(c.n) }));
  const comum = { largura: larguraDe(el), x, base: false, faixas };
  const dupla = (y) => [{ cor: 'var(--ref)', y: corte(ref[y]) }, { cor: 'var(--voce)', y: corte(voce[y]) }];
  const pct = (v) => `${Math.round(v * 100)}%`;
  el.innerHTML = [
    linhas({ ...comum, altura: 130, titulo: 'Diferença acumulada (s): subindo, você perde tempo', series: [{ cor: 'var(--voce)', y: delta }], zero: 0, formatoY: (v) => num(v, 2) }),
    linhas({ ...comum, altura: 220, titulo: 'Velocidade (km/h)', series: dupla('v') }),
    linhas({ ...comum, altura: 100, titulo: 'Acelerador', series: dupla('acel'), yMin: 0, yMax: 1, marcasY: [0, 0.5, 1], formatoY: pct }),
    linhas({ ...comum, altura: 100, titulo: 'Freio', series: dupla('freio'), yMin: 0, yMax: 1, marcasY: [0, 0.5, 1], formatoY: pct }),
    linhas({ ...comum, altura: 122, titulo: 'Marcha', series: dupla('marcha'), yMin: 1, yMax: 8, marcasY: [2, 4, 6, 8], base: true }),
  ].join('');
  $('#tituloGraf').textContent = curva ? `${curva.nome}: ampliada` : 'Volta inteira';
  $('#inteira').hidden = !curva;
  const t = curva && porCurva[curva.n];
  $('#detalhe').innerHTML = t ? detalheCurva(t) : '';
  mira(el, x, (i) => {
    const j = i + ini;
    const c = a.mapa.curvas.find((k) => j >= k.ini && j <= k.fim);
    return `<b>${x[i]} m</b>${c ? ` · ${esc(c.nome)}` : ''}<br>Diferença: <b>${dif(delta[i] * 1000, 2)} s</b>
      <table><thead><tr><th></th><th class="n">Você</th><th class="n">Ref.</th></tr></thead><tbody>${[['Velocidade', (g) => `${g.v[j]} km/h`], ['Acelerador', (g) => pct(g.acel[j])], ['Freio', (g) => pct(g.freio[j])], ['Marcha', (g) => g.marcha[j]]]
        .map(([r, fn]) => `<tr><td>${r}</td><td class="n"><b>${fn(voce)}</b></td><td class="n">${fn(ref)}</td></tr>`).join('')}</tbody></table>`;
  });
}
function detalheCurva(t) {
  const m = (x) => (x === null ? 'não freia' : `${x} m`);
  const linhasTab = [['Ponto de freada', m(t.voce.freada), m(t.referencia.freada)], ['Pico no freio', `${t.voce.pressao}%`, `${t.referencia.pressao}%`], ['Velocidade mínima', `${t.voce.vMin} km/h`, `${t.referencia.vMin} km/h`],
    ['Marcha', `${t.voce.marcha}ª`, `${t.referencia.marcha}ª`], ['Acelerador cheio em', t.voce.pleno === null ? 'não chega' : `${t.voce.pleno} m`, t.referencia.pleno === null ? 'não chega' : `${t.referencia.pleno} m`], ['Velocidade na saída', `${t.voce.vSaida} km/h`, `${t.referencia.vSaida} km/h`]];
  return `<div class="grade" style="margin-top:14px"><div class="c6"><h3>O que aconteceu <span class="${classeDif(t.perda)}">${dif(t.perda)} s</span></h3>
    <p class="nota">Entrada ${dif(t.fases.entrada)} · meio ${dif(t.fases.meio)} · saída ${dif(t.fases.saida)}</p>
    <ul class="lista">${t.causas.slice(0, 3).map((c) => `<li><b>${esc(c.titulo)}</b><div class="nota">${esc(c.detalhe)}</div><p class="acao">${esc(c.acao)}</p></li>`).join('') || '<li>Sem perda relevante aqui.</li>'}</ul></div>
    <div class="c6"><table><thead><tr><th></th><th class="n">Você</th><th class="n">Referência</th></tr></thead><tbody>${linhasTab.map(([r, a, b]) => `<tr><td>${r}</td><td class="n"><b>${a}</b></td><td class="n">${b}</td></tr>`).join('')}</tbody></table></div></div>`;
}

/** Linha vertical + dica, por mouse, toque ou teclado. */
function mira(el, x, texto) {
  let atual = null;
  const linha = document.createElement('div');
  linha.className = 'mira';
  linha.hidden = true;
  el.append(linha);
  const mostrar = (i, cy) => {
    atual = Math.max(0, Math.min(x.length - 1, i));
    const cx = MARGEM.esq + ((x[atual] - x[0]) / (x.at(-1) - x[0] || 1)) * (larguraDe(el) - MARGEM.esq - MARGEM.dir);
    linha.hidden = false;
    linha.style.left = `${cx}px`;
    const r = el.getBoundingClientRect();
    mostrarDica(texto(atual), r.left + cx, cy ?? r.top + 40);
  };
  el.onpointermove = (e) => {
    const f = (e.clientX - el.getBoundingClientRect().left - MARGEM.esq) / (larguraDe(el) - MARGEM.esq - MARGEM.dir);
    mostrar(Math.round(f * (x.length - 1)), e.clientY);
  };
  el.onpointerleave = el.onblur = () => { linha.hidden = true; dica.hidden = true; };
  el.onkeydown = (e) => {
    const passo = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!passo) return;
    e.preventDefault();
    mostrar((atual ?? 0) + passo * (e.shiftKey ? 10 : 1));
  };
}
function mostrarDica(html, x, y) {
  dica.innerHTML = html;
  dica.hidden = false;
  const { offsetWidth: l, offsetHeight: a } = dica;
  dica.style.left = `${Math.max(8, x + 16 + l > innerWidth ? x - l - 16 : x + 16)}px`;
  dica.style.top = `${Math.max(8, Math.min(y + 12, innerHeight - a - 8))}px`;
}

// ---------- Acerto ----------
async function telaAcerto(vigente) {
  const a = await api(`acerto?id=${encodeURIComponent(est.id)}`);
  if (!vigente()) return;
  const fmt = (campo, x) => { const [, , , casas, un] = a.campos[campo]; return x == null ? '–' : `${num(x, casas)}${un}`; };
  const [primeira, ...outras] = a.sugestoes;
  conteudo.innerHTML = `<div class="grade">
    ${a.parcFerme ? '<div class="cartao c12 alerta"><b>Parque fechado:</b> na corrida só dá para mexer na asa dianteira, na parada. Use as sugestões no próximo treino.</div>' : ''}
    <section class="cartao c6"><h2>O que o carro está fazendo</h2><p class="nota">Medido em ${a.voltasAvaliadas} ${a.voltasAvaliadas === 1 ? 'volta' : 'voltas'} com o acerto atual.</p>
      <ul class="lista">${a.sintomas.map((s) => `<li><div class="linha"><b>${esc(s.texto)}</b><span class="selo ${s.nivel}">${s.nivel === 'alto' ? 'forte' : 'moderado'}</span></div><div class="nota">${esc(s.valor)}</div></li>`).join('') || `<li>${a.voltasAvaliadas ? 'Nenhum desequilíbrio claro: o carro está neutro.' : 'Complete algumas voltas fora do box para medir.'}</li>`}</ul></section>
    <section class="cartao c6"><h2>O que mudar</h2>
      ${primeira ? `<p class="nota">Mude um item por vez, dê três voltas e compare na tabela abaixo.</p><div class="rolagem"><table><thead><tr><th>Item</th><th class="n">Hoje</th><th class="n">Teste</th><th>Motivo</th></tr></thead><tbody>${[primeira, ...outras].map((s, i) => `<tr class="${i ? '' : 'atual'}"><td>${esc(s.rotulo)}</td><td class="n">${fmt(s.campo, s.de)}</td><td class="n"><b>${fmt(s.campo, s.para)}</b></td><td class="livre">${esc(s.motivo)}</td></tr>`).join('')}</tbody></table></div>` : `<p>${a.atual ? 'Sem mudanças recomendadas com os dados atuais.' : 'O jogo ainda não enviou o acerto do seu carro.'}</p>`}</section>
    <section class="cartao c12"><h2>Acertos que você já usou nesta pista</h2>${a.comparacao.length ? `<div class="rolagem"><table><thead><tr><th>Origem</th><th>Pneu</th><th class="n">Asas</th><th class="n">Diferencial</th><th class="n">Barras</th><th class="n">Balanço</th><th class="n">Voltas</th><th class="n">Melhor</th><th class="n">Mediana</th></tr></thead><tbody>${a.comparacao.slice(0, 12).map((c, i) => `<tr class="${i ? '' : 'atual'}"><td>${esc(c.origem)}</td><td>${esc(c.composto)}</td><td class="n">${c.acerto.asaDianteira} / ${c.acerto.asaTraseira}</td><td class="n">${c.acerto.difAcelerando} / ${c.acerto.difSoltando}</td><td class="n">${c.acerto.barraDianteira} / ${c.acerto.barraTraseira}</td><td class="n">${c.acerto.balancoFreio}%</td><td class="n">${c.voltas}</td><td class="n"><b>${tempo(c.melhor)}</b></td><td class="n">${tempo(c.mediana)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="nota">Aparece depois da primeira volta limpa.</p>'}</section>
    <section class="cartao c12"><h2>Seu acerto e o ponto de partida para ${esc(a.sessao.pista)}${a.molhado ? ' (chuva)' : ''}</h2>
      ${a.base ? `<p class="nota">Ponto de partida: acerto publicado pela GIGA para o F1 25 (out/2025).${a.carro2026 ? ' Foi feito para os carros de 2025; com o carro de 2026, use só como direção.' : ''}</p>` : '<p class="nota">Não há acerto publicado para esta pista na base do app.</p>'}
      <div class="rolagem"><table><thead><tr><th>Item</th><th class="n">Seu acerto</th><th class="n">Ponto de partida</th><th class="n">Faixa no jogo</th></tr></thead><tbody>${Object.entries(a.campos).map(([c, [r, min, max]]) => `<tr><td>${esc(r)}</td><td class="n">${fmt(c, a.atual?.[c])}</td><td class="n">${fmt(c, a.base?.[c])}</td><td class="n nota">${fmt(c, min)} a ${fmt(c, max)}</td></tr>`).join('')}</tbody></table></div></section></div>`;
}

// ---------- Corrida ----------
async function telaCorrida(vigente) {
  const c = await api(`corrida?id=${encodeURIComponent(est.id)}`);
  if (!vigente()) return;
  if (!c.sessao.corrida) { conteudo.innerHTML = vazio('Esta sessão não é uma corrida', 'Escolha uma corrida na lista de sessões, no topo.'); return; }
  const r = c.resultado;
  const uteis = c.voltas.filter((v) => !v.box && !v.sc && !v.largada);
  conteudo.innerHTML = `<div class="grade">
    ${quadroNum('Resultado', r ? `P${r.posicao}` : 'em andamento', r ? `Largou em P${r.grid} · ${r.pontos} pontos` : '')}
    ${quadroNum('Tempo perdido em erros', `${num(c.perdaTotal / 1000, 1)} s`, `${c.erros.length} ${c.erros.length === 1 ? 'ocorrência' : 'ocorrências'}`)}
    ${quadroNum('Ritmo mediano', tempo(c.ritmo), 'voltas limpas')}
    ${quadroNum('Paradas', c.paradas.length, c.paradas.map((p) => `volta ${p.volta}: ${esc(p.de)} → ${esc(p.para ?? '–')}${p.custo ? ` (${num(p.custo / 1000, 1)} s)` : ''}`).join('<br>'))}
    <section class="cartao c6"><h2>O que custou tempo</h2><ul class="lista">${c.erros.map((e) => `<li><div class="linha"><b>Volta ${e.volta}</b><span class="ruim">${e.perda ? `${dif(e.perda, 1)} s` : ''}</span></div><div>${esc(e.texto)}</div></li>`).join('') || '<li>Nenhuma perda anormal. Corrida limpa.</li>'}</ul></section>
    <section class="cartao c6"><h2>Balanço</h2><ul class="lista">${c.observacoes.map((o) => `<li><span class="selo ${o.nivel === 'bom' ? 'bom' : 'medio'}">${o.nivel === 'bom' ? 'bom' : 'melhorar'}</span> <b>${esc(o.titulo)}</b><div>${esc(o.texto)}</div></li>`).join('') || '<li>Sem observações para esta corrida.</li>'}</ul></section>
    <section class="cartao c12"><h2>Tempo por volta</h2><p class="nota">Sem a largada, o box e o safety car.</p><div class="graficos" id="gTempos" tabindex="0" aria-label="Tempo por volta. Use as setas."></div></section>
    <section class="cartao c12"><h2>Posição por volta</h2><div class="graficos" id="gPos" tabindex="0" aria-label="Posição por volta. Use as setas."></div></section>
    <section class="cartao c12"><h2>Acontecimentos</h2><div class="rolagem"><table><thead><tr><th>Volta</th><th>O que houve</th></tr></thead><tbody>${c.eventos.map((e) => `<tr><td>${e.volta}</td><td class="livre">${esc(e.texto)}</td></tr>`).join('') || '<tr><td colspan="2">Nada registrado.</td></tr>'}</tbody></table></div></section></div>`;
  const pintar = () => {
    const x = c.voltas.map((v) => v.numero);
    if (x.length < 2) return;
    const inteiros = (l) => { const passo = Math.ceil(x.length / Math.max(2, Math.floor(l / 60))); return x.filter((_, i) => i % passo === 0); };
    const dicaVolta = (i) => { const v = c.voltas[i]; return `<b>Volta ${v.numero}</b><br><b>${tempo(v.tempo)}</b> · P${v.posicao}<br>${esc(v.nomeComposto)}${v.desgaste != null ? `, ${Math.round(v.desgaste)}% gasto` : ''}${v.box ? '<br>Parou no box' : ''}`; };
    const gt = $('#gTempos'), gp = $('#gPos');
    const pontos = uteis.map((v) => ({ x: v.numero, y: v.tempo / 1000, cor: CORES_PNEU[v.composto] ?? '#999' }));
    gt.innerHTML = linhas({ largura: larguraDe(gt), altura: 240, titulo: 'Tempo (cor do ponto = pneu)', x, series: [{ cor: 'var(--voce)', y: c.voltas.map((v) => (uteis.includes(v) ? v.tempo / 1000 : null)) }], pontos, marcasX: inteiros(larguraDe(gt)), formatoY: (s) => tempo(s * 1000).slice(0, -2) })
      + `<div class="legenda">${[...new Map(uteis.map((v) => [v.composto, v.nomeComposto]))].map(([k, n]) => `<span><i style="background:${CORES_PNEU[k] ?? '#999'};width:10px;height:10px;border-radius:50%"></i>${esc(n)}</span>`).join('')}</div>`;
    const pos = c.voltas.map((v) => v.posicao);
    const maxPos = Math.max(...pos, 5);
    gp.innerHTML = linhas({ largura: larguraDe(gp), altura: 200, titulo: 'Posição ao fim da volta', x, series: [{ cor: 'var(--voce)', y: pos }], yMin: 1, yMax: maxPos, inverter: true, marcasX: inteiros(larguraDe(gp)), marcasY: [1, Math.round((1 + maxPos) / 2), maxPos], formatoY: (v) => `P${v}` });
    mira(gt, x, dicaVolta); mira(gp, x, dicaVolta);
  };
  pintar();
  est.repintar = pintar;
}

// ---------- Estratégia ----------
const textoParadas = (p) => (p.paradas.length ? p.paradas.map((x) => `Pare no fim da volta <b>${x.volta}</b> e coloque <b>${esc(x.nome.toLowerCase())}</b>${x.usado ? ' (usado)' : ''}`).join('; ') + '.' : 'Vá até o fim sem parar.');
async function telaEstrategia(vigente) {
  const e = await api(`estrategia?${new URLSearchParams({ id: est.id, voltas: est.voltasPlano })}`);
  if (!vigente()) return;
  const filtro = e.corrida ? '' : `<div class="filtros"><label>Voltas da corrida a planejar<input id="fVoltas" type="number" min="3" max="78" value="${est.voltasPlano}"></label></div>`;
  conteudo.innerHTML = `${filtro}${(e.alertas ?? []).map(cartaoAlerta).join('')}<div class="grade">
    <section class="cartao c8"><h2>${e.aoVivo ? `Melhores planos a partir da volta ${e.voltaAtual}` : `Melhores planos para ${e.totalVoltas} voltas`}</h2>
      <ol class="lista">${e.planos.map((p, i) => `<li><div class="linha"><b>${i ? `Alternativa ${i}` : 'Recomendado'} · ${p.paradas.length} ${p.paradas.length === 1 ? 'parada' : 'paradas'}</b><span class="nota">${i ? `${dif(p.diferenca, 1)} s` : 'mais rápido'}</span></div>
        ${barraStints(p.stints)}<div>${p.largada ? `Largue de <b>${esc(p.largada.toLowerCase())}</b>. ` : ''}${textoParadas(p)}</div></li>`).join('') || '<li>Sem plano possível: a corrida está no fim ou faltam pneus.</li>'}</ol></section>
    <section class="cartao c4"><h2>Base do cálculo</h2><ul class="lista">
      ${e.seParar ? `<li><b>Se parar agora: P${e.seParar.posicao}</b><div class="nota">${e.seParar.atras ? `${num(e.seParar.folga / 1000, 1)} s atrás de ${esc(e.seParar.atras)}` : 'com pista livre à frente'}</div></li>` : ''}
      ${e.jogo ? `<li><b>Janela sugerida pelo jogo</b><div class="nota">voltas ${e.jogo.ideal} a ${e.jogo.limite}</div></li>` : ''}
      <li><b>Custo de uma parada: ${num(e.perdaBox.ms / 1000, 1)} s</b><div class="nota">${e.perdaBox.medida ? `medido em ${e.perdaBox.amostras} ${e.perdaBox.amostras === 1 ? 'parada' : 'paradas'} desta corrida` : 'estimativa, até alguém parar nesta corrida'}</div></li>
      ${e.degradacao.map((d) => `<li><b>${esc(d.nome)}: perde ${num(d.taxa / 1000, 2)} s por volta de uso</b><div class="nota">medido em ${d.amostras} voltas${d.desgastePorVolta ? `; gasta ${num(d.desgastePorVolta, 1)}% por volta` : ''}</div></li>`).join('') || '<li><b>Degradação estimada</b><div class="nota">Faça 4 voltas limpas seguidas com cada pneu para o app medir a sua.</div></li>'}
      <li><b>Dois compostos: ${e.exigeDois ? 'obrigatório' : 'não exigido'}</b><div class="nota">${e.exigeDois ? 'corrida de 25% ou mais, em pista seca' : 'corrida curta ou com chuva'}</div></li></ul></section>
    ${e.feito ? `<section class="cartao c12"><h2>O que você fez</h2>${barraStints(e.feito)}</section>` : ''}</div>`;
  $('#fVoltas')?.addEventListener('change', (ev) => { est.voltasPlano = Math.max(3, Math.min(78, Number(ev.target.value) || 20)); desenhar(); });
}

// ---------- Conexão ----------
function telaConexao() {
  const c = est.conexao;
  if (!c) { conteudo.innerHTML = vazio('Conectando ao app', 'Se demorar, confira se a janela do programa está aberta.'); return; }
  const j = c.jogo;
  const ajustes = j && [!j.ligado && 'a telemetria UDP está desligada', j.porta !== c.portaUDP && `a porta é ${j.porta}, mas o app escuta na ${c.portaUDP}`, !j.difusao && !['127.0.0.1', 'localhost', ...c.ips].includes(j.ip) && `o IP de destino é ${j.ip}, que não é deste PC`, ![2025, 2026].includes(j.formato) && `o formato é ${j.formato}`, j.taxa < 60 && `a taxa é ${j.taxa} Hz (60 Hz dá mais precisão)`].filter(Boolean);
  conteudo.innerHTML = `<div class="grade"><section class="cartao c6"><h2>Situação</h2>
    <p class="numero">${c.recebendo ? 'Recebendo dados do jogo' : 'Aguardando o jogo'}</p><p class="nota">${c.recebendo ? `${c.porSegundo} pacotes por segundo, formato ${c.formato}` : `Escutando na porta UDP ${c.portaUDP}`}</p>
    ${c.erro ? `<p class="ruim">Último problema: ${esc(c.erro)}${/não suportado/.test(c.erro) ? '. No jogo, mude "Formato UDP" para 2025 ou 2026.' : ''}</p>` : ''}
    ${ajustes?.length && !c.recebendo ? `<p><b>Na configuração do F1 25 neste PC:</b></p><ul>${ajustes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</section>
    <section class="cartao c6"><h2>Ligar a telemetria no F1 25</h2><ol class="passos"><li>No jogo, abra <b>Opções → Configurações → Configurações de telemetria</b>.</li><li>Telemetria UDP: <b>Ligada</b>.</li><li>Endereço IP: <b>127.0.0.1</b> se o jogo roda neste PC${c.ips.length ? `; em console, use <b>${c.ips.map(esc).join('</b> ou <b>')}</b>` : ''}.</li><li>Porta: <b>${c.portaUDP}</b>. Taxa de envio: <b>60 Hz</b>. Formato UDP: <b>2025</b> ou <b>2026</b>.</li><li>Entre na pista. A primeira volta completa libera a análise.</li></ol></section>
    <section class="cartao c12"><h2>Ver no celular ou tablet</h2>${c.acessoNaRede ? `<p>Na mesma rede Wi-Fi, abra ${c.ips.map((ip) => `<b>http://${esc(ip)}:${c.portaWeb}</b>`).join(' ou ')}.</p>` : '<p>Está desligado: só este PC acessa o painel. Para ligar, troque <b>"acessoNaRede"</b> para <b>true</b> no arquivo config.json e reabra o app. Qualquer aparelho da sua rede poderá ver o painel.</p>'}</section></div>`;
}

// ---------- Rádio (voz) ----------
let voz = false, vozes = [], semRede = false;
const vozAtual = () => {
  const lista = semRede ? vozes.filter((v) => v.localService) : vozes;
  return lista.find((v) => v.name === localStorage.getItem('voz')) ?? lista[0] ?? null;
};
function falar(frases, teste) {
  if ((!voz && !teste) || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const v = vozAtual();
  // Uma fala por frase: dá pausas naturais e evita o corte das vozes online em falas longas.
  frases.forEach((frase, i) => {
    const f = new SpeechSynthesisUtterance(textoFalado(frase));
    f.lang = v?.lang ?? 'pt-BR';
    if (v) f.voice = v;
    f.rate = 1.05;
    f.onerror = (e) => {
      // Voz online sem internet: o resto do recado sai pela voz do Windows.
      if (!v || v.localService || semRede || ['canceled', 'interrupted'].includes(e.error)) return;
      semRede = true;
      falar(frases.slice(i), teste);
    };
    speechSynthesis.speak(f);
  });
}
function listarVozes() {
  vozes = ordenarVozes(speechSynthesis.getVoices());
  const el = $('#vozEscolha');
  el.hidden = vozes.length < 2;
  const atual = vozAtual();
  el.replaceChildren(...vozes.map((v) => new Option(`${v.name}${v.localService ? '' : ' (online)'}`, v.name, false, v === atual)));
}
if ('speechSynthesis' in window) {
  listarVozes();
  speechSynthesis.addEventListener('voiceschanged', listarVozes);
  $('#vozEscolha').addEventListener('change', (e) => {
    localStorage.setItem('voz', e.target.value);
    semRede = false;
    falar(['Teste de rádio.', 'Curva 5: freou 30 m cedo demais.'], true);
  });
}
$('#voz').addEventListener('click', (e) => {
  voz = !voz;
  e.target.setAttribute('aria-pressed', voz);
  e.target.textContent = voz ? 'Rádio ligado' : 'Rádio desligado';
  if (voz) falar(['Rádio ligado. Falo com você no fim de cada volta.']);
  else window.speechSynthesis?.cancel();
});

// ---------- Fluxo ao vivo ----------
function pintarPilula() {
  const c = est.conexao, el = $('#conexao');
  el.className = `pilula ${c?.recebendo ? 'ok' : c?.erro ? 'erro' : ''}`;
  el.textContent = `${c?.demo ? 'Demonstração · ' : ''}${c?.recebendo ? `Recebendo (${c.porSegundo}/s)` : 'Aguardando o jogo'}`;
}
function ligarFluxo() {
  const fluxo = new EventSource('/api/ao-vivo');
  const ouvir = (tipo, fn) => fluxo.addEventListener(tipo, (e) => fn(JSON.parse(e.data)));
  ouvir('conexao', (c) => {
    const mudou = c.recebendo !== est.conexao?.recebendo || c.erro !== est.conexao?.erro || JSON.stringify(c.jogo) !== JSON.stringify(est.conexao?.jogo);
    est.conexao = c;
    pintarPilula();
    if (est.aba === 'conexao' && mudou) telaConexao();
  });
  ouvir('quadro', (q) => { est.quadro = q; if (est.aba === 'vivo') pintarVivo(); });
  ouvir('sessao', () => { est.debrief = est.estrategia = null; if (est.aba === 'vivo') pintarEngenheiro(); });
  ouvir('estrategia', (e) => {
    const novos = e.alertas?.filter((a) => a.nivel === 'alto' && !est.estrategia?.alertas?.some((b) => b.texto === a.texto)) ?? [];
    est.estrategia = e;
    if (novos.length) falar(novos.map((a) => a.texto));
    if (est.aba === 'vivo') pintarEngenheiro();
  });
  ouvir('volta', async ({ sessaoId, debrief }) => {
    if (debrief) { est.debrief = debrief; falar(debrief.frases); }
    // Quem está vendo outra sessão ou uma volta escolhida não é interrompido.
    const acompanhando = !est.id || est.id === sessaoId || est.aba === 'vivo';
    await carregarSessoes(acompanhando ? sessaoId : null);
    if (est.aba === 'vivo') pintarEngenheiro();
    else if (est.id === sessaoId && !est.volta && !est.curva && est.aba !== 'conexao') desenhar();
  });
  ouvir('fim', async ({ id }) => { await carregarSessoes(); if (est.id === id && ['corrida', 'estrategia'].includes(est.aba)) desenhar(); });
  fluxo.onerror = () => { est.conexao = null; const el = $('#conexao'); el.className = 'pilula erro'; el.textContent = 'App fechado'; };
}

let espera;
addEventListener('resize', () => { clearTimeout(espera); espera = setTimeout(() => { if (['voltas', 'corrida'].includes(est.aba)) est.repintar?.(); }, 150); });

(async () => {
  [est.conexao] = await Promise.all([api('estado'), carregarSessoes()]);
  pintarPilula();
  ligarFluxo();
  abrirAba(est.conexao.recebendo ? 'vivo' : est.id ? 'voltas' : 'conexao');
})().catch((e) => { conteudo.innerHTML = vazio('O app não respondeu', e.message); });
