// Voz neural local (Piper): mantém um processo Python que transforma cada frase em áudio.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_TEXTO = 400;
const MAX_GUARDADAS = 120; // frases curtas prontas em memória (~50 KB cada)
const ESPERA = 20000; // ms por frase, contados quando chega a vez dela
const ESPERA_ABERTURA = 90000; // a primeira frase inclui abrir o Python e carregar a voz, com o disco ocupado pelo jogo

export class VozLocal {
  constructor(pasta = path.join(RAIZ, 'voz')) {
    this.pasta = pasta;
    const embutido = path.join(pasta, 'python', 'python.exe'); // o da versão portátil
    this.python = fs.existsSync(embutido) ? embutido : path.join(pasta, 'venv', 'Scripts', 'python.exe');
    this.processo = null;
    this.fila = []; // pedidos à espera
    this.atual = null; // pedido que o processo está gerando
    this.prontas = new Map(); // voz e texto -> WAV, das usadas há mais tempo para as mais recentes
  }

  /** Vozes instaladas: cada `<id>.onnx` da pasta com o seu `.onnx.json`. A primeira é a padrão: Cadu, a mais bem entendida nas medições. */
  vozes() {
    if (!fs.existsSync(this.python)) return [];
    return fs.readdirSync(this.pasta).filter((f) => f.endsWith('.onnx') && fs.existsSync(path.join(this.pasta, `${f}.json`))).map((f) => {
      const id = f.slice(0, -5);
      const nome = id.split('-')[1] ?? id;
      return { id, nome: nome[0].toUpperCase() + nome.slice(1) };
    }).sort((a, b) => (b.nome === 'Cadu') - (a.nome === 'Cadu') || a.nome.localeCompare(b.nome));
  }

  /**
   * Devolve o WAV da frase.
   * @param fundo preparo antecipado: cede a vez a qualquer recado de verdade
   * @param prioridade 0 é gerada primeiro
   * @param sinal AbortSignal de quem pediu: desistiu, sai da fila
   */
  falar(id, texto, { fundo = false, prioridade = 1, sinal } = {}) {
    // Só ids da lista: o pedido nunca vira um caminho de arquivo livre.
    if (!this.vozes().some((v) => v.id === id)) return Promise.reject(new Error('Voz não instalada'));
    if (typeof texto !== 'string' || !texto.trim() || texto.length > MAX_TEXTO) return Promise.reject(new Error('Texto vazio ou longo demais'));
    const chave = `${id}|${texto}`;
    const pronta = this.prontas.get(chave);
    if (pronta) { this.#guardar(chave, pronta); return Promise.resolve(pronta); }
    return new Promise((ok, falha) => {
      const pedido = { chave, vez: fundo ? Infinity : prioridade, ok, falha, linha: JSON.stringify({ voz: path.join(this.pasta, `${id}.onnx`), texto }) };
      this.fila.push(pedido);
      sinal?.addEventListener('abort', () => {
        const i = this.fila.indexOf(pedido);
        if (i >= 0) { this.fila.splice(i, 1); falha(new Error('Pedido cancelado')); }
      });
      this.#proximo();
    });
  }

  /** Abre a voz e deixa prontas as frases que mais se repetem, para saírem na hora. */
  aquecer(frases = []) {
    const [v] = this.vozes();
    if (v) for (const f of ['Rádio.', ...frases]) this.falar(v.id, f, { fundo: true }).catch((e) => { if (f === 'Rádio.') console.error('Voz do rádio:', e.message); });
  }

  #guardar(chave, audio) {
    this.prontas.delete(chave);
    this.prontas.set(chave, audio);
    if (this.prontas.size > MAX_GUARDADAS) this.prontas.delete(this.prontas.keys().next().value);
  }

  /** Uma frase por vez no processo: o que espera aqui ainda pode ser cancelado ou passado para trás. */
  #proximo() {
    if (this.atual || !this.fila.length) return;
    const p = this.processo ??= this.#iniciar();
    const i = this.fila.reduce((m, x, k) => (x.vez < this.fila[m].vez ? k : m), 0);
    [this.atual] = this.fila.splice(i, 1);
    this.limite = setTimeout(() => { console.error('Voz do rádio: demorou demais, reiniciando'); p.kill(); }, p.pronto ? ESPERA : ESPERA_ABERTURA);
    p.stdin.write(`${this.atual.linha}\n`);
  }

  #iniciar() {
    const p = spawn(this.python, [path.join(RAIZ, 'src', 'voz.py')], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    let resto = Buffer.alloc(0);
    p.stdout.on('data', (b) => {
      if (this.processo !== p) return; // resposta atrasada de um processo já encerrado
      resto = Buffer.concat([resto, b]);
      while (resto.length >= 4) {
        const n = resto.readUInt32LE(0);
        if (resto.length < 4 + n) break;
        const audio = Buffer.from(resto.subarray(4, 4 + n));
        resto = resto.subarray(4 + n);
        clearTimeout(this.limite);
        p.pronto = true;
        const pedido = this.atual;
        this.atual = null;
        if (n) { this.#guardar(pedido.chave, audio); pedido.ok(audio); } else pedido.falha(new Error('Não foi possível gerar a fala'));
        this.#proximo();
      }
    });
    const encerrou = () => {
      if (this.processo !== p) return;
      this.processo = null; // o próximo pedido abre outro
      clearTimeout(this.limite);
      const perdidos = [this.atual, ...this.fila.splice(0)].filter(Boolean);
      this.atual = null;
      for (const x of perdidos) x.falha(new Error('A voz local parou'));
    };
    p.encerrou = encerrou;
    p.on('error', encerrou);
    p.on('close', encerrou);
    p.stdin.on('error', () => {}); // o 'close' já avisa quem esperava
    return p;
  }

  encerrar() {
    const p = this.processo;
    p?.kill();
    p?.encerrou(); // sem esperar o sistema confirmar: quem aguardava uma frase é avisado já
  }
}
