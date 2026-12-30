import { CORES_PNEU, MARGEM, barraStints, esc, linhas, mapaPista, miniMapa } from './graficos.js';
import { PALAVRAS, PASSOS_CURVA, desenhoCurva } from './aprender.js';
import { PADRAO, PERFIS, QUANTO, dividirFrases, perfilAtual, proximoPerfil, recadosFalados, resumoFalado, ordenarVozes, escolherRecado, prioridade, textoFalado, textoPiper } from './fala.js';
import { PARTES, desenhoCarro } from './carro.js';

const $ = (s, raiz = document) => raiz.querySelector(s);
const conteudo = $('#conteudo'), dica = $('#dica');
const est = { aba: null, id: null, sessoes: [], volta: '', ref: 'auto', curva: null, conexao: null, quadro: null, debrief: null, estrategia: null, radio: [], rivais: null, voltasPlano: 20, pedido: 0 };

const tempo = (ms) => (ms ? `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0')}` : '–');
const num = (x, casas = 0) => (x == null ? '–' : x.toFixed(casas).replace('.', ','));
const dif = (ms, casas = 3) => {
  if (ms == null) return '–';
  const zero = Math.abs(ms) / 1000 < 0.5 * 10 ** -casas;
  return `${zero ? '' : ms > 0 ? '+' : '−'}${num(Math.abs(ms) / 1000, casas)}`;
};
const classeDif = (ms) => (ms > 0 ? 'ruim' : ms < 0 ? 'bom' : '');
const vazio = (titulo, texto, aba, botao) => `<div class="vazio"><b>${esc(titulo)}</b>${esc(texto)}${aba ? `<br><button type="button" data-aba="${aba}">${esc(botao)}</button>` : ''}</div>`;
const cabeca = (titulo, sub = '', extra = '') => `<div class="cabeca"><div><h1>${esc(titulo)}</h1>${sub ? `<p class="nota">${sub}</p>` : ''}</div>${extra}</div>`;
const indicador = (rotulo, valor, extra = '', classe = '') => `<div class="cartao indicador c3"><div class="rotulo">${esc(rotulo)}</div><div class="valor ${classe}">${valor}</div><div class="nota">${extra}</div></div>`;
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

