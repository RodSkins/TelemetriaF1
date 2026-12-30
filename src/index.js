import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Armazenamento } from './armazenamento.js';
import { lerConfigJogo } from './configJogo.js';
import { ehCorrida } from './constantes.js';
import { Gravador } from './gravador.js';
import { abrirJanela } from './janela.js';
import { decodificar } from './protocolo.js';
import { Servico } from './servico.js';
import { RELATORIOS } from './analise/engenheiro.js';
import { criarServidor } from './servidor.js';
import { VozLocal } from './voz.js';
import { FRASES_COMUNS, textoPiper } from '../public/fala.js';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASTA = process.env.TELEMETRIA_PASTA || RAIZ; // sessões e configuração; na versão portátil, a pasta do .exe
const demo = process.argv.includes('--demo');
const abrir = process.argv.includes('--abrir');

const PADRAO = { portaUDP: 20777, portaWeb: 3025, acessoNaRede: false };
function lerConfig() {
  const arquivo = path.join(PASTA, 'config.json');
  if (!fs.existsSync(arquivo)) {
    fs.writeFileSync(arquivo, `${JSON.stringify(PADRAO, null, 2)}\n`);
    return PADRAO;
  }
  try {
    return { ...PADRAO, ...JSON.parse(fs.readFileSync(arquivo, 'utf8')) };
  } catch (e) {
    console.error(`config.json inválido (${e.message}); usando os valores padrão.`);
    return PADRAO;
  }
}
const config = lerConfig();
if (demo) { config.portaUDP += 1; config.portaWeb += 1; config.acessoNaRede = false; }

const url = `http://localhost:${config.portaWeb}`;

const arm = new Armazenamento(path.join(PASTA, demo ? 'dados-demo' : 'dados'));
const gravador = new Gravador(arm);
const servico = new Servico(arm, gravador);

const rede = { pacotes: 0, porSegundo: 0, ultimo: 0, formato: null, erro: null };
let configJogo = null;
const conexao = () => ({
  demo, portaUDP: config.portaUDP, portaWeb: config.portaWeb, acessoNaRede: config.acessoNaRede, ips: enderecos(), jogo: configJogo,
  recebendo: Date.now() - rede.ultimo < 3000, pacotes: rede.pacotes, porSegundo: rede.porSegundo, formato: rede.formato, erro: rede.erro, pasta: arm.sessoes,
});
const voz = new VozLocal();
const web = criarServidor({ servico, conexao, voz });
voz.aquecer(FRASES_COMUNS.map(textoPiper)); // abrir o Python e carregar a voz pode demorar: melhor antes da corrida que no primeiro recado

gravador.on('volta', ({ sessao, volta }) => {
  if (demo) sessao.simulada = true;
  // Fora do laço de recepção: a análise lê e compara várias voltas.
  setImmediate(() => {
    try {
      const debrief = servico.debrief(sessao, volta);
      web.enviar('volta', { sessaoId: sessao.id, volta: volta.numero, debrief });
      const pneu = servico.recadoPneu(sessao, volta);
      const treino = servico.recadoTreino(sessao, volta);
      const recados = [pneu, treino, servico.recadoAcerto(sessao, volta)].filter(Boolean);
      if (recados.length) web.enviar('radio', { mensagens: recados });
    } catch (e) { console.error('Falha ao analisar a volta:', e); }
  });
});
gravador.on('botao', (n) => {
  if (n === RELATORIOS.length + 1) return web.enviar('perfil', {}); // o painel guarda o perfil e passa para o próximo
  const tipo = RELATORIOS[n - 1];
  if (tipo) web.enviar('radio', { mensagens: servico.relatorio(tipo).map((texto) => ({ nivel: 'info', texto })), pedido: true });
});
gravador.on('retorno', ({ sessao, volta }) => web.enviar('retorno', { sessaoId: sessao.id, volta }));
gravador.on('fantasma', ({ sessao }) => web.enviar('fantasma', { sessaoId: sessao.id }));
gravador.on('voltaFantasma', ({ sessao }) => web.enviar('fantasma', { sessaoId: sessao.id }));
gravador.on('sessao', (s) => web.enviar('sessao', { id: s.id }));
gravador.on('fim', (s) => web.enviar('fim', { id: s.id }));

