import { EventEmitter } from 'node:events';
import { chaveAuxilios } from './analise/tomada.js';
import { ID } from './protocolo.js';
import { saiuMesmo } from './analise/curvas.js';
import { INFRACOES, PUNICOES, ehCorrida, nomePiloto, nomePista, superficieFora } from './constantes.js';

const COLUNAS_JOGADOR = [
  'd', 't', 'v', 'acel', 'freio', 'vol', 'marcha', 'rpm', 'x', 'z', 'gLat', 'gLon', 'asa', 'ers',
  'escF', 'escT', 'desF', 'desT', 'fora', 'zebra', 'modo', 'gasto0', 'gasto1', 'gasto2', 'gasto3', // % de desgaste de cada roda
];
const COLUNAS_RIVAL = ['d', 't', 'v', 'acel', 'freio', 'marcha'];
const COLUNAS_LARGADA = ['t', 'v', 'acel', 'desT', 'pos', 'd'];
const AMARELA_MINIMA = 1500; // ms: bandeira que pisca não atrapalha a volta
const JANELA_LARGADA = 25000; // ms gravados a partir do apagar das luzes
const CASAS = { d: 1, t: 0, v: 0, acel: 2, freio: 2, vol: 3, x: 2, z: 2, gLat: 2, gLon: 2, ers: 3, escF: 4, escT: 4, desF: 3, desT: 3, gasto0: 2, gasto1: 2, gasto2: 2, gasto3: 2 };

const novoBuffer = (colunas) => Object.fromEntries(colunas.map((c) => [c, []]));
const arred = (x, casas = 0) => (x == null || !Number.isFinite(x) ? null : Number(x.toFixed(casas)));
const setorMs = (min, ms) => min * 60000 + ms;

/** A volta serve para comparação? Precisa cobrir a pista inteira, sem buracos. */
export function voltaCompleta(d, comprimento) {
  if (d.length < 50 || d[0] > 150 || d[d.length - 1] < comprimento - 150) return false;
  for (let i = 1; i < d.length; i++) if (d[i] - d[i - 1] > 150) return false;
  return true;
}

/** Se o jogo não mandar a velocidade do fantasma, ela sai da posição e do relógio. */
function completarVelocidade(b) {
  if (b.v.some((v) => v > 30)) return;
  const n = b.d.length;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 3), z = Math.min(n - 1, i + 3), dt = b.t[z] - b.t[a];
    b.v[i] = dt > 0 ? Math.round(((b.d[z] - b.d[a]) / dt) * 3600) : 0;
  }
}

/**
 * Transforma o fluxo de pacotes em sessões e voltas gravadas.
 * Eventos: 'sessao', 'volta' (volta do jogador concluída), 'retorno' (o jogador voltou no tempo), 'botao', 'fim'.
 */
export class Gravador extends EventEmitter {
  constructor(armazenamento) {
    super();
    this.arm = armazenamento;
    this.sessao = null;
    this.ultimoPacote = 0;
    this.#zerar();
  }