// ---------- Navegação ----------
function abrirAba(aba) {
  est.aba = aba;
  conteudo.classList.toggle('largo', aba === 'vivo');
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
  el.innerHTML = `<div class="filtros">${filtro('fPista', 'PISTA', 'Todas', pistas, escolha.pista)}${filtro('fTipo', 'TIPO', 'Todos', tipos, escolha.tipo)}</div>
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

const telas = { vivo: telaVivo, engenheiro: telaEngenheiro, voltas: telaVoltas, aprender: telaAprender, pilotagem: telaPilotagem, acerto: telaAcerto, corrida: telaCorrida, rivais: telaRivais, estrategia: telaEstrategia, conexao: telaConexao };
const TITULOS = { voltas: 'Voltas e curvas', aprender: 'Como melhorar', pilotagem: 'Pilotagem', acerto: 'Acerto', corrida: 'Corrida', rivais: 'Rivais', estrategia: 'Estratégia' };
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
  return `<p class="nota" style="margin-bottom:8px">Gastando <b>${num(q.taxaPneu, 1)}%</b> por volta · ${resta >= 1 ? `mais ${quantas(resta, 'volta', 'voltas')} até 75%` : '<span class="ruim">no limite</span>'}</p>`;
}

function telaVivo() {
  conteudo.innerHTML = `${cabeca('Ao vivo', '<span id="vivoSub">Aguardando o jogo</span>')}<div id="pedeDificuldade"></div><div id="alertas"></div>
    <div class="vivo"><div class="grade" id="painel"></div><div class="lado"><aside class="cartao" id="engenheiro" aria-label="Recados do engenheiro"></aside>
    <section class="cartao"><h2>Perguntar ao engenheiro</h2><div class="pedidos">${PEDIDOS.map(([tipo, nome]) => `<button type="button" data-pedido="${tipo}">${nome}</button>`).join('')}</div>
    <p class="nota" id="resposta" role="status" style="margin-top:12px">A resposta sai em voz alta e aparece aqui.</p></section></div></div>`;
  for (const b of conteudo.querySelectorAll('[data-pedido]')) b.onclick = async () => {
    try { const { frases } = await api(`relatorio?tipo=${b.dataset.pedido}`); responder(frases); } catch (e) { $('#resposta').textContent = `Não foi possível responder: ${e.message}`; }
  };
  pintarVivo(); pintarEngenheiro(); pedirDificuldade();
}

// ---------- Mapa e dificuldade ----------
/** Mapa da sessão em curso, para mostrar qual é a próxima curva. */
async function carregarMapa(id, denovo = false) {
  if (est.mapa?.sessaoId === id && !denovo) return;
  est.mapa = { sessaoId: id };
  try { const m = await api(`mapa?id=${encodeURIComponent(id)}`); if (est.mapa.sessaoId === id) est.mapa = m; } catch { /* sem mapa, a tela só não mostra o desenho */ }
}
const formDificuldade = (d) => `<form class="linha-form" data-dificuldade="${esc(d.sessaoId)}"><label class="campo">DIFICULDADE DA IA (0 A 110)<input type="number" name="valor" min="0" max="110" step="1" required inputmode="numeric" value="${d.atual ?? ''}"></label><button type="submit">Salvar</button><span class="ruim" role="alert"></span></form>`;
async function pedirDificuldade() {
  const id = est.quadro?.sessaoId, el = $('#pedeDificuldade');
  if (!id || !el) return;
  let d = null;
  try { d = await api(`dificuldade?id=${encodeURIComponent(id)}`); } catch { return; }
  if (!el.isConnected) return;
  el.innerHTML = d.vale && d.atual === null ? `<section class="cartao pergunta"><div><b>Em que dificuldade você está jogando?</b><div class="nota">O jogo não informou. Com ela, o app diz se você já pode subir de nível. Fica salva para as próximas corridas.</div></div>${formDificuldade(d)}</section>` : '';
}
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
function telaEngenheiro() {
  conteudo.innerHTML = `${cabeca('Engenheiro', 'O que ele fala, quanto fala e com que voz. Tudo vale na hora e fica salvo.')}<div class="grade">
    <section class="cartao c5"><h2>Perfil de comunicação</h2>
      <div class="pedidos" role="group" aria-label="Perfis de comunicação">${PERFIS.map((p) => `<button type="button" data-perfil="${p.id}">${p.nome}</button>`).join('')}</div>
      <p class="nota" id="perfilSobre" role="status" style="margin:12px 0"></p>
      <label class="campo">QUANTO FALAR<select id="quanto">${QUANTO.map(([q, nome]) => `<option value="${q}">${nome}</option>`).join('')}</select></label>
      <button type="button" class="chave" id="simples" style="margin-top:16px"><span class="trilho" aria-hidden="true"></span><span><b>Linguagem simples</b><small>diz onde fica cada curva e evita termos técnicos</small></span></button>
      <label class="campo" style="margin-top:16px">VOZ<select id="vozEscolha"></select></label>
      <p class="nota" style="margin-top:8px">Vozes marcadas com (online) precisam de internet e enviam o texto falado ao Google. O volume fica no alto da tela.</p></section>
    <section class="cartao c7"><h2>Assuntos</h2><p class="nota">Desligue o que não quer ouvir nem ver nos recados. O que você pergunta é sempre respondido.</p>
      <div class="assuntos">${ASSUNTOS.map(([tema, nome, sobre]) => `<button type="button" class="chave" data-assunto="${tema}"><span class="trilho" aria-hidden="true"></span><span><b>${nome}</b><small>${sobre}</small></span></button>`).join('')}</div></section>
    <section class="cartao c12"><h2>Botões do volante</h2><p>No jogo, abra a configuração de controles e ligue as <b>ações UDP</b> aos botões que quiser. Ao apertar, o engenheiro responde em voz alta, mesmo com o rádio desligado.</p>
      <div class="chips" style="margin-top:12px">${PEDIDOS.map(([, nome], k) => `<span class="etiqueta">Ação UDP ${k + 1}: ${nome.toLowerCase()}</span>`).join('')}<span class="etiqueta">Ação UDP ${PEDIDOS.length + 1}: mudar o quanto ele fala</span></div>
      <p class="nota" style="margin-top:12px">Cada toque na ação ${PEDIDOS.length + 1} passa para o próximo nível: Máxima, Normal, Baixa, Só o urgente e de volta à Máxima. Ele diz em qual ficou.</p></section></div>`;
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
  $('#perfilSobre').textContent = atual ? atual.sobre : 'Personalizada: a sua combinação de assuntos.';
}
const MODOS_ERS = ['Nenhum', 'Normal', 'Volta rápida', 'Ultrapassagem'];
function modoBateria(g) {
  if (!g || !quer('energia')) return '';
  if (g.automatico) return '<p class="nota" style="margin-top:12px">Bateria no automático: o jogo escolhe o modo.</p>';
  const certo = g.atual === g.modo;
  return `<div class="modo"><span class="rotulo">Modo de bateria</span><div class="linha"><b class="valor">${MODOS_ERS[g.modo]}</b><span class="selo ${certo ? 'bom' : 'medio'}">${certo ? 'você já está nele' : `agora: ${(MODOS_ERS[g.atual] ?? '–').toLowerCase()}`}</span></div><div class="nota">${esc(g.texto)}</div></div>`;
}
const PEDIDOS = [['geral', 'Situação'], ['frente', 'Carro da frente'], ['tras', 'Carro de trás'], ['estrategia', 'Estratégia'], ['clima', 'Clima'], ['energia', 'Energia']];
function responder(frases) {
  const el = $('#resposta');
  if (el) el.textContent = frases.join(' ');
  falar(frases, { teste: true });
}
function pintarVivo() {
  const painel = $('#painel');
  if (!painel) return;
  const q = est.quadro;
  if (!q) { painel.innerHTML = `<div class="c12">${vazio('Aguardando o jogo', 'Entre na pista com a telemetria ligada e os dados aparecem aqui.', 'conexao', 'Ver como conectar')}</div>`; return; }
  $('#vivoSub').textContent = `${q.pista} · ${q.tipo}${q.sc === 1 ? ' · safety car' : q.sc === 2 ? ' · safety car virtual' : ''}`;
  const p = q.proxima, d = q.delta;
  const mapa = est.mapa?.sessaoId === q.sessaoId && est.mapa.mapa ? miniMapa({ ...est.mapa, curva: p?.n, distancia: q.distancia }) : '';
  const w = d == null ? 0 : Math.min(50, (Math.abs(d) / 2000) * 50);
  const freando = p && !p.semFreio && !p.semAlvo && p.freadaEm <= 0;
  painel.innerHTML = `
    <section class="cartao c4 estica"><div class="rotulo">Diferença para ${esc(q.refNome ?? 'a referência')}</div>
      <div class="heroi ${classeDif(d)}">${d == null ? '–' : dif(d, 2)}<small> s</small></div>
      <div class="barra-delta" aria-hidden="true"><i class="${classeDif(d)}" style="left:${d > 0 ? 50 : 50 - w}%;width:${w}%"></i></div>
      <div class="nota">${d == null ? 'Aparece depois da primeira volta limpa' : d > 0 ? 'atrás da referência' : 'à frente da referência'}${q.invalida ? ' · <span class="ruim">volta anulada</span>' : ''}</div></section>
    <section class="cartao c4 estica"><div class="com-mapa"><div><div class="rotulo">Próxima curva</div>
      ${p ? `<div class="valor">${esc(p.nome)} <span class="nota">à ${esc(p.lado)}</span></div><div class="nota">${esc(p.onde ?? '')}</div>
        <div class="freada ${freando ? 'ruim' : ''}">${p.semAlvo ? '<span class="nota">O ponto de freada aparece depois da sua primeira volta limpa</span>' : p.semFreio ? 'Sem freio' : freando ? '<b>Freie agora</b>' : `Freie em <b>${p.freadaEm} m</b>`}</div>
        ${p.semFreio || p.semAlvo ? '' : medidor(freando ? 100 : (1 - Math.min(p.freadaEm, 300) / 300) * 100, freando ? 'critico' : 'aviso')}
        <div class="chips"><span class="etiqueta">${p.marcha}ª marcha</span><span class="etiqueta">mínima de ${p.vMin} km/h</span></div>`
    : '<div class="valor">–</div><div class="nota">Aparece depois da primeira volta limpa</div>'}</div>${mapa}</div></section>
    <section class="cartao c4 estica">${q.corrida ? `<div class="linha"><span class="rotulo">Disputa</span><b class="valor" style="margin:0">P${q.posicao}</b></div>${vizinhoVivo('À frente', q.frente)}${vizinhoVivo('Atrás', q.tras)}`
    : `<div class="rotulo">Posição na sessão</div><div class="valor">P${q.posicao}</div><dl class="pares" style="margin-top:12px"><dt>Sua melhor</dt><dd>${tempo(q.melhor)}</dd><dt>Última</dt><dd>${tempo(q.ultima)}</dd></dl>`}</section>
    <section class="cartao c4 estica"><div class="velocimetro"><div><span class="grande">${q.velocidade}</span><span class="rotulo">km/h</span></div>
      <div class="marcha" role="img" aria-label="Marcha">${q.marcha === 0 ? 'N' : q.marcha < 0 ? 'R' : q.marcha}</div></div>
      <div class="pedais"><span class="nota">Acelerador</span>${medidor(q.acel * 100)}<b>${Math.round(q.acel * 100)}%</b>
        <span class="nota">Freio</span>${medidor(q.freio * 100, 'critico')}<b>${Math.round(q.freio * 100)}%</b>
        <span class="nota">Bateria</span>${medidor((q.ers ?? 0) * 100)}<b>${Math.round((q.ers ?? 0) * 100)}%</b></div>${modoBateria(q.guia)}</section>
    <section class="cartao c4 estica"><div class="linha" style="margin-bottom:8px"><span class="rotulo">Pneus</span><span class="nota">${pneu(q.compostoId, q.composto ?? '–')} · ${quantas(q.idadePneu ?? 0, 'volta', 'voltas')}</span></div>
      ${gastoAoVivo(q)}<div class="pneus">${RODAS.map(([i, nome]) => { const g = q.desgaste?.[i] ?? 0; const [cls, palavra] = estadoPneu(q.tempInt[i]); return `<div class="pneu ${cls}"><span class="nota">${nome}</span><b>${q.tempInt[i]} °C</b><span class="nota">${palavra} · ${Math.round(g)}% gasto<br>freio ${q.tempFreios[i]} °C</span>${medidor(100 - g, nivel(g, 45, 70))}</div>`; }).join('')}</div></section>
    <section class="cartao c4 estica">${estadoDoCarro(q.danos, q.desgaste)}</section>
    <section class="cartao c12 faixa-dados">${dadosDaVolta(q).map(([nome, valor, extra, classe]) => `<div><span class="rotulo">${nome}</span><b class="${classe ?? ''}">${valor}</b><span class="nota">${extra ?? ''}</span></div>`).join('')}</section>`;
}
function vizinhoVivo(onde, c) {
  if (!c) return `<div class="vizinho"><span class="rotulo">${onde}</span><span class="nota">ninguém</span></div>`;
  const mais = c.ritmo == null || Math.abs(c.ritmo) < 50 ? '' : ` · ${num(Math.abs(c.ritmo) / 1000, 1)} s/volta mais ${c.ritmo > 0 ? 'lento' : 'rápido'}`;
  return `<div class="vizinho"><div class="linha"><span class="rotulo">${onde}</span><b class="${c.gap < 1000 ? 'ruim' : ''}">${num(c.gap / 1000, 1)} s</b></div>
    <div class="linha"><b>${esc(c.nome)}</b><span class="nota">${c.noBox ? '<span class="etiqueta">no box</span>' : c.nomePneu ? `${pneu(c.composto, c.nomePneu)} · ${c.idade} v` : ''}</span></div>
    <div class="nota">${c.paradas ? quantas(c.paradas, 'parada', 'paradas') : 'não parou'}${c.pena ? ` · ${c.pena} s de punição` : ''}${c.bateria == null ? '' : ` · bateria ${c.bateria}%`}${mais}</div></div>`;
}
/** Uma linha de indicadores: [nome, valor, detalhe, classe]. */
function dadosDaVolta(q) {
  const comb = q.combustivel, par = q.parada;
  return [
    ['Volta', `${q.numVolta}${q.totalVoltas ? `/${q.totalVoltas}` : ''}`, tempo(q.tempo)],
    ['Setores', [q.s1, q.s2].map((x) => (x ? num(x / 1000, 1) : '–')).join(' · '), `você está no S${q.setor + 1}`],
    ['Última', tempo(q.ultima), q.melhor && q.ultima ? `${dif(q.ultima - q.melhor)} s da melhor` : ''],
    ['Melhor', tempo(q.melhor), 'sem erros nem box'],
    ['Combustível', comb == null ? '–' : `${!q.corrida ? '' : comb >= 0 ? '+' : '−'}${num(Math.abs(comb), 1)}`, q.corrida ? 'voltas de sobra' : 'voltas no tanque', q.corrida && comb < 0 ? 'ruim' : ''],
    ...(q.corrida ? [['Próxima parada', !par ? '–' : par.fim ? 'Nenhuma' : `Volta ${par.volta}`, !par ? 'plano a partir da volta 2' : par.fim ? 'vá até o fim' : esc(`${par.nome.toLowerCase()}${par.retorno ? `. ${par.retorno}` : ''}`)]] : []),
    ['Punições', q.penalidades ? `${q.penalidades} s` : q.pendentes ? 'No box' : 'Nenhuma', `${quantas(q.avisos, 'aviso', 'avisos')} de pista${q.pendentes ? ` · ${q.pendentes} a cumprir` : ''}`, q.penalidades || q.pendentes ? 'ruim' : ''],
    ['Clima', esc(q.tempoClima ?? '–'), q.mudaClima ? `${esc(q.mudaClima.nome.toLowerCase())} em ${q.mudaClima.minutos} min (${q.mudaClima.chuva}%)` : `pista ${q.tempPista} °C · ar ${q.tempAr} °C`],
  ];
}
const PECAS_MOTOR = { ice: 'Motor a combustão', mguk: 'MGU-K', mguh: 'MGU-H', es: 'Bateria (peça)', ce: 'Central eletrônica', tc: 'Turbo' };
const gravidade = (x) => (x >= 40 ? 'critico' : x >= 10 ? 'aviso' : x > 0 ? 'leve' : '');
function estadoDoCarro(d, desgaste) {
  if (!d) return '<div class="rotulo">Estado do carro</div><p class="nota" style="margin-top:8px">O jogo ainda não enviou.</p>';
  const avarias = [
    ...PARTES.map(([k, nome]) => [nome, d[k]]),
    // O jogo repete o desgaste no dano do pneu: só o que passa dele é batida ou furo.
    ...RODAS.flatMap(([i, nome]) => [[`Pneu ${nome.toLowerCase()}`, (d.pneus?.[i] ?? 0) - (desgaste?.[i] ?? 0), 10], [`Freio ${nome.toLowerCase()}`, d.freios?.[i] ?? 0, 10], [`Bolhas no pneu ${nome.toLowerCase()}`, d.bolhas?.[i] ?? 0, 10]]),
    // Peças do motor gastam aos poucos em toda corrida: só interessam quando já pesam.
    ...Object.entries(PECAS_MOTOR).map(([k, nome]) => [`${nome}, desgaste`, d.pecas[k], 60]),
  ].filter(([, x, minimo = 1]) => x >= minimo).sort((a, b) => b[1] - a[1]);
  const falhas = [[d.estourado, 'Motor estourado'], [d.travado, 'Motor travado'], [d.falhaDRS, 'DRS com falha'], [d.falhaERS, 'Bateria (ERS) com falha']].filter(([x]) => x);
  const pior = falhas.length ? 'critico' : gravidade(avarias[0]?.[1] ?? 0);
  return `<div class="linha"><span class="rotulo">Estado do carro</span><span class="selo ${pior === 'critico' ? 'alto' : pior ? 'medio' : 'bom'}">${pior === 'critico' ? 'dano grave' : pior ? 'com dano' : 'inteiro'}</span></div>
    <div class="carro">${desenhoCarro((k) => (typeof k === 'number' ? nivel(Math.max(desgaste?.[k] ?? 0, d.pneus?.[k] ?? 0), 45, 70) : gravidade(d[k])), (k) => (typeof k === 'number' ? `Pneu ${RODAS.find(([i]) => i === k)[1].toLowerCase()}: ${Math.round(desgaste?.[k] ?? 0)}% gasto` : `${d[k]}%`))}
    <ul class="avarias">${falhas.map(([, nome]) => `<li class="ruim"><b>${nome}</b></li>`).join('')}${avarias.slice(0, 6).map(([nome, x]) => `<li><span>${nome}</span><b class="${x >= 40 ? 'ruim' : ''}">${Math.round(x)}%</b></li>`).join('')}${falhas.length || avarias.length ? '' : '<li class="nota">Nenhum dano.</li>'}</ul></div>`;
}
function pintarEngenheiro() {
  const el = $('#engenheiro');
  if (!el) return;
  const d = est.debrief, e = est.estrategia;
  const radio = est.radio.filter((m) => quer(m.tema));
  el.innerHTML = `<h2>Engenheiro</h2>${!quer('curvas') ? '<p class="nota">O assunto "Curvas e pilotagem" está desligado.</p>' : d ? `<div class="linha"><span>Volta ${d.volta}${d.valida ? '' : ' <span class="ruim">(anulada)</span>'}</span><span class="de-para">${tempo(d.tempo)} <span class="${classeDif(d.tempo - d.referencia.tempo)}">${dif(d.tempo - d.referencia.tempo)}</span></span></div>
    <ul class="lista" style="margin-top:12px">${d.trechos.map((t) => itemTrecho(t, d.trechos[0].perda)).join('') || '<li>Nada relevante a corrigir nesta volta.</li>'}</ul>` : '<p class="nota">O recado chega ao fim de cada volta completa.</p>'}
    ${radio.length ? `<h2 style="margin-top:24px">Rádio</h2><ul class="lista">${radio.slice(0, 4).map((m) => `<li><span class="nota">Volta ${m.volta}</span><div class="${m.nivel === 'alto' ? 'ruim' : ''}">${esc(m.texto)}</div></li>`).join('')}</ul>` : ''}
    ${quer('estrategia') && e?.aoVivo && e.planos[0] ? `<h2 style="margin-top:24px">Plano de paradas</h2>${barraStints(e.planos[0].stints)}<p style="margin-top:8px">${textoParadas(e.planos[0])}</p>${motivoPlano(e.planos[0])}${e.seParar ? `<p class="nota">Parando agora, você volta em P${e.seParar.posicao}.</p>` : ''}` : ''}`;
  const alertas = $('#alertas');
  if (alertas) alertas.innerHTML = (e?.aoVivo ? e.alertas : []).filter((a) => quer(a.tema)).map(cartaoAlerta).join('');
}
const cartaoAlerta = (a) => `<div class="cartao alerta ${a.nivel}"><b>${a.nivel === 'alto' ? 'Urgente' : 'Atenção'}:</b> ${esc(a.texto)}</div>`;
const itemTrecho = (t, maximo) => `<li><div class="linha"><span><b>${esc(t.nome)}</b>${t.onde ? ` <span class="nota">à ${esc(t.lado)}, ${esc(t.onde)}</span>` : ''}</span><b class="ruim num">${dif(t.perda, 2)} s</b></div>${barraPerda(t.perda, maximo)}
  ${t.causas[0] ? `<div>${esc(t.causas[0].titulo)}</div><div class="nota">${esc(simples && t.causas[0].simples ? t.causas[0].simples.oque : t.causas[0].detalhe)}</div><p class="acao">${esc(simples && t.causas[0].simples ? t.causas[0].simples.faca : t.causas[0].acao)}</p>` : ''}</li>`;

// ---------- Voltas e curvas ----------
async function telaVoltas(vigente) {
  const a = await api(`analise?${new URLSearchParams({ id: est.id, volta: est.volta, ref: est.ref })}`);
  if (!vigente()) return;
  const opVoltas = a.voltas.filter((v) => v.completa).map((v) => `<option value="${v.numero}" ${v.numero === a.volta ? 'selected' : ''}>Volta ${v.numero} · ${tempo(v.tempo)}${v.limpa ? '' : v.box ? ' · box' : v.valida ? '' : ' · anulada'}</option>`).join('');
  const nomesRef = [['auto', 'Automática', true], ['rival', 'Adversário mais rápido', a.referencias?.rival], ['historica', 'Seu recorde na pista', a.referencias?.historica], ['ideal', 'Sua volta ideal', a.referencias?.ideal],
    ...(a.sessao.corrida ? [['frente', 'Carro à sua frente', a.referencias?.frente], ['tras', 'Carro atrás de você', a.referencias?.tras]] : [])];
  const filtros = opVoltas ? `<div class="filtros"><label class="campo">VOLTA ANALISADA<select id="fVolta">${opVoltas}</select></label>
    <label class="campo">COMPARAR COM<select id="fRef">${nomesRef.map(([v, n, ok]) => `<option value="${v}" ${v === est.ref ? 'selected' : ''} ${ok ? '' : 'disabled'}>${n}</option>`).join('')}</select></label></div>` : '';
  const topo = cabeca('Voltas e curvas', subSessao(), filtros);
  if (a.vazio) { conteudo.innerHTML = `${topo}${vazio('Ainda não dá para comparar', a.vazio)}<section class="cartao"><h2>Voltas da sessão</h2>${tabelaVoltas(a)}</section>`; ligarFiltros(); return; }

  const v = a.voltas.find((x) => x.numero === a.volta);
  const delta = v.tempo - a.referencia.tempo;
  const porCurva = Object.fromEntries(a.comparacao.trechos.map((t) => [t.n, t]));
  const prioridades = a.prioridades.filter((p) => p.perda >= 30 && p.causa).slice(0, 3), deslizes = a.prioridades.flatMap((p) => (p.pontuais ?? []).map((x) => ({ ...x, nome: p.nome }))).sort((x, y) => y.perda - x.perda).slice(0, 4);
  const ganho = prioridades.reduce((s, p) => s + p.perda, 0);
  const maxPerda = Math.max(1, ...a.comparacao.trechos.map((t) => Math.abs(t.perda)));
  const diferenteOficial = a.mapa.oficiais && a.mapa.oficiais !== a.mapa.curvas.length;
  conteudo.innerHTML = `${topo}${a.observacao ? `<div class="cartao alerta">${esc(a.observacao)}</div>` : ''}<div class="grade">
    ${indicador(`Volta ${v.numero}`, tempo(v.tempo), `<span class="chips" style="margin:0">${[v.s1, v.s2, v.s3].map((s, i) => `<span class="etiqueta">S${i + 1} ${num(s / 1000, 3)}</span>`).join('')}</span>`)}
    ${indicador('Referência', tempo(a.referencia.tempo), esc(a.referencia.nome))}
    ${indicador('Diferença', `${dif(delta)} s`, delta > 0 ? 'a recuperar' : 'você está na frente', classeDif(delta))}
    ${indicador('Sua volta ideal', tempo(a.ideal), a.ideal ? 'somando o seu melhor em cada trecho' : 'precisa de duas voltas limpas')}
    <section class="cartao c7 estica"><h2>Mapa da volta ${v.numero}</h2>
      <div class="legenda"><span><i style="background:#eb6263"></i>perde tempo</span><span><i style="background:#6e6e6e"></i>igual</span><span><i style="background:var(--voce)"></i>ganha tempo</span><span>Clique em uma curva para ampliar</span></div><div id="mapa"></div></section>
    <section class="cartao c5 estica"><h2>Onde melhorar primeiro</h2>
      ${prioridades.length ? `<p class="nota" style="margin-bottom:12px">Pela mediana das suas voltas limpas, já descontando o pneu gasto. As mais certas vêm primeiro. Corrigindo ${prioridades.length === 1 ? 'esta curva' : `estas ${prioridades.length} curvas`}, dá para ganhar até <b class="bom">${num(ganho / 1000, 2)} s</b> por volta.</p>
      <ol class="lista prioridades">${prioridades.map((p, i) => `<li><div class="linha"><span><span class="ordem">${i + 1}</span><button type="button" class="link" data-curva="${p.n}"><b>${esc(p.nome)}</b></button> <span class="nota">à ${p.lado}</span></span><b class="ruim num">${dif(p.perda, 2)} s</b></div>
        ${barraPerda(p.perda, prioridades[0].perda)}<div>${esc(p.causa.titulo)} ${seloErro(p)} ${seloConfianca(p.confianca)}</div><div class="nota">${esc(p.porque)}</div><p class="acao">${esc(p.causa.acao)}</p></li>`).join('')}</ol>` : '<p>Nenhuma curva com perda relevante contra esta referência.</p>'}
      ${deslizes.length ? `<h3 style="margin-top:16px">Erros de uma volta só</h3><p class="nota">Não são vício: não precisa mudar o jeito de fazer a curva.</p><div class="chips" style="margin-top:8px">${deslizes.map((x) => `<span class="etiqueta">volta ${x.volta}, ${esc(x.nome)}: ${dif(x.perda, 2)} s</span>`).join('')}</div>` : ''}</section>
    <section class="cartao c12"><div class="linha"><h2 id="tituloGraf"></h2><button type="button" id="inteira" hidden>Ver a volta inteira</button></div>
      <div class="legenda"><span><i style="background:var(--voce)"></i>Você (volta ${v.numero})</span><span><i style="background:var(--ref)"></i>${esc(a.graficos.refNome)}</span><span>Passe o mouse ou use as setas para ler os valores</span></div>
      <div class="graficos" id="graf" tabindex="0" aria-label="Gráficos da volta. Use as setas para percorrer."></div><div id="detalhe"></div></section>
    <section class="cartao c12"><h2>Todas as curvas</h2>
      ${diferenteOficial ? `<p class="nota" style="margin-bottom:12px">O app encontrou ${a.mapa.curvas.length} curvas pelo traçado e a pista tem ${a.mapa.oficiais} oficiais: curvas coladas viram uma só. Renomeie se quiser.</p>` : ''}
      <div class="rolagem"><table><thead><tr><th>Curva</th><th class="n">Nesta volta</th><th class="n">Mediana</th><th class="n">Variação</th><th class="n">Mínima (ref.)</th><th>Causa principal</th><th></th></tr></thead><tbody>
      ${[...a.prioridades].sort((x, y) => x.n - y.n).map((p) => { const t = porCurva[p.n]; const c = t.causas[0] ?? p.causa; return `<tr data-curva="${p.n}"><td><button type="button" class="link">${esc(p.nome)}</button> <span class="nota">${p.lado}</span></td>
        <td class="n ${classeDif(t.perda)}">${dif(t.perda)}<span class="mini" aria-hidden="true"><i class="${t.perda < 0 ? 'ganho' : ''}" style="width:${(Math.abs(t.perda) / maxPerda) * 100}%"></i></span></td><td class="n">${dif(p.perda)}</td><td class="n">±${num(p.variacao / 1000, 2)}${p.inconstante ? ' <span class="selo medio">irregular</span>' : ''}</td>
        <td class="n">${t.voce.vMin} (${t.referencia.vMin})</td><td class="livre">${c ? esc(c.titulo) : '–'}</td><td><button type="button" class="link" data-renomear="${p.n}">renomear</button></td></tr>`; }).join('')}
      </tbody></table></div><p style="margin-top:12px"><button type="button" id="recalcular">Detectar as curvas de novo</button></p></section>
    <section class="cartao c12"><h2>Voltas da sessão</h2>${tabelaVoltas(a)}</section></div>`;
  ligarFiltros();
  const pintar = () => { pintarMapa(a, porCurva); pintarGraficos(a, porCurva); };
  pintar();
  est.repintar = pintar;
  const escolher = (n) => { est.curva = est.curva === n ? null : n; pintar(); $('#graf').scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  $('#mapa').addEventListener('click', (e) => { const c = e.target.closest('[data-curva]'); if (c) escolher(Number(c.dataset.curva)); });
  $('#inteira').onclick = () => { est.curva = null; pintar(); };
  $('#recalcular').onclick = async () => { await api('recalcular-curvas', { pista: a.sessao.pistaId }); est.curva = null; desenhar(); };
  for (const el of conteudo.querySelectorAll('tr[data-curva], .prioridades [data-curva]')) el.addEventListener('click', async (e) => {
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
  $('#fRef')?.addEventListener('change', (e) => { est.ref = e.target.value; desenhar(); });
  for (const tr of conteudo.querySelectorAll('tr[data-volta]')) tr.addEventListener('click', () => { est.volta = tr.dataset.volta; desenhar(); scrollTo(0, 0); });
}
function tabelaVoltas(a) {
  const validas = a.voltas.filter((v) => v.completa && v.valida);
  const menor = (campo, lista) => lista.reduce((m, v) => (v[campo] > 0 && v[campo] < m ? v[campo] : m), Infinity);
  const melhor = { tempo: menor('tempo', a.voltas.filter((v) => v.limpa)), s1: menor('s1', validas), s2: menor('s2', validas), s3: menor('s3', validas) };
  const celula = (v, campo, texto) => `<td class="n ${v.valida && v[campo] === melhor[campo] ? 'melhor' : ''}">${texto}</td>`;
  return `<p class="nota" style="margin-bottom:12px">Em verde, o seu melhor tempo e os seus melhores setores da sessão. Clique em uma volta para analisar.</p>
  <div class="rolagem"><table><thead><tr><th>Volta</th><th class="n">Tempo</th><th class="n">S1</th><th class="n">S2</th><th class="n">S3</th><th>Pneu</th><th class="n">Desgaste</th><th class="n">Máxima</th><th>Situação</th></tr></thead><tbody>${a.voltas.map((v) => `
  <tr ${v.completa ? `data-volta="${v.numero}"` : ''} class="${v.numero === a.volta ? 'atual' : ''}"><td>${v.completa ? `<button type="button" class="link">${v.numero}</button>` : v.numero}</td>${celula(v, 'tempo', tempo(v.tempo))}${['s1', 's2', 's3'].map((s) => celula(v, s, v[s] ? num(v[s] / 1000, 3) : '–')).join('')}
  <td>${pneu(v.composto, v.nomeComposto)} <span class="nota">${v.idadePneu ?? 0} v</span></td><td class="n">${v.desgasteFim ? `${Math.round(Math.max(...v.desgasteFim))}%` : '–'}</td><td class="n">${v.velMax} km/h</td>
  <td>${[!v.completa && 'incompleta', v.box && 'box', v.largada && 'largada', v.sc && 'safety car', !v.valida && 'anulada', v.flashback && 'flashback'].filter(Boolean).map((x) => `<span class="etiqueta">${x}</span>`).join(' ') || '<span class="selo bom">limpa</span>'}</td></tr>`).join('')}</tbody></table></div>`;
}

function pintarMapa(a, porCurva) {
  const el = $('#mapa');
  if (!el) return;
  el.innerHTML = mapaPista({ largura: larguraDe(el), altura: 400, mapa: a.mapa, perdas: Object.fromEntries(Object.values(porCurva).map((t) => [t.n, t.perda])), selecionada: est.curva });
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
  $('#tituloGraf').textContent = curva ? `${curva.nome}: ampliada` : 'Telemetria da volta inteira';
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
  const m = (x) => (x === null ? 'não freia' : `${x} m`), oculto = t.referencia.semPedais;
  const linhasTab = [['Ponto de freada', m(t.voce.freada), oculto ? '–' : m(t.referencia.freada)], ['Pico no freio', `${t.voce.pressao}%`, oculto ? '–' : `${t.referencia.pressao}%`], ['Velocidade mínima', `${t.voce.vMin} km/h`, `${t.referencia.vMin} km/h`],
    ['Marcha', `${t.voce.marcha}ª`, `${t.referencia.marcha}ª`], ['Acelerador cheio em', t.voce.pleno === null ? 'não chega' : `${t.voce.pleno} m`, oculto ? '–' : t.referencia.pleno === null ? 'não chega' : `${t.referencia.pleno} m`], ['Velocidade na saída', `${t.voce.vSaida} km/h`, `${t.referencia.vSaida} km/h`]];
  return `<div class="grade" style="margin-top:16px"><div class="c6"><div class="linha"><h3>O que aconteceu</h3><b class="num ${classeDif(t.perda)}">${dif(t.perda)} s</b></div>
    <div class="chips" style="margin-bottom:12px">${[['Entrada', t.fases.entrada], ['Meio', t.fases.meio], ['Saída', t.fases.saida]].map(([r, ms]) => `<span class="etiqueta">${r} ${dif(ms)}</span>`).join('')}</div>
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
const seloErro = (p) => (p.voltas < 3 ? '' : p.constante ? `<span class="selo alto">repete: ${p.repetiu} de ${p.voltas} voltas</span>` : `<span class="selo medio">às vezes: ${p.repetiu} de ${p.voltas} voltas</span>`);
const NIVEL_CONFIANCA = { alta: ['bom', 'confiança alta'], media: ['medio', 'confiança média'], baixa: ['', 'confiança baixa'] };
const seloConfianca = (n, porque) => (NIVEL_CONFIANCA[n] ? `<span class="selo ${NIVEL_CONFIANCA[n][0]}"${porque ? ` title="${esc(porque)}"` : ''}>${NIVEL_CONFIANCA[n][1]}</span>` : '');
const recolhido = (titulo, dica, corpo) => `<details class="cartao c12"><summary><h2>${titulo}</h2><span class="nota">${dica}</span></summary>${corpo}</details>`;
async function telaAprender(vigente) {
  const id = est.id;
  const [a, m] = id ? await Promise.all([api(`analise?${new URLSearchParams({ id })}`), api(`mapa?id=${encodeURIComponent(id)}`)]) : [null, null];
  if (!vigente()) return;
  const treinar = (a?.prioridades ?? []).filter((p) => p.perda >= 30 && p.causa?.simples).slice(0, 3);
  const sobre = Object.fromEntries((m?.mapa?.curvas ?? []).map((c) => [c.n, c]));
  const licao = (p, i) => { const s = p.causa.simples; return `<li class="licao"><div class="com-mapa"><div><div class="linha"><span><span class="ordem">${i + 1}</span><b>${esc(p.nome)}</b> <span class="nota">à ${esc(p.lado)}, ${esc(sobre[p.n]?.onde ?? '')}</span> ${seloErro(p)} ${seloConfianca(p.confianca, p.porque)}</span><b class="ruim num">${dif(p.perda, 2)} s</b></div>
    <dl class="passos"><dt>O que aconteceu</dt><dd>${esc(s.oque)}</dd><dt>Faça assim</dt><dd><b>${esc(s.faca)}</b></dd><dt>Deu certo se</dt><dd>${esc(s.sinal)}</dd></dl></div>${m?.mapa ? miniMapa({ ...m, curva: p.n }) : ''}</div></li>`; };
  conteudo.innerHTML = `${cabeca('Como melhorar', id ? subSessao() : 'O básico de uma volta rápida, sem termos complicados.')}<div class="grade">
    <section class="cartao c12"><h2>As suas curvas para treinar</h2>${treinar.length ? `<p class="nota" style="margin-bottom:12px">Treine uma por vez, começando pela primeira. O tempo ao lado é quanto você perde nela por volta.</p><ol class="lista">${treinar.map(licao).join('')}</ol>`
      : `<p class="nota">${esc(!id ? 'Complete duas voltas na pista e as suas curvas aparecem aqui, explicadas passo a passo.' : a.vazio ?? 'Nenhuma curva com perda relevante. Você está perto da sua melhor volta em todas elas.')}</p>`}</section>
    ${recolhido('Toda curva tem quatro passos', 'o básico: frear, virar, tocar por dentro e acelerar', `<div class="licao-curva">${desenhoCurva()}<ol class="lista">${PASSOS_CURVA.map(([cor, nome, texto], i) => `<li><span class="ordem passo-${cor}">${i + 1}</span><b>${nome}</b><div>${texto}</div></li>`).join('')}</ol></div>
      <p class="acao">A regra mais importante: é melhor entrar devagar e sair rápido do que entrar rápido e sair devagar. A velocidade da saída acompanha você na reta inteira.</p>`)}
    ${m?.mapa ? recolhido('Qual curva é qual', 'o mapa numerado da pista', `<div class="grade"><div class="c7"><p class="nota">A bolinha branca é a linha de chegada. Clique em um número para ver como reconhecer a curva.</p><div id="mapa"></div><div id="qualCurva" role="status"></div></div>
    <div class="c5"><h3>Na ordem da volta</h3><ol class="lista curvas-ordem">${m.mapa.curvas.map((c) => `<li><button type="button" class="link" data-ver-curva="${c.n}"><b>${esc(c.nome)}</b></button> <span class="nota">à ${esc(c.lado)}, ${esc(c.onde)}</span></li>`).join('')}</ol></div></div>`) : ''}
    ${recolhido('Palavras que o engenheiro usa', 'o que quer dizer cada termo', `<dl class="palavras">${PALAVRAS.map(([p, t]) => `<div><dt>${p}</dt><dd>${t}</dd></div>`).join('')}</dl>`)}</div>`;
  if (!m?.mapa) return;
  let escolhida = treinar[0]?.n ?? 1;
  const perdas = Object.fromEntries((a?.prioridades ?? []).map((p) => [p.n, p.perda]));
  const pintar = () => {
    const c = sobre[escolhida];
    $('#mapa').innerHTML = mapaPista({ largura: larguraDe($('#mapa')), altura: 380, mapa: m.mapa, perdas, selecionada: escolhida });
    $('#qualCurva').innerHTML = `<p><b>${esc(c.nome)}</b>: ${c.tipo === 'retorno fechado' ? 'um retorno fechado' : `curva ${esc(c.tipo)}`} à ${esc(c.lado)}, ${esc(c.onde)}.${c.reta >= 300 ? ` A reta antes dela tem ${Math.round(c.reta / 10) * 10} m.` : ''} Você passa por ela a uns ${c.velApice} km/h.</p>`;
  };
  const ver = (e) => { const el = e.target.closest('[data-curva], [data-ver-curva]'); if (el) { escolhida = Number(el.dataset.curva ?? el.dataset.verCurva); pintar(); } };
  $('#mapa').addEventListener('click', ver);
  $('#mapa').closest('details').addEventListener('toggle', pintar); // fechado, o mapa não tem largura para medir
  $('.curvas-ordem').addEventListener('click', ver);
  pintar();
  est.repintar = pintar;
}

// ---------- Acerto ----------
const GRUPOS_ACERTO = [
  ['Aerodinâmica', ['asaDianteira', 'asaTraseira']], ['Transmissão', ['difAcelerando', 'difSoltando']],
  ['Geometria', ['cambagemDianteira', 'cambagemTraseira', 'convergenciaDianteira', 'convergenciaTraseira']],
  ['Suspensão', ['suspensaoDianteira', 'suspensaoTraseira', 'barraDianteira', 'barraTraseira', 'alturaDianteira', 'alturaTraseira']],
  ['Freios', ['pressaoFreio', 'balancoFreio', 'freioMotor']], ['Pneus', ['pressaoDE', 'pressaoDD', 'pressaoTE', 'pressaoTD']],
];
async function telaAcerto(vigente) {
  const a = await api(`acerto?id=${encodeURIComponent(est.id)}`);
  if (!vigente()) return;
  const fmt = (campo, x) => { const [, , , casas, un] = a.campos[campo]; return x == null ? '–' : `${num(x, casas)}${un}`; };
  const pos = (campo, x) => { const [, min, max] = a.campos[campo]; return Math.max(0, Math.min(100, ((x - min) / (max - min)) * 100)); };
  conteudo.innerHTML = `${cabeca('Acerto', subSessao())}
    ${a.parcFerme ? '<div class="cartao alerta"><b>Parque fechado:</b> na corrida só dá para mexer na asa dianteira, durante a parada. Use as sugestões no próximo treino.</div>' : ''}
    <div class="grade"><section class="cartao c5 estica"><h2>O que o carro está fazendo</h2><p class="nota" style="margin-bottom:12px">Medido em ${a.voltasAvaliadas} ${a.voltasAvaliadas === 1 ? 'volta' : 'voltas'} com o acerto atual. ${a.voltasAvaliadas ? seloConfianca(a.confianca) : ''}</p>
      <ul class="lista">${a.sintomas.map((s) => `<li><div class="linha"><b>${esc(s.texto)}</b><span class="selo ${s.nivel}">${s.nivel === 'alto' ? 'forte' : 'moderado'}</span></div><div class="nota">${esc(s.valor)}</div></li>`).join('') || `<li>${a.voltasAvaliadas ? 'Nenhum desequilíbrio claro: o carro está neutro.' : 'Complete algumas voltas fora do box para o app medir.'}</li>`}</ul></section>
    <section class="cartao c7 estica"><h2>O que mudar</h2>
      ${a.sugestoes.length ? `<p class="nota" style="margin-bottom:12px">Mude um item por vez, dê três voltas e compare na tabela de acertos abaixo. Círculo vazado: hoje. Círculo azul: valor a testar.</p>
      <ol class="lista">${a.sugestoes.map((s, i) => { const [, min, max] = a.campos[s.campo]; return `<li><div class="linha"><span><span class="ordem">${i + 1}</span><b>${esc(s.rotulo)}</b></span><span class="de-para">${fmt(s.campo, s.de)} → <b>${fmt(s.campo, s.para)}</b></span></div>
        <div class="faixa-linha"><span class="nota">${fmt(s.campo, min)}</span><div class="faixa" role="img" aria-label="De ${fmt(s.campo, s.de)} para ${fmt(s.campo, s.para)}, numa faixa de ${fmt(s.campo, min)} a ${fmt(s.campo, max)}"><i class="hoje" style="left:${pos(s.campo, s.de)}%"></i><i class="teste" style="left:${pos(s.campo, s.para)}%"></i></div><span class="nota">${fmt(s.campo, max)}</span></div>
        <div class="nota">${esc(s.motivo)}</div></li>`; }).join('')}</ol>` : `<p>${a.atual ? 'Sem mudanças recomendadas com os dados atuais.' : 'O jogo ainda não enviou o acerto do seu carro.'}</p>`}</section>
    ${a.auxilios?.length ? `<section class="cartao c12"><h2>Seus auxílios e o acerto</h2><p class="nota" style="margin-bottom:12px">Lidos do jogo. O ponto de partida e as sugestões desta tela já levam isto em conta.</p><ul class="lista">${a.auxilios.map((x) => `<li><b>${esc(x.nome)}</b><div class="nota">${esc(x.texto)}</div></li>`).join('')}</ul></section>` : ''}
    <section class="cartao c12"><h2>Teste A/B da última mudança</h2>${cartaoAB(a.testeAB, fmt)}</section>
    <section class="cartao c12"><h2>Acertos que você já usou nesta pista</h2>${a.comparacao.length ? `<div class="rolagem"><table><thead><tr><th>Origem</th><th>Pneu</th><th class="n">Asas</th><th class="n">Diferencial</th><th class="n">Barras</th><th class="n">Balanço</th><th class="n">Voltas</th><th class="n">Melhor</th><th class="n">Mediana</th></tr></thead><tbody>${a.comparacao.slice(0, 12).map((c, i) => `<tr class="${i ? '' : 'atual'}"><td>${esc(c.origem)}</td><td>${esc(c.composto)}</td><td class="n">${c.acerto.asaDianteira} / ${c.acerto.asaTraseira}</td><td class="n">${c.acerto.difAcelerando} / ${c.acerto.difSoltando}</td><td class="n">${c.acerto.barraDianteira} / ${c.acerto.barraTraseira}</td><td class="n">${c.acerto.balancoFreio}%</td><td class="n">${c.voltas}</td><td class="n ${i ? '' : 'melhor'}">${tempo(c.melhor)}</td><td class="n">${tempo(c.mediana)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="nota">Aparece depois da primeira volta limpa.</p>'}</section>
    <section class="cartao c12"><h2>Seu acerto e o ponto de partida para ${esc(a.sessao.pista)}${a.molhado ? ' (chuva)' : ''}</h2>
      <p class="nota" style="margin-bottom:16px">${a.base ? `Ponto de partida: acerto publicado pela GIGA para o F1 25 (out/2025).${a.carro2026 ? ' Foi feito para os carros de 2025; com o carro de 2026, use só como direção.' : ''}` : 'Não há acerto publicado para esta pista na base do app.'}</p>
      <div class="grupos">${GRUPOS_ACERTO.map(([nome, campos]) => `<div><h3>${nome}</h3><table><thead><tr><th>Item</th><th class="n">Seu</th><th class="n">Partida</th></tr></thead><tbody>${campos.map((c) => `<tr title="Faixa no jogo: ${fmt(c, a.campos[c][1])} a ${fmt(c, a.campos[c][2])}"><td>${esc(a.campos[c][0])}</td><td class="n"><b>${fmt(c, a.atual?.[c])}</b></td><td class="n">${fmt(c, a.base?.[c])}</td></tr>`).join('')}</tbody></table></div>`).join('')}</div></section></div>`;
}

function cartaoAB(ab, fmt) {
  if (!ab) return '<p class="nota">Aparece depois da primeira volta limpa com o acerto gravado.</p>';
  if (ab.faltaMudar) return `<p class="nota">Até agora você usou um acerto só nesta pista com este pneu (${ab.voltas} ${ab.voltas === 1 ? 'volta limpa' : 'voltas limpas'}). Mude um item, dê três voltas limpas e o app diz aqui se melhorou de verdade.</p>`;
  const selo = { melhorou: ['bom', 'melhorou'], piorou: ['alto', 'piorou'], inconclusivo: ['medio', 'sem diferença clara'], faltam: ['medio', 'faltam voltas'] }[ab.veredito];
  const linha = (nome, r) => `<tr><td>${nome}</td><td class="n">${r.voltas}</td><td class="n"><b>${tempo(r.mediana)}</b></td><td class="n">${tempo(r.melhor)}</td></tr>`;
  return `<div class="linha"><span class="chips" style="margin:0">${ab.mudancas.map((m) => `<span class="etiqueta">${esc(m.rotulo)}: ${fmt(m.campo, m.de)} → ${fmt(m.campo, m.para)}</span>`).join('')}</span><span class="selo ${selo[0]}">${selo[1]}</span></div>
    <p class="acao">${esc(ab.texto)}</p>${ab.mudancas.length > 1 ? `<p class="nota">Você mudou ${ab.mudancas.length} itens de uma vez: não dá para saber qual deles fez a diferença.</p>` : ''}
    <div class="rolagem"><table><thead><tr><th>Acerto (pneu ${esc(ab.composto.toLowerCase())})</th><th class="n">Voltas limpas</th><th class="n">Mediana</th><th class="n">Melhor</th></tr></thead><tbody>${linha('Anterior', ab.antes)}${linha('Atual', ab.depois)}</tbody></table></div>`;
}

// ---------- Pilotagem ----------
const itensAvaliados = (itens) => itens.map((i) => `<li><div class="linha"><b>${esc(i.titulo)}</b><span class="selo ${i.nivel === 'bom' ? 'bom' : 'medio'}">${i.nivel === 'bom' ? 'bom' : 'a melhorar'}</span></div><div class="nota">${esc(i.texto)}</div></li>`).join('');
async function telaPilotagem(vigente) {
  const p = await api(`pilotagem?${new URLSearchParams({ id: est.id, volta: est.volta })}`);
  if (!vigente()) return;
  const t = p.tecnica, ia = p.ia, a = p.assistencias;
  const filtro = p.voltas.length ? `<div class="filtros"><label class="campo">VOLTA ANALISADA<select id="fVolta">${p.voltas.map((v) => `<option value="${v.numero}" ${v.numero === p.volta ? 'selected' : ''}>Volta ${v.numero} · ${tempo(v.tempo)}</option>`).join('')}</select></label></div>` : '';
  const s1 = (ms) => num(ms / 1000, 1);
  const mudar = ia && (ia.sugerido === null ? ia.passo : ia.sugerido - ia.atual);
  const textoIA = !ia ? '' : Math.abs(mudar) < 2 ? 'A dificuldade está no ponto: você anda no ritmo do meio do pelotão.'
    : `Você é ${num(Math.abs(ia.diferenca) / 1000, 2)} s por volta mais ${ia.diferenca > 0 ? 'rápido' : 'lento'} que o meio do pelotão. ${ia.diferenca > 0 ? 'Suba' : 'Baixe'} ${ia.sugerido === null ? `cerca de ${Math.abs(ia.passo)} pontos` : `para cerca de ${ia.sugerido}`}.${Math.abs(ia.pontos) > 15 ? ' A diferença pede mais que isso, mas mude no máximo 15 pontos por vez e meça de novo.' : ''}`;
  conteudo.innerHTML = `${cabeca('Pilotagem', subSessao(), filtro)}<div class="grade">
    ${t ? `${indicador('Rolando sem pedal', `${s1(t.inercia.ms)} s`, `${num(t.inercia.pct, 1)}% da volta${t.inercia.refMs == null ? '' : ` · referência: ${s1(t.inercia.refMs)} s`}`, t.inercia.refMs != null && t.inercia.ms - t.inercia.refMs >= 300 ? 'ruim' : '')}
    ${indicador('Freadas fortes', t.freio.zonas, `pico médio de ${t.freio.pico ?? 0}% · pedal solto de uma vez: ${t.freio.bruscas} · pisada lenta: ${t.freio.lentas}`, t.freio.bruscas + t.freio.lentas >= 2 ? 'ruim' : '')}
    ${indicador('Correções no acelerador', t.acelerador.correcoes, 'curvas em que tirou o pé depois de acelerar', t.acelerador.correcoes >= 2 ? 'ruim' : '')}
    ${indicador('Troca de marcha', t.cambio ? `${t.cambio.giro}%` : '–', t.cambio ? `do giro máximo, em ${t.cambio.trocas} subidas · ${t.cambio.cedo} cedo · ${t.cambio.tarde} no corte` : 'câmbio automático ou sem dados de giro', t.cambio && t.cambio.cedo + t.cambio.tarde >= 3 ? 'ruim' : '')}
    <section class="cartao c7 estica"><h2>O que treinar na técnica</h2><p class="nota" style="margin-bottom:12px">Volta ${p.volta}${p.referencia ? `, comparada com ${esc(p.referencia)}` : ''}. Os limites são estimativas e melhoram com as suas voltas reais.</p>
      <ul class="lista">${t.dicas.map((d) => `<li><b>${esc(d.titulo)}</b><div class="nota">${esc(d.detalhe)}</div><p class="acao">${esc(d.acao)}</p></li>`).join('') || '<li>Nenhum vício claro de pedal ou câmbio nesta volta. O tempo a ganhar está nas curvas: veja Voltas e curvas.</li>'}</ul></section>`
    : `<div class="c12">${vazio('Ainda não dá para avaliar a técnica', 'Complete uma volta inteira sem passar pelo box.')}</div><div class="c7"></div>`}
    <section class="cartao c5 estica"><h2>Preparo da volta rápida</h2>${p.preparo ? `<p class="nota" style="margin-bottom:12px">Como a volta ${p.volta} começou e terminou.</p><ul class="lista">${itensAvaliados(p.preparo)}</ul>` : `<p class="nota">${p.sessao.corrida ? 'Vale para treino, classificação e contrarrelógio. Escolha uma dessas sessões no topo.' : 'Aparece depois de uma volta rápida completa.'}</p>`}</section>
    <section class="cartao c5 estica"><h2>Dificuldade da IA</h2>${p.dificuldade.vale && !p.dificuldade.doJogo ? formDificuldade(p.dificuldade) : ''}${ia ? `${ia.sugerido === null ? '' : `<div class="linha"><span class="valor">${ia.atual} → <span class="${ia.sugerido === ia.atual ? '' : 'voce'}">${ia.sugerido}</span></span></div>`}<p style="margin-top:8px">${textoIA} ${seloConfianca(ia.confianca)}</p>
      ${ia.previsao.length ? `<div class="rolagem"><table><thead><tr><th>Dificuldade</th><th class="n">Meio do pelotão</th><th class="n">Você (${tempo(ia.meu)})</th></tr></thead><tbody>${ia.previsao.map((x) => `<tr class="${x.nivel === ia.sugerido ? 'atual' : ''}"><td>${x.nivel}${x.nivel === ia.atual ? ' <span class="nota">hoje</span>' : x.nivel === ia.sugerido ? ' <span class="nota">sugerida</span>' : ''}</td><td class="n">${tempo(x.tempo)}</td><td class="n">${dif(ia.meu - x.tempo, 1)} s</td></tr>`).join('')}</tbody></table></div>` : ''}
      <p class="nota" style="margin-top:8px">Comparação pelo ${esc(ia.medida)}, contra ${ia.carros} carros da IA. Estimativa: cada ponto vale cerca de 0,1% do tempo de volta.</p>` : '<p class="nota">Aparece em sessões contra a IA, depois de algumas voltas limpas suas e dela.</p>'}</section>
    <section class="cartao c7 estica"><h2>Assistências</h2>${a ? `${a.proximo ? `<div class="linha"><span><span class="rotulo">Próximo passo</span><br><b>${esc(a.proximo.nome)}</b></span><span class="de-para">${esc(a.proximo.de)} → <b>${esc(a.proximo.para)}</b></span></div><div class="nota" style="margin-top:8px">${esc(a.proximo.motivo)}</div>
      <p class="acao">${a.pronto ? `Seu ritmo já é regular (±${num(a.constancia / 1000, 2)} s entre voltas): pode dar este passo.` : esc(a.motivoEspera)}</p>` : '<p>Você já corre sem nenhuma ajuda.</p>'}
      <div class="chips" style="margin-top:12px">${a.itens.map((i) => `<span class="etiqueta">${esc(i.nome)}: ${esc(i.atual)}</span>`).join('')}</div>` : '<p class="nota">O jogo ainda não informou as assistências desta sessão.</p>'}</section>${cartaoGasto(p.pneus)}</div>`;
  ligarFiltros();
}

// ---------- Corrida ----------
async function telaCorrida(vigente) {
  const c = await api(`corrida?id=${encodeURIComponent(est.id)}`);
  if (!vigente()) return;
  if (!c.sessao.corrida) { conteudo.innerHTML = cabeca('Corrida', subSessao()) + vazio('Esta sessão não é uma corrida', 'O balanço da corrida aparece quando você escolhe uma corrida na lista de sessões, no topo.'); return; }
  const r = c.resultado;
  const uteis = c.voltas.filter((v) => !v.box && !v.sc && !v.largada);
  const ganhou = r ? r.grid - r.posicao : 0, rel = c.relatorio;
  conteudo.innerHTML = `${cabeca('Corrida', subSessao())}<div class="grade">
    ${indicador('Resultado', r ? `P${r.posicao}` : 'Em andamento', r ? `Largou em P${r.grid}${ganhou ? ` · <span class="${ganhou > 0 ? 'bom' : 'ruim'}">${ganhou > 0 ? 'ganhou' : 'perdeu'} ${Math.abs(ganhou)}</span>` : ''} · ${r.pontos} pontos` : '')}
    ${indicador('Tempo perdido em erros', `${num(c.perdaTotal / 1000, 1)} s`, `${c.erros.length} ${c.erros.length === 1 ? 'ocorrência' : 'ocorrências'}`, c.perdaTotal ? 'ruim' : '')}
    ${indicador('Ritmo mediano', tempo(c.ritmo), 'voltas limpas')}
    ${indicador('Paradas', c.paradas.length, c.paradas.map((p) => `volta ${p.volta}: ${esc(p.de)} → ${esc(p.para ?? '–')}${p.custo ? ` (${num(p.custo / 1000, 1)} s)` : ''}`).join('<br>'))}
    ${rel ? cartoesRelatorio(rel) : ''}
    ${cartaoGasto(c.pneus)}
    <section class="cartao c7 estica"><h2>O que custou tempo</h2><ul class="lista">${c.erros.map((e) => `<li><div class="linha"><b>Volta ${e.volta}</b><b class="ruim num">${e.perda ? `${dif(e.perda, 1)} s` : ''}</b></div>${barraPerda(e.perda, c.erros[0].perda)}<div>${esc(e.texto)}</div></li>`).join('') || '<li>Nenhuma perda anormal. Corrida limpa.</li>'}</ul></section>
    <section class="cartao c5 estica"><h2>Balanço</h2><ul class="lista">${c.observacoes.map((o) => `<li><div class="linha"><b>${esc(o.titulo)}</b><span class="selo ${o.nivel === 'bom' ? 'bom' : 'medio'}">${o.nivel === 'bom' ? 'bom' : 'a melhorar'}</span></div><div>${esc(o.texto)}</div></li>`).join('') || '<li>Sem observações para esta corrida.</li>'}</ul></section>
    <section class="cartao c6 estica"><h2>Largada</h2>${cartaoLargada(c.largada)}</section>
    <section class="cartao c6 estica"><h2>Duelos</h2>${cartaoDuelos(c.duelos)}</section>
    <section class="cartao c12"><h2>Tempo por volta</h2><p class="nota" style="margin-bottom:8px">Sem a largada, o box e o safety car. A cor do ponto é o pneu.</p><div class="graficos" id="gTempos" tabindex="0" aria-label="Tempo por volta. Use as setas."></div></section>
    <section class="cartao c12"><h2>Posição por volta</h2><div class="graficos" id="gPos" tabindex="0" aria-label="Posição por volta. Use as setas."></div></section>
    <section class="cartao c12"><h2>Acontecimentos</h2><div class="rolagem"><table><thead><tr><th>Volta</th><th>O que houve</th></tr></thead><tbody>${c.eventos.map((e) => `<tr><td class="n" style="text-align:left">${e.volta}</td><td class="livre">${esc(e.texto)}</td></tr>`).join('') || '<tr><td colspan="2">Nada registrado.</td></tr>'}</tbody></table></div></section></div>`;
  for (const b of conteudo.querySelectorAll('.relatorio-volta')) b.onclick = () => { est.volta = b.dataset.volta; est.curva = null; abrirAba('voltas'); };
  for (const b of conteudo.querySelectorAll('[data-duelo]')) b.onclick = () => { est.ref = b.dataset.duelo; est.volta = b.dataset.volta; est.curva = null; abrirAba('voltas'); };
  const pintar = () => {
    const x = c.voltas.map((v) => v.numero);
    if (x.length < 2) return;
    const inteiros = (l) => { const passo = Math.ceil(x.length / Math.max(2, Math.floor(l / 60))); return x.filter((_, i) => i % passo === 0); };
    const dicaVolta = (i) => { const v = c.voltas[i]; return `<b>Volta ${v.numero}</b><br><b>${tempo(v.tempo)}</b> · P${v.posicao}<br>${esc(v.nomeComposto)}${v.desgaste != null ? `, ${Math.round(v.desgaste)}% gasto` : ''}${v.box ? '<br>Parou no box' : ''}`; };
    const gt = $('#gTempos'), gp = $('#gPos');
    const pontos = uteis.map((v) => ({ x: v.numero, y: v.tempo / 1000, cor: CORES_PNEU[v.composto] ?? '#999' }));
    gt.innerHTML = linhas({ largura: larguraDe(gt), altura: 240, titulo: 'Tempo de volta', x, series: [{ cor: 'var(--voce)', y: c.voltas.map((v) => (uteis.includes(v) ? v.tempo / 1000 : null)) }], pontos, marcasX: inteiros(larguraDe(gt)), formatoY: (s) => tempo(s * 1000).slice(0, -2) })
      + `<div class="legenda" style="margin-top:8px">${[...new Map(uteis.map((v) => [v.composto, v.nomeComposto]))].map(([k, n]) => `<span>${pneu(k, n)}</span>`).join('')}</div>`;
    const posicoes = c.voltas.map((v) => v.posicao);
    const maxPos = Math.max(...posicoes, 5);
    gp.innerHTML = linhas({ largura: larguraDe(gp), altura: 200, titulo: 'Posição ao fim da volta', x, series: [{ cor: 'var(--voce)', y: posicoes }], yMin: 1, yMax: maxPos, inverter: true, marcasX: inteiros(larguraDe(gp)), marcasY: [1, Math.round((1 + maxPos) / 2), maxPos], formatoY: (v) => `P${v}` });
    mira(gt, x, dicaVolta); mira(gp, x, dicaVolta);
  };
  pintar();
  est.repintar = pintar;
}

const TIPO_VOLTA = { box: 'box', sc: 'safety car', largada: 'largada', boa: 'rápida', erro: 'erro', transito: 'trânsito', ritmo: 'lenta' };
function cartoesRelatorio(r) {
  const s1 = (ms) => num(ms / 1000, 1), e = r.estrategia, maior = Math.max(1, ...r.tempo.map((t) => t.ms));
  const curva = (c, extra) => `<li><div class="linha"><span><b>${esc(c.nome)}</b> <span class="nota">à ${esc(c.lado)}</span></span><b class="ruim num">${extra}</b></div><div>${c.causa ? esc(c.causa.simples?.oque ?? c.causa.titulo) : ''} <span class="nota">Em ${c.vezes} de ${c.voltas} voltas.</span> ${seloConfianca(c.confianca)}</div><div class="nota">${esc(c.porque ?? '')}</div>${c.causa ? `<p class="acao">${esc(c.causa.simples?.faca ?? c.causa.acao)}</p>` : ''}</li>`;
  return `<section class="cartao c12"><h2>Para a próxima corrida</h2>${r.proximos.length ? `<ol class="lista">${r.proximos.map((p, i) => `<li><div class="linha"><span><span class="ordem">${i + 1}</span><b>${esc(p.titulo)}</b></span>${p.ganho >= 100 ? `<span class="de-para bom">cerca de ${s1(p.ganho)} s</span>` : ''}</div><div>${esc(p.texto)}${p.aba === 'aprender' ? ' <button type="button" class="link" data-aba="aprender">Ver passo a passo</button>' : ''}</div></li>`).join('')}</ol>` : '<p>Nada grave a corrigir: corrida bem feita.</p>'}
      ${r.ia ? `<p class="acao">Dificuldade da IA: você foi ${num(Math.abs(r.ia.diferenca) / 1000, 2)} s por volta mais ${r.ia.diferenca > 0 ? 'rápido' : 'lento'} que o meio do pelotão. Tente ${r.ia.sugerido} (hoje: ${r.ia.atual}). ${seloConfianca(r.ia.confianca)}</p>` : ''}</section>
    <section class="cartao c5 estica"><h2>Para onde foi o seu tempo</h2><ul class="lista">${r.tempo.map((t) => `<li><div class="linha"><b>${esc(t.nome)}</b><b class="num ${t.ms ? 'ruim' : ''}">${t.ms ? `${s1(t.ms)} s` : '–'}</b></div>${t.ms ? barraPerda(t.ms, maior) : ''}<div class="nota">${esc(t.texto)}</div></li>`).join('')}</ul></section>
    <section class="cartao c7 estica"><h2>Sua estratégia</h2>${e ? `<span class="rotulo">O que você fez</span>${barraStints(r.stints)}<p class="nota">Desgaste ao sair de cada pneu: ${r.stints.map((x) => `${esc(x.nome.toLowerCase())} ${x.desgaste ?? '–'}%`).join(', ')}</p>
      <span class="rotulo">O melhor plano com o seu desgaste</span>${barraStints(e.melhor.stints)}<p class="nota">Desgaste no fim: ${e.melhor.stints.map((x) => `${esc(x.nome.toLowerCase())} ${Math.round(x.desgaste)}%`).join(', ')}</p>
      <ul class="lista" style="margin-top:12px">${e.notas.map((n) => `<li><div class="linha"><b>${esc(n.titulo)}</b>${n.nivel === 'info' ? '' : `<span class="selo ${n.nivel === 'bom' ? 'bom' : 'medio'}">${n.nivel === 'bom' ? 'bom' : 'a melhorar'}</span>`}</div><div>${esc(n.texto)}</div></li>`).join('')}${e.outraLargada ? `<li><b>Largar de ${esc(e.outraLargada.nomeLargada.toLowerCase())}</b><div>Pela conta, renderia mais ${s1(e.outraLargada.ganho)} s.</div></li>` : ''}</ul>` : '<p class="nota">A comparação com o plano ideal vale para corridas terminadas, em pista seca, sem safety car e gravadas desde a largada.</p>'}</section>
    <section class="cartao c6 estica"><h2>Erros que se repetem</h2><p class="nota" style="margin-bottom:12px">Curvas em que você perde tempo na maioria das voltas, já sem contar pneu gasto. É aqui que treinar rende. O tempo é a soma da corrida.</p><ul class="lista">${r.constantes.slice(0, 4).map((x) => curva(x, `${dif(x.total, 1)} s`)).join('') || '<li>Nenhuma curva com perda constante.</li>'}</ul>
      ${r.irregulares.length ? `<h3 style="margin-top:16px">Ainda sem certeza</h3><p class="nota">Aqui você perde tempo, mas ele muda tanto de volta para volta que pode ser acaso: ${r.irregulares.map((x) => `${esc(x.nome)} (${dif(x.perda, 2)} s, ±${num(x.variacao / 1000, 2)})`).join(', ')}.</p>` : ''}</section>
    ${r.contraRecorde ? `<section class="cartao c12"><h2>Onde você já foi mais rápido</h2><p class="nota" style="margin-bottom:12px">Esta corrida contra o ${esc(r.contraRecorde.nome)}, sem contar o que a volta inteira perdeu por pneu e combustível. O acerto também pode ter mudado.</p><ul class="lista">${r.contraRecorde.curvas.map((x) => `<li><div class="linha"><span><b>${esc(x.nome)}</b> <span class="nota">à ${esc(x.lado)}</span> ${seloConfianca(x.confianca)}</span><b class="ruim num">${dif(x.perda, 2)} s</b></div><div>${esc(x.causa?.simples?.oque ?? x.causa?.titulo ?? '')}</div>${x.causa?.simples ? `<p class="acao">${esc(x.causa.simples.faca)}</p>` : ''}</li>`).join('')}</ul></section>` : ''}
    <section class="cartao c6 estica"><h2>Deslizes</h2><p class="nota" style="margin-bottom:12px">Aconteceram uma vez. Não mude o jeito de fazer a curva por causa deles.</p><ul class="lista">${r.pontuais.slice(0, 6).map((p) => `<li><div class="linha"><b>Volta ${p.volta}, ${esc(p.nome)}</b><b class="ruim num">${dif(p.perda, 1)} s</b></div><div>${esc(p.titulo ?? '')}</div></li>`).join('') || '<li>Nenhum erro isolado.</li>'}</ul></section>
    ${r.voltas ? `<section class="cartao c7 estica"><h2>Volta a volta</h2><p class="nota" style="margin-bottom:8px">Diferença para o esperado com o pneu e o combustível daquela volta.</p><div class="rolagem"><table><thead><tr><th>Volta</th><th class="n">Tempo</th><th class="n">Diferença</th><th>Por quê</th></tr></thead><tbody>${r.voltas.map((v) => `<tr><td><button type="button" class="link relatorio-volta" data-volta="${v.numero}">${v.numero}</button></td><td class="n">${tempo(v.tempo)}</td><td class="n ${['box', 'sc', 'largada'].includes(v.tipo) ? '' : v.dif > 400 ? 'ruim' : v.dif < -400 ? 'bom' : ''}">${dif(v.dif, 1)}</td><td class="livre">${TIPO_VOLTA[v.tipo] ? `<span class="etiqueta">${TIPO_VOLTA[v.tipo]}</span> ` : ''}${esc(v.motivo)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
    <section class="cartao ${r.voltas ? 'c5' : 'c12'} estica"><h2>Seu ritmo contra os outros</h2>${r.ritmo.length ? `<p class="nota" style="margin-bottom:8px">Por volta, nas voltas normais dos dois. Pneus diferentes também contam.</p><div class="rolagem"><table><tbody>${r.ritmo.map((x) => `<tr><td>P${x.pos}</td><td><b>${esc(x.nome)}</b></td><td class="n ${classeDif(x.dif)}">${num(Math.abs(x.dif) / 1000, 2)} s ${x.dif > 0 ? 'mais rápido que você' : 'mais lento que você'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="nota">Aparece quando há voltas normais suas e dos outros para comparar.</p>'}
      ${r.contraRival?.curvas.length ? `<h3 style="margin-top:16px">Onde ${esc(r.contraRival.nome)} ganha de você</h3><ul class="lista">${r.contraRival.curvas.map((x) => `<li><div class="linha"><b>${esc(x.nome)}</b><b class="ruim num">${dif(x.perda, 2)} s</b></div><div class="nota">${esc(x.causa?.titulo ?? '')}</div></li>`).join('')}</ul>` : ''}</section>`;
}
/** Como o piloto gasta cada pneu: roda que mais sofre, curvas responsáveis e o que mudar. */
function cartaoGasto(lista) {
  return `<section class="cartao c12"><h2>Como você gasta o pneu</h2>${lista?.length ? lista.map((a) => {
    const outros = a.rivais ? a.taxa / a.rivais.taxa - 1 : null;
    return `<h3 style="margin-top:12px">${pneu(a.composto, a.nomePneu)} ${seloConfianca(a.confianca, `${a.voltas} voltas analisadas`)}</h3>
      <p>O pneu <b>${esc(a.roda)}</b> é o que mais sofre: <b>${num(a.taxa, 1)}%</b> por volta.${outros === null ? '' : ` Os outros carros gastam ${num(a.rivais.taxa, 1)}%${Math.abs(outros) < 0.05 ? ', igual a você' : `: você gasta <span class="${outros > 0 ? 'ruim' : 'bom'}">${Math.round(Math.abs(outros) * 100)}% ${outros > 0 ? 'mais' : 'menos'}</span>`}.`}</p>
      <p class="nota">Por volta: ${RODAS.map(([i, nome]) => `${esc(nome.toLowerCase())} ${num(a.rodas[i], 1)}%`).join(' · ')}</p>
      <ul class="lista">${a.curvas.map((c) => `<li><div class="linha"><span><b>${esc(c.nome)}</b> <span class="nota">à ${esc(c.lado)}</span></span><b class="num">${c.parte}% do gasto</b></div><div>${esc(c.causa)}</div><p class="acao">${esc(c.faca)}.${c.economia >= 2 ? ' Nas voltas em que você forçou mais aqui, não ganhou tempo.' : ''}</p></li>`).join('')}</ul>
      ${a.exageros.length ? `<p class="nota">Voltas que gastaram bem mais que o seu normal: ${a.exageros.map((x) => `${x.volta} (+${x.pct}%)`).join(', ')}.</p>` : ''}
      ${a.medido ? '' : '<p class="nota">A parte de cada curva é calculada pelo quanto o carro escorregou. Nas próximas corridas ela será medida direto.</p>'}`;
  }).join('') : '<p class="nota">Aparece depois de 3 voltas normais com o mesmo pneu, sem box nem safety car.</p>'}</section>`;
}
function cartaoLargada(l) {
  if (!l) return '<p class="nota">Aparece quando o app acompanha a corrida desde o apagar das luzes.</p>';
  const s2 = (ms) => (ms == null ? '–' : `${num(ms / 1000, 2)} s`);
  return `<dl class="pares"><dt>Reação</dt><dd class="${l.reacao > 400 ? 'ruim' : ''}">${s2(l.reacao)}<small>alvo: até 0,30 s</small></dd>
    <dt>0 a 100 km/h</dt><dd>${s2(l.t100)}<small>${l.t100Rivais ? `adversários: ${s2(l.t100Rivais)}` : ''}</small></dd>
    <dt>Rodas em falso</dt><dd class="${l.patinagem >= 30 ? 'ruim' : ''}">${l.patinagem}%<small>dos primeiros 4 s</small></dd>
    <dt>Posição</dt><dd>P${l.grid}${l.posCurva1 ? ` → P${l.posCurva1}` : ''}<small>${l.posCurva1 ? `do grid até a ${esc(l.curva1)}` : 'no grid'}</small></dd></dl>
    <ul class="lista" style="margin-top:12px">${itensAvaliados(l.dicas)}</ul>`;
}
function cartaoDuelos(duelos) {
  if (!duelos.length) return '<p class="nota">Aparece quando há um carro logo à frente ou logo atrás com uma volta completa para comparar.</p>';
  const trechos = (rotulo, lista) => lista.map((t) => `<span class="etiqueta">${rotulo} ${num(Math.abs(t.dif) / 1000, 2)} s na ${esc(t.nome)}</span>`).join('');
  return `<ul class="lista">${duelos.map((d) => `<li><div class="linha"><span><span class="rotulo">${d.lado === 'frente' ? 'À sua frente' : 'Atrás de você'}</span><br><b>${esc(d.nome)}</b></span>
    <span class="de-para">${tempo(d.tempo)} <span class="${classeDif(d.meuTempo - d.tempo)}">${dif(d.meuTempo - d.tempo, 2)}</span></span></div>
    <div class="chips">${trechos('Você ganha', d.ganha)}${trechos('Você perde', d.perde)}<span class="etiqueta">Máxima: ${d.reta.voce} km/h (ele: ${d.reta.ele})</span></div>
    <p class="acao">${esc(d.conselho)}</p><button type="button" class="link" data-duelo="${d.lado}" data-volta="${d.minhaVolta}">Ver a volta ${d.minhaVolta} contra a dele</button></li>`).join('')}</ul>`;
}

// ---------- Rivais ----------
async function telaRivais(vigente) {
  const r = await api(`rivais?id=${encodeURIComponent(est.id)}`);
  if (!vigente()) return;
  if (r.aoVivo) {
    est.rivais = r;
    conteudo.innerHTML = `${cabeca('Rivais', `${subSessao()} · ao vivo`)}<section class="cartao"><div class="rolagem" id="tabelaRivais"></div>
      <p class="nota" style="margin-top:12px">Diferença: positiva é quem está à sua frente. Ritmo: mediana das 3 últimas voltas normais. "Para até": estimativa pela vida típica do pneu.
      ${r.online ? 'Bateria, desgaste e dano só aparecem de quem deixou a opção "Sua telemetria" em Pública no jogo; o padrão é Restrita.' : ''}</p></section>`;
    pintarRivais();
    return;
  }
  est.rivais = null;
  conteudo.innerHTML = `${cabeca('Rivais', subSessao())}<section class="cartao"><h2>Ritmo e pneus de cada carro</h2><div class="rolagem"><table><thead><tr><th>Pos.</th><th>Piloto</th><th class="n">Voltas</th><th class="n">Melhor</th><th class="n">Ritmo</th><th>Pneus usados</th></tr></thead><tbody>
    ${r.resumo.map((c) => `<tr class="${c.eu ? 'atual' : ''}"><td>${c.pos ? `P${c.pos}` : '–'}</td><td><b>${esc(c.nome)}</b></td><td class="n">${c.voltas}</td><td class="n">${tempo(c.melhor)}</td><td class="n">${tempo(c.ritmo)}</td><td>${c.stints.map((s) => `<span class="etiqueta">${pneu(s.composto, `${s.nome}, ${s.de === s.ate ? `volta ${s.de}` : `voltas ${s.de} a ${s.ate}`}`)}</span>`).join(' ')}</td></tr>`).join('')}
    </tbody></table></div><p class="nota" style="margin-top:12px">Posição na última volta gravada de cada carro. Ritmo: mediana das voltas normais.</p></section>`;
}
function pintarRivais() {
  const el = $('#tabelaRivais'), r = est.rivais;
  if (!el || !r?.tabela) return;
  const eu = r.tabela.find((c) => c.eu);
  const corrida = r.sessao.corrida;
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
  if (!e.aoVivo) return '<p class="nota">Aparece durante a corrida: mostra quanto custa parar antes ou depois do ideal e em que posição você volta.</p>';
  if (!j) return `<p>${{ clima: 'O plano gira em torno da mudança de tempo: pare quando a pista mudar, não antes.', sc: 'Com o safety car na pista, a hora é agora.', pneu: 'O pneu atual não serve para esta pista: pare já.' }[e.decisao?.tipo] ?? 'O melhor plano não tem parada, então não há janela.'}</p>`;
  return `<p>Para colocar <b>${esc(j.pneu.toLowerCase())}</b>, a janela boa vai da volta <b>${j.de}</b> à <b>${j.ate}</b> (até 1 s de diferença do ideal).</p>
    <div class="graficos" id="gJanela" tabindex="0" aria-label="Tempo perdido conforme a volta da parada. Use as setas."></div>
    <ul class="lista" style="margin-top:12px">${e.opcoes.map((o) => `<li><div class="linha"><b>${esc(o.titulo)}: volta ${o.volta}</b><span class="de-para">${o.dif ? `${dif(o.dif, 1)} s` : 'ideal'}</span></div>
      <div class="nota">${esc(o.motivo)}</div>${o.posicao ? `<div>Voltaria em cerca de P${o.posicao}${o.atras ? `, ${num(o.folga / 1000, 1)} s atrás de <b>${esc(o.atras)}</b>` : ''}${o.trafego ? ', <span class="ruim">no meio do trânsito</span>' : o.atras ? '' : ', com pista livre'}.</div>` : ''}</li>`).join('')}</ul>
    ${e.undercut.map((u) => `<p class="acao">${esc(u.texto)}</p>`).join('')}`;
}
function cartaoClima(c) {
  return `<p><b>${esc(c.agora)}</b>${c.tempPista == null ? '' : ` · pista ${c.tempPista} °C · ar ${c.tempAr} °C`}</p>
    ${c.linha.length ? `<div class="clima">${c.linha.slice(0, 8).map((p) => `<div class="${p.clima >= 3 ? 'molhado' : ''}"><span class="nota">${p.minutos ? `${p.minutos} min` : 'agora'}${p.volta && p.minutos ? ` · v${p.volta}` : ''}</span><b>${p.chuva}%</b><span class="nota">${esc(p.nome)}</span></div>`).join('')}</div>
      <p class="nota">Chance de chuva em cada horário.${c.aproximada ? ' A previsão desta sessão é aproximada: pode mudar.' : ''}</p>` : `<p class="nota">${esc(c.motivoVazio)}</p>`}
    <ul class="lista" style="margin-top:12px">${c.cenarios.map((x) => `<li><b>${esc(x.titulo)}</b><div>${esc(x.texto)}</div></li>`).join('') || '<li>Sem mudança de tempo prevista: siga o plano de paradas.</li>'}</ul>`;
}
function cartaoAprendido(a) {
  const s = (ms) => `${dif(ms, 2)} s`, base = (x, de) => (x.medido === null ? `ainda sem dados suficientes (${quantas(x.amostras, de, `${de}s`)})` : `${de === 'corrida' ? '' : `${quantas(x.amostras, de, `${de}s`)} em `}${quantas(x.corridas, 'corrida', 'corridas')}`);
  const linhas = [['Macio contra o médio, por volta', a.ritmo[16], 'piloto', s], ['Duro contra o médio, por volta', a.ritmo[18], 'piloto', s],
    ['Cada 10% de desgaste, por volta', a.msPorDesgaste, 'corrida', (x) => s(x * 10)], ['Cada carro no caminho ao sair do box', a.msPorCarro, 'parada', s]];
  return `<p class="nota" style="margin-bottom:12px">Medido só nas corridas guardadas desta pista, com este tipo de carro, em você e nos adversários. Quanto mais certa a medição, mais ela pesa; sem corrida aqui, vale a estimativa inicial.</p>
    <div class="rolagem"><table><thead><tr><th>Item</th><th class="n">Em uso</th><th class="n">Medido</th><th class="n">Estimativa inicial</th><th>Base</th><th>Confiança</th></tr></thead><tbody>${linhas.map(([nome, x, de, f]) => `<tr><td>${nome}</td><td class="n"><b>${f(x.valor)}</b></td><td class="n">${x.medido === null ? '–' : f(x.medido)}</td><td class="n">${f(x.estimativa)}</td><td>${base(x, de)}</td><td>${seloConfianca(x.confianca)}</td></tr>`).join('')}</tbody></table></div>`;
}
function cartaoEnergia(p) {
  if (!p) return '<p class="nota">Aparece depois da primeira volta completa fora do box, quando o app mede quanto você gasta e recupera.</p>';
  const nivel = { forte: ['bom', 'ultrapassagem'], parcial: ['medio', 'ultrapassagem em parte'], guardar: ['', 'normal'] };
  return `<dl class="pares"><dt>Pode gastar por volta</dt><dd>${num(p.orcamento, 1)} MJ<small>${p.restantes ? `chega ao fim das ${p.restantes} voltas com reserva` : 'sem descarregar a bateria'}</small></dd>
      <dt>Hoje você gasta</dt><dd>${num(p.gasta, 1)} MJ<small>e recupera ${num(p.recupera, 1)} MJ</small></dd><dt>Ponto mais baixo</dt><dd>${num(p.minimo, 1)} MJ<small>de 4 MJ</small></dd></dl>
    ${p.dicas.map((d) => `<p class="acao">${esc(d)}</p>`).join('')}
    <div class="rolagem" style="margin-top:12px"><table><thead><tr><th>Reta depois da</th><th class="n">Pé embaixo</th><th class="n">Usar bateria por</th><th class="n">Hoje</th><th>Modo</th></tr></thead><tbody>
    ${p.retas.map((r) => `<tr><td>${esc(r.depois)}</td><td class="n">${num(r.duracao, 1)} s</td><td class="n"><b>${r.segundos ? `${num(r.segundos, 1)} s` : '–'}</b></td><td class="n">${num(r.gastoHoje, 1)} MJ</td><td><span class="selo ${nivel[r.nivel][0]}">${nivel[r.nivel][1]}</span></td></tr>`).join('')}</tbody></table></div>
    <p class="nota" style="margin-top:12px">Da reta em que mais rende para a que menos rende. Medido em ${p.voltas} ${p.voltas === 1 ? 'volta sua' : 'voltas suas'}, com a bateria entregando até ${p.potencia} kW. Comece a gastar já na saída da curva, não no fim da reta.</p>
    <h2 style="margin-top:24px">Quando usar cada modo na corrida</h2><dl class="pares">${[['Normal', 'O padrão', 'bateria entre 15% e 75% e ninguém colado'], ['Volta rápida', 'Bateria sobrando', 'acima de 75%, até baixar de 50%; também na volta de entrada no box e na última volta'], ['Ultrapassagem', 'Só nas retas marcadas', 'com alguém a menos de 1 s, à frente ou atrás'], ['Nenhum', 'Para recarregar', 'abaixo de 15%, até passar de 35%; também atrás do safety car']].map(([m, q, d]) => `<dt>${m}</dt><dd>${q}<small>${d}</small></dd>`).join('')}</dl>
    <p class="nota" style="margin-top:12px">Na classificação: nenhum na volta de preparação e volta rápida na volta lançada. Ao vivo, o modo do momento aparece junto da bateria.</p>`;
}

const motivoPlano = (p) => (p.motivo ? `<p class="nota">Motivo: ${esc(p.motivo)}.</p>` : '');
const textoParadas = (p) => (p.paradas.length ? p.paradas.map((x) => `Pare no fim da volta <b>${x.volta}</b> e coloque <b>${esc(x.nome.toLowerCase())}</b>${x.usado ? ' (usado)' : ''}`).join('; ') + '.' : 'Vá até o fim sem parar.');
async function telaEstrategia(vigente) {
  const e = await api(`estrategia?${new URLSearchParams({ id: est.id, voltas: est.voltasPlano })}`);
  if (!vigente()) return;
  const filtro = e.corrida ? '' : `<div class="filtros"><label class="campo">VOLTAS DA CORRIDA A PLANEJAR<input id="fVoltas" type="number" min="3" max="78" value="${est.voltasPlano}"></label></div>`;
  conteudo.innerHTML = `${cabeca('Estratégia', `${subSessao()}${e.aoVivo ? ` · volta ${e.voltaAtual} de ${e.totalVoltas}` : ''}`, filtro)}${(e.alertas ?? []).map(cartaoAlerta).join('')}<div class="grade">
    <section class="cartao c8"><h2>${e.aoVivo ? `Melhores planos a partir da volta ${e.voltaAtual}` : `Melhores planos para ${e.totalVoltas} voltas`}</h2>
      <ol class="planos">${e.planos.map((p, i) => `<li class="plano ${i ? '' : 'recomendado'}"><div class="linha"><h3>${i ? p.rotulo ?? `Alternativa ${i}` : 'Recomendado'} · ${p.paradas.length} ${p.paradas.length === 1 ? 'parada' : 'paradas'}</h3>${p.rotulo ? '' : `<span class="de-para ${i ? 'ruim' : 'bom'}">${i ? `${dif(p.diferenca, 1)} s` : e.aoVivo ? 'siga este' : 'mais rápido'}</span>`}</div>
        ${barraStints(p.stints)}<div class="linha nota"><span>volta ${p.stints[0].de}</span><span>volta ${p.stints.at(-1).ate}</span></div><p>${p.largada ? `Largue de <b>${esc(p.largada.toLowerCase())}</b>. ` : ''}${textoParadas(p)}</p>${!i && e.retorno?.frase ? `<p><b>${esc(e.retorno.frase)}</b></p>` : ''}${p.stints.some((x) => x.desgaste == null) ? '' : `<p class="nota">Desgaste no fim de cada pneu: ${p.stints.map((x) => `${esc(x.nome.toLowerCase())} ${Math.round(x.desgaste)}%`).join(', ')}</p>`}${motivoPlano(p)}</li>`).join('') || '<li class="plano">Sem plano possível: a corrida está no fim ou faltam pneus.</li>'}</ol></section>
    <section class="cartao c4"><h2>Base do cálculo</h2><ul class="lista">
      ${e.seParar ? `<li><div class="linha"><span>Se parar agora</span><b class="de-para">P${e.seParar.posicao}</b></div><div class="nota">${e.seParar.atras ? `${num(e.seParar.folga / 1000, 1)} s atrás de ${esc(e.seParar.atras)}` : 'com pista livre à frente'}</div></li>` : ''}
      ${e.jogo ? `<li><div class="linha"><span>Janela sugerida pelo jogo</span><b class="de-para">voltas ${e.jogo.ideal} a ${e.jogo.limite}</b></div></li>` : ''}
      <li><div class="linha"><span>Custo de uma parada</span><b class="de-para">${num(e.perdaBox.ms / 1000, 1)} s</b></div><div class="nota">${e.perdaBox.medida ? `medido em ${e.perdaBox.amostras} ${e.perdaBox.amostras === 1 ? 'parada' : 'paradas'} desta corrida` : 'estimativa, até alguém parar nesta corrida'}</div></li>
      ${(e.desgaste ?? []).map((d) => `<li><div class="linha"><span>${pneu(d.composto, d.nome)}</span><b class="de-para">${num(d.porVolta, 1)}% por volta</b></div><div class="nota">${{ medido: 'desgaste medido nas suas voltas', anterior: 'medido nas suas corridas anteriores nesta pista', proporcao: 'estimado pelo desgaste do seu outro pneu' }[d.fonte] ?? 'estimativa, até você usar este pneu'}</div></li>`).join('')}
      ${e.degradacao.map((d) => `<li><div class="linha"><span>${pneu(d.composto, d.nome)}</span><b class="de-para">${num(d.taxa / 1000, 2)} s por volta</b></div><div class="nota">perda de ritmo medida em ${d.amostras} voltas${d.desgastePorVolta ? `; gasta ${num(d.desgastePorVolta, 1)}% por volta` : ''}</div></li>`).join('') || '<li>Degradação estimada<div class="nota">Faça 4 voltas limpas seguidas com cada pneu para o app medir a sua.</div></li>'}
      <li><div class="linha"><span>Dois compostos</span><b>${e.exigeDois ? 'obrigatório' : 'não exigido'}</b></div><div class="nota">${e.exigeDois ? 'corrida de 25% ou mais, em pista seca' : 'corrida curta ou com chuva'}</div></li></ul></section>
    <section class="cartao c6 estica"><h2>Quando parar</h2>${cartaoJanela(e)}</section>
    <section class="cartao c6 estica"><h2>Clima</h2>${cartaoClima(e.clima)}</section>
    ${e.aprendido ? `<section class="cartao c12"><h2>O que o app aprendeu em ${esc(e.sessao.pista)}</h2>${cartaoAprendido(e.aprendido)}</section>` : ''}
    <section class="cartao c12"><h2>Plano de energia</h2>${cartaoEnergia(e.energia)}</section>
    <section class="cartao c12"><h2>Combustível${e.totalVoltas ? ` para ${e.totalVoltas} voltas` : ''}</h2>${e.combustivel ? `<dl class="pares"><dt>Coloque</dt><dd>${num(e.combustivel.recomendado, 1)} kg<small>com folga de ${num(e.combustivel.margem, 1)} volta</small></dd>
      <dt>Mínimo exato</dt><dd>${num(e.combustivel.exato, 1)} kg<small>sem nenhuma folga</small></dd><dt>Seu consumo</dt><dd>${num(e.combustivel.porVolta, 2)} kg por volta<small>medido em ${e.combustivel.amostras} voltas</small></dd></dl>
      <p class="nota" style="margin-top:12px">Cada quilo a mais custa cerca de 0,03 s por volta. Atrás do safety car e na chuva o consumo cai.</p>` : '<p class="nota">Aparece depois de duas voltas completas fora do box, quando o app mede o seu consumo.</p>'}</section>
    ${e.feito ? `<section class="cartao c12"><h2>O que você fez</h2>${barraStints(e.feito)}</section>` : ''}</div>`;
  const pintar = () => {
    const el = $('#gJanela');
    if (!el || e.janela.voltas.length < 2) return;
    const x = e.janela.voltas.map((v) => v.volta), passo = Math.ceil(x.length / 8);
    // Voltas muito fora da janela achatariam o gráfico.
    el.innerHTML = linhas({ largura: larguraDe(el), altura: 150, titulo: 'Segundos perdidos por volta de parada', x, series: [{ cor: 'var(--voce)', y: e.janela.voltas.map((v) => Math.min(v.dif / 1000, 15)) }], marcasX: x.filter((_, i) => i % passo === 0), formatoY: (v) => num(v, 0) });
    mira(el, x, (i) => `<b>Parar na volta ${x[i]}</b><br>${e.janela.voltas[i].dif ? `${dif(e.janela.voltas[i].dif, 1)} s` : 'volta ideal'}`);
  };
  pintar();
  est.repintar = pintar;
  $('#fVoltas')?.addEventListener('change', (ev) => { est.voltasPlano = Math.max(3, Math.min(78, Number(ev.target.value) || 20)); desenhar(); });
}

// ---------- Conexão ----------
function telaConexao() {
  const c = est.conexao;
  if (!c) { conteudo.innerHTML = cabeca('Conexão') + vazio('O aplicativo não respondeu', 'A janela do programa pode ter sido fechada. Abra o aplicativo de novo.'); return; }
  const j = c.jogo;
  const itens = [
    ['Telemetria UDP', 'Ligada', j && (j.ligado ? 'ligada' : 'desligada'), j?.ligado],
    ['Endereço IP', `127.0.0.1 se o jogo roda neste PC${c.ips.length ? `; em console, ${c.ips.join(' ou ')}` : ''}`, j?.ip, j && (j.difusao || ['127.0.0.1', 'localhost', ...c.ips].includes(j.ip))],
    ['Porta', String(c.portaUDP), j?.porta, j && j.porta === c.portaUDP],
    ['Taxa de envio', '60 Hz (mais precisão nas freadas)', j && `${j.taxa} Hz`, j && j.taxa >= 60],
    ['Formato UDP', '2025 ou 2026', j?.formato, j && [2025, 2026].includes(j.formato)],
  ];
  conteudo.innerHTML = `${cabeca('Conexão', c.demo ? 'Modo demonstração' : '')}<div class="grade">
    <section class="cartao c5"><h2>Situação</h2>
      <div class="valor ${c.recebendo ? 'bom' : ''}">${c.recebendo ? 'Recebendo dados' : 'Aguardando o jogo'}</div>
      <p class="nota">${c.recebendo ? `${c.porSegundo} pacotes por segundo · formato ${c.formato}` : `Escutando na porta UDP ${c.portaUDP}`}</p>
      ${c.erro ? `<p class="ruim" style="margin-top:12px">Último problema: ${esc(c.erro)}${/não suportado/.test(c.erro) ? '. No jogo, mude "Formato UDP" para 2025 ou 2026.' : ''}</p>` : ''}
      <h2 style="margin-top:24px">Ver no celular ou tablet</h2>
      ${c.acessoNaRede ? `<p>Na mesma rede Wi-Fi, abra ${c.ips.map((ip) => `<b>http://${esc(ip)}:${c.portaWeb}</b>`).join(' ou ')}.</p>` : '<p class="nota">Desligado: só este PC acessa o painel. Para ligar, troque <b>"acessoNaRede"</b> para <b>true</b> no arquivo config.json e reabra o app. Qualquer aparelho da sua rede poderá ver o painel.</p>'}</section>
    <section class="cartao c7"><h2>Configuração no F1 25</h2><p>No jogo, abra <b>Opções → Configurações → Configurações de telemetria</b> e deixe assim:</p>
      <ul class="passos">${itens.map(([nome, alvo, hoje, ok]) => `<li><span><b>${nome}:</b> ${esc(alvo)}</span>${hoje == null ? '' : `<span class="selo ${ok ? 'bom' : 'medio'}">${ok ? 'certo' : 'ajustar'}</span>`}${hoje == null || ok ? '' : `<span class="nota">Hoje no jogo: ${esc(hoje)}</span>`}</li>`).join('')}</ul>
      <p class="nota" style="margin-top:12px">${j ? 'Os selos mostram o que o app leu da configuração do jogo neste PC.' : 'Depois, entre na pista. A primeira volta completa libera a análise.'}</p></section>
    <section class="cartao c12"><h2>No multiplayer</h2><p>Você sempre vê posição, diferenças, tempos, pneus, paradas e punições de todos. Bateria, combustível, desgaste e dano só aparecem de quem escolheu <b>Sua telemetria: Pública</b>. A sua opção também decide o que os outros veem de você: para não entregar o seu jogo, deixe em <b>Restrita</b>. O acerto dos outros nunca aparece.</p></section></div>`;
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
