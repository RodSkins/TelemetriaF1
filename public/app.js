import { CORES_PNEU, MARGEM, barraPartes, barraStints, barrasZero, colunasVolta, esc, linhaStints, linhas, mapaPista, miniMapa } from './graficos.js';
import { PALAVRAS, PASSOS_CURVA, desenhoCurva } from './aprender.js';
import { PADRAO, PERFIS, QUANTO, dividirFrases, perfilAtual, proximoPerfil, recadosFalados, resumoFalado, ordenarVozes, escolherRecado, prioridade, textoFalado, textoPiper } from './fala.js';
import { PARTES, desenhoCarro } from './carro.js';

const $ = (s, raiz = document) => raiz.querySelector(s);
const conteudo = $('#conteudo'), dica = $('#dica');
const est = { aba: null, id: null, sessoes: [], volta: '', ref: 'auto', curva: null, conexao: null, quadro: null, debrief: null, estrategia: null, radio: [], rivais: null, voltasPlano: 20, pedido: 0, parte: {} };

const tempo = (ms) => (ms ? `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0')}` : '–');
const num = (x, casas = 0) => (x == null ? '–' : x.toFixed(casas).replace('.', ','));
const dif = (ms, casas = 3) => {
  if (ms == null) return '–';
  const zero = Math.abs(ms) / 1000 < 0.5 * 10 ** -casas;
  return `${zero ? '' : ms > 0 ? '+' : '−'}${num(Math.abs(ms) / 1000, casas)}`;
};
const classeDif = (ms) => (ms > 0 ? 'ruim' : ms < 0 ? 'bom' : '');
const vazio = (titulo, texto, aba, botao) => `<div class="vazio"><b>${esc(titulo)}</b>${esc(texto)}${aba ? `<br><button type="button" data-aba="${aba}">${esc(botao)}</button>` : ''}</div>`;
const larguraDe = (el) => Math.max(280, Math.floor(el.clientWidth || 800));
const medidor = (pct, classe = '') => `<div class="medidor ${classe}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></div>`;
const barraPerda = (ms, maximo) => `<div class="barra-perda" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, (ms / (maximo || 1)) * 100))}%"></i></div>`;
const pneu = (id, nome) => `<i class="bolinha" style="background:${CORES_PNEU[id] ?? '#999'}"></i>${esc(nome)}`;
const sessaoAtual = () => est.sessoes.find((s) => s.id === est.id);
const subSessao = () => { const s = sessaoAtual(); return s ? esc(`${s.pista} · ${s.tipo}`) : ''; };

async function api(caminho, corpo) {
  const r = await fetch(`/api/${caminho}`, corpo && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const dados = await r.json();
  if (!r.ok) throw new Error(dados.erro ?? 'Falha na comunicação com o app');
  return dados;
}

// ---------- Peças de tela ----------
/** Topo de cada aba: a resposta em uma frase, o desenho que a comprova e os números principais. */
const abertura = ({ nome, frase, apoio = '', extra = '', filtro = '', figura = '', numeros = [] }) => `<header class="abertura ${figura ? 'com-figura' : ''}"><div class="abertura-texto"><p class="onde">${nome}</p><h1>${frase}</h1>${apoio ? `<p class="apoio">${apoio}</p>` : ''}${extra}${filtro}</div>${figura ? `<div class="figura">${figura}</div>` : ''}</header>${faixaNumeros(numeros)}`;
const faixaNumeros = (lista) => (lista.length ? `<dl class="numeros">${lista.map(([rotulo, valor, nota, classe]) => `<div><dt>${rotulo}</dt><dd class="${classe ?? ''}">${valor}</dd>${nota ? `<dd class="nota">${nota}</dd>` : ''}</div>`).join('')}</dl>` : '');
const cabeca = (titulo, sub = '', filtro = '') => abertura({ nome: sub, frase: esc(titulo), filtro });
const cartao = (classe, titulo, corpo, sub = '') => `<section class="cartao ${classe}"><h2>${titulo}</h2>${sub ? `<p class="nota sub">${sub}</p>` : ''}${corpo}</section>`;
const mais = (titulo, corpo) => `<details class="mais"><summary>${titulo}</summary>${corpo}</details>`;
const faca = (texto) => `<p class="acao"><span>${texto}</span></p>`;
/** Divide a aba em partes. [id, nome, html]; as vazias somem. */
function partes(aba, lista) {
  const l = lista.filter((x) => x?.[2]), ativa = l.some(([id]) => id === est.parte[aba]) ? est.parte[aba] : l[0][0];
  return `<div class="partes" role="tablist" aria-label="Partes desta seção">${l.map(([id, nome]) => `<button type="button" role="tab" id="aba-${id}" data-parte="${id}" aria-controls="parte-${id}" aria-selected="${id === ativa}" tabindex="${id === ativa ? 0 : -1}">${nome}</button>`).join('')}</div>
    ${l.map(([id, , html]) => `<div class="grade" role="tabpanel" id="parte-${id}" aria-labelledby="aba-${id}" ${id === ativa ? '' : 'hidden'}>${html}</div>`).join('')}`;
}
function abrirParte(id) {
  est.parte[est.aba] = id;
  for (const b of conteudo.querySelectorAll('[data-parte]')) { const sim = b.dataset.parte === id; b.setAttribute('aria-selected', sim); b.tabIndex = sim ? 0 : -1; $(`#parte-${b.dataset.parte}`).hidden = !sim; }
  dica.hidden = true;
  est.repintar?.(); // fechada, a parte não tem largura para medir os gráficos
}
conteudo.addEventListener('click', (e) => { const b = e.target.closest('[data-parte]'); if (b) abrirParte(b.dataset.parte); });
conteudo.addEventListener('keydown', (e) => {
  const b = e.target.closest('[role=tab]'), passo = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!b || !passo) return;
  const l = [...b.parentElement.children], alvo = l[(l.indexOf(b) + passo + l.length) % l.length];
  e.preventDefault(); abrirParte(alvo.dataset.parte); alvo.focus();
});
// Dica de qualquer barra ou coluna marcada com data-dica, por mouse ou teclado.
for (const tipo of ['pointerover', 'focusin']) conteudo.addEventListener(tipo, (e) => { const el = e.target.closest('[data-dica]'); if (!el) return; const r = el.getBoundingClientRect(); mostrarDica(esc(el.dataset.dica), e.clientX ?? r.left + r.width / 2, e.clientY ?? r.bottom); });
for (const tipo of ['pointerout', 'focusout']) conteudo.addEventListener(tipo, (e) => { if (e.target.closest('[data-dica]')) dica.hidden = true; });

