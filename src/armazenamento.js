import fs from 'node:fs';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';

/** Guarda sessões em arquivos: dados/sessoes/<id>/sessao.json e volta-N.json.gz. */
export class Armazenamento {
  constructor(raiz) {
    this.raiz = raiz;
    this.sessoes = path.join(raiz, 'sessoes');
    this.pistas = path.join(raiz, 'pistas');
    this.lidas = new Map(); // id -> { carimbo, sessao, tamanho }: reler tudo a cada volta pesava
    fs.mkdirSync(this.sessoes, { recursive: true });
    fs.mkdirSync(this.pistas, { recursive: true });
  }

  // O id vira nome de pasta e também chega pela rede: só letras, números e hífen.
  #pasta(id) {
    if (!/^[\w-]{1,80}$/.test(String(id))) throw new Error('Identificador de sessão inválido');
    return path.join(this.sessoes, String(id));
  }

  salvarSessao(sessao) {
    const pasta = this.#pasta(sessao.id);
    fs.mkdirSync(pasta, { recursive: true });
    gravar(path.join(pasta, 'sessao.json'), JSON.stringify(sessao));
  }

  lerSessao(id) {
    return lerJson(path.join(this.#pasta(id), 'sessao.json'));
  }

  listarSessoes() {
    const lista = [];
    for (const id of fs.readdirSync(this.sessoes)) {
      const s = this.#lida(id)?.sessao;
      if (s) lista.push(s);
    }
    return lista.sort((a, b) => b.inicio - a.inicio);
  }

  /** Conteúdo de sessao.json e tamanho da pasta, relidos só quando o arquivo muda. */
  #lida(id) {
    const pasta = path.join(this.sessoes, id), arquivo = path.join(pasta, 'sessao.json');
    let info;
    try { info = fs.statSync(arquivo); } catch { this.lidas.delete(id); return null; } // pasta sem sessão, ou apagada agora
    const carimbo = `${info.mtimeMs}/${info.size}`;
    if (this.lidas.get(id)?.carimbo !== carimbo) {
      const tamanho = fs.readdirSync(pasta).reduce((t, f) => t + (fs.statSync(path.join(pasta, f), { throwIfNoEntry: false })?.size ?? 0), 0);
      this.lidas.set(id, { carimbo, sessao: lerJson(arquivo), tamanho });
    }
    return this.lidas.get(id);
  }

  /** Bytes que a sessão ocupa no disco. */
  tamanho(id) { return this.#lida(id)?.tamanho ?? 0; }

  apagarSessao(id) {
    fs.rmSync(this.#pasta(id), { recursive: true, force: true });
    this.lidas.delete(id);
  }

  salvarVolta(id, nome, amostras) {
    const pasta = this.#pasta(id);
    fs.mkdirSync(pasta, { recursive: true });
    gravar(path.join(pasta, `volta-${nome}.json.gz`), gzipSync(JSON.stringify(amostras), { level: 4 }));
  }

  lerVolta(id, nome) {
    if (!/^(\d+|rival|recorde|frente|tras|largada|carro\d{1,2})$/.test(String(nome))) throw new Error('Volta inválida');
    try {
      return JSON.parse(gunzipSync(fs.readFileSync(path.join(this.#pasta(id), `volta-${nome}.json.gz`))));
    } catch (e) {
      if (e.code !== 'ENOENT') console.error(`Volta ${nome} da sessão ${id} ilegível: ${e.message}`);
      return null;
    }
  }

  apagarVolta(id, numero) {
    fs.rmSync(path.join(this.#pasta(id), `volta-${Number(numero)}.json.gz`), { force: true });
  }

  lerPreferencias() { return lerJson(path.join(this.raiz, 'preferencias.json')) ?? {}; }
  salvarPreferencias(p) { gravar(path.join(this.raiz, 'preferencias.json'), JSON.stringify(p, null, 1)); }

  lerTreinos() { return lerJson(path.join(this.raiz, 'treinos.json')) ?? []; }
  salvarTreinos(lista) { gravar(path.join(this.raiz, 'treinos.json'), JSON.stringify(lista, null, 1)); }

  /** Voltas dos rivais e amigos vistas na tomada de tempo: { amigos: [nome], voltas: [{ id, pista, formula, nome, tempo, ... }] }. */
  lerFantasmas() { return (this.fantasmas ??= lerJson(path.join(this.raiz, 'fantasmas.json')) ?? { amigos: [], voltas: [] }); }
  salvarFantasmas(f) { this.fantasmas = f; gravar(path.join(this.raiz, 'fantasmas.json'), JSON.stringify(f, null, 1)); }
  #arquivoFantasma(id) { return path.join(this.raiz, 'fantasmas', `${Number(id)}.json.gz`); }
  salvarVoltaFantasma(id, amostras) {
    fs.mkdirSync(path.join(this.raiz, 'fantasmas'), { recursive: true });
    gravar(this.#arquivoFantasma(id), gzipSync(JSON.stringify(amostras), { level: 4 }));
  }
  lerVoltaFantasma(id) { try { return JSON.parse(gunzipSync(fs.readFileSync(this.#arquivoFantasma(id)))); } catch { return null; } }
  apagarVoltaFantasma(id) { fs.rmSync(this.#arquivoFantasma(id), { force: true }); }

  lerPista(chave) { return lerJson(path.join(this.pistas, `${Number(chave)}.json`)); }
  salvarPista(chave, mapa) { gravar(path.join(this.pistas, `${Number(chave)}.json`), JSON.stringify(mapa, null, 1)); }
  apagarPista(chave) { fs.rmSync(path.join(this.pistas, `${Number(chave)}.json`), { force: true }); }
}

function lerJson(arquivo) {
  try {
    return JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') console.error(`Não foi possível ler ${arquivo}: ${e.message}`);
    return null;
  }
}

// Grava ao lado e renomeia: se o PC desligar no meio, o arquivo antigo continua inteiro.
function gravar(arquivo, conteudo) {
  fs.writeFileSync(`${arquivo}.tmp`, conteudo);
  fs.renameSync(`${arquivo}.tmp`, arquivo);
}
