import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLICO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

export function criarServidor({ servico, conexao, voz }) {
  const clientes = new Set();

  const rotas = {
    'GET /api/estado': () => conexao(),
    'GET /api/sessoes': () => servico.sessoes(),
    'GET /api/analise': (q) => servico.analise(q.get('id'), { volta: q.get('volta'), ref: q.get('ref') ?? 'auto' }),
    'GET /api/acerto': (q) => servico.acerto(q.get('id')),
    'GET /api/corrida': (q) => servico.corrida(q.get('id')),
    'GET /api/rivais': (q) => servico.rivais(q.get('id')),
    'GET /api/relatorio': (q) => ({ frases: servico.relatorio(q.get('tipo')) }),
    'GET /api/pilotagem': (q) => servico.pilotagem(q.get('id'), { volta: q.get('volta') }),
    'GET /api/mapa': (q) => servico.mapaDaSessao(q.get('id')),
    'GET /api/dificuldade': (q) => servico.dificuldade(q.get('id')),
    'POST /api/dificuldade': (_, corpo) => servico.informarDificuldade(corpo.id, corpo.valor),
    'POST /api/controle': (_, corpo) => servico.informarControle(corpo.valor),
    'GET /api/treino': (q) => servico.treino(q.get('id')),
    'POST /api/treino': (_, corpo) => servico.comecarTreino(corpo.id, Number(corpo.curva)),
    'POST /api/encerrar-treino': (_, corpo) => servico.encerrarTreino(corpo.id),
    'GET /api/tomada': (q) => servico.tomada(q.get('id'), { contra: q.get('contra') }),
    'POST /api/fantasma': (_, corpo) => servico.mudarFantasma(corpo),
    'GET /api/estrategia': (q) => servico.estrategia(q.get('id'), { totalVoltas: q.get('voltas') }),
    'GET /api/vozes': () => voz.vozes(),
    'POST /api/voz': (_, corpo, sinal) => voz.falar(corpo.voz, corpo.texto, { prioridade: Number(corpo.prioridade) || 0, sinal }),
    'POST /api/apagar-sessoes': (_, corpo) => { servico.apagarSessoes(corpo.ids); return { ok: true }; },
    'POST /api/curva': (_, corpo) => { servico.renomearCurva(Number(corpo.pista), Number(corpo.n), String(corpo.nome ?? '')); return { ok: true }; },
    'POST /api/recalcular-curvas': (_, corpo) => { servico.recalcularCurvas(Number(corpo.pista)); return { ok: true }; },
  };

  const servidor = http.createServer(async (req, res) => {
    try {
      // Só atende por endereço IP ou localhost: impede que um site malicioso aponte um domínio para este app.
      const host = (req.headers.host ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
      if (host !== 'localhost' && !net.isIP(host)) return responder(res, 403, { erro: 'Endereço não permitido' });
      const url = new URL(req.url, `http://${req.headers.host}`);

      if (url.pathname === '/api/ao-vivo') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
        res.write('retry: 2000\n\n');
        clientes.add(res);
        req.on('close', () => clientes.delete(res));
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        const rota = rotas[`${req.method} ${url.pathname}`];
        if (!rota) return responder(res, 404, { erro: 'Rota inexistente' });
        let corpo;
        if (req.method === 'POST') {
          // Exigir JSON faz o navegador barrar envios vindos de outros sites.
          if (!/^application\/json/.test(req.headers['content-type'] ?? '')) return responder(res, 415, { erro: 'Envie JSON' });
          corpo = await lerCorpo(req);
        }
        const desistiu = new AbortController();
        res.on('close', () => desistiu.abort());
        const dados = await rota(url.searchParams, corpo, desistiu.signal);
        if (Buffer.isBuffer(dados)) {
          res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': dados.length, 'Cache-Control': 'no-store' });
          return res.end(dados);
        }
        return dados ? responder(res, 200, dados) : responder(res, 404, { erro: 'Sessão não encontrada' });
      }
      if (req.method !== 'GET') return responder(res, 405, { erro: 'Método não permitido' });
      servirArquivo(url.pathname, res);
    } catch (e) {
      if (res.destroyed) return; // quem pediu já desistiu
      console.error(`${req.method} ${req.url}:`, e.message);
      if (!res.headersSent) responder(res, 400, { erro: e.message });
      else res.end();
    }
  });

  return {
    servidor,
    enviar(tipo, dados) {
      if (!clientes.size) return;
      const texto = `event: ${tipo}\ndata: ${JSON.stringify(dados)}\n\n`;
      for (const c of clientes) if (c.writableLength < 1e6) c.write(texto);
    },
    get clientes() { return clientes.size; },
    fechar() { for (const c of clientes) c.end(); servidor.close(); },
  };
}

function responder(res, codigo, dados) {
  res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(dados));
}

async function lerCorpo(req) {
  const partes = [];
  let tamanho = 0;
  for await (const p of req) {
    tamanho += p.length;
    if (tamanho > 10000) throw new Error('Conteúdo grande demais');
    partes.push(p);
  }
  return JSON.parse(Buffer.concat(partes).toString('utf8'));
}

function servirArquivo(caminho, res) {
  const nome = caminho === '/' ? 'index.html' : path.basename(caminho); // só arquivos diretos de public/
  const tipo = TIPOS[path.extname(nome)];
  const arquivo = path.join(PUBLICO, nome);
  if (!tipo || !fs.existsSync(arquivo)) return responder(res, 404, { erro: 'Não encontrado' });
  res.writeHead(200, { 'Content-Type': `${tipo}; charset=utf-8`, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(arquivo).pipe(res);
}