// ---------- Navegação ----------
function abrirAba(aba) {
  est.aba = aba; est.repintar = null;
  conteudo.classList.toggle('largo', aba === 'vivo');
  $('.app').classList.toggle('na-pista', aba === 'vivo');
  for (const b of document.querySelectorAll('.lateral [data-aba]')) {
    if (b.dataset.aba === aba) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  dica.hidden = true;
  desenhar();
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-aba]'); if (b) abrirAba(b.dataset.aba); });

// ---------- Sessões ----------
const escolha = { aberta: false, pista: '', tipo: '', marcando: false, marcadas: new Set(), confirmar: null, erro: '' };
const tamanho = (b) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} KB` : `${num(b / 1e6, 1)} MB`);
const quantas = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const hora = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function dia(ms) {
  const d = new Date(ms), hoje = new Date();
  const passados = Math.round((new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  return passados === 0 ? 'Hoje' : passados === 1 ? 'Ontem' : d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', year: d.getFullYear() === hoje.getFullYear() ? undefined : 'numeric' });
}
async function carregarSessoes(selecionar) {
  est.sessoes = await api('sessoes');
  if (selecionar && est.sessoes.some((s) => s.id === selecionar)) est.id = selecionar;
  if (!est.sessoes.some((s) => s.id === est.id)) est.id = est.sessoes[0]?.id ?? null;
  pintarSessoes();
}
function trocarSessao(id) {
  est.id = id; est.volta = ''; est.curva = null;
  pintarSessoes();
  desenhar();
}
function abrirSessoes(aberta) {
  Object.assign(escolha, { aberta, marcando: false, confirmar: null, erro: '' });
  escolha.marcadas.clear();
  pintarSessoes();
}
function pintarSessoes() {
  const s = sessaoAtual(), botao = $('#sessaoBotao'), el = $('#sessoesPainel');
  botao.setAttribute('aria-expanded', escolha.aberta);
  botao.innerHTML = `<span><b>${s ? esc(s.pista) : 'Nenhuma sessão gravada'}</b><small>${s ? `${s.aoVivo ? '<span class="agora">ao vivo</span> ' : ''}${esc(s.tipo)} · ${dia(s.inicio)}, ${hora(s.inicio)} · ${quantas(s.voltas, 'volta', 'voltas')}` : 'Entre na pista para gravar'}</small></span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
  el.hidden = !escolha.aberta;
  if (!escolha.aberta) return;
  const pistas = [...new Set(est.sessoes.map((x) => x.pista))].sort(), tipos = [...new Set(est.sessoes.map((x) => x.tipo))].sort();
  if (!pistas.includes(escolha.pista)) escolha.pista = '';
  if (!tipos.includes(escolha.tipo)) escolha.tipo = '';
  const lista = est.sessoes.filter((x) => (!escolha.pista || x.pista === escolha.pista) && (!escolha.tipo || x.tipo === escolha.tipo));
  for (const id of escolha.marcadas) if (!lista.some((x) => x.id === id)) escolha.marcadas.delete(id);
  const filtro = (id, nome, todos, opcoes, valor) => (opcoes.length < 2 ? '' : `<label class="campo">${nome}<select id="${id}"><option value="">${todos}</option>${opcoes.map((o) => `<option ${o === valor ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`);
  const soma = (l) => tamanho(l.reduce((t, x) => t + x.tamanho, 0));
  let ultimo = '';
  const linha = (x) => {
    const d = dia(x.inicio), titulo = d === ultimo ? '' : `<h3>${d}</h3>`;
    ultimo = d;
    const resultado = [x.posicao ? `P${x.posicao}` : '', x.melhor ? tempo(x.melhor) : ''].filter(Boolean).join(' · ') || '–';
    return `${titulo}<div class="sessao ${x.id === est.id ? 'atual' : ''}">${escolha.marcando ? `<input type="checkbox" data-marcar="${esc(x.id)}" aria-label="Marcar ${esc(`${x.pista}, ${hora(x.inicio)}`)}" ${escolha.marcadas.has(x.id) ? 'checked' : ''} ${x.aoVivo ? 'disabled' : ''}>` : ''}
      <button type="button" data-sessao="${esc(x.id)}" ${x.id === est.id ? 'aria-current="true"' : ''}><span><b>${esc(x.pista)}</b><small>${x.aoVivo ? '<span class="agora">ao vivo</span> ' : ''}${esc(x.tipo)}${x.online ? ' · online' : ''} · ${hora(x.inicio)} · ${quantas(x.voltas, 'volta', 'voltas')}</small></span><span class="de-para">${resultado}</span></button>
      ${escolha.marcando || x.aoVivo ? '' : `<button type="button" class="lixeira" data-apagar="${esc(x.id)}" aria-label="Apagar ${esc(`${x.pista}, ${d}, ${hora(x.inicio)}`)}" title="Apagar"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg></button>`}</div>`;
  };
  const alvo = est.sessoes.filter((x) => escolha.confirmar?.includes(x.id));
  const rodape = escolha.confirmar ? `<p role="alert"><b>Apagar ${alvo.length === 1 ? `${esc(alvo[0].pista)}, ${dia(alvo[0].inicio).toLowerCase()} às ${hora(alvo[0].inicio)}` : `${alvo.length} sessões`}?</b> As voltas gravadas somem (${soma(alvo)}). Não dá para desfazer.</p><div class="linha"><button type="button" data-acao="cancelar">Cancelar</button><button type="button" class="perigo" data-acao="apagar">Apagar</button></div>`
    : escolha.marcando ? `<div class="linha"><button type="button" data-acao="todas">Marcar todas</button><span><button type="button" data-acao="cancelar">Cancelar</button> <button type="button" class="perigo" data-acao="confirmar" ${escolha.marcadas.size ? '' : 'disabled'}>Apagar ${escolha.marcadas.size || ''}</button></span></div>`
      : `<div class="linha"><span class="nota">${quantas(lista.length, 'sessão', 'sessões')} · ${soma(lista)}</span><button type="button" data-acao="marcar" ${lista.length ? '' : 'disabled'}>Apagar várias</button></div>${est.conexao?.pasta ? `<p class="nota caminho">Pasta: ${esc(est.conexao.pasta)}</p>` : ''}`;
  const rolagem = $('.sessoes-lista', el)?.scrollTop ?? 0;
  el.innerHTML = `<div class="filtros">${filtro('fPista', 'Pista', 'Todas', pistas, escolha.pista)}${filtro('fTipo', 'Tipo', 'Todos', tipos, escolha.tipo)}</div>
    <div class="sessoes-lista">${lista.map(linha).join('') || '<p class="nota">Nenhuma sessão gravada ainda.</p>'}</div>
    <div class="sessoes-rodape">${escolha.erro ? `<p class="ruim" role="alert">${esc(escolha.erro)}</p>` : ''}${rodape}</div>`;
  $('.sessoes-lista', el).scrollTop = rolagem;
}
$('#sessaoBotao').addEventListener('click', () => { abrirSessoes(!escolha.aberta); if (escolha.aberta) carregarSessoes().catch(() => {}); });
$('#sessoesPainel').addEventListener('change', (e) => {
  if (e.target.id === 'fPista') escolha.pista = e.target.value;
  else if (e.target.id === 'fTipo') escolha.tipo = e.target.value;
  else if (e.target.dataset.marcar) { if (e.target.checked) escolha.marcadas.add(e.target.dataset.marcar); else escolha.marcadas.delete(e.target.dataset.marcar); }
  pintarSessoes();
});
$('#sessoesPainel').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const { sessao, apagar, acao } = b.dataset;
  escolha.erro = '';
  if (sessao && !escolha.marcando) { abrirSessoes(false); trocarSessao(sessao); $('#sessaoBotao').focus(); return; }
  if (sessao) { if (!escolha.marcadas.delete(sessao) && !est.sessoes.find((x) => x.id === sessao)?.aoVivo) escolha.marcadas.add(sessao); }
  if (apagar) escolha.confirmar = [apagar];
  if (acao === 'marcar') escolha.marcando = true;
  if (acao === 'todas') for (const m of e.currentTarget.querySelectorAll('[data-marcar]:not(:disabled)')) escolha.marcadas.add(m.dataset.marcar);
  if (acao === 'confirmar') escolha.confirmar = [...escolha.marcadas];
  if (acao === 'cancelar') { if (!escolha.confirmar) { escolha.marcando = false; escolha.marcadas.clear(); } escolha.confirmar = null; }
  if (acao === 'apagar') {
    const ids = escolha.confirmar, antes = est.id;
    escolha.confirmar = null; escolha.marcando = false; escolha.marcadas.clear();
    try {
      await api('apagar-sessoes', { ids });
      await carregarSessoes();
      if (est.id !== antes) trocarSessao(est.id);
    } catch (erro) { escolha.erro = `${erro.message}.`; }
  }
  pintarSessoes();
});
document.addEventListener('click', (e) => { if (escolha.aberta && e.target.isConnected && !e.target.closest('.sessoes')) abrirSessoes(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && escolha.aberta) { abrirSessoes(false); $('#sessaoBotao').focus(); } });

const telas = { vivo: telaVivo, engenheiro: telaEngenheiro, voltas: telaVoltas, aprender: telaAprender, pilotagem: telaPilotagem, acerto: telaAcerto, tomada: telaTomada, corrida: telaCorrida, rivais: telaRivais, estrategia: telaEstrategia, conexao: telaConexao };
const TITULOS = { voltas: 'Voltas e curvas', aprender: 'Como melhorar', pilotagem: 'Pilotagem', acerto: 'Acerto', tomada: 'Tomada de tempo', corrida: 'Corrida', rivais: 'Rivais', estrategia: 'Estratégia' };
async function desenhar() {
  const pedido = ++est.pedido, aba = est.aba;
  conteudo.classList.add('carregando');
  try {
    if (!est.id && !['vivo', 'engenheiro', 'aprender', 'conexao'].includes(aba)) {
      conteudo.innerHTML = cabeca(TITULOS[aba]) + vazio('Nenhuma volta gravada ainda', 'Ligue a telemetria no jogo e complete uma volta. A análise aparece aqui.', 'conexao', 'Ver como conectar');
    } else await telas[aba](() => pedido === est.pedido);
  } catch (e) {
    if (pedido === est.pedido) conteudo.innerHTML = vazio('Não foi possível carregar esta seção', `${e.message}. Confira se o aplicativo continua aberto e tente de novo.`);
  } finally {
    if (pedido === est.pedido) conteudo.classList.remove('carregando');
  }
}

// ---------- Ao vivo ----------
const RODAS = [[2, 'Diant. esq.'], [3, 'Diant. dir.'], [0, 'Tras. esq.'], [1, 'Tras. dir.']];
const nivel = (x, aviso, critico) => (x >= critico ? 'critico' : x >= aviso ? 'aviso' : '');
const estadoPneu = (t) => (t < 85 ? ['frio', 'frio'] : t <= 105 ? ['', 'ideal'] : t <= 115 ? ['quente', 'quente'] : ['critico', 'muito quente']);

/** Quanto a roda mais gasta perde por volta e quantas voltas faltam para o risco (75%). */
function gastoAoVivo(q) {
  if (!q.taxaPneu || !q.desgaste) return '';
  const resta = Math.floor((75 - Math.max(...q.desgaste)) / q.taxaPneu);
  return `<p class="nota">Gasta <b>${num(q.taxaPneu, 1)}%</b> por volta. ${resta >= 1 ? `Aguenta mais <b>${quantas(resta, 'volta', 'voltas')}</b>.` : '<b class="ruim">No limite.</b>'}</p>`;
}
function telaVivo() {
  // O quadro ocupa a tela inteira, sem rolar. O que é para ler com o carro parado fica abaixo dele.
  conteudo.innerHTML = `<h1 class="oculto">Ao vivo</h1><div class="vivo-tela"><div class="quadro"><div id="painel"></div>
      <section class="recado-vivo" id="recado" aria-label="Recado do engenheiro"><p id="recadoTexto"></p>
      <details class="perguntar"><summary>Perguntar</summary><div class="pedidos">${PEDIDOS.map(([tipo, nome]) => `<button type="button" data-pedido="${tipo}">${nome}</button>`).join('')}</div></details></section></div></div>
    <div class="vivo-baixo"><div id="pedeDificuldade"></div><div id="alertas"></div><section class="cartao" id="engenheiro" aria-label="Recados do engenheiro"></section></div>`;
  for (const b of conteudo.querySelectorAll('[data-pedido]')) b.onclick = async () => {
    b.closest('details').open = false;
    try { const { frases } = await api(`relatorio?tipo=${b.dataset.pedido}`); responder(frases); } catch (e) { mostrarResposta(`Não foi possível responder: ${e.message}`); }
  };
  pintarVivo(); pintarEngenheiro(); pedirDificuldade();
}
/** A faixa mostra, nesta ordem: a resposta recém-pedida, o alerta urgente e o último recado. */
const TEMPO_RESPOSTA = 12000;
function mostrarResposta(texto) { est.resposta = { texto, ate: Date.now() + TEMPO_RESPOSTA }; pintarRecado(); }
function pintarRecado() {
  const el = $('#recadoTexto');
  if (!el) return;
  const urgente = est.estrategia?.aoVivo && est.estrategia.alertas.find((a) => a.nivel === 'alto' && quer(a.tema)), ultimo = est.radio.find((m) => quer(m.tema));
  const [rotulo, texto, alto] = est.resposta?.ate > Date.now() ? ['Resposta', est.resposta.texto] : urgente ? ['Urgente', urgente.texto, true] : ultimo ? [`Volta ${ultimo.volta}`, ultimo.texto, ultimo.nivel === 'alto'] : ['Engenheiro', 'Nenhum recado por enquanto.'];
  const html = `<b>${rotulo}</b> ${esc(texto)}`;
  if (el.dataset.html === html) return;
  el.dataset.html = html; el.innerHTML = html;
  $('#recado').classList.toggle('alto', Boolean(alto));
}

// ---------- Mapa e dificuldade ----------
/** Mapa da sessão em curso, para mostrar qual é a próxima curva. */
async function carregarMapa(id, denovo = false) {
  if (est.mapa?.sessaoId === id && !denovo) return;
  est.mapa = { sessaoId: id };
  try { const m = await api(`mapa?id=${encodeURIComponent(id)}`); if (est.mapa.sessaoId === id) est.mapa = m; } catch { /* sem mapa, a tela só não mostra o desenho */ }
}
const formDificuldade = (d) => `<form class="linha-form" data-dificuldade="${esc(d.sessaoId)}"><label class="campo">Dificuldade da IA (0 a 110)<input type="number" name="valor" min="0" max="110" step="1" required inputmode="numeric" value="${d.atual ?? ''}"></label><button type="submit">Salvar</button><span class="ruim" role="alert"></span></form>`;
async function pedirDificuldade() {
  const id = est.quadro?.sessaoId, el = $('#pedeDificuldade');
  if (!id || !el) return;
  let d = null;
  try { d = await api(`dificuldade?id=${encodeURIComponent(id)}`); } catch { return; }
  if (!el.isConnected) return;
  el.innerHTML = d.vale && d.atual === null ? `<section class="cartao pergunta"><div><b>Em que dificuldade você está jogando?</b><div class="nota">O jogo não informou. Com ela, o app diz se você já pode subir de nível. Fica salva para as próximas corridas.</div></div>${formDificuldade(d)}</section>` : '';
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-controle]');
  if (!b) return;
  try { await api('controle', { valor: b.dataset.controle }); desenhar(); } catch (erro) { $('[role=alert]', b.parentElement).textContent = `${erro.message}.`; }
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('[data-dificuldade]');
  if (!f) return;
  e.preventDefault();
  try {
    await api('dificuldade', { id: f.dataset.dificuldade, valor: Number(f.elements.valor.value) });
    if (est.aba === 'vivo') pedirDificuldade(); else desenhar();
  } catch (erro) { $('[role=alert]', f).textContent = `${erro.message}.`; }
});

// ---------- Engenheiro (o que ele fala e com que voz) ----------
const VOLUME_PERFIL = { maxima: 5, normal: 4, baixa: 2, minima: 1, disputa: 3, treino: 3 };
function telaEngenheiro() {
  conteudo.innerHTML = `${abertura({ nome: 'Engenheiro', frase: '<span id="perfilNome"></span>', apoio: '<span id="perfilSobre" role="status"></span>' })}
    ${partes('engenheiro', [['fala', 'Quanto ele fala', `<section class="c12"><h2>Escolha um perfil</h2><div class="perfis" role="group" aria-label="Perfis de comunicação">${PERFIS.map((p) => `<button type="button" data-perfil="${p.id}"><span class="barras" aria-hidden="true">${[1, 2, 3, 4, 5].map((n) => `<i class="${n <= (VOLUME_PERFIL[p.id] ?? 3) ? 'cheia' : ''}"></i>`).join('')}</span><b>${p.nome}</b><span class="nota">${esc(p.sobre)}</span></button>`).join('')}</div></section>
      <section class="cartao c12"><h2>Ajuste por assunto</h2><p class="nota sub">Desligue o que não quer ouvir nem ver nos recados. O que você pergunta é sempre respondido.</p>
      <div class="assuntos">${ASSUNTOS.map(([tema, nome, sobre]) => `<button type="button" class="chave" data-assunto="${tema}"><span class="trilho" aria-hidden="true"></span><span><b>${nome}</b><small>${sobre}</small></span></button>`).join('')}</div></section>`],
    ['voz', 'Voz e linguagem', `<section class="cartao c6 estica"><h2>Voz</h2><label class="campo">Quem fala<select id="vozEscolha"></select></label>
      <p class="nota">As marcadas com (online) precisam de internet e enviam o texto falado ao Google. O volume fica no alto da tela.</p></section>
      <section class="cartao c6 estica"><h2>Linguagem</h2><button type="button" class="chave" id="simples"><span class="trilho" aria-hidden="true"></span><span><b>Linguagem simples</b><small>diz onde fica cada curva e evita termos técnicos</small></span></button>
      <label class="campo">Detalhe de cada recado<select id="quanto">${QUANTO.map(([q, nome]) => `<option value="${q}">${nome}</option>`).join('')}</select></label></section>`],
    ['volante', 'Botões do volante', `<section class="cartao c12"><h2>Pergunte sem tirar a mão do volante</h2><p>No jogo, abra a configuração de controles e ligue as ações UDP aos botões que quiser. Ele responde em voz alta, mesmo com o rádio desligado.</p>
      <ol class="acoes-udp">${PEDIDOS.map(([, nome]) => `<li><b>${nome}</b></li>`).join('')}<li><b>Mudar o quanto ele fala</b><span class="nota">cada toque passa para o próximo: Máxima, Normal, Baixa, Só o urgente</span></li></ol></section>`]])}`;
  for (const b of conteudo.querySelectorAll('[data-assunto]')) b.onclick = () => {
    const tema = b.dataset.assunto;
    if (!desligados.delete(tema)) desligados.add(tema);
    guardarComunicacao();
  };
  for (const b of conteudo.querySelectorAll('[data-perfil]')) b.onclick = () => {
    const p = PERFIS.find((x) => x.id === b.dataset.perfil);
    usarPerfil(p);
    falar([`Comunicação: ${p.nome.toLowerCase()}.`]);
  };
  $('#quanto').onchange = (e) => { quanto = e.target.value; guardarComunicacao(); };
  $('#simples').onclick = () => { simples = !simples; localStorage.setItem('linguagemSimples', simples ? '1' : '0'); pintarComunicacao(); };
  $('#vozEscolha').onchange = (e) => {
    localStorage.setItem('vozRadio', e.target.value);
    semRede = semPiper = false;
    falar(['Teste de rádio.', 'Curva 5: freou 30 m cedo demais.'], { teste: true });
  };
  listarVozes();
  pintarComunicacao();
}
// Os temas vêm marcados em cada recado (src/analise/engenheiro.js e estrategia.js); "curvas" é o resumo do fim da volta.
const ASSUNTOS = [['curvas', 'Curvas e pilotagem', 'o que corrigir, no fim de cada volta'], ['posicao', 'Posição e diferenças', 'distância para a frente e para trás'], ['rivais', 'Outros pilotos', 'boxes, pneus, punições e abandonos'],
  ['estrategia', 'Estratégia de paradas', 'plano, mudanças e hora do box'], ['energia', 'Bateria', 'qual modo usar e quando'], ['combustivel', 'Combustível', 'sobra, falta e economia'],
  ['clima', 'Clima', 'chuva chegando ou parando'], ['pneus', 'Pneus e danos', 'desgaste, temperatura e batidas'], ['avisos', 'Punições e bandeiras', 'limites de pista e bandeiras']];
const desligados = (() => { try { return new Set(JSON.parse(localStorage.getItem('assuntosDesligados')) ?? []); } catch { return new Set(); } })();
const quer = (tema) => !desligados.has(tema);
let quanto = QUANTO.some(([q]) => q === localStorage.getItem('quantoFalar')) ? localStorage.getItem('quantoFalar') : PADRAO.quanto;
let simples = localStorage.getItem('linguagemSimples') !== '0';
function usarPerfil(p) {
  desligados.clear();
  for (const [tema] of ASSUNTOS) if (!p.assuntos.includes(tema)) desligados.add(tema);
  quanto = p.quanto;
  guardarComunicacao();
}
function guardarComunicacao() {
  localStorage.setItem('assuntosDesligados', JSON.stringify([...desligados]));
  localStorage.setItem('quantoFalar', quanto);
  pintarComunicacao();
}
function pintarComunicacao() {
  const atual = perfilAtual(desligados, quanto);
  for (const b of conteudo.querySelectorAll('[data-perfil]')) b.setAttribute('aria-pressed', b.dataset.perfil === atual?.id);
  for (const b of conteudo.querySelectorAll('[data-assunto]')) b.setAttribute('aria-pressed', quer(b.dataset.assunto));
  const el = $('#quanto');
  if (!el) return;
  el.value = quanto;
  $('#simples').setAttribute('aria-pressed', simples);
  $('#perfilNome').textContent = atual ? `Perfil ${atual.nome}` : 'Perfil personalizado';
  $('#perfilSobre').textContent = atual ? atual.sobre : 'A sua própria combinação de assuntos e de quanto ele fala.';
}
const MODOS_ERS = ['Nenhum', 'Normal', 'Volta rápida', 'Ultrapassagem'];
function modoBateria(g) {
  if (!g || !quer('energia')) return '';
  if (g.automatico) return '<p class="nota" style="margin-top:12px">Bateria no automático: o jogo escolhe o modo.</p>';
  const certo = g.atual === g.modo;
  return `<div class="modo ${certo ? 'certo' : 'trocar'}"><span class="nota">Modo de bateria</span><b>${MODOS_ERS[g.modo]}</b><span class="nota">${certo ? 'Você já está nele' : `Agora em ${(MODOS_ERS[g.atual] ?? '–').toLowerCase()}`}</span></div>`;
}
const PEDIDOS = [['geral', 'Situação'], ['frente', 'Carro da frente'], ['tras', 'Carro de trás'], ['estrategia', 'Estratégia'], ['clima', 'Clima'], ['energia', 'Energia']];
function responder(frases) {
  mostrarResposta(frases.join(' '));
  falar(frases, { teste: true });
}
function pintarVivo() {
  const painel = $('#painel');
  if (!painel) return;
  const q = est.quadro;
  if (!q) { painel.innerHTML = `<div class="c12">${vazio('Aguardando o jogo', 'Entre na pista com a telemetria ligada e os dados aparecem aqui.', 'conexao', 'Ver como conectar')}</div>`; return; }
  const p = q.proxima, d = q.delta;
  const mapa = est.mapa?.sessaoId === q.sessaoId && est.mapa.mapa ? miniMapa({ ...est.mapa, curva: p?.n, distancia: q.distancia }) : '';
  const w = d == null ? 0 : Math.min(50, (Math.abs(d) / 2000) * 50);
  const freando = p && !p.semFreio && !p.semAlvo && p.freadaEm <= 0;
  const carro = estadoDoCarro(q.danos, q.desgaste), ers = Math.round((q.ers ?? 0) * 100), par = q.parada, gasto = gastoAoVivo(q);
  const roda = (i, nome) => { const g = q.desgaste?.[i] ?? 0, [cls, palavra] = estadoPneu(q.tempInt[i]); return `<div class="roda-dado"><span class="nota">${nome}${q.tempFreios ? `<span class="freio">freio ${q.tempFreios[i]}°</span>` : ''}</span><b>${Math.round(g)}%</b>${medidor(g, nivel(g, 45, 70))}<span class="temp ${cls}">${q.tempInt[i]} °C, ${palavra}</span></div>`; };
  const cel = (nome, valor, sub = '') => `<div><dt>${nome}</dt><dd>${valor}${sub ? `<small>${sub}</small>` : ''}</dd></div>`;
  const sc = q.sc === 1 ? 'safety car' : q.sc === 2 ? 'safety car virtual' : '';
  painel.innerHTML = `
    <dl class="q-faixa ${sc ? 'sc' : ''}">${cel('Volta', `${q.numVolta}${q.totalVoltas ? `<i> de ${q.totalVoltas}</i>` : ''}`, sc)}${cel('Volta atual', tempo(q.tempo))}${cel('Setor 1', q.s1 ? num(q.s1 / 1000, 1) : '–')}${cel('Setor 2', q.s2 ? num(q.s2 / 1000, 1) : '–')}${cel('Última', tempo(q.ultima))}${cel('Melhor', tempo(q.melhor))}</dl>
    <section class="cartao q-delta"><h2>Diferença para ${esc(q.refNome ?? 'a referência')}</h2>
      <div class="heroi ${classeDif(d)}">${d == null ? '–' : dif(d, 2)}<small> s</small></div>
      <div class="barra-delta" aria-hidden="true"><i class="${classeDif(d)}" style="left:${d > 0 ? 50 : 50 - w}%;width:${w}%"></i></div>
      <p class="nota">${q.invalida ? '<b class="ruim">Volta anulada</b>' : d == null ? 'Depois da primeira volta limpa' : d > 0 ? 'Você está mais lento' : 'Você está mais rápido'}</p></section>
    <section class="cartao q-curva ${freando ? 'freando' : ''}"><div><h2>Próxima curva</h2>
      ${p ? `<p class="curva-nome">${esc(p.nome)} <span class="nota">à ${esc(p.lado)}</span></p>
        <div class="heroi freada">${p.semAlvo ? '<small>Complete uma volta limpa</small>' : p.semFreio ? '<span class="curto">Sem freio</span>' : freando ? 'Freie' : `${p.freadaEm}<small> m até frear</small>`}</div>
        ${p.semFreio || p.semAlvo ? '' : medidor(freando ? 100 : (1 - Math.min(p.freadaEm, 300) / 300) * 100, freando ? 'critico' : 'aviso')}
        <p class="nota">${p.marcha}ª marcha, no mínimo ${p.vMin} km/h</p>`
    : '<div class="heroi">–</div><p class="nota">Depois da primeira volta limpa</p>'}</div>${mapa}</section>
    <section class="cartao q-disputa" aria-label="${q.corrida ? 'Disputa' : 'Posição na sessão'}">${q.corrida ? `${vizinhoVivo('à frente', q.frente)}<div class="minha-pos"><b>P${q.posicao}</b><span>${q.carros ? `de ${q.carros}` : 'você'}</span><span class="so-baixa">volta ${q.numVolta}${q.totalVoltas ? `/${q.totalVoltas}` : ''}</span></div>${vizinhoVivo('atrás', q.tras)}`
    : q.tomada ? `<h2>Rival${q.tomada.rival?.nome ? `: ${esc(q.tomada.rival.nome)}` : ''}</h2><div class="heroi"><span class="curto">${tempo(q.tomada.rival?.tempo)}</span></div><p class="nota">${!q.tomada.rival ? 'Nenhum rival carregado no jogo' : q.melhor ? `${dif(q.melhor - q.tomada.rival.tempo)} s para a sua melhor volta aqui` : 'Complete uma volta limpa para comparar'}</p>`
    : `<h2>Posição na sessão</h2><div class="heroi">P${q.posicao}</div>`}</section>
    <section class="cartao q-carro"><div class="q-titulo"><h2>${pneu(q.compostoId, q.composto ?? '–')}, ${quantas(q.idadePneu ?? 0, 'volta', 'voltas')}</h2>${carro.resumo}</div>
      <div class="carro-vivo"><div>${roda(2, 'Diant. esq.')}${roda(0, 'Tras. esq.')}</div>${carro.desenho}<div>${roda(3, 'Diant. dir.')}${roda(1, 'Tras. dir.')}</div></div>${gasto || `<p class="nota">${q.tomada ? 'Na tomada de tempo o pneu não gasta.' : 'O número é quanto cada pneu já gastou.'}</p>`}</section>
    <section class="cartao q-energia"><div class="velocimetro"><div><span class="grande">${q.velocidade}</span><span class="nota">km/h</span></div>
      <div class="marcha" role="img" aria-label="Marcha">${q.marcha === 0 ? 'N' : q.marcha < 0 ? 'R' : q.marcha}</div></div>
      <div class="pedais"><span class="pedal">Acelerador</span>${medidor(q.acel * 100, 'bom-m pedal')}<span class="pedal">Freio</span>${medidor(q.freio * 100, 'critico pedal')}${q.tomada ? '' : `<span>Bateria <b>${ers}%</b></span>${medidor(ers)}`}</div>
      ${modoBateria(q.guia)}</section>
    <section class="cartao q-prova" aria-label="${q.corrida ? 'Até a bandeirada' : 'Esta volta'}"><dl>
      ${q.corrida ? cel('Próxima parada', !par ? '–' : par.fim ? 'Nenhuma' : `Volta ${par.volta}`, !par ? 'plano a partir da volta 2' : par.fim ? 'vá até o fim' : esc(`${par.nome.toLowerCase()}${par.retorno ? `. ${par.retorno}` : ''}`)) : ''}
      ${q.tomada ? '' : cel('Combustível', q.combustivel == null ? '–' : `<span class="${q.corrida && q.combustivel < 0 ? 'ruim' : ''}">${!q.corrida ? '' : q.combustivel >= 0 ? '+' : '−'}${num(Math.abs(q.combustivel), 1)}</span>`, q.corrida ? 'voltas de sobra' : 'voltas no tanque')}
      ${cel('Clima', `<span class="palavra">${esc(q.tempoClima ?? '–')}</span>`, q.mudaClima ? `${esc(q.mudaClima.nome.toLowerCase())} em ${q.mudaClima.minutos} min (${q.mudaClima.chuva}%)` : `pista a ${q.tempPista} °C`)}
      ${cel('Punições', `<span class="${q.penalidades || q.pendentes ? 'ruim' : ''}">${q.penalidades ? `${q.penalidades} s` : q.pendentes ? 'No box' : 'Nenhuma'}</span>`, `${quantas(q.avisos, 'aviso', 'avisos')} de pista${q.pendentes ? `, ${q.pendentes} a cumprir` : ''}`)}</dl></section>`;
  pintarRecado();
}
function vizinhoVivo(onde, c) {
  if (!c) return `<div class="vizinho"><p class="nota">Ninguém ${onde}</p></div>`;
  const ritmo = c.ritmo == null || Math.abs(c.ritmo) < 50 ? '' : `${num(Math.abs(c.ritmo) / 1000, 1)} s/volta mais ${c.ritmo > 0 ? 'lento' : 'rápido'}`;
  return `<div class="vizinho"><div class="linha"><b>${esc(c.nome)}</b><b class="gap ${c.gap < 1000 ? 'ruim' : ''}">${num(c.gap / 1000, 1)} s</b></div>
    <p class="nota">${[c.noBox ? 'no box' : c.nomePneu ? `${pneu(c.composto, c.nomePneu)}, ${quantas(c.idade, 'volta', 'voltas')}` : '', c.pena ? `${c.pena} s de punição` : '', ritmo].filter(Boolean).join(' · ')}</p></div>`;
}
const PECAS_MOTOR = { ice: 'Motor a combustão', mguk: 'MGU-K', mguh: 'MGU-H', es: 'Bateria (peça)', ce: 'Central eletrônica', tc: 'Turbo' };
const gravidade = (x) => (x >= 40 ? 'critico' : x >= 10 ? 'aviso' : x > 0 ? 'leve' : '');
function estadoDoCarro(d, desgaste) {
  if (!d) return { resumo: '', desenho: '<span></span>', lista: '' };
  const avarias = [
    ...PARTES.map(([k, nome]) => [nome, d[k]]),
    // O jogo repete o desgaste no dano do pneu: só o que passa dele é batida ou furo.
    ...RODAS.flatMap(([i, nome]) => [[`Pneu ${nome.toLowerCase()}`, (d.pneus?.[i] ?? 0) - (desgaste?.[i] ?? 0), 10], [`Freio ${nome.toLowerCase()}`, d.freios?.[i] ?? 0, 10], [`Bolhas no pneu ${nome.toLowerCase()}`, d.bolhas?.[i] ?? 0, 10]]),
    // Peças do motor gastam aos poucos em toda corrida: só interessam quando já pesam.
    ...Object.entries(PECAS_MOTOR).map(([k, nome]) => [`${nome}, desgaste`, d.pecas[k], 60]),
  ].filter(([, x, minimo = 1]) => x >= minimo).sort((a, b) => b[1] - a[1]);
  const falhas = [[d.estourado, 'Motor estourado'], [d.travado, 'Motor travado'], [d.falhaDRS, 'DRS com falha'], [d.falhaERS, 'Bateria (ERS) com falha']].filter(([x]) => x);
  const selos = [...falhas.map(([, nome]) => `<span class="selo alto">${nome}</span>`), ...avarias.map(([nome, x]) => `<span class="selo ${x >= 40 ? 'alto' : 'medio'}">${nome}: ${Math.round(x)}%</span>`)];
  return {
    // No quadro cabem os dois piores; a lista completa fica logo abaixo dele.
    resumo: `<span class="chips">${selos.slice(0, 2).join('') || '<span class="selo bom">carro inteiro</span>'}${selos.length > 2 ? `<span class="selo medio">+${selos.length - 2}</span>` : ''}</span>`,
    desenho: desenhoCarro((k) => (typeof k === 'number' ? nivel(Math.max(desgaste?.[k] ?? 0, d.pneus?.[k] ?? 0), 45, 70) : gravidade(d[k])), (k) => (typeof k === 'number' ? `Pneu ${RODAS.find(([i]) => i === k)[1].toLowerCase()}: ${Math.round(desgaste?.[k] ?? 0)}% gasto` : `${d[k]}%`)),
    lista: selos.length > 2 ? `<h2>Danos no carro</h2><div class="chips">${selos.join('')}</div>` : '',
  };
}
function pintarEngenheiro() {
  const el = $('#engenheiro');
  if (!el) return;
  const d = est.debrief, e = est.estrategia, radio = est.radio.filter((m) => quer(m.tema)), plano = quer('estrategia') && e?.aoVivo && e.planos[0];
  pintarRecado();
  el.innerHTML = `${estadoDoCarro(est.quadro?.danos, est.quadro?.desgaste).lista}<div class="duas"><div><h2>Últimos recados</h2>${radio.length ? `<ul class="recados">${radio.slice(0, 3).map((m) => `<li class="${m.nivel === 'alto' ? 'alto' : ''}"><span class="nota">Volta ${m.volta}</span>${esc(m.texto)}</li>`).join('')}</ul>` : '<p class="nota">Nada por enquanto.</p>'}
    ${plano ? `<h2 class="solto">Plano de paradas</h2>${barraStints(plano.stints)}<p>${textoParadas(plano)}</p>${motivoPlano(plano)}` : ''}</div>
    <div><h2>O que corrigir da volta ${d ? d.volta : 'anterior'}</h2>${!quer('curvas') ? '<p class="nota">O assunto "Curvas e pilotagem" está desligado.</p>' : d && !d.referencia ? `<ul class="lista">${d.frases.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : d ? `<p class="nota sub">${tempo(d.tempo)}, <span class="${classeDif(d.tempo - d.referencia.tempo)}">${dif(d.tempo - d.referencia.tempo)} s</span> contra a referência${d.valida ? '' : '. <span class="ruim">Volta anulada</span>'}</p>
    <ul class="lista">${d.trechos.slice(0, 3).map((t) => itemTrecho(t, d.trechos[0].perda)).join('') || '<li>Nada relevante a corrigir nesta volta.</li>'}</ul>` : '<p class="nota">O recado chega ao fim de cada volta completa.</p>'}</div></div>`;
  const alertas = $('#alertas');
  if (alertas) alertas.innerHTML = (e?.aoVivo ? e.alertas : []).filter((a) => quer(a.tema)).map(cartaoAlerta).join('');
}
const cartaoAlerta = (a) => `<div class="alerta ${a.nivel}" role="note"><b>${a.nivel === 'alto' ? 'Urgente' : 'Atenção'}</b><span>${esc(a.texto)}</span></div>`;
const itemTrecho = (t, maximo) => { const c = t.causas[0], s = simples && c?.simples; return `<li><div class="linha"><b>${esc(t.nome)}${t.onde ? ` <span class="nota">à ${esc(t.lado)}, ${esc(t.onde)}</span>` : ''}</b><b class="ruim num">${dif(t.perda, 2)} s</b></div>${barraPerda(t.perda, maximo)}${c ? `<p>${esc(s ? s.oque : c.titulo)}</p>${faca(esc(s ? s.faca : c.acao))}` : ''}</li>`; };

// ---------- Voltas e curvas ----------
const mapaGrande = (a, perdas, selecionada, largura = 520, altura = 340) => mapaPista({ largura, altura, mapa: a, perdas, selecionada });
const legendaMapa = '<div class="legenda"><span><i style="background:#eb6263"></i>perde tempo</span><span><i style="background:#6e6e6e"></i>igual</span><span><i style="background:var(--voce)"></i>ganha tempo</span></div>';
const listaCurvas = (lista, campo) => `<ol class="lista prioridades">${lista.map((p, i) => `<li><div class="linha"><span><span class="ordem">${i + 1}</span><button type="button" class="link" data-curva="${p.n}"><b>${esc(p.nome)}</b></button> <span class="nota">à ${p.lado}</span></span><b class="ruim num">${dif(p[campo], 2)} s</b></div>
  ${p.causa ? `<p>${esc(p.causa.titulo)}</p>${faca(esc(p.causa.acao))}` : '<p>Compare com o seu recorde ou com outro piloto para ver a causa.</p>'}<div class="chips">${seloErro(p)}${seloConfianca(p.confianca, p.porque, p.p)}</div>${mais('Por que o app diz isso?', `<p class="nota">${esc(p.porque)}</p>`)}</li>`).join('')}</ol>`;
async function telaVoltas(vigente) {
  if (/^carro/.test(est.ref) && est.refSessao !== est.id) est.ref = 'auto'; // em outra sessão, o mesmo número é outro piloto
  const a = await api(`analise?${new URLSearchParams({ id: est.id, volta: est.volta, ref: est.ref })}`);
  if (!vigente()) return;
  const opVoltas = a.voltas.filter((v) => v.completa).map((v) => `<option value="${v.numero}" ${v.numero === a.volta ? 'selected' : ''}>Volta ${v.numero} · ${tempo(v.tempo)}${v.limpa ? '' : v.box ? ' · box' : !v.valida ? ' · anulada' : v.dano ? ' · danificado' : ''}</option>`).join('');
  const nomesRef = [['auto', 'Automática', true], ['rival', 'Adversário mais rápido', a.referencias?.rival], ['historica', 'Seu recorde na pista', a.referencias?.historica], ['ideal', 'Sua volta ideal', a.referencias?.ideal],
    ...(a.sessao.corrida ? [['frente', 'Carro à sua frente', a.referencias?.frente], ['tras', 'Carro atrás de você', a.referencias?.tras]] : [])];
  const opRef = ([v, n, ok]) => `<option value="${v}" ${v === est.ref ? 'selected' : ''} ${ok ? '' : 'disabled'}>${n}</option>`, pilotos = a.referencias?.pilotos ?? [];
  const filtro = opVoltas ? `<div class="filtros"><label class="campo">Volta analisada<select id="fVolta">${opVoltas}</select></label>
    <label class="campo">Comparar com<select id="fRef">${nomesRef.map(opRef).join('')}${(a.referencias?.fantasmas ?? []).length ? `<optgroup label="Tomada de tempo">${a.referencias.fantasmas.map((p) => opRef([p.ref, `${esc(p.nome)} · ${tempo(p.tempo)}`, true])).join('')}</optgroup>` : ''}<optgroup label="Melhor volta de cada piloto">${pilotos.map((p) => opRef([p.ref, `${p.pos ? `P${p.pos} · ` : ''}${esc(p.nome)} · ${tempo(p.tempo)}`, true])).join('') || opRef(['', 'Só em sessões gravadas a partir de agora', false])}</optgroup></select></label></div>` : '';
  if (a.vazio) { conteudo.innerHTML = `${abertura({ nome: 'Voltas e curvas', frase: 'Ainda não dá para comparar', apoio: esc(a.vazio), filtro })}${avisoDados(a.dados)}<div class="grade">${cartao('c12', 'Voltas da sessão', tabelaVoltas(a))}</div>`; est.repintar = null; ligarFiltros(); return; }

  const v = a.voltas.find((x) => x.numero === a.volta), delta = v.tempo - a.referencia.tempo;
  const porCurva = Object.fromEntries(a.comparacao.trechos.map((t) => [t.n, t]));
  const prioridades = a.prioridades.filter((p) => p.confianca !== 'baixa').slice(0, 3), suspeitas = a.prioridades.filter((p) => p.confianca === 'baixa' && p.perda >= 30 && p.causa).slice(0, 3), deslizes = a.prioridades.flatMap((p) => (p.pontuais ?? []).map((x) => ({ ...x, nome: p.nome }))).sort((x, y) => y.perda - x.perda).slice(0, 4);
  const ganho = prioridades.reduce((s, p) => s + p.ganho, 0), emOrdem = [...a.prioridades].sort((x, y) => x.n - y.n);
  const diferenteOficial = a.mapa.oficiais && a.mapa.oficiais !== a.mapa.curvas.length;
  const pior = a.comparacao.trechos.reduce((m, t) => (t.perda > (m?.perda ?? 0) ? t : m), null);
  conteudo.innerHTML = `${abertura({ nome: 'Voltas e curvas',
    frase: prioridades.length ? `Dá para ganhar <span class="bom">${num(ganho / 1000, 2)} s</span> por volta em ${quantas(prioridades.length, 'curva', 'curvas')}` : suspeitas.length ? 'Nenhuma curva com perda comprovada ainda' : 'Nenhuma curva com perda clara contra esta referência',
    apoio: prioridades.length ? `Comece pela <b>${esc(prioridades[0].nome)}</b>. Só entram diferenças com significância estatística, já sem o efeito do pneu gasto.` : suspeitas.length ? `A maior suspeita é a <b>${esc(suspeitas[0].nome)}</b>, mas ainda pode ser acaso. Mais voltas limpas, em mais de um dia, resolvem a dúvida.` : 'Compare com outra referência para procurar mais tempo.', filtro,
    figura: `<div id="mapa"></div>${legendaMapa}`,
    numeros: [[`Volta ${v.numero}`, tempo(v.tempo), [v.s1, v.s2, v.s3].map((s) => num(s / 1000, 1)).join(' + ')], ['Referência', tempo(a.referencia.tempo), esc(a.referencia.nome)], ['Diferença', `${dif(delta)} s`, pior ? `a maior parte na ${esc(pior.nome)}` : '', classeDif(delta)], ['Sua volta ideal', tempo(a.ideal), a.ideal ? 'o seu melhor de cada trecho somado' : 'precisa de duas voltas limpas']] })}
    ${partes('voltas', [['curvas', 'Onde perde tempo', `<section class="cartao c6 estica"><h2>O que corrigir primeiro</h2>
      ${prioridades.length ? listaCurvas(prioridades, 'ganho') : '<p>Nenhuma perda comprovada: nada aqui passou no teste de significância.</p>'}
      ${!suspeitas.length ? '' : prioridades.length ? mais(quantas(suspeitas.length, 'suspeita sem prova', 'suspeitas sem prova'), listaCurvas(suspeitas, 'perda')) : `<h3>Suspeitas, ainda sem prova</h3>${listaCurvas(suspeitas, 'perda')}`}${EXPLICA_P}
      ${deslizes.length ? mais(`${quantas(deslizes.length, 'erro', 'erros')} de uma volta só`, `<p class="nota">Não são vício: não precisa mudar o jeito de fazer a curva.</p><ul class="lista">${deslizes.map((x) => `<li class="linha"><span>Volta ${x.volta}, ${esc(x.nome)}</span><b class="num">${dif(x.perda, 2)} s</b></li>`).join('')}</ul>`) : ''}</section>
      <section class="cartao c6 estica"><h2>Volta ${v.numero}, curva por curva</h2><p class="nota sub">Contra ${esc(a.referencia.nome)}. Clique em uma curva para ver a telemetria dela.</p>
      ${barrasZero(emOrdem.map((p) => { const t = porCurva[p.n]; return { rotulo: p.nome, valor: t.perda, texto: `${dif(t.perda, 2)} s`, dados: `data-curva="${p.n}"`, dica: t.causas[0]?.titulo ?? 'Sem diferença relevante' }; }))}</section>`],
    ['telemetria', 'Telemetria', `<section class="cartao c12"><div class="linha"><h2 id="tituloGraf"></h2><span class="filtros"><label class="campo em-linha">Trecho<select id="fCurva"><option value="">Volta inteira</option>${a.mapa.curvas.map((c) => `<option value="${c.n}">${esc(c.nome)}</option>`).join('')}</select></label></span></div>
      <div class="legenda"><span><i style="background:var(--voce)"></i>Você, volta ${v.numero}</span><span><i style="background:var(--ref)"></i>${esc(a.graficos.refNome)}</span><span>Passe o mouse ou use as setas para ler os valores</span></div><div id="detalhe"></div>
      <div class="graficos" id="graf" tabindex="0" aria-label="Gráficos da volta. Use as setas para percorrer."></div></section>`],
    ['sessao', 'Todas as voltas', cartao('c12', 'Voltas da sessão', tabelaVoltas(a))],
    ['tabela', 'Todas as curvas', `<section class="cartao c12"><h2>Todas as curvas</h2>
      ${diferenteOficial ? `<p class="nota sub">O app encontrou ${a.mapa.curvas.length} curvas pelo traçado e a pista tem ${a.mapa.oficiais} oficiais: curvas coladas viram uma só. Renomeie se quiser.</p>` : ''}
      <div class="rolagem"><table><thead><tr><th>Curva</th><th class="n">Nesta volta</th><th class="n">No normal</th><th class="n">Varia</th><th class="n">Mínima (ref.)</th><th>Causa principal</th><th></th></tr></thead><tbody>
      ${emOrdem.map((p) => { const t = porCurva[p.n], c = t.causas[0] ?? p.causa; return `<tr data-curva="${p.n}"><td><button type="button" class="link">${esc(p.nome)}</button> <span class="nota">${p.lado}</span></td><td class="n ${classeDif(t.perda)}">${dif(t.perda)}</td><td class="n">${dif(p.perda)}</td><td class="n">±${num(p.variacao / 1000, 2)}</td>
        <td class="n">${t.voce.vMin} (${t.referencia.vMin})</td><td class="livre">${c ? esc(c.titulo) : '–'}</td><td><button type="button" class="link" data-renomear="${p.n}">renomear</button></td></tr>`; }).join('')}
      </tbody></table></div><p><button type="button" id="recalcular">Detectar as curvas de novo</button></p></section>`]])}`;
  $('.abertura').insertAdjacentHTML('afterend', avisoDados(a.dados));
  if (a.observacao) $('.abertura').insertAdjacentHTML('afterend', `<div class="alerta" role="note"><b>Atenção</b><span>${esc(a.observacao)}</span></div>`);
  ligarFiltros();
  const pintar = () => { pintarMapa(a, porCurva); pintarGraficos(a, porCurva); };
  pintar();
  est.repintar = pintar;
  const escolher = (n) => { est.curva = n; abrirParte('telemetria'); $('.partes').scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  $('#mapa').addEventListener('click', (e) => { const c = e.target.closest('[data-curva]'); if (c) escolher(Number(c.dataset.curva)); });
  $('#fCurva').onchange = (e) => { est.curva = Number(e.target.value) || null; pintar(); };
  $('#recalcular').onclick = async () => { await api('recalcular-curvas', { pista: a.sessao.pistaId }); est.curva = null; desenhar(); };
  for (const el of conteudo.querySelectorAll('tr[data-curva], .prioridades [data-curva], .bz-linha[data-curva]')) el.addEventListener('click', async (e) => {
    const r = e.target.closest('[data-renomear]');
    if (!r) return escolher(Number(el.dataset.curva));
    const atual = a.mapa.curvas.find((c) => c.n === Number(r.dataset.renomear));
    const nome = prompt('Novo nome da curva', atual.nome);
    if (nome === null) return;
    try { await api('curva', { pista: a.sessao.pistaId, n: atual.n, nome }); desenhar(); } catch (erro) { alert(`Não foi possível renomear: ${erro.message}`); }
  });
}
function ligarFiltros() {
  $('#fVolta')?.addEventListener('change', (e) => { est.volta = e.target.value; desenhar(); });
  $('#fRef')?.addEventListener('change', (e) => { est.ref = e.target.value; est.refSessao = est.id; desenhar(); });
  for (const tr of conteudo.querySelectorAll('tr[data-volta]')) tr.addEventListener('click', () => { est.volta = tr.dataset.volta; desenhar(); scrollTo(0, 0); });
}
function tabelaVoltas(a) {
  const validas = a.voltas.filter((v) => v.completa && v.valida);
  const menor = (campo, lista) => lista.reduce((m, v) => (v[campo] > 0 && v[campo] < m ? v[campo] : m), Infinity);
  const melhor = { tempo: menor('tempo', a.voltas.filter((v) => v.valeTempo)), s1: menor('s1', validas), s2: menor('s2', validas), s3: menor('s3', validas) };
  const celula = (v, campo, texto) => `<td class="n ${v.valida && v[campo] === melhor[campo] ? 'melhor' : ''}">${texto}</td>`;
  return `<p class="nota" style="margin-bottom:12px">Em verde, o seu melhor tempo e os seus melhores setores da sessão. Clique em uma volta para analisar.</p>
  <div class="rolagem"><table><thead><tr><th>Volta</th><th class="n">Tempo</th><th class="n">S1</th><th class="n">S2</th><th class="n">S3</th><th>Pneu</th><th class="n">Desgaste</th><th class="n">Máxima</th><th>Situação</th></tr></thead><tbody>${a.voltas.map((v) => `
  <tr ${v.completa ? `data-volta="${v.numero}"` : ''} class="${v.numero === a.volta ? 'atual' : ''}"><td>${v.completa ? `<button type="button" class="link">${v.numero}</button>` : v.numero}</td>${celula(v, 'tempo', tempo(v.tempo))}${['s1', 's2', 's3'].map((s) => celula(v, s, v[s] ? num(v[s] / 1000, 3) : '–')).join('')}
  <td>${pneu(v.composto, v.nomeComposto)} <span class="nota">${v.idadePneu ?? 0} v</span></td><td class="n">${v.desgasteFim ? `${Math.round(Math.max(...v.desgasteFim))}%` : '–'}</td><td class="n">${v.velMax} km/h</td>
  <td>${[!v.completa && 'incompleta', v.box && 'box', v.largada && 'largada', v.sc && 'safety car', !v.valida && 'anulada', v.dano && `${v.dano.nome} ${v.dano.pct}%`, v.flashback && 'flashback'].filter(Boolean).map((x) => `<span class="etiqueta">${x}</span>`).join(' ') || '<span class="selo bom">limpa</span>'}</td></tr>`).join('')}</tbody></table></div>`;
}

function pintarMapa(a, porCurva) {
  const el = $('#mapa');
  if (el) el.innerHTML = mapaGrande(a.mapa, Object.fromEntries(Object.values(porCurva).map((t) => [t.n, t.perda])), est.curva);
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
  const pct = (v) => (v == null ? '–' : `${Math.round(v * 100)}%`);
  el.innerHTML = [
    linhas({ ...comum, altura: 130, titulo: 'Diferença acumulada (s): subindo, você perde tempo', series: [{ cor: 'var(--voce)', y: delta }], zero: 0, formatoY: (v) => num(v, 2) }),
    linhas({ ...comum, altura: 220, titulo: 'Velocidade (km/h)', series: dupla('v') }),
    linhas({ ...comum, altura: 100, titulo: 'Acelerador', series: dupla('acel'), yMin: 0, yMax: 1, marcasY: [0, 0.5, 1], formatoY: pct }),
    linhas({ ...comum, altura: 100, titulo: 'Freio', series: dupla('freio'), yMin: 0, yMax: 1, marcasY: [0, 0.5, 1], formatoY: pct }),
    linhas({ ...comum, altura: 122, titulo: 'Marcha (números embaixo: curvas)', series: dupla('marcha'), yMin: 1, yMax: 8, marcasY: [2, 4, 6, 8], base: true }),
  ].join('');
  $('#tituloGraf').textContent = curva ? `${curva.nome}, de perto` : 'A volta inteira';
  $('#fCurva').value = curva?.n ?? '';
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
  const m = (x) => (x === null ? 'não freia' : `${x} m`), oculto = t.referencia.semPedais;
  const linhasTab = [['Ponto de freada', m(t.voce.freada), oculto ? '–' : m(t.referencia.freada)], ['Pico no freio', `${t.voce.pressao}%`, oculto ? '–' : `${t.referencia.pressao}%`], ['Velocidade mínima', `${t.voce.vMin} km/h`, `${t.referencia.vMin} km/h`],
    ['Marcha', `${t.voce.marcha}ª`, `${t.referencia.marcha}ª`], ['Acelerador cheio em', t.voce.pleno === null ? 'não chega' : `${t.voce.pleno} m`, oculto ? '–' : t.referencia.pleno === null ? 'não chega' : `${t.referencia.pleno} m`], ['Velocidade na saída', `${t.voce.vSaida} km/h`, `${t.referencia.vSaida} km/h`]];
  return `<div class="grade detalhe"><div class="c6"><div class="linha"><h3>O que aconteceu</h3><b class="num grande-p ${classeDif(t.perda)}">${dif(t.perda)} s</b></div>
    ${barrasZero([['Entrada', t.fases.entrada], ['Meio', t.fases.meio], ['Saída', t.fases.saida]].map(([r, ms]) => ({ rotulo: r, valor: ms, texto: `${dif(ms, 2)} s` })))}
    <ul class="lista">${t.causas.slice(0, 2).map((c) => `<li><b>${esc(c.titulo)}</b><p class="nota">${esc(c.detalhe)}</p>${faca(esc(c.acao))}</li>`).join('') || '<li>Sem perda relevante aqui.</li>'}</ul></div>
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
    mostrarDica(texto(atual), r.left + cx, cy ?? Math.max(80, r.top + 40));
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

// ---------- Como melhorar (para quem está começando) ----------
const seloErro = (p) => (p.voltas < 3 ? '' : `<span class="selo ${p.constante ? 'alto' : 'medio'}">${p.constante ? 'repete' : 'às vezes'}: ${p.repetiu} de ${p.voltas} voltas</span>`);
const NIVEL_CONFIANCA = { alta: [3, 'confiança alta'], media: [2, 'confiança média'], baixa: [1, 'confiança baixa'] };
const textoP = (p) => (p == null ? 'sem teste' : p < 0.001 ? 'p < 0,001' : `p = ${num(p, p < 0.1 ? 3 : 2)}`);
/** `p` só aparece quando a chamada informa: null = não deu para testar. */
const seloConfianca = (n, porque, p) => (NIVEL_CONFIANCA[n] ? `<span class="certeza"${porque ? ` title="${esc(porque)}"` : ''}><span class="barras" aria-hidden="true">${[1, 2, 3].map((k) => `<i class="${k <= NIVEL_CONFIANCA[n][0] ? 'cheia' : ''}"></i>`).join('')}</span>${NIVEL_CONFIANCA[n][1]}${p === undefined ? '' : ` <b class="num">${textoP(p)}</b>`}</span>` : '');
const EXPLICA_P = mais('O que é o p?', '<p class="nota">É a chance de o acaso, sozinho, mostrar uma diferença deste tamanho. Abaixo de 0,05 o app trata como comprovado (confiança média); abaixo de 0,01, como muito seguro (alta). O valor já é corrigido porque muitas curvas são testadas de uma vez. Ele prova que a diferença existe, não que a dica vai resolver: isso você confirma nas voltas seguintes.</p>');
/** Poucas voltas para conselhos concretos: diz quantas faltam. */
const avisoDados = (d) => (d && !d.suficiente ? `<div class="alerta" role="note"><b>${d.faltam ? 'Dados insuficientes para conselhos concretos' : 'Falta com quem comparar'}</b><span>${esc(d.texto)}</span></div>` : '');
const recolhido = (titulo, sub, corpo) => `<details class="cartao c12 abre"><summary><h2>${titulo}</h2><span class="nota">${sub}</span></summary>${corpo}</details>`;
const seloTreino = (r) => { const [classe, nome] = { melhorou: ['bom', 'funcionou'], piorou: ['alto', 'piorou'], semEfeito: ['medio', 'sem efeito'], faltam: ['medio', 'em andamento'] }[r?.veredito] ?? ['medio', 'sem medição']; return `<span class="selo ${classe}">${nome}</span>`; };
/** A mesma dica já foi testada em outra curva? */
function notaDica(tr, p) {
  const t = tr?.feitos.find((x) => x.codigo && x.codigo === p.causa.codigo);
  return t ? `<p class="nota">Você já testou esta dica na ${esc(t.nome)}, ${esc(t.pista)}: ${{ melhorou: 'funcionou', piorou: 'piorou', semEfeito: 'não fez diferença' }[t.resultado.veredito]}.</p>` : '';
}
function cartaoTreino(tr) {
  const t = tr?.ativo, r = t?.resultado;
  if (!t) return '';
  return `<section class="cartao em-treino"><div class="linha"><h2>Treinando: ${esc(t.nome)}</h2>${seloTreino(r)}</div>${t.dica ? faca(esc(t.dica.faca)) : ''}
    ${r ? `<div class="linha"><span>${r.voltas} de ${tr.total} voltas limpas</span>${medidor((r.voltas / tr.total) * 100)}</div>` : ''}<p>${esc(t.texto)}</p>
    ${mais('Como o app confere', `<p class="nota">Compara o seu tempo nesta curva com o de antes do treino, já descontando pneu e combustível. O resultado sai na 4ª, na 8ª ou na ${tr.total}ª volta limpa, e não a cada volta: olhar toda hora acharia melhora onde não há.</p>`)}<button type="button" id="encerrarTreino">Encerrar o treino</button></section>`;
}
async function telaAprender(vigente) {
  const id = est.id;
  const [a, m, tr] = id ? await Promise.all([api(`analise?${new URLSearchParams({ id })}`), api(`mapa?id=${encodeURIComponent(id)}`), api(`treino?id=${encodeURIComponent(id)}`)]) : [null, null, null];
  if (!vigente()) return;
  const treinar = (a?.prioridades ?? []).filter((p) => p.ganho >= 30 && p.causa?.simples).slice(0, 3);
  const sobre = Object.fromEntries((m?.mapa?.curvas ?? []).map((c) => [c.n, c]));
  const perdas = Object.fromEntries((a?.prioridades ?? []).map((p) => [p.n, p.perda]));
  conteudo.innerHTML = `${abertura({ nome: 'Como melhorar', frase: treinar.length ? (treinar[0].confianca === 'baixa' ? `Suspeita: ${esc(treinar[0].nome)}, ainda sem prova` : `Treine primeiro a ${esc(treinar[0].nome)}`) : id ? 'Nenhuma curva para treinar agora' : 'O básico de uma volta rápida',
    apoio: treinar.length ? 'Uma curva por vez: só passe para a próxima quando a primeira sair igual em três voltas seguidas.' : esc(!id ? 'Complete duas voltas na pista e as suas curvas aparecem aqui, explicadas passo a passo.' : a.vazio ?? 'Você está perto da sua melhor volta em todas elas.') })}
    ${avisoDados(a?.dados)}${cartaoTreino(tr)}
    ${treinar.length ? `<section class="treino"><div class="treino-lista" role="group" aria-label="Curvas para treinar">${treinar.map((p, i) => `<button type="button" data-treino="${i}"><span class="ordem">${i + 1}</span><span><b>${esc(p.nome)}</b><small>à ${esc(p.lado)}, ${esc(sobre[p.n]?.onde ?? '')}</small></span><b class="ruim num">${dif(p.ganho, 2)} s</b></button>`).join('')}</div><div class="cartao" id="licao" aria-live="polite"></div></section>` : ''}
    <div class="grade basico"><h2 class="c12">O básico</h2>${recolhido('Toda curva tem quatro passos', 'frear, virar, tocar por dentro e acelerar', `<div class="licao-curva">${desenhoCurva()}<ol class="lista">${PASSOS_CURVA.map(([cor, nome, texto], i) => `<li><span class="ordem passo-${cor}">${i + 1}</span><b>${nome}</b><p>${texto}</p></li>`).join('')}</ol></div>
      ${faca('É melhor entrar devagar e sair rápido do que entrar rápido e sair devagar. A velocidade da saída acompanha você na reta inteira.')}`)}
    ${m?.mapa ? recolhido('Qual curva é qual', 'o mapa numerado da pista', `<div class="grade"><div class="c7"><p class="nota">A bolinha branca é a linha de chegada. Clique em um número para ver como reconhecer a curva.</p><div id="mapaCurvas"></div><div id="qualCurva" role="status"></div></div>
    <div class="c5"><h3>Na ordem da volta</h3><ol class="lista curvas-ordem">${m.mapa.curvas.map((c) => `<li><button type="button" class="link" data-ver-curva="${c.n}"><b>${esc(c.nome)}</b></button> <span class="nota">à ${esc(c.lado)}, ${esc(c.onde)}</span></li>`).join('')}</ol></div></div>`) : ''}
    ${recolhido('Palavras que o engenheiro usa', 'o que quer dizer cada termo', `<dl class="palavras">${PALAVRAS.map(([p, t]) => `<div><dt>${p}</dt><dd>${t}</dd></div>`).join('')}</dl>`)}
    ${tr?.feitos.length ? recolhido('O que já funcionou com você', 'treinos terminados, em todas as pistas', `<ul class="lista">${tr.feitos.map((t) => `<li><div class="linha"><b>${esc(t.nome)}, ${esc(t.pista)}</b>${seloTreino(t.resultado)}</div>${t.dica ? `<p>${esc(t.dica.faca)}</p>` : ''}<p class="nota">${esc(t.texto)}</p></li>`).join('')}</ul>`) : ''}</div>`;
  const encerrar = $('#encerrarTreino');
  if (encerrar) encerrar.onclick = async () => { try { await api('encerrar-treino', { id: tr.ativo.id }); desenhar(); } catch (e) { alert(`Não foi possível encerrar: ${e.message}`); } };
  const licao = (i) => {
    const p = treinar[i], s = p.causa.simples;
    for (const b of conteudo.querySelectorAll('[data-treino]')) b.setAttribute('aria-pressed', Number(b.dataset.treino) === i);
    $('#licao').innerHTML = `<div class="licao"><div>${m?.mapa ? miniMapa({ ...m, curva: p.n }) : ''}<div class="chips">${seloErro(p)}${seloConfianca(p.confianca, p.porque, p.p)}</div></div>
      <ol class="tres"><li><h3>O que aconteceu</h3><p>${esc(s.oque)}</p></li><li class="destaque"><h3>Faça assim</h3><p>${esc(s.faca)}</p></li><li><h3>Deu certo se</h3><p>${esc(s.sinal)}</p></li></ol></div>${p.porque ? `<p class="nota">Por que esta curva: ${esc(p.porque)}</p>` : ''}
      ${notaDica(tr, p)}${tr?.ativo ? '' : '<p><button type="button" class="principal" id="treinar">Treinar esta curva</button> <span class="nota">O app compara as suas próximas voltas com as de antes e diz se funcionou.</span></p><p class="nota ruim" id="erroTreino" role="alert"></p>'}`;
    const b = $('#treinar');
    if (b) b.onclick = async () => { try { await api('treino', { id, curva: p.n }); desenhar(); } catch (e) { $('#erroTreino').textContent = `${e.message}.`; } };
  };
  if (treinar.length) { licao(0); for (const b of conteudo.querySelectorAll('[data-treino]')) b.onclick = () => licao(Number(b.dataset.treino)); }
  est.repintar = null;
  if (!m?.mapa) return;
  let escolhida = treinar[0]?.n ?? 1;
  const pintar = () => {
    const c = sobre[escolhida];
    $('#mapaCurvas').innerHTML = mapaGrande(m.mapa, perdas, escolhida, 600, 380);
    $('#qualCurva').innerHTML = `<p><b>${esc(c.nome)}</b>: ${c.tipo === 'retorno fechado' ? 'um retorno fechado' : `curva ${esc(c.tipo)}`} à ${esc(c.lado)}, ${esc(c.onde)}.${c.reta >= 300 ? ` A reta antes dela tem ${Math.round(c.reta / 10) * 10} m.` : ''} Você passa por ela a uns ${c.velApice} km/h.</p>`;
  };
  const ver = (e) => { const el = e.target.closest('[data-curva], [data-ver-curva]'); if (el) { escolhida = Number(el.dataset.curva ?? el.dataset.verCurva); pintar(); } };
  $('#mapaCurvas').addEventListener('click', ver);
  $('.curvas-ordem').addEventListener('click', ver);
  pintar();
}

// ---------- Acerto ----------
const GRUPOS_ACERTO = [
  ['Aerodinâmica', ['asaDianteira', 'asaTraseira']], ['Transmissão', ['difAcelerando', 'difSoltando']],
  ['Geometria', ['cambagemDianteira', 'cambagemTraseira', 'convergenciaDianteira', 'convergenciaTraseira']],
  ['Suspensão', ['suspensaoDianteira', 'suspensaoTraseira', 'barraDianteira', 'barraTraseira', 'alturaDianteira', 'alturaTraseira']],
  ['Freios', ['pressaoFreio', 'balancoFreio', 'freioMotor']], ['Pneus', ['pressaoDE', 'pressaoDD', 'pressaoTE', 'pressaoTD']],
];
/** Onde cada item do acerto fica no desenho do carro. */
const ONDE_ACERTO = { asaDianteira: ['asaDE', 'asaDD'], asaTraseira: ['asaT'], difAcelerando: ['cambio'], difSoltando: ['cambio'], freioMotor: ['motor'], pressaoFreio: [0, 1, 2, 3], balancoFreio: [0, 1, 2, 3], pressaoDE: [2], pressaoDD: [3], pressaoTE: [0], pressaoTD: [1] };
const partesAcerto = (campo) => ONDE_ACERTO[campo] ?? (campo.endsWith('Traseira') ? [0, 1] : [2, 3]);
async function telaAcerto(vigente) {
  const a = await api(`acerto?id=${encodeURIComponent(est.id)}`);
  if (!vigente()) return;
  est.repintar = null;
  const fmt = (campo, x) => { const [, , , casas, un] = a.campos[campo]; return x == null ? '–' : `${num(x, casas)}${un}`; };
  const pos = (campo, x) => { const [, min, max] = a.campos[campo]; return Math.max(0, Math.min(100, ((x - min) / (max - min)) * 100)); };
  const regua = (campo, de, para, nomeDe, nomePara) => { const [, min, max] = a.campos[campo], i = Math.min(pos(campo, de), pos(campo, para)), l = Math.abs(pos(campo, de) - pos(campo, para)); return `<div class="faixa" role="img" aria-label="${nomeDe} ${fmt(campo, de)}, ${nomePara} ${fmt(campo, para)}, numa faixa de ${fmt(campo, min)} a ${fmt(campo, max)}">${de == null || para == null ? '' : `<s style="left:${i}%;width:${l}%"></s>`}${de == null ? '' : `<i class="hoje" style="left:${pos(campo, de)}%"></i>`}${para == null ? '' : `<i class="teste" style="left:${pos(campo, para)}%"></i>`}</div>`; };
  const s0 = a.sugestoes[0], focos = new Set(s0 ? partesAcerto(s0.campo) : []);
  const escolha = `<div class="chips" role="group" aria-label="Como você joga">${Object.entries(a.controles).map(([id, nome]) => `<button type="button" class="opcao" data-controle="${id}" aria-pressed="${a.controle === id}">${nome}</button>`).join('')}<span class="ruim" role="alert"></span></div>`;
  conteudo.innerHTML = `${abertura({ nome: 'Acerto', frase: s0?.confianca === 'baixa' ? 'Nenhuma mudança comprovada ainda' : s0 ? `${esc(s0.rotulo)}: de ${fmt(s0.campo, s0.de)} para <span class="voce">${fmt(s0.campo, s0.para)}</span>` : a.atual ? 'Seu acerto está bom para o que o app mediu' : 'O jogo ainda não enviou o acerto',
    apoio: s0?.confianca === 'baixa' ? `A primeira suspeita é: ${esc(s0.motivo.split('; ')[0].toLowerCase())}. Ainda pode ser acaso: dê mais voltas limpas com este acerto.` : s0 ? `${esc(s0.motivo.split('; ')[0])}. Mude só este item, dê três voltas limpas e veja se melhorou.` : a.voltasAvaliadas ? 'Nenhum desequilíbrio claro.' : 'Complete algumas voltas fora do box para o app medir o carro.',
    figura: s0 ? `<div class="carro-acerto">${desenhoCarro((k) => (focos.has(k) ? 'foco' : ''), (k) => (focos.has(k) ? 'mudar aqui' : 'sem mudança agora'))}</div>` : '' })}
    ${a.controle ? '' : `<section class="cartao pergunta"><div><b>Você joga no controle, teclado ou volante?</b><div class="nota">O jogo não informa. O ponto de partida da pista muda com isso. Dá para trocar depois em Ficha completa.</div></div>${escolha}</section>`}${avisoDados(a.dados)}${a.parcFerme ? '<div class="alerta" role="note"><b>Parque fechado</b><span>Na corrida só dá para mexer na asa dianteira, durante a parada. Use o resto no próximo treino.</span></div>' : ''}
    ${partes('acerto', [['mudar', 'O que mudar', `<section class="cartao c7 estica"><h2>Teste nesta ordem, um por vez</h2>
      ${a.sugestoes.length ? `<ol class="lista">${a.sugestoes.map((s, i) => `<li><div class="linha"><span><span class="ordem">${i + 1}</span><b>${esc(s.rotulo)}</b></span><span class="de-para">${fmt(s.campo, s.de)} → <b>${fmt(s.campo, s.para)}</b></span></div>
        <div class="faixa-linha"><span class="nota">${fmt(s.campo, a.campos[s.campo][1])}</span>${regua(s.campo, s.de, s.para, 'Hoje', 'testar')}<span class="nota">${fmt(s.campo, a.campos[s.campo][2])}</span></div><p class="nota">${esc(s.motivo.split('; ')[0])}</p><div class="chips">${s.regra ? '<span class="certeza">regra do jogo, não depende de teste</span>' : seloConfianca(s.confianca, '', s.p)}</div></li>`).join('')}</ol>${mais('O que o p prova aqui?', '<p class="nota">Que o carro tem mesmo esse comportamento. Se a mudança deixa você mais rápido, só o teste em "Melhorou ou não?" responde.</p>')}<p class="nota legenda-regua"><i class="hoje"></i>hoje <i class="teste"></i>valor a testar</p>` : `<p>${a.atual ? 'Sem mudanças recomendadas com os dados atuais.' : 'Aparece quando o jogo enviar o acerto do seu carro.'}</p>`}</section>
      <section class="cartao c5 estica"><h2>O que o carro está fazendo</h2><p class="nota sub">Medido em ${quantas(a.voltasAvaliadas, 'volta', 'voltas')}.</p>
      <ul class="lista">${a.sintomas.map((s) => `<li><div class="linha"><b>${esc(s.texto)}</b><span class="selo ${s.nivel}">${s.nivel === 'alto' ? 'forte' : 'moderado'}</span></div><p class="nota">${esc(s.valor)}, ${textoP(s.p)}</p></li>`).join('') || `<li>${a.voltasAvaliadas ? 'O carro está neutro.' : 'Ainda sem voltas para medir.'}</li>`}</ul>
      ${a.auxilios?.length ? mais('Como os seus auxílios entram na conta', `<ul class="lista">${a.auxilios.map((x) => `<li><b>${esc(x.nome)}</b><p class="nota">${esc(x.texto)}</p></li>`).join('')}</ul>`) : ''}</section>`],
    ['comparar', 'Melhorou ou não?', `${cartao('c12', 'Teste da última mudança', cartaoAB(a.testeAB, fmt), `Só entram ${a.comparadoCom.grupo} nesta pista com os seus auxílios de agora.${a.comparadoCom.deFora ? ` ${quantas(a.comparadoCom.deFora, 'volta ficou', 'voltas ficaram')} de fora por ser de outro tipo de sessão ou com outros auxílios.` : ''}`)}
      ${cartao('c12', 'Acertos que você já usou nesta pista', a.comparacao.length ? `<div class="rolagem"><table><thead><tr><th>De quando</th><th>Pneu</th><th class="n">Voltas</th><th class="n">Melhor</th><th class="n">Ritmo normal</th><th class="n">Asas</th><th class="n">Diferencial</th><th class="n">Barras</th><th class="n">Balanço</th></tr></thead><tbody>${a.comparacao.slice(0, 12).map((c, i) => `<tr class="${i ? '' : 'atual'}"><td>${esc(c.origem)}</td><td>${esc(c.composto)}</td><td class="n">${c.voltas}</td><td class="n ${i ? '' : 'melhor'}">${tempo(c.melhor)}</td><td class="n">${tempo(c.mediana)}</td><td class="n">${c.acerto.asaDianteira} / ${c.acerto.asaTraseira}</td><td class="n">${c.acerto.difAcelerando} / ${c.acerto.difSoltando}</td><td class="n">${c.acerto.barraDianteira} / ${c.acerto.barraTraseira}</td><td class="n">${c.acerto.balancoFreio}%</td></tr>`).join('')}</tbody></table></div>` : '<p class="nota">Aparece depois da primeira volta limpa.</p>')}`],
    ['ficha', 'Ficha completa', cartao('c12', `Seu acerto e o ponto de partida para ${esc(a.sessao.pista)}${a.molhado ? ' (chuva)' : ''}`, `${a.baseSolta ? '<div class="alerta" role="note"><b>Atenção</b><span>O ponto de partida deixa a traseira mais solta que o seu acerto de hoje. Se for usar, aproxime aos poucos a asa e a barra estabilizadora traseiras.</span></div>' : ''}${a.controle ? `<div class="pergunta"><b>Como você joga</b>${escolha}</div>` : ''}<p class="nota legenda-regua"><i class="hoje"></i>o seu <i class="teste"></i>ponto de partida</p><div class="grupos">${GRUPOS_ACERTO.map(([nome, campos]) => `<div><h3>${nome}</h3>${campos.map((c) => `<div class="ficha"><span>${esc(a.campos[c][0])}</span><span class="num"><b>${fmt(c, a.atual?.[c])}</b> <span class="voce">${fmt(c, a.base?.[c])}</span></span>${regua(c, a.atual?.[c], a.base?.[c], 'O seu', 'ponto de partida')}</div>`).join('')}</div>`).join('')}</div>`,
      a.base ? `Ponto de partida: o que os 100 acertos mais rápidos da F1Laps têm em comum nesta pista, com os carros de ${a.carro2026 ? 2026 : 2025} (dez/2026), adaptado aos seus auxílios${a.controle ? ` e a quem joga no ${a.controles[a.controle].toLowerCase()}` : ''}.` : `A F1Laps ainda não tem acertos suficientes ${a.molhado ? 'de chuva ' : ''}para esta pista com este carro.`)]])}`;
}
function cartaoAB(ab, fmt) {
  if (!ab) return '<p class="nota">Aparece depois da primeira volta limpa com o acerto gravado.</p>';
  if (ab.faltaMudar) return `<p>Até agora você usou um acerto só nesta pista com este pneu, em ${quantas(ab.voltas, 'volta limpa', 'voltas limpas')}.</p>${faca('Mude um item e dê três voltas limpas: o app diz aqui se melhorou de verdade.')}`;
  const selo = { melhorou: ['bom', 'melhorou'], piorou: ['alto', 'piorou'], inconclusivo: ['medio', 'sem diferença clara'], faltam: ['medio', 'faltam voltas'] }[ab.veredito];
  const linha = (nome, r) => `<tr><td>${nome}</td><td class="n">${r.voltas}</td><td class="n"><b>${tempo(r.mediana)}</b></td><td class="n">${tempo(r.melhor)}</td></tr>`;
  return `<div class="linha"><span class="chips">${ab.mudancas.map((m) => `<span class="etiqueta">${esc(m.rotulo)}: ${fmt(m.campo, m.de)} → ${fmt(m.campo, m.para)}</span>`).join('')}</span><span class="selo ${selo[0]}">${selo[1]}</span></div>
    ${faca(esc(ab.texto))}${ab.mudancas.length > 1 ? `<p class="nota">Você mudou ${ab.mudancas.length} itens de uma vez: não dá para saber qual deles fez a diferença.</p>` : ''}
    <div class="rolagem"><table><thead><tr><th>Acerto (pneu ${esc(ab.composto.toLowerCase())})</th><th class="n">Voltas limpas</th><th class="n">Ritmo normal</th><th class="n">Melhor</th></tr></thead><tbody>${linha('Anterior', ab.antes)}${linha('Atual', ab.depois)}</tbody></table></div>`;
}

// ---------- Tomada de tempo ----------
const COMO_RIVAL = `<ol class="lista numerada"><li>No jogo, abra a tomada de tempo desta pista e entre na tabela de tempos dos amigos.</li><li>Escolha a volta e carregue-a como rival (fantasma).</li><li>Vá para a pista com o app aberto: o tempo aparece aqui na hora. Para comparar curva por curva, dê uma volta completa com o fantasma na pista.</li><li>Marque o piloto como amigo. O tempo fica guardado mesmo quando você trocar de rival.</li></ol><p class="nota">O jogo só envia ao app um rival por vez, o que está carregado. A lista de amigos ele não envia. Os nomes dos menus podem variar.</p>`;
/** "1:23.456" ou "83,456" em milissegundos; NaN se não der para entender. */
function lerTempo(texto) {
  const m = /^(?:(\d{1,2}):)?(\d{1,3})(?:[.,](\d{1,3}))?$/.exec(texto.trim());
  return m ? (Number(m[1] ?? 0) * 60 + Number(m[2])) * 1000 + Number((m[3] ?? '').padEnd(3, '0')) : NaN;
}
const TAG_PLACAR = (p) => [p.eu && p.doJogo && 'recorde do jogo', p.amigo && 'amigo', p.rival && 'rival atual', p.manual && 'anotado à mão'].filter(Boolean).map((x) => ` <span class="etiqueta">${x}</span>`).join('');
function tabelaPlacar(t) {
  const acoes = (p) => p.eu ? '' : [p.id && !p.nome ? `<button type="button" class="link" data-nomear="${p.id}">dar nome</button>` : '',
    p.nome ? `<button type="button" class="link" data-amigo="${esc(p.nome)}" data-sim="${p.amigo ? '' : 1}">${p.amigo ? 'tirar dos amigos' : 'marcar como amigo'}</button>` : '', p.id ? `<button type="button" class="link" data-apagar="${p.id}" data-de="${esc(p.nome ?? 'rival sem nome')}">apagar tempo</button>` : ''].filter(Boolean).join(' · ');
  return `<div class="rolagem"><table><thead><tr><th>Piloto</th><th class="n">Tempo</th><th class="n">Para você</th><th class="n">Setor 1</th><th class="n">Setor 2</th><th class="n">Setor 3</th><th></th></tr></thead><tbody>
    ${t.placar.map((p) => `<tr class="${p.eu ? 'atual' : ''}"><td class="livre"><b>${esc(p.nome ?? 'Rival sem nome')}</b>${TAG_PLACAR(p)}${p.avisos?.length ? `<div class="nota">${esc(p.avisos.join('; '))}</div>` : ''}</td><td class="n"><b>${tempo(p.tempo)}</b></td>
      <td class="n ${p.eu ? '' : classeDif(-(p.dif ?? 0))}">${p.eu ? '–' : dif(p.dif)}</td>${[0, 1, 2].map((i) => `<td class="n ${p.eu ? '' : classeDif(-(p.setores?.[i] ?? 0))}">${p.eu ? (p[`s${i + 1}`] ? num(p[`s${i + 1}`] / 1000, 3) : '–') : dif(p.setores?.[i])}</td>`).join('')}<td class="livre nota">${p.tempo ? '' : 'sem tempo nesta pista. '}${acoes(p)}</td></tr>`).join('')}</tbody></table></div>
    <p class="nota">Negativo quer dizer que a outra volta foi mais rápida que a sua.</p>`;
}
async function telaTomada(vigente) {
  if (est.contraSessao !== est.id) est.contra = '';
  const t = await api(`tomada?${new URLSearchParams({ id: est.id, contra: est.contra ?? '' })}`);
  if (!vigente()) return;
  const eu = t.placar.find((p) => p.eu), outros = t.placar.filter((p) => !p.eu && p.tempo), rival = outros.find((p) => p.rival), c = t.curvas;
  const alvo = eu && (outros.filter((p) => p.dif < 0).at(-1) ?? null); // o próximo a bater
  const pior = alvo && [0, 1, 2].filter((i) => alvo.setores[i] < 0).sort((a, b) => alvo.setores[a] - alvo.setores[b])[0];
  const e = t.efeito, selo = { melhorou: ['bom', 'mais rápido'], piorou: ['alto', 'mais lento'], inconclusivo: ['medio', 'pode ser acaso'], faltam: ['medio', 'faltam voltas'] }[e?.veredito];
  const perdas = c?.trechos.filter((x) => x.perda >= 30 && x.causa).sort((a, b) => b.perda - a.perda).slice(0, 3) ?? [];
  conteudo.innerHTML = `${abertura({ nome: `Tomada de tempo · ${esc(t.sessao.pista)}`,
    frase: !eu ? 'Nenhuma tomada de tempo nesta pista ainda' : alvo ? `Faltam <span class="ruim">${num(-alvo.dif / 1000, 3)} s</span> para passar ${esc(alvo.nome ?? 'o rival')}` : outros.length ? 'Você está na frente de todos os tempos guardados' : `Sua melhor volta: ${tempo(eu.tempo)}`,
    apoio: !eu ? 'Entre em Contra o relógio no jogo com o app aberto e complete uma volta válida.' : alvo ? (pior === undefined ? 'Anote também os setores para saber em que parte da volta está a diferença.' : `A maior parte está no <b>setor ${pior + 1}</b> (${num(-alvo.setores[pior] / 1000, 3)} s).`) : outros.length ? '' : 'Carregue a volta de um amigo como rival no jogo para comparar.',
    numeros: eu ? [['Sua melhor', tempo(eu.tempo), eu.doJogo ? 'recorde informado pelo jogo' : `volta ${eu.numero}, ${new Date(eu.inicio).toLocaleDateString('pt-BR')}`], ['Rival atual', rival ? tempo(rival.tempo) : '–', rival ? esc(rival.nome ?? 'sem nome') : 'nenhum carregado'],
      ['Seus melhores setores somados', tempo(t.ideal?.tempo), t.ideal && t.melhor ? `${num((t.melhor.tempo - t.ideal.tempo) / 1000, 3)} s a ganhar só juntando` : ''], ['Voltas limpas', t.total, `em ${quantas(t.sessoes, 'sessão', 'sessões')}`]] : [] })}
    ${partes('tomada', [['placar', 'Amigos e rival', `<section class="cartao c12"><h2>Placar desta pista</h2>${t.placar.length ? tabelaPlacar(t) : '<p>Nenhum tempo guardado.</p>'}</section>
      <section class="cartao c6 estica"><h2>Como trazer a volta de um amigo</h2>${COMO_RIVAL}</section>
      <section class="cartao c6 estica"><h2>Anotar um tempo à mão</h2><p class="nota sub">Para um amigo que você não carregou como rival. Os setores são opcionais.</p>
        <form class="linha-form" id="anotar"><label class="campo">Nome<input name="nome" required maxlength="40" autocomplete="off"></label><label class="campo">Tempo (1:23.456)<input name="tempo" required inputmode="decimal" autocomplete="off"></label>${[1, 2, 3].map((i) => `<label class="campo">Setor ${i}<input name="s${i}" size="7" inputmode="decimal" autocomplete="off"></label>`).join('')}<button type="submit">Guardar</button><span class="ruim" role="alert"></span></form></section>`],
    ['curvas', 'Curva por curva', eu && (c ? `<section class="cartao c6 estica"><h2>Onde está a diferença</h2><p class="nota sub">Sua melhor volta gravada no app: ${tempo(t.melhor.tempo)}.</p><div class="filtros"><label class="campo">Comparar com<select id="fContra">${c.opcoes.map((o) => `<option value="${o.id}" ${o.id === c.contra ? 'selected' : ''}>${esc(o.nome)}</option>`).join('')}</select></label></div>
      ${barrasZero(c.trechos.map((x) => ({ rotulo: x.nome, valor: x.perda, texto: `${dif(x.perda, 2)} s`, dica: x.causa?.titulo ?? 'Sem diferença relevante' })))}</section>
      <section class="cartao c6 estica"><h2>O que tentar</h2><p class="nota sub">É uma volta contra outra: serve de pista, não prova um hábito. O jogo não envia os pedais de outros pilotos, só a velocidade.</p>
      ${perdas.length ? `<ol class="lista">${perdas.map((x) => `<li><div class="linha"><b>${esc(x.nome)}</b><b class="ruim num">${dif(x.perda, 2)} s</b></div><p>${esc(simples && x.causa.simples ? x.causa.simples.oque : x.causa.titulo)}</p>${faca(esc(simples && x.causa.simples ? x.causa.simples.faca : x.causa.acao))}</li>`).join('')}</ol>` : '<p>Nenhuma curva com perda clara.</p>'}<p><button type="button" id="verTelemetria">Ver os gráficos em Voltas e curvas</button></p></section>`
      : cartao('c12', 'Curva por curva', '<p>Falta a volta gravada de um amigo ou rival. Carregue o fantasma no jogo e dê uma volta completa com ele na pista e o app aberto.</p>'))],
    ['evolucao', 'Evolução', t.voltas.length > 1 && `<section class="cartao c12"><h2>Suas voltas limpas, da mais antiga à mais nova</h2><div id="gt"></div><p class="nota">Até as últimas 40. ${rival ? 'A linha laranja é o rival atual.' : ''}</p></section>`],
    ['auxilios', 'Auxílios', t.auxilios.length ? `<section class="cartao c6 estica"><div class="linha"><h2>Fazem diferença no seu tempo?</h2>${selo ? `<span class="selo ${selo[0]}">${selo[1]}</span>` : ''}</div>${faca(esc(e.texto))}
      <div class="rolagem"><table><thead><tr><th>Auxílios</th><th class="n">Voltas limpas</th><th class="n">Ritmo normal</th><th class="n">Melhor</th></tr></thead><tbody>${e.linhas.map((l) => `<tr class="${l.atual ? 'atual' : ''}"><td class="livre">${l.atual ? 'Os de agora' : l.mudou.map((m) => esc(`${m.nome}: ${m.para}`)).join('; ')}</td><td class="n">${l.voltas}</td><td class="n"><b>${tempo(l.normal)}</b></td><td class="n">${tempo(l.melhor)}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="cartao c6 estica"><h2>Na sua última volta limpa</h2><ul class="ajudas">${t.auxilios.map((x) => `<li><span>${esc(x.nome)}${x.pesa ? '' : ' <span class="nota">(não muda o carro)</span>'}</span><b>${esc(x.atual)}</b></li>`).join('')}</ul><p class="nota">Se você mudar algum que mexe no carro, o app separa as voltas: acerto, treino e provas das curvas só comparam voltas com os mesmos auxílios.</p></section>` : '']])}`;
  const pintar = () => {
    const el = $('#gt'), n = t.voltas.length;
    if (!el || !n) return;
    const x = t.voltas.map((_, i) => i + 1);
    el.innerHTML = linhas({ largura: larguraDe(el), altura: 240, titulo: 'Minutos e segundos', x, marcasX: x.filter((i) => i === 1 || i === n || i % Math.ceil(n / 8) === 0), formatoY: (s) => tempo(s * 1000).slice(0, -2),
      series: [{ cor: 'var(--voce)', y: t.voltas.map((v) => v.tempo / 1000) }, ...(rival ? [{ cor: 'var(--ref)', y: x.map(() => rival.tempo / 1000) }] : [])] });
  };
  pintar(); est.repintar = pintar;
  const mudar = async (corpo) => { try { await api('fantasma', corpo); desenhar(); } catch (erro) { alert(`Não foi possível salvar: ${erro.message}`); } };
  for (const b of conteudo.querySelectorAll('[data-amigo]')) b.onclick = () => mudar({ acao: 'amigo', nome: b.dataset.amigo, sim: Boolean(b.dataset.sim) });
  for (const b of conteudo.querySelectorAll('[data-nomear]')) b.onclick = () => { const nome = prompt('Nome deste piloto'); if (nome) mudar({ acao: 'renomear', id: Number(b.dataset.nomear), nome }); };
  for (const b of conteudo.querySelectorAll('[data-apagar]')) b.onclick = () => { if (confirm(`Apagar o tempo guardado de ${b.dataset.de} nesta pista?`)) mudar({ acao: 'apagar', id: Number(b.dataset.apagar) }); };
  $('#anotar').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target, campo = (k) => f.elements[k].value, s = ['s1', 's2', 's3'].map(campo), erro = f.querySelector('[role=alert]');
    try {
      const ms = lerTempo(campo('tempo'));
      if (Number.isNaN(ms)) throw new Error('Escreva o tempo assim: 1:23.456');
      await api('fantasma', { acao: 'anotar', sessao: t.sessao.id, nome: campo('nome'), tempo: ms, setores: s.some((x) => x.trim()) ? s.map(lerTempo) : [] });
      desenhar();
    } catch (x) { erro.textContent = x.message; }
  };
  if ($('#fContra')) $('#fContra').onchange = (ev) => { est.contra = ev.target.value; est.contraSessao = est.id; desenhar(); };
  if ($('#verTelemetria')) $('#verTelemetria').onclick = async () => { await carregarSessoes(c.sessao); est.volta = String(c.volta); est.curva = null; est.ref = `fantasma${c.contra}`; abrirAba('voltas'); };
}

// ---------- Pilotagem ----------
const itensAvaliados = (itens) => itens.map((i) => `<li><div class="linha"><b>${esc(i.titulo)}</b><span class="selo ${i.nivel === 'bom' ? 'bom' : 'medio'}">${i.nivel === 'bom' ? 'bom' : 'a melhorar'}</span></div><p class="nota">${esc(i.texto)}</p></li>`).join('');
/** Quanto da volta foi com cada pedal, pelo tempo. */
function usoDosPedais(g) {
  const soma = { fundo: 0, parcial: 0, freio: 0, nada: 0 };
  for (let i = 1; i < g.t.length; i++) soma[g.freio[i] > 0.05 ? 'freio' : g.acel[i] >= 0.95 ? 'fundo' : g.acel[i] > 0.05 ? 'parcial' : 'nada'] += g.t[i] - g.t[i - 1];
  const total = Object.values(soma).reduce((a, b) => a + b, 0) || 1, p = (k) => (soma[k] / total) * 100;
  return [{ nome: 'Pé embaixo', pct: p('fundo'), cor: '#338ced' }, { nome: 'Acelerando em parte', pct: p('parcial'), cor: '#7fa3c9' }, { nome: 'Freando', pct: p('freio'), cor: '#dc3c3d' }, { nome: 'Sem pedal', pct: p('nada'), cor: '#6f7789' }];
}
async function telaPilotagem(vigente) {
  const q = new URLSearchParams({ id: est.id, volta: est.volta });
  const [p, an] = await Promise.all([api(`pilotagem?${q}`), api(`analise?${new URLSearchParams({ id: est.id, volta: est.volta, ref: 'auto' })}`).catch(() => null)]);
  if (!vigente()) return;
  est.repintar = null;
  const t = p.tecnica, ia = p.ia, a = p.assistencias, voce = an?.volta === p.volta && an?.graficos?.voce, d0 = t?.dicas[0], s1 = (ms) => num(ms / 1000, 1);
  const filtro = p.voltas.length ? `<div class="filtros"><label class="campo">Volta analisada<select id="fVolta">${p.voltas.map((v) => `<option value="${v.numero}" ${v.numero === p.volta ? 'selected' : ''}>Volta ${v.numero} · ${tempo(v.tempo)}</option>`).join('')}</select></label></div>` : '';
  const mudar = ia && (ia.sugerido === null ? ia.passo : ia.sugerido - ia.atual);
  const textoIA = !ia ? '' : Math.abs(mudar) < 2 ? 'A dificuldade está no ponto: você anda no ritmo do meio do pelotão.'
    : `Você é ${num(Math.abs(ia.diferenca) / 1000, 2)} s por volta mais ${ia.diferenca > 0 ? 'rápido' : 'lento'} que o meio do pelotão. ${ia.diferenca > 0 ? 'Suba' : 'Baixe'} ${ia.sugerido === null ? `cerca de ${Math.abs(ia.passo)} pontos` : `para cerca de ${ia.sugerido}`}.${Math.abs(ia.pontos) > 15 ? ' A diferença pede mais que isso, mas mude no máximo 15 pontos por vez e meça de novo.' : ''}`;
  conteudo.innerHTML = `${abertura({ nome: 'Pilotagem', frase: !t ? 'Ainda não dá para avaliar a técnica' : d0 ? esc(d0.titulo) : 'Nenhum vício claro de pedal ou câmbio', apoio: !t ? 'Complete uma volta inteira sem passar pelo box.' : d0 ? esc(d0.acao) : 'O tempo a ganhar está nas curvas: veja Voltas e curvas.', filtro,
    figura: voce ? `<h2>Como você usou os pedais na volta ${p.volta}</h2>${barraPartes(usoDosPedais(voce), 'Uso dos pedais')}` : '',
    numeros: t ? [['Rolando sem pedal', `${s1(t.inercia.ms)} s`, t.inercia.refMs == null ? `${num(t.inercia.pct, 1)}% da volta` : `referência: ${s1(t.inercia.refMs)} s`, t.inercia.refMs != null && t.inercia.ms - t.inercia.refMs >= 300 ? 'ruim' : ''],
      ['Freio solto de uma vez', `${t.freio.bruscas} de ${t.freio.zonas}`, 'freadas fortes', t.freio.bruscas >= 2 ? 'ruim' : ''], ['Tirou o pé depois de acelerar', t.acelerador.correcoes, t.acelerador.correcoes === 1 ? 'curva' : 'curvas', t.acelerador.correcoes >= 2 ? 'ruim' : ''],
      ['Troca de marcha', t.cambio ? `${t.cambio.giro}%` : 'Automática', t.cambio ? `do giro máximo; ${t.cambio.cedo} cedo, ${t.cambio.tarde} no corte` : 'câmbio automático ou sem dados', t.cambio && t.cambio.cedo + t.cambio.tarde >= 3 ? 'ruim' : '']] : [] })}
    ${partes('pilotagem', [['tecnica', 'Técnica', t && cartao('c12', 'O que treinar na técnica', `<ul class="lista">${t.dicas.map((d) => `<li><b>${esc(d.titulo)}</b><p class="nota">${esc(d.detalhe)}</p>${faca(esc(d.acao))}</li>`).join('') || '<li>Nada a corrigir nesta volta.</li>'}</ul>`, `Volta ${p.volta}${p.referencia ? `, comparada com ${esc(p.referencia)}` : ''}. Os limites são estimativas e melhoram com as suas voltas.`)],
    ['pneus', 'Gasto de pneu', cartaoGasto(p.pneus)],
    ['nivel', 'Seu nível', `<section class="cartao c6 estica"><h2>Dificuldade da IA</h2>${ia && ia.sugerido !== null ? `<p class="troca num">${ia.atual} → <b class="${ia.sugerido === ia.atual ? '' : 'voce'}">${ia.sugerido}</b></p>` : ''}${ia ? `<p>${textoIA} ${seloConfianca(ia.confianca, '', ia.p)}</p>` : '<p class="nota">Aparece em sessões contra a IA, depois de algumas voltas limpas suas e dela.</p>'}${p.dificuldade.vale && !p.dificuldade.doJogo ? formDificuldade(p.dificuldade) : ''}
      ${ia?.previsao.length ? mais('Tempo esperado em cada dificuldade', `<div class="rolagem"><table><thead><tr><th>Dificuldade</th><th class="n">Meio do pelotão</th><th class="n">Você (${tempo(ia.meu)})</th></tr></thead><tbody>${ia.previsao.map((x) => `<tr class="${x.nivel === ia.sugerido ? 'atual' : ''}"><td>${x.nivel}${x.nivel === ia.atual ? ' <span class="nota">hoje</span>' : x.nivel === ia.sugerido ? ' <span class="nota">sugerida</span>' : ''}</td><td class="n">${tempo(x.tempo)}</td><td class="n">${dif(ia.meu - x.tempo, 1)} s</td></tr>`).join('')}</tbody></table></div><p class="nota">Pelo ${esc(ia.medida)}, contra ${ia.carros} carros da IA. Estimativa: cada ponto vale cerca de 0,1% do tempo de volta.</p>`) : ''}</section>
      <section class="cartao c6 estica"><h2>Assistências</h2>${a ? `${a.proximo ? `<p class="nota">Próximo passo</p><p class="troca-p"><b>${esc(a.proximo.nome)}</b>: ${esc(a.proximo.de)} → <b class="voce">${esc(a.proximo.para)}</b></p><p class="nota">${esc(a.proximo.motivo)}</p>${faca(a.pronto ? `Seu ritmo já é regular (±${num(a.constancia / 1000, 2)} s entre voltas): pode dar este passo.` : esc(a.motivoEspera))}` : '<p>Você já corre sem nenhuma ajuda.</p>'}
      <ul class="ajudas">${a.itens.map((i) => `<li class="${i.ligada ? 'ligada' : ''}"><span>${esc(i.nome)}</span><b>${esc(i.atual)}</b></li>`).join('')}</ul>` : '<p class="nota">O jogo ainda não informou as assistências desta sessão.</p>'}</section>`],
    ['preparo', 'Volta rápida', cartao('c12', 'Preparo da volta rápida', p.preparo ? `<ul class="lista">${itensAvaliados(p.preparo)}</ul>` : `<p>${p.sessao.corrida ? 'Vale para treino e classificação. Escolha uma dessas sessões no topo.' : p.sessao.tipo === 'Contra o relógio' ? 'Na tomada de tempo não há preparo: pneus e bateria não mudam o tempo.' : 'Aparece depois de uma volta rápida completa.'}</p>`, p.preparo ? `Como a volta ${p.volta} começou e terminou.` : '')]])}`;
  ligarFiltros();
}

// ---------- Corrida ----------
/** Um pneu gravado em pedaços vizinhos (a volta de saída do box vem separada) vira um só. */
const juntar = (l) => l.reduce((r, s) => { const u = r.at(-1); if (u && u.composto === s.composto && (u.ate === u.de || s.ate === s.de)) r[r.length - 1] = { ...u, ate: s.ate, desgaste: s.desgaste ?? u.desgaste }; else r.push(s); return r; }, []);
const TIPO_VOLTA = { box: 'box', sc: 'safety car', amarela: 'bandeira amarela', dano: 'carro danificado', largada: 'largada', boa: 'rápida', erro: 'erro', transito: 'trânsito', ritmo: 'lenta' };
async function telaCorrida(vigente) {
  const c = await api(`corrida?id=${encodeURIComponent(est.id)}`);
  if (!vigente()) return;
  est.repintar = null;
  if (!c.sessao.corrida) { conteudo.innerHTML = cabeca('Esta sessão não é uma corrida', 'Corrida') + vazio('O balanço aparece em corridas', 'Escolha uma corrida na lista de sessões, no topo.'); return; }
  const r = c.resultado, rel = c.relatorio, s1 = (ms) => num(ms / 1000, 1), ganhou = r ? r.grid - r.posicao : 0;
  const uteis = c.voltas.filter((v) => !v.box && !v.sc && !v.largada), pior = rel?.tempo.reduce((m, t) => (t.ms > (m?.ms ?? 0) ? t : m), null);
  const curva = (x, extra) => `<li><div class="linha"><span><b>${esc(x.nome)}</b> <span class="nota">à ${esc(x.lado)}</span></span><b class="ruim num">${extra}</b></div>${x.causa ? `<p>${esc(x.causa.simples?.oque ?? x.causa.titulo)}</p>${faca(esc(x.causa.simples?.faca ?? x.causa.acao))}` : ''}<div class="chips">${x.vezes ? `<span class="selo alto">${x.vezes} de ${x.voltas} voltas</span>` : ''}${seloConfianca(x.confianca, x.porque, x.p)}</div></li>`;
  const limite = rel?.voltas ? Math.max(1500, ...rel.voltas.filter((v) => !['box', 'sc', 'largada'].includes(v.tipo)).map((v) => Math.abs(v.dif))) : 0;
  conteudo.innerHTML = `${abertura({ nome: 'Corrida', frase: r ? `${r.posicao === 1 ? 'Vitória' : `Você terminou em P${r.posicao}`}${pior ? `. Ainda dava para ganhar ${s1(rel.tempo.reduce((s, t) => s + t.ms, 0))} s` : ''}` : 'Corrida em andamento',
    apoio: pior ? `O que mais custou: <b>${esc(pior.nome.toLowerCase())}</b>, ${s1(pior.ms)} s (${esc(pior.texto)}).` : r ? 'Nenhuma perda relevante encontrada.' : 'O balanço completo aparece depois da bandeirada.',
    figura: rel ? `<h2>Para onde foi o seu tempo</h2>${barrasZero(rel.tempo.map((t) => ({ rotulo: t.nome, valor: t.ms, texto: t.ms ? `${s1(t.ms)} s` : 'nada', dica: t.texto })))}` : '',
    numeros: [['Resultado', r ? `P${r.posicao}` : '–', r ? `largou em P${r.grid}${ganhou ? `, ${ganhou > 0 ? 'ganhou' : 'perdeu'} ${Math.abs(ganhou)}` : ''}` : ''], ['Ritmo normal', tempo(c.ritmo), 'o tempo típico das voltas limpas'], ['Melhor volta', tempo(r?.melhorVolta ?? Math.min(...uteis.map((v) => v.tempo), Infinity)).replace('Infinity', '–')], ['Paradas', c.paradas.length, c.paradas.map((p) => `volta ${p.volta}${p.custo ? `, custou ${s1(p.custo)} s` : ''}`).join('<br>')]] })}
    ${partes('corrida', [['resumo', 'Próxima corrida', rel ? cartao('c12', 'O que fazer diferente na próxima', `${rel.proximos.length ? `<ol class="proximos">${rel.proximos.map((p, i) => `<li><span class="ordem">${i + 1}</span><div><h3>${esc(p.titulo)}</h3><p>${esc(p.texto)}</p>${p.aba === 'estrategia' ? '<button type="button" class="link" data-aba="estrategia">Ver a estratégia</button>' : p.aba === 'aprender' ? '<button type="button" class="link" data-aba="aprender">Ver passo a passo</button>' : ''}</div>${p.ganho >= 100 ? `<b class="ganho num">${s1(p.ganho)} s</b>` : '<span></span>'}</li>`).join('')}</ol>` : '<p>Nada grave a corrigir: corrida bem feita.</p>'}
        ${rel.ia ? `<p class="nota">Dificuldade da IA: você foi ${num(Math.abs(rel.ia.diferenca) / 1000, 2)} s por volta mais ${rel.ia.diferenca > 0 ? 'rápido' : 'lento'} que o meio do pelotão. Tente ${rel.ia.sugerido} (hoje: ${rel.ia.atual}). ${seloConfianca(rel.ia.confianca, '', rel.ia.p)}</p>` : ''}`, 'À direita, quanto cada mudança renderia na corrida inteira. Os valores não se somam ao pé da letra.') : cartao('c12', 'O que fazer diferente na próxima', '<p>Aparece com voltas normais suficientes para comparar.</p>')],
    ['voltas', 'Volta a volta', `${rel?.voltas ? `<section class="cartao c12"><h2>Cada volta contra o esperado</h2><p class="nota sub">Para cima, mais lenta do que o normal para aquele pneu e combustível; para baixo, mais rápida. Clique em uma volta para analisar.</p>
      ${colunasVolta(rel.voltas.map((v) => ({ n: v.numero, valor: v.dif, curto: dif(v.dif, 0), composto: c.voltas.find((x) => x.numero === v.numero)?.composto, classe: ['box', 'sc', 'amarela', 'dano', 'largada'].includes(v.tipo) ? 'neutra' : v.dif > 400 ? 'ruim' : v.dif < -400 ? 'bom' : 'normal', dica: `Volta ${v.numero}: ${tempo(v.tempo)}, ${dif(v.dif, 1)} s. ${v.motivo}` })), limite, 'Diferença de cada volta para o esperado')}
      <div class="legenda"><span><i style="background:#eb6263"></i>mais lenta</span><span><i style="background:var(--voce)"></i>mais rápida</span><span><i style="background:var(--controle)"></i>box, largada, safety car, bandeira amarela ou carro danificado</span>${[...new Map(c.voltas.map((v) => [v.composto, v.nomeComposto]))].map(([k, n]) => `<span>${pneu(k, n)}</span>`).join('')}</div>
      ${mais('Ver em tabela, com o motivo de cada volta', `<div class="rolagem"><table><thead><tr><th>Volta</th><th class="n">Tempo</th><th class="n">Diferença</th><th>Por quê</th></tr></thead><tbody>${rel.voltas.map((v) => `<tr><td>${v.numero}</td><td class="n">${tempo(v.tempo)}</td><td class="n">${dif(v.dif, 1)}</td><td class="livre">${TIPO_VOLTA[v.tipo] ? `<span class="etiqueta">${TIPO_VOLTA[v.tipo]}</span> ` : ''}${esc(v.motivo)}</td></tr>`).join('')}</tbody></table></div>`)}</section>` : ''}
      <section class="cartao c12"><h2>Tempo de volta</h2><p class="nota sub">Sem a largada, o box e o safety car. A cor do ponto é o pneu.</p><div class="graficos" id="gTempos" tabindex="0" aria-label="Tempo por volta. Use as setas."></div></section>`],
    ['curvas', 'Curvas', rel && `${rel.dados?.suficiente === false ? `<div class="c12">${avisoDados(rel.dados)}</div>` : ''}<section class="cartao c6 estica"><h2>Erros que se repetem</h2><p class="nota sub">É aqui que treinar rende. O tempo é a soma da corrida, já sem contar pneu gasto.</p><ul class="lista">${rel.constantes.slice(0, 4).map((x) => curva(x, `${dif(x.total, 1)} s`)).join('') || '<li>Nenhuma curva com perda constante.</li>'}</ul>
      ${rel.irregulares.length ? mais('Curvas ainda sem certeza', `<p class="nota">Aqui você perde tempo, mas ele muda tanto de volta para volta que pode ser acaso: ${rel.irregulares.map((x) => `${esc(x.nome)} (${dif(x.perda, 2)} s, ±${num(x.variacao / 1000, 2)}, ${textoP(x.p)})`).join(', ')}.</p>`) : ''}</section>
      <div class="c6 pilha">${rel.contraRecorde ? cartao('', 'Onde você já foi mais rápido', `<ul class="lista">${rel.contraRecorde.curvas.map((x) => curva({ ...x, vezes: 0 }, `${dif(x.perda, 2)} s`)).join('')}</ul>`, `Por volta, contra o ${esc(rel.contraRecorde.nome)}. O acerto também pode ter mudado.`) : ''}
      ${cartao('', 'Deslizes', barrasZero(rel.pontuais.slice(0, 6).map((p) => ({ rotulo: `Volta ${p.volta}, ${p.nome}`, valor: p.perda, texto: `${dif(p.perda, 1)} s`, dica: p.titulo ?? '' }))) || '<p>Nenhum erro isolado.</p>', 'Aconteceram uma vez. Não mude o jeito de fazer a curva por causa deles.')}</div>`],
    ['pneus', 'Pneus e paradas', `${rel ? cartaoSuaEstrategia(rel) : ''}${cartaoGasto(c.pneus)}`],
    ['disputas', 'Disputas', `<section class="cartao c12"><h2>Posição por volta</h2><div class="graficos" id="gPos" tabindex="0" aria-label="Posição por volta. Use as setas."></div></section>
      ${rel ? cartao('c6 estica', 'Seu ritmo contra os outros', rel.ritmo.length ? barrasZero(rel.ritmo.map((x) => ({ rotulo: x.nome, sub: `P${x.pos}`, valor: x.dif, texto: `${num(Math.abs(x.dif) / 1000, 2)} s` })), { esquerda: 'você é mais rápido', direita: 'ele é mais rápido' }) : '<p>Aparece quando há voltas normais suas e dos outros para comparar.</p>', 'Por volta, nas voltas normais dos dois. Pneus diferentes também contam.') : ''}
      ${cartao('c6 estica', 'Largada', cartaoLargada(c.largada))}${cartao('c12', 'Duelos', cartaoDuelos(c.duelos))}`],
    ['registro', 'Registro', `${cartao('c7 estica', 'Tudo o que aconteceu', `<label class="so-meus"><input type="checkbox" id="fMeus" ${est.soMeus ? 'checked' : ''}> Só o que foi comigo</label><ol class="lista tempo-corrida ${est.soMeus ? 'meus' : ''}" id="linhaTempo">${c.eventos.map((e) => `<li class="${e.tipo === 'outro' ? 'outro' : ''}"><b>Volta ${e.volta}</b> ${esc(e.texto)}</li>`).join('') || '<li>Nada registrado.</li>'}</ol>`, 'Em ordem: largada, ultrapassagens, toques, punições, saídas de pista, paradas, bandeiras e safety car.')}
      <div class="c5 pilha">${cartao('', 'O que custou tempo', `<ul class="lista">${c.erros.map((e) => `<li><div class="linha"><span><b>Volta ${e.volta}</b> ${esc(e.texto)}</span>${e.perda ? `<b class="ruim num">${dif(e.perda, 1)} s</b>` : ''}</div></li>`).join('') || '<li>Nada fora do normal.</li>'}</ul>`)}
      ${cartao('', 'Balanço', `<ul class="lista">${c.observacoes.map((o) => `<li><div class="linha"><b>${esc(o.titulo)}</b><span class="selo ${o.nivel === 'bom' ? 'bom' : 'medio'}">${o.nivel === 'bom' ? 'bom' : 'a melhorar'}</span></div><p>${esc(o.texto)}</p></li>`).join('') || '<li>Sem observações para esta corrida.</li>'}</ul>`)}</div>
      ${cartao('c12', 'Resultado final', tabelaResultado(c.classificacao))}`]])}`;
  $('#fMeus')?.addEventListener('change', (e) => { est.soMeus = e.target.checked; $('#linhaTempo').classList.toggle('meus', est.soMeus); });
  for (const b of conteudo.querySelectorAll('.coluna')) b.onclick = () => { est.volta = b.dataset.volta; est.curva = null; abrirAba('voltas'); };
  for (const b of conteudo.querySelectorAll('[data-duelo]')) b.onclick = () => { est.ref = b.dataset.duelo; est.volta = b.dataset.volta; est.curva = null; abrirAba('voltas'); };
  const pintar = () => {
    const x = c.voltas.map((v) => v.numero), gt = $('#gTempos'), gp = $('#gPos');
    if (x.length < 2) return;
    const inteiros = (l) => { const passo = Math.ceil(x.length / Math.max(2, Math.floor(l / 60))); return x.filter((_, i) => i % passo === 0); };
    const dicaVolta = (i) => { const v = c.voltas[i]; return `<b>Volta ${v.numero}</b><br><b>${tempo(v.tempo)}</b> · P${v.posicao}<br>${esc(v.nomeComposto)}${v.desgaste != null ? `, ${Math.round(v.desgaste)}% gasto` : ''}${v.box ? '<br>Parou no box' : ''}`; };
    const pontos = uteis.map((v) => ({ x: v.numero, y: v.tempo / 1000, cor: CORES_PNEU[v.composto] ?? '#999' }));
    gt.innerHTML = linhas({ largura: larguraDe(gt), altura: 240, titulo: 'Minutos e segundos', x, series: [{ cor: 'var(--voce)', y: c.voltas.map((v) => (uteis.includes(v) ? v.tempo / 1000 : null)) }], pontos, marcasX: inteiros(larguraDe(gt)), formatoY: (s) => tempo(s * 1000).slice(0, -2) });
    const posicoes = c.voltas.map((v) => v.posicao), maxPos = Math.max(...posicoes, 5);
    gp.innerHTML = linhas({ largura: larguraDe(gp), altura: 200, titulo: 'Ao fim da volta', x, series: [{ cor: 'var(--voce)', y: posicoes }], yMin: 1, yMax: maxPos, inverter: true, marcasX: inteiros(larguraDe(gp)), marcasY: [1, Math.round((1 + maxPos) / 2), maxPos], formatoY: (v) => `P${v}` });
    mira(gt, x, dicaVolta); mira(gp, x, dicaVolta);
  };
  pintar();
  est.repintar = pintar;
}
function cartaoSuaEstrategia(r) {
  const e = r.estrategia, s1 = (ms) => num(ms / 1000, 1);
  if (!e) return cartao('c12', 'Sua estratégia', '<p>A comparação com o plano ideal vale para corridas terminadas, em pista seca, sem safety car e gravadas desde a largada.</p>');
  const feito = juntar(r.stints), total = Math.max(feito.at(-1).ate, e.melhor.stints.at(-1).ate), gasto = (l) => l.map((x) => `${esc(x.nome.toLowerCase())} saiu com ${x.desgaste == null ? '–' : Math.round(x.desgaste)}%`).join(', ');
  return cartao('c12', e.perdeu >= 300 ? `Sua estratégia custou ${s1(e.perdeu)} s` : 'Sua estratégia foi a certa', `<div class="planos-eixo"><div><b>O que você fez</b><span class="nota">${gasto(feito)}</span></div>${linhaStints(feito, total)}<div><b>O melhor plano</b><span class="nota">${gasto(e.melhor.stints)}</span></div>${linhaStints(e.melhor.stints, total)}</div>
    <ul class="lista">${e.notas.map((n) => `<li><div class="linha"><b>${esc(n.titulo)}</b>${n.nivel === 'info' ? '' : `<span class="selo ${n.nivel === 'bom' ? 'bom' : 'medio'}">${n.nivel === 'bom' ? 'bom' : 'a melhorar'}</span>`}</div><p>${esc(n.texto)}</p></li>`).join('')}${e.outraLargada ? `<li><b>Largar de ${esc(e.outraLargada.nomeLargada.toLowerCase())}</b><p>Pela conta, renderia mais ${s1(e.outraLargada.ganho)} s.</p></li>` : ''}</ul>`);
}
/** Como o piloto gasta cada pneu: roda que mais sofre, curvas responsáveis e o que mudar. */
function cartaoGasto(lista) {
  if (!lista?.length) return cartao('c12', 'Como você gasta o pneu', '<p>Aparece depois de 3 voltas normais com o mesmo pneu, sem box nem safety car.</p>');
  return lista.map((a) => {
    const outros = a.rivais ? a.taxa / a.rivais.taxa - 1 : null, max = Math.max(...a.rodas);
    const roda = (i, nome) => `<div class="roda-dado ${i === a.pior ? 'pior' : ''}"><span class="nota">${nome}</span><b>${num(a.rodas[i], 1)}%</b>${medidor((a.rodas[i] / max) * 100, i === a.pior ? 'critico' : '')}</div>`;
    return `<section class="cartao c12"><div class="linha"><h2>${esc(a.nomePneu)}: o ${esc(a.roda)} é o que mais sofre</h2>${seloConfianca(a.confianca, `${a.voltas} voltas analisadas`, a.medido ? undefined : a.p)}</div>
      <div class="gasto"><div><p class="nota">Quanto cada pneu gasta por volta</p><div class="carro-vivo"><div>${roda(2, 'Diant. esq.')}${roda(0, 'Tras. esq.')}</div>${desenhoCarro((k) => (k === a.pior ? 'critico' : ''), (k) => (typeof k === 'number' ? `${num(a.rodas[k], 1)}% por volta` : ''))}<div>${roda(3, 'Diant. dir.')}${roda(1, 'Tras. dir.')}</div></div>
      ${outros === null ? '' : `<p>Os outros carros gastam ${num(a.rivais.taxa, 1)}%${Math.abs(outros) < 0.05 ? ', igual a você' : `: você gasta <b class="${outros > 0 ? 'ruim' : 'bom'}">${Math.round(Math.abs(outros) * 100)}% ${outros > 0 ? 'mais' : 'menos'}</b>`}.</p>`}</div>
      <div><p class="nota">Curvas que mais gastam</p><ol class="lista">${a.curvas.map((c) => `<li><div class="linha"><b>${esc(c.nome)} <span class="nota">à ${esc(c.lado)}</span></b><b class="num">${c.parte}% do gasto</b></div>${medidor((c.parte / a.curvas[0].parte) * 100)}<p>${esc(c.causa)}</p>${faca(`${esc(c.faca)}.${c.economia >= 2 ? ' Forçar mais aqui não deu tempo.' : ''}`)}</li>`).join('')}</ol></div></div>
      ${a.exageros.length ? `<p class="nota">Voltas que gastaram bem mais que o seu normal: ${a.exageros.map((x) => `${x.volta} (+${x.pct}%)`).join(', ')}.</p>` : ''}${a.medido ? '' : '<p class="nota">A parte de cada curva é calculada pelo quanto o carro escorregou. Nas próximas corridas ela será medida direto.</p>'}</section>`;
  }).join('');
}
function cartaoLargada(l) {
  if (!l) return '<p>Aparece quando o app acompanha a corrida desde o apagar das luzes.</p>';
  const s2 = (ms) => (ms == null ? '–' : `${num(ms / 1000, 2)} s`);
  return `<dl class="pares largos"><dt>Posição</dt><dd>P${l.grid}${l.posCurva1 ? ` → P${l.posCurva1}` : ''}<small>${l.posCurva1 ? `do grid até a ${esc(l.curva1)}` : 'no grid'}</small></dd><dt>Reação</dt><dd class="${l.reacao > 400 ? 'ruim' : ''}">${s2(l.reacao)}<small>alvo: até 0,30 s</small></dd>
    <dt>0 a 100 km/h</dt><dd>${s2(l.t100)}<small>${l.t100Rivais ? `adversários: ${s2(l.t100Rivais)}` : ''}</small></dd><dt>Rodas em falso</dt><dd class="${l.patinagem >= 30 ? 'ruim' : ''}">${l.patinagem}%<small>dos primeiros 4 s</small></dd></dl><ul class="lista">${itensAvaliados(l.dicas)}</ul>`;
}
function cartaoDuelos(duelos) {
  if (!duelos.length) return '<p>Aparece quando há um carro logo à frente ou logo atrás com uma volta completa para comparar.</p>';
  return `<div class="duelos">${duelos.map((d) => `<div><h3>${d.lado === 'frente' ? 'À sua frente' : 'Atrás de você'}: ${esc(d.nome)}</h3><p class="nota">Volta ${d.minhaVolta} sua contra a volta ${d.volta} dele. Máxima: ${d.reta.voce} km/h (ele: ${d.reta.ele}).</p>
    ${barrasZero([...d.perde, ...d.ganha].map((t) => ({ rotulo: t.nome, valor: t.dif, texto: `${dif(t.dif, 2)} s` })), { esquerda: 'você ganha', direita: 'ele ganha' })}${faca(esc(d.conselho))}<button type="button" class="link" data-duelo="${d.lado}" data-volta="${d.minhaVolta}">Ver esta comparação em Voltas e curvas</button></div>`).join('')}</div>`;
}

// ---------- Rivais ----------
function tabelaResultado(lista) {
  if (!lista?.length) return '<p>O resultado de todos os carros fica gravado a partir das próximas corridas, quando você chega à tela de resultado do jogo.</p>';
  const lider = lista[0], rapida = Math.min(...lista.map((c) => c.melhor || Infinity));
  // O tempo total do jogo vem em segundos e sem as punições.
  const total = (c) => c.tempo + (c.pena || 0);
  return `<div class="rolagem"><table><thead><tr><th>Pos.</th><th>Piloto</th><th class="n">Largou</th><th class="n">Diferença</th><th class="n">Melhor volta</th><th class="n">Paradas</th><th class="n">Punição</th></tr></thead><tbody>${lista.map((c) => { const g = c.grid ? c.grid - c.pos : 0; return `<tr class="${c.eu ? 'atual' : ''}"><td>P${c.pos}</td><td><b>${esc(c.nome)}</b></td>
    <td class="n">${c.grid ? `P${c.grid}` : '–'}${g ? ` <span class="${g > 0 ? 'bom' : 'ruim'}">${g > 0 ? '+' : '−'}${Math.abs(g)}</span>` : ''}</td><td class="n">${!c.chegou ? 'não terminou' : c === lider ? 'vencedor' : c.voltas < lider.voltas ? quantas(lider.voltas - c.voltas, 'volta', 'voltas') : `${dif((total(c) - total(lider)) * 1000, 1)} s`}</td>
    <td class="n">${tempo(c.melhor)}${c.melhor === rapida ? ' <span class="selo bom">mais rápida</span>' : ''}</td><td class="n">${c.paradas}</td><td class="n ${c.pena ? 'ruim' : ''}">${c.pena ? `${c.pena} s` : '–'}</td></tr>`; }).join('')}</tbody></table></div>`;
}
async function telaRivais(vigente) {
  const r = await api(`rivais?id=${encodeURIComponent(est.id)}`);
  if (!vigente()) return;
  est.repintar = null;
  if (r.aoVivo) {
    est.rivais = r;
    conteudo.innerHTML = `${abertura({ nome: 'Rivais, ao vivo', frase: '<span id="fraseRivais"></span>', apoio: 'Quem está perto, com que pneu e até quando ele aguenta.' })}<section class="cartao"><div class="rolagem" id="tabelaRivais"></div>
      ${mais('Como ler esta tabela', `<p class="nota">Diferença positiva é quem está à sua frente. Ritmo: tempo típico das 3 últimas voltas normais, comparado ao seu. "Para até": estimativa pela vida típica do pneu. ${r.online ? 'Bateria, desgaste e dano só aparecem de quem deixou a opção "Sua telemetria" em Pública no jogo; o padrão é Restrita.' : ''}</p>`)}</section>`;
    pintarRivais();
    return;
  }
  est.rivais = null;
  const eu = r.resumo.find((c) => c.eu), outros = r.resumo.filter((c) => !c.eu && c.ritmo), rapidos = eu?.ritmo ? outros.filter((c) => c.ritmo < eu.ritmo) : [], perto = [...outros].sort((a, b) => a.ritmo - b.ritmo)[0];
  const total = Math.max(1, ...r.resumo.flatMap((c) => c.stints.map((s) => s.ate))), lim = Math.max(1, ...outros.map((c) => Math.abs(c.ritmo - (eu?.ritmo ?? c.ritmo))));
  conteudo.innerHTML = `${abertura({ nome: 'Rivais', frase: !eu?.ritmo ? 'O ritmo e os pneus de cada carro' : rapidos.length ? `${quantas(rapidos.length, 'carro teve', 'carros tiveram')} ritmo melhor que o seu` : 'Ninguém teve ritmo melhor que o seu',
    apoio: perto && eu?.ritmo ? `O mais rápido dos outros foi <b>${esc(perto.nome)}</b>: ${num(Math.abs(perto.ritmo - eu.ritmo) / 1000, 2)} s por volta mais ${perto.ritmo < eu.ritmo ? 'rápido' : 'lento'} que você.` : '' })}
    <section class="cartao"><h2>Ritmo e pneus de cada carro</h2><div class="rolagem"><table class="rivais"><thead><tr><th>Pos.</th><th>Piloto</th><th class="n">Ritmo contra o seu</th><th></th><th class="n">Melhor</th><th class="pista-pneus">Pneus, da volta 1 à ${total}</th><th></th></tr></thead><tbody>
    ${r.resumo.map((c) => { const d = c.eu || !eu?.ritmo || !c.ritmo ? null : c.ritmo - eu.ritmo; return `<tr class="${c.eu ? 'atual' : ''}"><td class="num">${c.pos ? `P${c.pos}` : '–'}</td><td><b>${esc(c.nome)}</b></td><td class="n">${c.eu ? tempo(c.ritmo) : d == null ? '–' : `${dif(d, 2)} s`}</td><td class="mini-zero" aria-hidden="true">${d == null ? '' : `<i class="${d < 0 ? 'ele' : 'eu'}" style="width:${(Math.abs(d) / lim) * 50}%"></i>`}</td><td class="n">${tempo(c.melhor)}</td><td class="pista-pneus">${c.stints.length ? linhaStints(juntar(c.stints), total, (s) => s.nome) : '–'}</td><td>${c.ref ? `<button type="button" class="link" data-comparar="${c.ref}" aria-label="Comparar minha volta com ${esc(c.nome)}">Comparar volta</button>` : ''}</td></tr>`; }).join('')}
    </tbody></table></div><div class="legenda"><span><i style="background:#eb6263"></i>mais rápido que você</span><span><i style="background:var(--voce)"></i>mais lento que você</span></div><p class="nota">Ritmo: tempo típico das voltas normais. Posição na última volta gravada de cada carro.</p></section>`;
  for (const b of conteudo.querySelectorAll('[data-comparar]')) b.onclick = () => { est.ref = b.dataset.comparar; est.refSessao = est.id; est.volta = ''; est.curva = null; abrirAba('voltas'); };
}
function pintarRivais() {
  const el = $('#tabelaRivais'), r = est.rivais;
  if (!el || !r?.tabela) return;
  const eu = r.tabela.find((c) => c.eu), corrida = r.sessao.corrida, frente = r.tabela.find((c) => c.pos === eu?.pos - 1), tras = r.tabela.find((c) => c.pos === eu?.pos + 1), s1 = (ms) => num(Math.abs(ms) / 1000, 1);
  $('#fraseRivais').innerHTML = !eu ? 'Todos os carros na pista' : `Você está em P${eu.pos}${corrida && frente && Math.abs(frente.voltasDif) < 2 ? `, a ${s1(frente.gap)} s de ${esc(frente.nome)}` : corrida && tras && Math.abs(tras.voltasDif) < 2 ? `, ${s1(tras.gap)} s à frente de ${esc(tras.nome)}` : ''}`;
  el.innerHTML = `<table><thead><tr><th>Pos.</th><th>Piloto</th><th class="n">Diferença</th><th class="n">Última</th><th class="n">Ritmo</th><th>Pneu</th><th class="n">Paradas</th>${corrida ? '<th class="n">Para até</th>' : ''}<th class="n">Punição</th><th class="n">Bateria</th><th class="n">Desgaste</th></tr></thead><tbody>${r.tabela.map((c) => {
    const mais = c.ritmo && eu?.ritmo && !c.eu ? c.ritmo - eu.ritmo : null;
    return `<tr class="${c.eu ? 'atual' : ''}"><td>P${c.pos}</td><td><b>${esc(c.nome)}</b>${c.ia ? ' <span class="nota">IA</span>' : ''}${c.fora ? ' <span class="etiqueta">fora</span>' : c.noBox ? ' <span class="etiqueta">box</span>' : ''}</td>
    <td class="n">${c.eu ? '–' : Math.abs(c.voltasDif) >= 2 ? `${Math.abs(c.voltasDif)} voltas` : corrida ? dif(c.gap, 1) : '–'}</td><td class="n">${tempo(c.ultima)}</td>
    <td class="n">${mais == null ? tempo(c.ritmo) : `<span class="${mais > 0 ? 'bom' : mais < 0 ? 'ruim' : ''}">${dif(mais, 2)}</span>`}</td><td>${c.nomePneu ? `${pneu(c.composto, c.nomePneu)} <span class="nota">${c.idade} v</span>` : '–'}</td><td class="n">${c.paradas}</td>
    ${corrida ? `<td class="n">${c.paraAte ? `volta ${c.paraAte}` : '–'}</td>` : ''}<td class="n ${c.pena ? 'ruim' : ''}">${c.pena ? `${c.pena} s` : '–'}${c.pendentes ? ' +box' : ''}</td><td class="n">${c.bateria == null ? '<span class="nota">oculta</span>' : `${c.bateria}%`}</td><td class="n">${c.desgaste == null ? '<span class="nota">oculto</span>' : `${c.desgaste}%`}</td></tr>`;
  }).join('')}</tbody></table>`;
}

// ---------- Estratégia ----------
function cartaoJanela(e) {
  const j = e.janela;
  if (!e.aoVivo) return '<p>Aparece durante a corrida: mostra quanto custa parar antes ou depois do ideal e em que posição você volta.</p>';
  if (!j) return `<p>${{ clima: 'O plano gira em torno da mudança de tempo: pare quando a pista mudar, não antes.', sc: 'Com o safety car na pista, a hora é agora.', pneu: 'O pneu atual não serve para esta pista: pare já.' }[e.decisao?.tipo] ?? 'O melhor plano não tem parada, então não há janela.'}</p>`;
  return `<p>Para colocar <b>${esc(j.pneu.toLowerCase())}</b>, a janela boa vai da volta <b>${j.de}</b> à <b>${j.ate}</b>: até 1 s de diferença do ideal.</p>
    <div class="graficos" id="gJanela" tabindex="0" aria-label="Tempo perdido conforme a volta da parada. Use as setas."></div>
    <ul class="opcoes">${e.opcoes.map((o) => `<li class="${o.dif ? '' : 'ideal'}"><h3>${esc(o.titulo)}</h3><p class="troca-p num">volta <b>${o.volta}</b></p><p class="num ${o.dif ? 'ruim' : 'bom'}">${o.dif ? `${dif(o.dif, 1)} s` : 'ideal'}</p>
      ${o.posicao ? `<p>Volta em cerca de P${o.posicao}${o.atras ? `, ${num(o.folga / 1000, 1)} s atrás de <b>${esc(o.atras)}</b>` : ''}${o.trafego ? ', <span class="ruim">no meio do trânsito</span>' : o.atras ? '' : ', com pista livre'}.</p>` : ''}<p class="nota">${esc(o.motivo)}</p></li>`).join('')}</ul>
    ${e.undercut.map((u) => faca(esc(u.texto))).join('')}`;
}
function cartaoClima(c) {
  return `<p><b>${esc(c.agora)}</b>${c.tempPista == null ? '' : `, pista a ${c.tempPista} °C e ar a ${c.tempAr} °C`}</p>
    ${c.linha.length ? `<div class="clima">${c.linha.slice(0, 8).map((p) => `<div class="${p.clima >= 3 ? 'molhado' : ''}"><b class="num">${p.chuva}%</b><span class="coluna-chuva" aria-hidden="true"><i style="height:${Math.max(2, p.chuva)}%"></i></span><span>${p.minutos ? `${p.minutos} min` : 'agora'}</span><span class="nota">${p.volta && p.minutos ? `volta ${p.volta}` : ''}</span><span class="nota">${esc(p.nome)}</span></div>`).join('')}</div>
      <p class="nota">Chance de chuva em cada horário.${c.aproximada ? ' A previsão desta sessão é aproximada: pode mudar.' : ''}</p>` : `<p class="nota">${esc(c.motivoVazio)}</p>`}
    <ul class="lista">${c.cenarios.map((x) => `<li><b>${esc(x.titulo)}</b><p>${esc(x.texto)}</p></li>`).join('') || '<li>Sem mudança de tempo prevista: siga o plano de paradas.</li>'}</ul>`;
}
function cartaoAprendido(a) {
  const s = (ms) => `${dif(ms, 2)} s`, base = (x, de) => (x.medido === null ? `ainda sem dados suficientes (${quantas(x.amostras, de, `${de}s`)})` : `${de === 'corrida' ? '' : `${quantas(x.amostras, de, `${de}s`)} em `}${quantas(x.corridas, 'corrida', 'corridas')}`);
  const itens = [['Macio contra o médio, por volta', a.ritmo[16], 'piloto', s], ['Duro contra o médio, por volta', a.ritmo[18], 'piloto', s],
    ['Cada 10% de desgaste, por volta', a.msPorDesgaste, 'corrida', (x) => s(x * 10)], ['Cada carro no caminho ao sair do box', a.msPorCarro, 'parada', s]];
  return `<div class="rolagem"><table><thead><tr><th>Item</th><th class="n">Em uso</th><th class="n">Medido</th><th class="n">Estimativa inicial</th><th>Base</th><th></th></tr></thead><tbody>${itens.map(([nome, x, de, f]) => `<tr><td>${nome}</td><td class="n"><b>${f(x.valor)}</b></td><td class="n">${x.medido === null ? '–' : f(x.medido)}</td><td class="n">${f(x.estimativa)}</td><td>${base(x, de)}</td><td>${seloConfianca(x.confianca)}</td></tr>`).join('')}</tbody></table></div>`;
}
const MODOS_EXPLICADOS = [['Normal', 'O padrão', 'bateria entre 15% e 75% e ninguém colado'], ['Volta rápida', 'Bateria sobrando', 'acima de 75%, até baixar de 50%; também na volta de entrada no box e na última volta'], ['Ultrapassagem', 'Só nas retas marcadas', 'com alguém a menos de 1 s, à frente ou atrás'], ['Nenhum', 'Para recarregar', 'abaixo de 15%, até passar de 35%; também atrás do safety car']];
function cartoesEnergia(p) {
  if (!p) return cartao('c12', 'Plano de bateria', '<p>Aparece depois da primeira volta completa fora do box, quando o app mede quanto você gasta e recupera.</p>');
  const nome = { forte: ['bom', 'ultrapassagem'], parcial: ['medio', 'ultrapassagem em parte'], guardar: ['', 'normal'] }, maior = Math.max(1, ...p.retas.map((r) => r.segundos ?? 0));
  return `${cartao('c7 estica', 'Em quais retas usar a bateria', `<div class="retas">${p.retas.map((r) => `<div><span>Depois da <b>${esc(r.depois)}</b></span>${medidor(((r.segundos ?? 0) / maior) * 100)}<b class="num">${r.segundos ? `${num(r.segundos, 1)} s` : '–'}</b><span class="selo ${nome[r.nivel][0]}">${nome[r.nivel][1]}</span></div>`).join('')}</div>`, `Da reta que mais rende para a que menos rende, com o tempo de uso. Comece a gastar já na saída da curva. Medido em ${quantas(p.voltas, 'volta sua', 'voltas suas')}.`)}
    <section class="cartao c5 estica"><h2>Quanto você gasta</h2><dl class="pares largos"><dt>Pode gastar</dt><dd>${num(p.orcamento, 1)} MJ<small>${p.restantes ? `por volta, até o fim das ${p.restantes} voltas` : 'por volta, sem descarregar'}</small></dd><dt>Hoje gasta</dt><dd>${num(p.gasta, 1)} MJ<small>e recupera ${num(p.recupera, 1)} MJ</small></dd><dt>Ponto mais baixo</dt><dd>${num(p.minimo, 1)} MJ<small>de 4 MJ</small></dd></dl>
    ${p.dicas.map((d) => faca(esc(d))).join('')}${mais('Quando usar cada modo na corrida', `<dl class="palavras">${MODOS_EXPLICADOS.map(([m, q, d]) => `<div><dt>${m}: ${q.toLowerCase()}</dt><dd>${d}</dd></div>`).join('')}</dl><p class="nota">Na classificação: nenhum na volta de preparação e volta rápida na volta lançada.</p>`)}</section>`;
}
const motivoPlano = (p) => (p.motivo ? `<p class="nota">Motivo: ${esc(p.motivo)}.</p>` : '');
const textoParadas = (p) => (p.paradas.length ? p.paradas.map((x) => `Pare no fim da volta <b>${x.volta}</b> e coloque <b>${esc(x.nome.toLowerCase())}</b>${x.usado ? ' (usado)' : ''}`).join('; ') + '.' : 'Vá até o fim sem parar.');
async function telaEstrategia(vigente) {
  const e = await api(`estrategia?${new URLSearchParams({ id: est.id, voltas: est.voltasPlano })}`);
  if (!vigente()) return;
  const filtro = e.corrida ? '' : `<div class="filtros"><label class="campo">Voltas da corrida a planejar<input id="fVoltas" type="number" min="3" max="78" value="${est.voltasPlano}"></label></div>`;
  const p0 = e.planos[0], ini = p0?.stints[0].de ?? 1, total = p0 ? p0.stints.at(-1).ate - ini + 1 : 1, x0 = p0?.paradas[0], s1 = (ms) => num(ms / 1000, 1);
  conteudo.innerHTML = `${abertura({ nome: `Estratégia${e.aoVivo ? `, volta ${e.voltaAtual} de ${e.totalVoltas}` : e.totalVoltas ? ` para ${e.totalVoltas} voltas` : ''}`,
    frase: !p0 ? 'Sem plano possível' : `${p0.largada ? `Largue de ${esc(p0.largada.toLowerCase())}${x0 ? ' e pare' : ''}` : x0 ? 'Pare' : ''}${x0 ? ` na volta ${x0.volta} para ${esc(x0.nome.toLowerCase())}` : p0.largada ? ' e vá até o fim' : 'Vá até o fim sem parar'}${p0.paradas.length > 1 ? `, depois na ${p0.paradas.slice(1).map((x) => `${x.volta} para ${esc(x.nome.toLowerCase())}`).join(' e na ')}` : ''}`,
    apoio: !p0 ? 'A corrida está no fim ou faltam pneus.' : [e.retorno?.frase ? `<b>${esc(e.retorno.frase)}</b>` : '', p0.motivo ? `Motivo: ${esc(p0.motivo)}.` : '', p0.stints.some((x) => x.desgaste == null) ? '' : `Desgaste ao sair de cada pneu: ${p0.stints.map((x) => `${esc(x.nome.toLowerCase())} ${Math.round(x.desgaste)}%`).join(', ')}.`].filter(Boolean).join(' '), filtro })}
    ${(e.alertas ?? []).map(cartaoAlerta).join('')}
    ${partes('estrategia', [['paradas', 'Paradas', `<section class="cartao c12"><h2>Compare os planos</h2><p class="nota sub">Todos na mesma escala, da volta ${ini} à ${ini + total - 1}. O número à direita é quanto cada um perde para o melhor.</p>
      <ol class="planos">${e.planos.map((p, i) => `<li class="${i ? '' : 'recomendado'}"><div class="linha"><h3>${i ? p.rotulo ?? `Alternativa ${i}` : 'Recomendado'}</h3><b class="num ${i ? '' : 'bom'}">${p.rotulo ? '' : i ? `${dif(p.diferenca, 1)} s` : 'o mais rápido'}</b></div>${linhaStints(p.stints, total)}<p class="nota">${p.largada ? `Largue de ${esc(p.largada.toLowerCase())}. ` : ''}${textoParadas(p)}</p></li>`).join('')}</ol>
      ${e.feito ? `<div class="planos-eixo"><div><b>O que você fez nesta corrida</b></div>${linhaStints(juntar(e.feito), Math.max(total, juntar(e.feito).at(-1)?.ate ?? 1))}</div>` : ''}</section>
      ${cartao('c12', 'Quando parar', cartaoJanela(e))}`],
    ['clima', 'Clima', cartao('c12', 'Clima', cartaoClima(e.clima))],
    ['energia', 'Bateria', cartoesEnergia(e.energia)],
    ['combustivel', 'Combustível', cartao('c12', e.combustivel ? `Coloque ${num(e.combustivel.recomendado, 1)} kg${e.totalVoltas ? ` para ${e.totalVoltas} voltas` : ''}` : 'Combustível', e.combustivel ? `${faixaNumeros([['Com folga', `${num(e.combustivel.recomendado, 1)} kg`, `sobra para ${num(e.combustivel.margem, 1)} volta`], ['Mínimo exato', `${num(e.combustivel.exato, 1)} kg`, 'sem nenhuma folga'], ['Seu consumo', `${num(e.combustivel.porVolta, 2)} kg`, `por volta, medido em ${e.combustivel.amostras} voltas`]])}<p class="nota">Cada quilo a mais custa cerca de 0,03 s por volta. Atrás do safety car e na chuva o consumo cai.</p>` : '<p>Aparece depois de duas voltas completas fora do box, quando o app mede o seu consumo.</p>')],
    ['base', 'De onde vêm as contas', `<section class="cartao c12"><h2>O que entra na conta</h2><ul class="lista base-conta">
      ${e.seParar ? `<li><span>Se parar agora<span class="nota">${e.seParar.atras ? `${s1(e.seParar.folga)} s atrás de ${esc(e.seParar.atras)}` : 'com pista livre à frente'}</span></span><b class="num">P${e.seParar.posicao}</b></li>` : ''}${e.jogo ? `<li><span>Janela sugerida pelo jogo</span><b class="num">voltas ${e.jogo.ideal} a ${e.jogo.limite}</b></li>` : ''}
      <li><span>Custo de uma parada<span class="nota">${e.perdaBox.medida ? `medido em ${quantas(e.perdaBox.amostras, 'parada', 'paradas')} desta corrida` : 'estimativa, até alguém parar nesta corrida'}</span></span><b class="num">${s1(e.perdaBox.ms)} s</b></li>
      ${(e.desgaste ?? []).map((d) => `<li><span>${pneu(d.composto, `Desgaste do ${d.nome.toLowerCase()}`)}<span class="nota">${{ medido: 'medido nas suas voltas', anterior: 'medido nas suas corridas anteriores nesta pista', proporcao: 'estimado pelo desgaste do seu outro pneu' }[d.fonte] ?? 'estimativa, até você usar este pneu'}</span></span><b class="num">${num(d.porVolta, 1)}% por volta</b></li>`).join('')}
      ${e.degradacao.map((d) => `<li><span>${pneu(d.composto, `Perda de ritmo com ${d.nome.toLowerCase()}`)}<span class="nota">medida em ${d.amostras} voltas</span></span><b class="num">${num(d.taxa / 1000, 2)} s por volta</b></li>`).join('')}
      <li><span>Dois compostos<span class="nota">${e.exigeDois ? 'corrida de 25% ou mais, em pista seca' : 'corrida curta ou com chuva'}</span></span><b>${e.exigeDois ? 'obrigatório' : 'não exigido'}</b></li></ul></section>
      ${e.aprendido ? cartao('c12', `O que o app aprendeu em ${esc(e.sessao.pista)}`, cartaoAprendido(e.aprendido), 'Medido só nas corridas guardadas desta pista, com este tipo de carro. Sem corrida aqui, vale a estimativa inicial.') : ''}`]])}`;
  const pintar = () => {
    const el = $('#gJanela');
    if (!el || e.janela.voltas.length < 2) return;
    const x = e.janela.voltas.map((v) => v.volta), passo = Math.ceil(x.length / 8);
    // Voltas muito fora da janela achatariam o gráfico.
    el.innerHTML = linhas({ largura: larguraDe(el), altura: 170, titulo: 'Segundos perdidos por volta de parada', x, series: [{ cor: 'var(--voce)', y: e.janela.voltas.map((v) => Math.min(v.dif / 1000, 15)) }], marcasX: x.filter((_, i) => i % passo === 0), formatoY: (v) => num(v, 0) });
    mira(el, x, (i) => `<b>Parar na volta ${x[i]}</b><br>${e.janela.voltas[i].dif ? `${dif(e.janela.voltas[i].dif, 1)} s` : 'volta ideal'}`);
  };
  pintar();
  est.repintar = pintar;
  $('#fVoltas')?.addEventListener('change', (ev) => { est.voltasPlano = Math.max(3, Math.min(78, Number(ev.target.value) || 20)); desenhar(); });
}

// ---------- Conexão ----------
function telaConexao() {
  const c = est.conexao;
  est.repintar = null;
  if (!c) { conteudo.innerHTML = cabeca('O aplicativo não respondeu', 'Conexão') + vazio('A janela do programa pode ter sido fechada', 'Abra o aplicativo de novo.'); return; }
  const j = c.jogo;
  const itens = [
    ['Telemetria UDP', 'Ligada', j && (j.ligado ? 'ligada' : 'desligada'), j?.ligado],
    ['Endereço IP', `127.0.0.1 se o jogo roda neste PC${c.ips.length ? `; em console, ${c.ips.join(' ou ')}` : ''}`, j?.ip, j && (j.difusao || ['127.0.0.1', 'localhost', ...c.ips].includes(j.ip))],
    ['Porta', String(c.portaUDP), j?.porta, j && j.porta === c.portaUDP],
    ['Taxa de envio', '60 Hz (mais precisão nas freadas)', j && `${j.taxa} Hz`, j && j.taxa >= 60],
    ['Formato UDP', '2025 ou 2026', j?.formato, j && [2025, 2026].includes(j.formato)],
  ], falta = itens.filter(([, , hoje, ok]) => hoje != null && !ok).length;
  conteudo.innerHTML = `${abertura({ nome: `Conexão${c.demo ? ', modo demonstração' : ''}`, frase: c.recebendo ? 'Recebendo dados do jogo' : 'Aguardando o jogo', apoio: c.recebendo ? `${c.porSegundo} pacotes por segundo, formato ${c.formato}.${falta ? ` ${quantas(falta, 'item pode', 'itens podem')} melhorar abaixo.` : ''}` : `O app está escutando na porta UDP ${c.portaUDP}. Confira a lista e entre na pista.` })}
    ${c.erro ? `<div class="alerta alto" role="note"><b>Último problema</b><span>${esc(c.erro)}${/não suportado/.test(c.erro) ? '. No jogo, mude "Formato UDP" para 2025 ou 2026.' : ''}</span></div>` : ''}
    <div class="grade"><section class="cartao c7 estica"><h2>Configuração no F1 25</h2><p>No jogo, abra <b>Opções, Configurações, Configurações de telemetria</b> e deixe assim:</p>
      <ul class="conferir">${itens.map(([nome, alvo, hoje, ok]) => `<li><span><b>${nome}</b><span>${esc(alvo)}</span>${hoje == null || ok ? '' : `<span class="nota">Hoje no jogo: ${esc(hoje)}</span>`}</span>${hoje == null ? '' : `<span class="selo ${ok ? 'bom' : 'medio'}">${ok ? 'certo' : 'ajustar'}</span>`}</li>`).join('')}</ul>
      <p class="nota">${j ? 'Os selos mostram o que o app leu da configuração do jogo neste PC.' : 'Depois, entre na pista. A primeira volta completa libera a análise.'}</p></section>
    <div class="c5 pilha">${cartao('', 'Ver no celular ou tablet', c.acessoNaRede ? `<p>Na mesma rede Wi-Fi, abra ${c.ips.map((ip) => `<b>http://${esc(ip)}:${c.portaWeb}</b>`).join(' ou ')}.</p>` : '<p>Desligado: só este PC acessa o painel.</p><p class="nota">Para ligar, troque "acessoNaRede" para true no arquivo config.json e reabra o app. Qualquer aparelho da sua rede poderá ver o painel.</p>')}
    ${cartao('', 'No multiplayer', '<p>Você sempre vê posição, tempos, pneus, paradas e punições de todos.</p><p class="nota">Bateria, combustível, desgaste e dano só aparecem de quem escolheu "Sua telemetria: Pública". A sua opção decide o que os outros veem de você: para não entregar o seu jogo, deixe em Restrita. O acerto dos outros nunca aparece.</p>')}</div></div>`;
}

// ---------- Rádio (voz) ----------
let voz = false, vozes = [], piper = [], semRede = false, semPiper = false;
let fila = [], atual = null, tocando = null, falando = false, ordem = 0;
const salvo = Number.parseInt(localStorage.getItem('volumeRadio'), 10);
let volume = salvo >= 0 && salvo <= 100 ? salvo : 100;
const vozAtual = () => {
  const lista = [...(semPiper ? [] : piper), ...(semRede ? vozes.filter((v) => v.localService) : vozes)];
  return lista.find((v) => v.name === localStorage.getItem('vozRadio')) ?? lista[0] ?? null;
};
/** Cala e esvazia a fila; `manter` poupa os recados até essa prioridade. */
function calar(manter = -1) {
  for (const x of [...fila, atual]) if (x && x.prioridade > manter) cancelar(x);
  if (atual?.cancelado) tocando?.parar();
}
function cancelar(x) {
  x.cancelado = true;
  x.controle.abort(); // o que ainda não foi gerado não atrasa o próximo recado
  fila = fila.filter((y) => y !== x);
}
/** Põe um recado na fila. `tema` faz o mais novo tomar o lugar do anterior que ainda não foi dito. */
function falar(frases, { teste = false, prioridade: p = 1, tema = null } = {}) {
  if (!voz && !teste) return;
  if (teste) calar(0); // resposta a um pedido sai logo, mas não apaga box nem bandeira
  for (const x of fila) if (tema && x.tema === tema && !x.iniciado) cancelar(x);
  const v = vozAtual(), item = { prioridade: p, tema, ordem: ordem++, chegou: Date.now(), iniciado: false, i: 0, frases: dividirFrases(frases), controle: new AbortController() };
  if (v?.piper) {
    item.audios = item.frases.map((f) => gerarFala(v, f, item));
    for (const a of item.audios) a.catch(() => {}); // a falha é tratada na vez de tocar
  }
  fila.push(item);
  falarFila();
}
async function gerarFala(v, frase, item) {
  const r = await fetch('/api/voz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ voz: v.piper, texto: textoPiper(frase), prioridade: item.prioridade }), signal: item.controle.signal });
  if (!r.ok) throw new Error((await r.json()).erro);
  return r.blob();
}
/** Fala uma frase por vez e, entre elas, escolhe de novo o que é mais importante. */
async function falarFila() {
  if (falando) return;
  falando = true;
  while ((atual = escolherRecado(fila, Date.now()))) {
    const x = atual;
    try {
      const audio = !semPiper && x.audios ? await x.audios[x.i] : null;
      if (x.cancelado || escolherRecado(fila, Date.now()) !== x) continue; // enquanto o áudio ficava pronto, chegou algo mais importante
      x.iniciado = true;
      if (audio) await tocar(audio); else await falarNavegador(x.frases[x.i]);
    } catch (e) {
      if (x.cancelado) continue;
      // Sem a voz local, a mesma frase sai pela voz do navegador.
      console.warn('Voz local:', e.message);
      semPiper = true;
      setTimeout(() => { semPiper = false; }, 60000); // pode ter sido passageiro: tenta de novo
      continue;
    }
    if (++x.i >= x.frases.length) fila = fila.filter((y) => y !== x);
  }
  fila = []; // só sobraram recados velhos
  falando = false;
}
function tocar(blob) {
  return new Promise((ok, falha) => {
    const url = URL.createObjectURL(blob), audio = new Audio(url);
    audio.volume = volume / 100;
    const fim = (fn) => (x) => { URL.revokeObjectURL(url); tocando = null; fn(x); };
    tocando = { audio, parar: () => { audio.pause(); fim(ok)(); } };
    audio.onended = fim(ok);
    audio.onerror = fim(() => falha(new Error('Áudio não reproduzido')));
    audio.play().catch(fim(falha));
  });
}
function falarNavegador(frase) {
  if (!('speechSynthesis' in window)) return Promise.resolve();
  return new Promise((ok) => {
    const v = vozAtual(), f = new SpeechSynthesisUtterance(textoFalado(frase));
    f.lang = v?.lang ?? 'pt-BR';
    if (v) f.voice = v;
    f.rate = 1.05;
    f.volume = volume / 100;
    const fim = () => { clearTimeout(limite); tocando = null; ok(); };
    // As vozes online às vezes não avisam que acabaram: sem este limite a fila pararia.
    const limite = setTimeout(() => { speechSynthesis.cancel(); fim(); }, 5000 + frase.length * 150);
    tocando = { audio: f, parar: () => { speechSynthesis.cancel(); fim(); } };
    f.onend = fim;
    f.onerror = (e) => {
      // Voz online sem internet: a frase e o resto saem pela voz do Windows.
      if (!v || v.localService || semRede || ['canceled', 'interrupted'].includes(e.error)) return fim();
      semRede = true;
      clearTimeout(limite);
      falarNavegador(frase).then(ok);
    };
    speechSynthesis.speak(f);
  });
}
function listarVozes() {
  if ('speechSynthesis' in window) vozes = ordenarVozes(speechSynthesis.getVoices());
  const el = $('#vozEscolha'), atual = vozAtual();
  el?.replaceChildren(...[...piper, ...vozes].map((v) => new Option(`${v.name}${v.piper || v.localService ? '' : ' (online)'}`, v.name, false, v === atual)));
}
window.speechSynthesis?.addEventListener('voiceschanged', listarVozes);
function pintarVolume() {
  $('#volume').value = volume;
  $('#volumeValor').textContent = `${volume}%`;
}
$('#volume').addEventListener('input', (e) => {
  volume = Number(e.target.value);
  localStorage.setItem('volumeRadio', volume);
  if (tocando) tocando.audio.volume = volume / 100;
  pintarVolume();
});
// Ao soltar o controle, uma amostra; se ele já está falando, a própria fala serve.
$('#volume').addEventListener('change', () => { if (!tocando) falar(['Volume do rádio.'], { teste: true }); });
pintarVolume();
listarVozes();
api('vozes').then((lista) => { piper = lista.map((v) => ({ piper: v.id, name: `${v.nome} (natural, sem internet)` })); listarVozes(); }).catch(() => {}); // sem ela, ficam as do navegador
$('#voz').addEventListener('click', (e) => {
  voz = !voz;
  e.currentTarget.setAttribute('aria-pressed', voz);
  $('#vozTexto').textContent = voz ? 'Rádio ligado' : 'Rádio desligado';
  if (voz) falar(['Rádio ligado. Falo no fim de cada volta e quando houver novidade na corrida.']);
  else calar();
});

// ---------- Fluxo ao vivo ----------
function pintarConexao() {
  const c = est.conexao, el = $('#conexao');
  el.className = `estado ${c?.recebendo ? 'ok' : c?.erro || !c ? 'erro' : ''}`;
  const titulo = !c ? 'App fechado' : c.recebendo ? 'Recebendo dados' : 'Aguardando o jogo';
  const sub = !c ? 'Abra o aplicativo de novo' : c.recebendo ? `${c.porSegundo} pacotes/s${c.demo ? ' · demonstração' : ''}` : 'Ver como conectar';
  el.innerHTML = `<span class="ponto"></span><span><b>${titulo}</b><small>${sub}</small></span>`;
}
function ligarFluxo() {
  const fluxo = new EventSource('/api/ao-vivo');
  const ouvir = (tipo, fn) => fluxo.addEventListener(tipo, (e) => fn(JSON.parse(e.data)));
  ouvir('conexao', (c) => {
    const mudou = c.recebendo !== est.conexao?.recebendo || c.erro !== est.conexao?.erro || JSON.stringify(c.jogo) !== JSON.stringify(est.conexao?.jogo);
    est.conexao = c;
    pintarConexao();
    if (est.aba === 'conexao' && mudou) telaConexao();
  });
  ouvir('quadro', (q) => {
    const nova = est.quadro?.sessaoId !== q.sessaoId;
    est.quadro = q;
    if (nova) { carregarMapa(q.sessaoId); if (est.aba === 'vivo') pedirDificuldade(); }
    if (est.aba === 'vivo') pintarVivo();
  });
  ouvir('sessao', async ({ id }) => {
    est.debrief = est.estrategia = est.rivais = null; est.radio = [];
    if (est.aba === 'vivo') pintarEngenheiro();
    if (est.aba === 'vivo') pedirDificuldade();
    await carregarSessoes(id);
    est.volta = ''; est.curva = null;
    if (!['vivo', 'engenheiro', 'conexao'].includes(est.aba)) desenhar();
  });
  // Voltou no tempo: some com o que foi dito sobre o trecho desfeito.
  ouvir('retorno', ({ sessaoId, volta }) => {
    calar();
    est.radio = est.radio.filter((m) => !(m.volta > volta));
    if (est.debrief?.volta >= volta) est.debrief = null;
    if (est.aba === 'vivo') pintarEngenheiro();
    carregarSessoes().then(() => { if (est.id === sessaoId && !est.volta && ['voltas', 'pilotagem', 'corrida'].includes(est.aba)) desenhar(); });
  });
  ouvir('rivais', (r) => { if (est.aba === 'rivais' && est.rivais && r.sessao.id === est.id) { est.rivais = r; pintarRivais(); } });
  ouvir('radio', ({ mensagens, pedido }) => {
    if (pedido) return responder(mensagens.map((m) => m.texto));
    const volta = est.quadro?.numVolta ?? '–';
    est.radio = [...mensagens.map((m) => ({ ...m, volta })).reverse(), ...est.radio].slice(0, 20);
    const ouvidos = recadosFalados(mensagens, { desligados, quanto, volta });
    for (const m of ouvidos) falar([m.texto], { prioridade: prioridade(m), tema: ['energia', 'posicao'].includes(m.tema) ? m.tema : null });
    if (est.aba === 'vivo') pintarEngenheiro();
  });
  ouvir('perfil', () => {
    const p = proximoPerfil(perfilAtual(desligados, quanto));
    usarPerfil(p);
    responder([`Comunicação: ${p.nome.toLowerCase()}.`]);
    if (est.aba === 'vivo') pintarEngenheiro();
  });
  ouvir('estrategia', (e) => {
    const novos = e.alertas?.filter((a) => a.nivel === 'alto' && quer(a.tema) && !est.estrategia?.alertas?.some((b) => b.texto === a.texto)) ?? [];
    est.estrategia = e;
    for (const a of novos) falar([a.texto], { prioridade: prioridade(a) });
    if (est.aba === 'vivo') pintarEngenheiro();
  });
  ouvir('volta', async ({ sessaoId, debrief }) => {
    if (debrief) { est.debrief = debrief; const frases = quer('curvas') ? resumoFalado(simples ? debrief.frasesSimples : debrief.frases, quanto) : []; if (frases.length) falar(frases, { prioridade: prioridade({ tema: 'curvas' }), tema: 'curvas' }); }
    if (!est.mapa?.mapa) carregarMapa(sessaoId, true);
    // Quem está vendo outra sessão ou uma volta escolhida não é interrompido.
    const acompanhando = !est.id || est.id === sessaoId || est.aba === 'vivo';
    await carregarSessoes(acompanhando ? sessaoId : null);
    if (est.aba === 'vivo') pintarEngenheiro();
    else if (est.id === sessaoId && !est.volta && !est.curva && est.aba !== 'conexao') desenhar();
  });
  ouvir('fantasma', () => { if (est.aba === 'tomada') desenhar(); });
  ouvir('fim', async ({ id }) => { await carregarSessoes(); if (est.id === id && ['corrida', 'rivais', 'estrategia'].includes(est.aba)) desenhar(); });
  fluxo.onerror = () => { est.conexao = null; pintarConexao(); };
}

let espera;
addEventListener('resize', () => { clearTimeout(espera); espera = setTimeout(() => { if (['voltas', 'aprender', 'corrida', 'estrategia'].includes(est.aba)) est.repintar?.(); }, 150); });

(async () => {
  [est.conexao] = await Promise.all([api('estado'), carregarSessoes()]);
  pintarConexao();
  ligarFluxo();
  abrirAba(est.conexao.recebendo ? 'vivo' : est.id ? 'voltas' : 'conexao');
})().catch((e) => { conteudo.innerHTML = vazio('O aplicativo não respondeu', `${e.message}. Abra o aplicativo de novo.`); });