const udp = dgram.createSocket({ type: 'udp4', recvBufferSize: 4 * 1024 * 1024 });
udp.on('message', (msg) => {
  const p = decodificar(msg);
  if (p.erro) {
    if (rede.erro !== p.erro) console.warn(`Pacote recusado: ${p.erro}`);
    rede.erro = p.erro;
    return;
  }
  rede.pacotes++;
  rede.ultimo = Date.now();
  rede.formato = p.cab.formato;
  rede.erro = null;
  if (p.ignorado) return;
  try {
    gravador.processar(p);
  } catch (e) {
    // Uma falha ao gravar (disco cheio, por exemplo) não pode derrubar o app no meio da corrida.
    if (rede.erro !== e.message) console.error('Falha ao processar pacote:', e);
    rede.erro = e.message;
  }
});
udp.on('error', async (e) => {
  if (e.code === 'EADDRINUSE' && abrir && await jaAberto()) {
    // Clicaram de novo com o app aberto: só mostra outra janela dele.
    await abrirJanela(url, demo);
    process.exit(0);
  }
  sair(e.code === 'EADDRINUSE' ? `A porta UDP ${config.portaUDP} já está em uso. Feche outro app de telemetria (ou outra janela deste) e tente de novo.` : `Erro no UDP: ${e.message}`);
});
web.servidor.on('error', (e) => sair(e.code === 'EADDRINUSE'
  ? `A porta ${config.portaWeb} já está em uso. O app já está aberto? Veja http://localhost:${config.portaWeb}` : `Erro no servidor: ${e.message}`));

let anteriores = 0;
setInterval(() => { rede.porSegundo = rede.pacotes - anteriores; anteriores = rede.pacotes; web.enviar('conexao', conexao()); }, 1000);
setInterval(() => {
  if (!web.clientes || Date.now() - rede.ultimo > 3000) return;
  const quadro = servico.aoVivo();
  if (quadro) web.enviar('quadro', quadro);
}, 100);
setInterval(() => {
  const s = gravador.sessao;
  if (!web.clientes || s?.pista === undefined || Date.now() - rede.ultimo > 3000) return;
  web.enviar('rivais', servico.rivais(s.id));
}, 1500);
const enviarEstrategia = () => {
  const s = gravador.sessao;
  if (!web.clientes || !s?.totalVoltas || !ehCorrida(s.tipo) || s.resultado || Date.now() - rede.ultimo > 3000) return;
  web.enviar('estrategia', servico.estrategia(s.id));
};
// Recados do engenheiro. O ciclo é curto porque cada espera aqui soma ao atraso da voz.
let urgencia = '';
setInterval(() => {
  if (Date.now() - rede.ultimo > 3000) return;
  try {
    const mensagens = servico.radio();
    if (mensagens.length) web.enviar('radio', { mensagens });
    const agora = servico.urgencia();
    if (agora !== urgencia) { urgencia = agora; enviarEstrategia(); }
  } catch (e) { console.error('Falha no rádio:', e); }
}, 250);
setInterval(enviarEstrategia, 3000);
const atualizarJogo = async () => { configJogo = await lerConfigJogo(); };
if (!demo) { atualizarJogo(); setInterval(atualizarJogo, 15000); }

const cancelar = new AbortController();
udp.bind(config.portaUDP, () => {
  web.servidor.listen(config.portaWeb, config.acessoNaRede ? '0.0.0.0' : '127.0.0.1', () => {
    console.log(`\n  Telemetria F1 25${demo ? ' (demonstração)' : ''}\n\n  Painel:        ${url}`);
    if (config.acessoNaRede) for (const ip of enderecos()) console.log(`  No celular:    http://${ip}:${config.portaWeb}`);
    console.log(`  Porta UDP:     ${config.portaUDP}\n\n  ${abrir ? 'Para sair, feche a janela do aplicativo.' : 'Para sair, tecle Ctrl+C.'}\n`);
    if (abrir) abrirJanela(url, demo).then((abriu) => { if (abriu) encerrarComAJanela(); });
    if (demo) rodarDemo();
  });
});

/** Fechar a janela encerra o programa. A folga cobre recarregar a página e a abertura lenta do navegador. */
function encerrarComAJanela() {
  let visto = Date.now() + 60000;
  setInterval(() => {
    if (web.clientes) visto = Date.now();
    else if (Date.now() - visto > 8000) encerrar();
  }, 1000);
}

async function jaAberto() {
  try {
    const r = await fetch(`http://127.0.0.1:${config.portaWeb}/api/estado`, { signal: AbortSignal.timeout(3000) });
    return (await r.json()).portaUDP === config.portaUDP;
  } catch {
    return false;
  }
}

async function rodarDemo() {
  const { simularPorUDP } = await import('./simulador.js');
  const velocidade = Number(process.argv.find((a) => a.startsWith('--velocidade='))?.split('=')[1]) || 6;
  console.log(`  Corrida simulada em andamento (${velocidade}x mais rápida que o real)...`);
  await simularPorUDP(config.portaUDP, { voltas: 12, hz: 30, velocidade, sinal: cancelar.signal });
  if (!cancelar.signal.aborted) console.log('  Corrida simulada encerrada. Explore as abas do painel.');
}

function enderecos() {
  return Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
}
function sair(mensagem) {
  console.error(`\n  ${mensagem}\n`);
  process.exit(1);
}
function encerrar() {
  cancelar.abort();
  voz.encerrar();
  gravador.finalizar();
  process.exit(0);
}
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, encerrar);