  #zerar() {
    this.jogador = 0;
    this.quadro = -1;
    this.recebidos = new Set();
    this.info = null;
    this.carros = [];
    this.jogosPneus = null;
    this.movEx = null;
    this.linhas = new Map(); // carro -> { numVolta, buffer, ... }
    this.voltaAnterior = null;
    this.melhorRival = Infinity;
    this.encerrada = false;
    this.ultimasRivais = new Map(); // carro -> última volta completa, para comparar com quem está perto
    this.largada = null;
    this.botoes = 0;
    this.anunciada = false;
    this.retornos = 0; // vezes que o jogador voltou no tempo
    this.tempoSessao = 0;
    this.saidaPista = null; // última vez em que o jogador saiu da pista: { n, volta, d, ms, rodas }
    this.fora = null;
    this.acabou = false; // cruzou a chegada, ou o resultado já veio
    this.fantasma = null; // rival carregado na tomada de tempo
    this.gravados = new Set(); // voltas de fantasma já guardadas nesta sessão
    this.congelada = false; // depois disso o relógio do jogo voltou: é replay, não é você dirigindo
  }

  /** Dados desta sessão ainda estão chegando do jogo. */
  get recebendo() { return Date.now() - this.ultimoPacote < 5000; }

  /** Solta a sessão atual sem salvar (ela foi apagada). */
  esquecer() { this.sessao = null; this.#zerar(); }

  carro(i) { return (this.carros[i] ??= {}); }
  get eu() { return this.carro(this.jogador); }

  processar({ cab, dados }) {
    if (cab.sessaoUID === 0n) return; // menus
    const uid = cab.sessaoUID.toString(16);
    this.ultimoPacote = Date.now();
    if (this.sessao?.uid !== uid) this.#abrirSessao(uid, cab);

    if (cab.quadroGeral < this.quadro) {
      // Atraso de rede é de poucos quadros; um salto grande é sessão reiniciada com o mesmo UID.
      if (this.quadro - cab.quadroGeral < 300 && cab.quadroGeral > 0) return;
      this.linhas.clear();
      this.recebidos.clear();
      if (this.acabou) this.congelada = true; // o que já foi corrido só some se a corrida recomeçar de verdade
      else this.#recomecar();
      this.quadro = cab.quadroGeral;
    } else if (cab.quadroGeral > this.quadro) {
      this.#fecharQuadro();
      this.quadro = cab.quadroGeral;
    }
    this.jogador = cab.jogador;
    this.tempoSessao = (cab.tempoSessao ?? 0) * 1000;

    switch (cab.id) {
      case ID.movimento: this.#porCarro(dados, 'mov'); break;
      case ID.volta: this.#porCarro(dados, 'volta'); this.indicePB = dados.indicePB; this.indiceRival = dados.indiceRival; break;
      case ID.telemetria: this.#porCarro(dados, 'tel'); break;
      case ID.telemetria2: this.#porCarro(dados, 'tel2'); break;
      case ID.status: this.#porCarro(dados, 'status'); break;
      case ID.danos: this.#porCarro(dados, 'danos'); break;
      case ID.acertos: this.#porCarro(dados, 'acerto'); break;
      case ID.participantes: this.#porCarro(dados, 'part'); this.ativos = dados.ativos; break;
      case ID.movimentoEx: this.movEx = dados; break;
      case ID.jogosPneus: if (dados.carro === this.jogador) this.jogosPneus = dados.jogos; break;
      case ID.sessao: this.#atualizarInfo(dados); break;
      case ID.contraRelogio: this.#contraRelogio(dados.conjuntos); break;
      case ID.evento: this.#evento(dados); break;
      case ID.classificacao: this.#classificacao(dados); break;
    }
    this.recebidos.add(cab.id);
    if (cab.id === ID.volta || cab.id === ID.status) this.#observar();
  }

  #porCarro(dados, chave) {
    dados.carros.forEach((c, i) => { this.carro(i)[chave] = c; });
  }

  #abrirSessao(uid, cab) {
    this.finalizar();
    this.#zerar();
    // Se o app foi reaberto no meio da sessão, continua no mesmo arquivo.
    const anterior = this.arm.lerSessao(uid);
    this.sessao = anterior ?? {
      id: uid, uid, formato: cab.formato, inicio: Date.now(), voltas: [], eventos: [], rivais: {}, resultado: null,
    };
    if (anterior?.rivalMelhor) this.melhorRival = anterior.rivalMelhor.tempo;
  }

  #atualizarInfo(d) {
    this.info = d;
    const s = this.sessao;
    if (s.pista === undefined) {
      Object.assign(s, {
        pista: d.pista, nomePista: nomePista(d.pista), tipo: d.tipo, formula: d.formula, comprimento: d.comprimento,
        totalVoltas: d.totalVoltas, duracaoTipo: d.duracaoTipo, dificuldadeIA: d.dificuldadeIA, online: d.online,
        contraRelogio: d.tipo === 18,
      });
    }
    // Também quando o app é reaberto no meio dela.
    if (!this.anunciada) { this.anunciada = true; this.emit('sessao', s); }
    s.assistencias = { direcao: d.assistencias[0], freio: d.assistencias[1], cambio: d.assistencias[2], ers: d.assistencias[5], drs: d.assistencias[6], linha: d.assistencias[7] };
    s.parcFerme = d.parcFerme;
    s.clima = d.clima;
    s.tempPista = d.tempPista;
    s.tempAr = d.tempAr;
    s.previsaoAproximada = d.precisaoPrevisao === 1;
    s.previsoes = d.previsoes.slice(0, d.numPrevisoes).filter((p) => p.tipoSessao === d.tipo);
  }

  /** Tomada de tempo: o jogo repete o seu recorde e o único rival carregado. A lista de amigos ele não manda. */
  #contraRelogio([, recorde, rival]) {
    const s = this.sessao;
    if (!s?.contraRelogio) return;
    const limpo = ({ carro, equipe, valida, ...r }) => r;
    if (recorde.tempo) s.recordeJogo = limpo(recorde);
    const part = this.carros[rival.carro]?.part;
    if (!rival.tempo || !part) { if (!rival.tempo) this.fantasma = null; return; }
    const nome = (part.nome ?? '').trim(), f = { ...limpo(rival), nome: /^(player|jogador)?$/i.test(nome) ? null : nome };
    if (this.fantasma?.tempo === f.tempo && this.fantasma.s1 === f.s1 && this.fantasma.nome === f.nome) return;
    this.fantasma = f;
    this.emit('fantasma', { sessao: s, fantasma: f });
  }

  #ehFantasma(i) { return Boolean(this.sessao.contraRelogio) && i !== this.jogador && (i === this.indicePB || i === this.indiceRival); }

  /** O carro fantasma refaz a mesma volta sempre: basta guardar uma vez. */
  #guardarFantasma(i, linha, tempo) {
    const s = this.sessao, meu = i === this.indicePB, oficial = meu ? s.recordeJogo?.tempo : this.fantasma?.tempo;
    // Se você chega antes, o fantasma recomeça sem terminar os últimos metros.
    if (!oficial || tempo - oficial > 300 || oficial - tempo > 2500) return;
    const chave = `${meu ? 'eu' : this.fantasma.nome}/${oficial}`;
    if (this.gravados.has(chave)) return;
    this.gravados.add(chave);
    completarVelocidade(linha.buffer);
    if (meu) { this.arm.salvarVolta(s.id, 'recorde', linha.buffer); s.recordeVolta = { tempo: oficial }; return; }
    this.arm.salvarVolta(s.id, 'rival', linha.buffer);
    s.rivalMelhor = { nome: this.fantasma.nome ?? 'Rival', volta: linha.numVolta, tempo: oficial };
    this.emit('voltaFantasma', { sessao: s, fantasma: this.fantasma, amostras: linha.buffer });
  }

  #evento(e) {
    if (e.nome === 'BUTN') {
      // Botões do volante ligados às "Ações UDP" 1 a 12 no menu de controles do jogo.
      const novos = e.botoes & ~this.botoes;
      this.botoes = e.botoes;
      for (let n = 0; n < 12; n++) if (novos & (1 << (20 + n))) this.emit('botao', n + 1);
      return;
    }
    const eu = this.jogador;
    const base = { volta: this.eu.volta?.numVolta ?? 0, d: Math.round(this.eu.volta?.distancia ?? 0) };
    const nome = (i) => nomePiloto(this.carro(i).part, i);
    const add = (tipo, texto, extra = {}) => this.sessao.eventos.push({ ...base, tipo, texto, ...extra });
    if (e.nome === 'PENA' && e.carro === eu) {
      if (e.tipo === 3) return; // só lembrete
      const motivo = INFRACOES[e.infracao] ?? `infração ${e.infracao}`;
      const seg = e.tipo === 4 && e.segundos !== 255 ? e.segundos : 0;
      add('punicao', `${PUNICOES[e.tipo] ?? 'Punição'}${seg ? ` de ${seg} s` : ''}: ${motivo}`, { segundos: seg, codigo: e.tipo, infracao: e.infracao });
    } else if (e.nome === 'COLL' && (e.carro === eu || e.outro === eu)) {
      const ultimo = this.sessao.eventos.findLast((x) => x.tipo === 'colisao');
      if (ultimo && ultimo.volta === base.volta && Math.abs(ultimo.d - base.d) < 200) return; // o mesmo toque repete
      add('colisao', `Contato com ${nome(e.carro === eu ? e.outro : e.carro)}`);
    } else if (e.nome === 'OVTK' && (e.carro === eu || e.outro === eu)) {
      add(e.carro === eu ? 'ultrapassou' : 'ultrapassado', e.carro === eu ? `Passou ${nome(e.outro)}` : `Perdeu posição para ${nome(e.carro)}`);
    } else if (e.nome === 'SCAR' && e.fase === 0 && (e.tipo === 1 || e.tipo === 2)) {
      add('safetycar', e.tipo === 1 ? 'Safety car na pista' : 'Safety car virtual');
    } else if (e.nome === 'RTMT') add(...(e.carro === eu ? ['abandono', 'Abandono'] : ['outro', `${nome(e.carro)} abandonou`]));
    else if (e.nome === 'PENA' && e.tipo === 4 && e.segundos > 0 && e.segundos !== 255 && this.carros[e.carro]) add('outro', `${nome(e.carro)} foi punido em ${e.segundos} s`);
    else if (e.nome === 'FLBK') add('flashback', 'Flashback usado');
    else if (e.nome === 'RDFL') add('bandeira', 'Bandeira vermelha');
    else if (e.nome === 'SEND') this.finalizar();
  }

  #classificacao(dados) {
    const r = dados.carros[this.jogador];
    if (!r || !r.posicao) return;
    this.#fecharQuadro();
    this.sessao.resultado = {
      posicao: r.posicao, grid: r.grid, pontos: r.pontos, voltas: r.voltas, paradas: r.paradas,
      tempoTotal: r.tempoTotal, melhorVolta: r.melhorVolta, penalidadeSeg: r.penalidadeSeg,
    };
    this.sessao.classificacao = dados.carros.map((c, i) => c.posicao && {
      i, pos: c.posicao, nome: i === this.jogador ? 'Você' : nomePiloto(this.carros[i]?.part, i), eu: i === this.jogador, grid: c.grid, voltas: c.voltas, paradas: c.paradas,
      tempo: c.tempoTotal, melhor: c.melhorVolta, pena: c.penalidadeSeg, chegou: c.resultado === 3,
    }).filter(Boolean).sort((a, b) => a.pos - b.pos);
    const falta = ultimaVoltaQueFalta(this.sessao), linha = this.linhas.get(this.jogador);
    if (falta && linha?.numVolta === falta.numero && !linha.terminou && this.eu.volta) {
      this.#concluirJogador(linha, this.eu.volta, falta.tempo, voltaCompleta(linha.buffer.d, this.sessao.comprimento));
      linha.terminou = this.acabou = true;
    }
    this.finalizar();
  }

  finalizar() {
    if (!this.sessao || this.encerrada || !this.sessao.voltas.length) return;
    this.arm.salvarSessao(this.sessao);
    if (this.sessao.resultado) this.encerrada = this.acabou = true;
    this.emit('fim', this.sessao);
  }

  /** Todos os pacotes de um quadro chegam juntos; só então a amostra está completa. */
  #fecharQuadro() {
    const r = this.recebidos;
    if (this.congelada) {
      const { volta, tel } = this.eu;
      if (volta?.numVolta !== 1 || volta.resultado !== 2 || volta.tempoAtual > 3000 || !tel || tel.velocidade > 30) { r.clear(); return; }
      this.#recomecar();
    }
    // Depois do resultado o jogo pode passar o replay: não é mais você dirigindo.
    if (!this.encerrada && this.info && r.has(ID.volta) && r.has(ID.telemetria)) {
      for (let i = 0; i < this.carros.length; i++) if (this.carros[i]?.volta) this.#amostrar(i);
      if (ehCorrida(this.sessao.tipo)) this.#gravarLargada();
    }
    r.clear();
  }

  #recomecar() {
    this.encerrada = this.acabou = this.congelada = false;
    this.sessao.resultado = null;
    this.fora = null;
  }

  /** Percebe a saída de pista quando o carro já voltou, para o aviso não atrapalhar quem está corrigindo. */
  #vigiarPista(volta, tel) {
    const rodas = tel.superficie.filter(superficieFora).length, agora = this.tempoSessao;
    if (rodas >= 2 && !volta.statusBox) {
      this.fora ??= { ini: agora, d: volta.distancia, volta: volta.numVolta, rodas };
      Object.assign(this.fora, { ultimo: agora, rodas: Math.max(this.fora.rodas, rodas) });
    } else if (this.fora && agora - this.fora.ultimo > 600) {
      const { ini, ultimo, ...f } = this.fora;
      if (saiuMesmo(f.rodas, ultimo - ini)) this.saidaPista = { n: (this.saidaPista?.n ?? 0) + 1, ...f, ms: ultimo - ini };
      this.fora = null;
    }
  }

  #novaLinha(i, numVolta) {
    const linha = {
      numVolta, buffer: novoBuffer(i === this.jogador ? COLUNAS_JOGADOR : COLUNAS_RIVAL),
      invalida: false, box: false, sc: false, garagem: false, flashback: false, amarelas: [],
    };
    if (i === this.jogador) {
      this.#desfazerVoltas(numVolta);
      const { status, danos, volta, tel } = this.eu;
      Object.assign(linha, {
        tempIni: tel?.tempPneuInt.slice() ?? null, ersIni: status ? status.ersEnergia / 1e6 : null,
        tempSup: [0, 0, 0, 0], tempInt: [0, 0, 0, 0], tempFreioMax: [0, 0, 0, 0], nTemp: 0, ersMin: Infinity,
        desgasteIni: danos?.desgaste.slice() ?? null, combIni: status?.combustivel ?? null, posIni: volta?.posicao,
      });
    }
    this.linhas.set(i, linha);
    return linha;
  }

  #amostrar(i) {
    const { volta, tel } = this.carros[i];
    const souEu = i === this.jogador, fantasma = this.#ehFantasma(i);
    let linha = this.linhas.get(i);
    // O fantasma recomeça junto com você, sem contar volta: relógio que zera com a pista completa é volta terminada.
    if (fantasma && linha && volta.tempoAtual < (linha.buffer.t.at(-1) ?? 0) - 50 && voltaCompleta(linha.buffer.d, this.info.comprimento)) {
      this.#guardarFantasma(i, linha, linha.buffer.t.at(-1));
      linha = null;
    }
    if (linha?.terminou) {
      // Depois da chegada, o que vier não é volta nova: abrir outra apagaria a última.
      if (volta.resultado === 3 || (souEu && this.acabou)) return;
      linha = null;
    }

    if (linha && volta.numVolta === linha.numVolta + 1) {
      this.#concluir(i, linha, volta);
      this.linhas.delete(i);
      linha = null;
    } else if (linha && volta.numVolta < linha.numVolta) {
      linha = souEu ? this.#voltarNoTempo(volta) : null;
    } else if (linha && volta.numVolta !== linha.numVolta) linha = null;

    // Bandeirada: em alguns casos o número da volta não avança depois da última.
    if (linha && !fantasma && (volta.resultado === 3 || this.#zerouNaChegada(linha, volta))) {
      this.#concluir(i, linha, volta);
      linha.terminou = true;
      if (souEu && ehCorrida(this.sessao.tipo)) this.acabou = true;
      return;
    }
    if (volta.resultado !== 2 && !fantasma) return;
    if (souEu) this.#vigiarPista(volta, tel);
    linha ??= this.#novaLinha(i, volta.numVolta);
    const b = linha.buffer;

    // Tempo de volta que diminui = flashback ou volta reiniciada: descarta o que foi "desfeito".
    if (b.t.length && volta.tempoAtual < b.t[b.t.length - 1] - 50) {
      let n = b.t.length;
      while (n && b.t[n - 1] >= volta.tempoAtual) n--;
      for (const c in b) b[c].length = n;
      // Box e safety car só valem se aconteceram antes do ponto para onde se voltou.
      for (const marca of ['box', 'sc']) if (linha[`${marca}Em`] >= volta.tempoAtual) { linha[marca] = false; linha[`${marca}Em`] = undefined; }
      linha.amarelas = linha.amarelas.filter((a) => a.tIni < volta.tempoAtual).map((a) => ({ ...a, ate: Math.min(a.ate, volta.distancia), tFim: Math.min(a.tFim, volta.tempoAtual) }));
      if (souEu) { this.#desfazerEventos(volta); this.#avisarRetorno(volta); }
      if (n) linha.flashback = true;
      else { Object.assign(linha, { flashback: false, box: false, sc: false, garagem: false }); }
    }

    linha.invalida = volta.invalida === 1;
    if (volta.statusBox && !linha.box) { linha.box = true; linha.boxEm = volta.tempoAtual; }
    if (volta.statusPiloto === 0 || volta.statusPiloto === 3) linha.garagem = true;
    if (this.info.safetyCar === 1 || this.info.safetyCar === 2) { if (!linha.sc) linha.scEm = volta.tempoAtual; linha.sc = true; }
    if (volta.distancia < 0 || (b.d.length && volta.distancia <= b.d[b.d.length - 1])) return;

    if (souEu) {
      this.#marcarAmarela(linha, volta);
      const s = this.sessao, { status } = this.eu, aux = s.assistencias && status ? { ...s.assistencias, tracao: status.controleTracao, abs: status.abs } : null;
      if (linha.auxilios && aux && chaveAuxilios(aux) !== chaveAuxilios(linha.auxilios)) linha.auxiliosMudaram = true;
      if (aux) linha.auxilios = aux;
    }
    const amostra = { d: volta.distancia, t: volta.tempoAtual, v: tel.velocidade, acel: tel.acelerador, freio: tel.freio, marcha: tel.marcha };
    if (souEu) this.#completarAmostra(amostra, linha);
    for (const c in b) b[c].push(c in CASAS ? Number((amostra[c] ?? 0).toFixed(CASAS[c])) : amostra[c] ?? 0);
  }

  /** Guarda em que trecho da volta havia bandeira amarela: o tempo perdido ali não é erro de pilotagem. */
  #marcarAmarela(linha, volta) {
    const aberta = linha.amarelas.find((a) => a.aberta);
    if (this.eu.status?.bandeira !== 3) { if (aberta) aberta.aberta = false; return; }
    if (aberta) Object.assign(aberta, { ate: volta.distancia, tFim: volta.tempoAtual });
    else linha.amarelas.push({ de: volta.distancia, ate: volta.distancia, tIni: volta.tempoAtual, tFim: volta.tempoAtual, aberta: true });
  }

  /** Na última volta o cronômetro pode zerar antes de o jogo dizer que você terminou. */
  #zerouNaChegada({ buffer: b, numVolta }, volta) {
    const t = b.t.at(-1) ?? 0;
    return ehCorrida(this.sessao.tipo) && numVolta === this.sessao.totalVoltas && volta.tempoAtual < t - 50
      && voltaCompleta(b.d, this.info.comprimento) && Math.abs(volta.ultimaVolta - t) < 1500;
  }

  #completarAmostra(a, linha) {
    const { mov, tel, tel2, status, danos } = this.eu;
    if (danos) danos.desgaste.forEach((x, i) => { a[`gasto${i}`] = x; });
    const ex = this.movEx;
    a.vol = tel.volante;
    a.rpm = tel.rpm;
    if (mov) { a.x = mov.x; a.z = mov.z; a.gLat = mov.gLat; a.gLon = mov.gLon; }
    a.asa = tel.drs || tel2?.aeroModo ? 1 : 0;
    a.ers = (status?.ersEnergia ?? 0) / 1e6;
    a.modo = status?.ersModo ?? 0;
    if (ex) {
      const abs = (k, r) => Math.abs(ex[k][r]);
      a.escT = (abs('anguloDeriva', 0) + abs('anguloDeriva', 1)) / 2;
      a.escF = (abs('anguloDeriva', 2) + abs('anguloDeriva', 3)) / 2;
      a.desT = Math.max(abs('deslizamento', 0), abs('deslizamento', 1));
      a.desF = Math.max(abs('deslizamento', 2), abs('deslizamento', 3));
    }
    a.fora = tel.superficie.filter(superficieFora).length;
    a.zebra = tel.superficie.filter((s) => s === 1 || s === 11).length;
    for (let r = 0; r < 4; r++) {
      linha.tempSup[r] += tel.tempPneuSup[r];
      linha.tempInt[r] += tel.tempPneuInt[r];
      linha.tempFreioMax[r] = Math.max(linha.tempFreioMax[r], tel.tempFreios[r]);
    }
    linha.nTemp++;
    linha.ersMin = Math.min(linha.ersMin, a.ers);
  }

  #desfazerEventos({ numVolta, distancia }) {
    this.sessao.eventos = this.sessao.eventos.filter((e) => e.tipo === 'flashback' || e.volta < numVolta || (e.volta === numVolta && e.d <= distancia));
  }

  /** Voltas gravadas que o jogador está refazendo: voltou no tempo, ou reiniciou a sessão. */
  #desfazerVoltas(numVolta) {
    const s = this.sessao;
    const desfeitas = s.voltas.filter((v) => v.numero >= numVolta);
    if (!desfeitas.length) return;
    for (const v of desfeitas) this.arm.apagarVolta(s.id, v.numero);
    s.voltas = s.voltas.filter((v) => v.numero < numVolta);
    this.arm.salvarSessao(s);
  }

  #avisarRetorno(volta) {
    this.retornos++;
    this.fora = null;
    this.emit('retorno', { sessao: this.sessao, volta: volta.numVolta });
  }

  /** Flashback que atravessou a linha de chegada: reabre a volta anterior. */
  #voltarNoTempo(volta) {
    this.#desfazerVoltas(volta.numVolta);
    this.#desfazerEventos(volta);
    const ant = this.voltaAnterior;
    // Com a volta anterior em mãos, o aviso sai logo adiante, ao cortar o trecho desfeito dela.
    if (ant?.numVolta !== volta.numVolta) { this.#avisarRetorno(volta); return null; }
    ant.flashback = true;
    this.linhas.set(this.jogador, ant);
    return ant;
  }

  #concluir(i, linha, volta) {
    const b = linha.buffer;
    const completa = voltaCompleta(b.d, this.info.comprimento);
    // O jogo atualiza a última volta no mesmo quadro; se não bater com o cronômetro, vale o cronômetro.
    const cronometro = b.t[b.t.length - 1] ?? 0;
    const tempo = Math.abs(volta.ultimaVolta - cronometro) < 1500 ? volta.ultimaVolta : cronometro;
    if (i === this.jogador) this.#concluirJogador(linha, volta, tempo, completa);
    else this.#concluirRival(i, linha, volta, tempo, completa);
  }

  #concluirRival(i, linha, volta, tempo, completa) {
    const { part, status, danos } = this.carros[i];
    if (!tempo) return;
    if (this.#ehFantasma(i)) { if (completa) this.#guardarFantasma(i, linha, tempo); return; }
    const s = this.sessao;
    const r = (s.rivais[i] ??= { nome: nomePiloto(part, i), voltas: [] });
    const nomeAtual = nomePiloto(part, i);
    // No online, quem entra pode ocupar o lugar de quem saiu: a melhor volta guardada era do outro.
    if (r.nome !== nomeAtual) delete r.melhor;
    r.nome = nomeAtual;
    r.ia = part?.ia === 1;
    this.ultimasRivais.set(i, { nome: r.nome, volta: linha.numVolta, tempo, buffer: linha.buffer, usavel: completa && !linha.box && !linha.sc && !linha.garagem });
    r.voltas = r.voltas.filter((v) => v.n < linha.numVolta);
    r.voltas.push({
      n: linha.numVolta, tempo, pos: volta.posicao, composto: status?.compostoVisual, idade: status?.idadePneu, box: linha.box, sc: linha.sc, completa,
      desgaste: (danos && arred(Math.max(...danos.desgaste), 2)) || null, // zerado = telemetria restrita no online
    });
    r.radar = Math.max(r.radar ?? 0, arred(volta.velMaxRadar, 1) ?? 0);
    const limpa = completa && !linha.invalida && !linha.box && !linha.garagem && !(ehCorrida(s.tipo) && linha.numVolta === 1);
    if (limpa && !s.contraRelogio && !linha.sc && tempo < (r.melhor?.tempo ?? Infinity)) {
      r.melhor = { volta: linha.numVolta, tempo };
      this.arm.salvarVolta(s.id, `carro${i}`, linha.buffer);
    }
    if (limpa && tempo < this.melhorRival) {
      this.melhorRival = tempo;
      s.rivalMelhor = { nome: r.nome, volta: linha.numVolta, tempo };
      this.arm.salvarVolta(s.id, 'rival', linha.buffer);
    }
  }

  #concluirJogador(linha, volta, tempo, completa) {
    const s = this.sessao;
    const { status, danos, acerto } = this.eu;
    const n = linha.nTemp || 1;
    // Os tempos de setor da volta que acabou já foram zerados no pacote novo: usa os últimos vistos.
    const [s1, s2] = this.setores?.volta === linha.numVolta ? [this.setores.s1, this.setores.s2] : [0, 0];
    const registro = {
      numero: linha.numVolta, tempo, s1, s2, s3: s1 && s2 ? tempo - s1 - s2 : 0,
      valida: !linha.invalida, completa, box: linha.box, garagem: linha.garagem, sc: linha.sc, flashback: linha.flashback,
      amarelas: linha.amarelas.filter((a) => a.tFim - a.tIni >= AMARELA_MINIMA).map((a) => [Math.round(a.de), Math.round(a.ate)]),
      largada: ehCorrida(s.tipo) && linha.numVolta === 1,
      composto: linha.composto ?? status?.compostoVisual, idadePneu: linha.idadePneu ?? status?.idadePneu,
      desgasteIni: linha.desgasteIni?.map((x) => arred(x, 2)) ?? null,
      desgasteFim: danos?.desgaste.map((x) => arred(x, 2)) ?? null,
      combIni: arred(linha.combIni, 2), combFim: arred(status?.combustivel, 2), voltasCombustivel: arred(status?.voltasCombustivel, 2),
      tempIni: linha.tempIni, ersIni: arred(linha.ersIni, 2),
      ersFim: arred((status?.ersEnergia ?? 0) / 1e6, 2), ersMin: Number.isFinite(linha.ersMin) ? arred(linha.ersMin, 2) : null,
      tempSup: linha.tempSup.map((x) => arred(x / n, 1)), tempInt: linha.tempInt.map((x) => arred(x / n, 1)),
      tempFreioMax: linha.tempFreioMax, posIni: linha.posIni, posicao: volta.posicao,
      velMax: linha.buffer.v.reduce((a, b) => Math.max(a, b), 0), radar: arred(volta.velMaxRadar, 1),
      gapFrente: setorMs(volta.frenteMin, volta.frenteMs), gapLider: setorMs(volta.liderMin, volta.liderMs),
      clima: this.info.clima, tempPista: this.info.tempPista,
      auxilios: linha.auxilios ?? null, auxiliosMudaram: linha.auxiliosMudaram,
      danos: danos && { asaD: Math.max(danos.asaDE, danos.asaDD), asaT: danos.asaT, assoalho: danos.assoalho, difusor: danos.difusor, lateral: danos.lateral },
      acerto: acerto?.asaDianteira || acerto?.pressaoFreio ? arredondarAcerto(acerto) : null,
    };
    if (!tempo) return;
    s.voltas = s.voltas.filter((v) => v.numero !== registro.numero);
    s.voltas.push(registro);
    s.voltas.sort((a, b) => a.numero - b.numero);
    this.voltaAnterior = linha;
    if (ehCorrida(s.tipo)) this.#guardarVizinhos(registro, volta.posicao);
    this.arm.salvarVolta(s.id, registro.numero, linha.buffer);
    this.arm.salvarSessao(s);
    this.emit('volta', { sessao: s, volta: registro, amostras: linha.buffer });
  }

  /** Última volta de quem está logo à frente e logo atrás: mostra onde atacar e onde defender. */
  #guardarVizinhos(registro, posicao) {
    const s = this.sessao;
    s.vizinhos = { minha: registro.numero };
    for (const [lado, alvo] of [['frente', posicao - 1], ['tras', posicao + 1]]) {
      const i = this.carros.findIndex((c, k) => k !== this.jogador && c?.volta?.posicao === alvo && c.volta.resultado >= 2);
      const u = this.ultimasRivais.get(i);
      if (!u?.usavel || registro.numero - u.volta > 1) continue;
      this.arm.salvarVolta(s.id, lado, u.buffer);
      s.vizinhos[lado] = { nome: u.nome, volta: u.volta, tempo: u.tempo };
    }
  }

  /** Os primeiros segundos da corrida, inclusive antes da linha (que a volta 1 não cobre). */
  #gravarLargada() {
    const { volta, tel } = this.eu;
    if (!volta || !tel || volta.numVolta !== 1 || volta.resultado !== 2) return;
    const t = volta.tempoAtual;
    let L = this.largada;
    if (L?.salva && t >= L.b.t.at(-1)) return;
    if (L && t > 3000 && t < L.b.t.at(-1)) {
      // Voltou no tempo sem refazer a largada: tira só o trecho desfeito.
      const n = L.b.t.findIndex((x) => x >= t);
      for (const c in L.b) L.b[c].length = n;
    }
    // Relógio que volta ao começo = largada reiniciada.
    if (!L || t < (L.b.t.at(-1) ?? 0)) {
      if (t > 3000 || tel.velocidade > 30) return; // o app abriu com a corrida já andando
      L = this.largada = { b: novoBuffer(COLUNAS_LARGADA), rivais: new Map(), grid: volta.grid || volta.posicao, salva: false };
    }
    if (t > JANELA_LARGADA) {
      this.arm.salvarVolta(this.sessao.id, 'largada', L.b);
      this.sessao.largada = { grid: L.grid, rivais100: [...L.rivais.values()].filter((r) => r.t100).map((r) => r.t100 - r.t0) };
      L.salva = true;
      return;
    }
    const ex = this.movEx;
    const amostra = { t, v: tel.velocidade, acel: arred(tel.acelerador, 2), desT: ex ? arred(Math.max(Math.abs(ex.deslizamento[0]), Math.abs(ex.deslizamento[1])), 3) : 0, pos: volta.posicao, d: Math.round(volta.distancia) };
    for (const c in L.b) L.b[c].push(amostra[c]);
    this.carros.forEach((c, i) => {
      if (i === this.jogador || !c?.tel || !c.volta || c.volta.resultado !== 2) return;
      const r = L.rivais.get(i) ?? L.rivais.set(i, {}).get(i);
      if (r.t0 === undefined && c.tel.velocidade >= 3) r.t0 = t;
      if (r.t0 !== undefined && !r.t100 && c.tel.velocidade >= 100) r.t100 = t;
    });
  }

  /** Guarda setores e o pneu em uso, que mudam na virada da volta. */
  #observar() {
    const { volta, status, danos } = this.eu;
    if (!volta) return;
    if (status && this.sessao) Object.assign(this.sessao, { tracao: status.controleTracao, abs: status.abs, rpmMax: status.rpmMax });
    const s1 = setorMs(volta.s1min, volta.s1ms);
    const s2 = setorMs(volta.s2min, volta.s2ms);
    if (volta.setor === 2 && s1 && s2) this.setores = { volta: volta.numVolta, s1, s2 };
    const linha = this.linhas.get(this.jogador);
    if (!linha || !status || linha.numVolta !== volta.numVolta) return;
    // Em pistas com o box depois da linha, a troca acontece já na volta nova: vale o pneu com que ela foi corrida.
    if (linha.composto !== undefined && volta.distancia > this.info.comprimento / 2) return;
    linha.composto = status.compostoVisual;
    linha.idadePneu = status.idadePneu;
    if (danos && linha.desgasteIni && danos.desgaste[0] < linha.desgasteIni[0] - 1) linha.desgasteIni = danos.desgaste.slice();
  }
}

/** O resultado conta uma volta a mais do que as gravadas: o tempo dela sai do tempo total da corrida. */
export function ultimaVoltaQueFalta({ voltas, resultado: r, totalVoltas }) {
  if (!r?.tempoTotal || r.voltas !== totalVoltas || voltas.length !== r.voltas - 1 || voltas.some((v, i) => v.numero !== i + 1)) return null;
  const tempo = Math.round(r.tempoTotal * 1000) - voltas.reduce((a, v) => a + v.tempo, 0);
  const normal = Math.min(...voltas.map((v) => v.tempo));
  return tempo > normal * 0.95 && tempo < normal * 2 ? { numero: r.voltas, tempo } : null;
}

function arredondarAcerto(a) {
  return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, arred(v, 2)]));
}
