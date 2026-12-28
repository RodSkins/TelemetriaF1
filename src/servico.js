// Junta gravação e análises: é o que o servidor e o modo ao vivo consultam.
import { PASSO, descreverCurvas, detectarCurvas, reamostrar } from './analise/curvas.js';
import { compararVoltas, medirCurva, prioridades, resumoRadio, voltaIdeal } from './analise/voltas.js';
import { CAMPOS, acertoBase, chaveAcerto, compararAcertos, sugerirAcerto, testeAB } from './analise/acerto.js';
import { ajustarAosRivais, alertasClima, calcularCombustivel, janelaDeParada, opcoesDeParada, planoClima, undercut, medirDegradacao, medirPerdaBox, planejar, planejarComMudanca, posicaoAposParada, regraDoisCompostos } from './analise/estrategia.js';
import { analisarCorrida, analisarLargada } from './analise/corrida.js';
import { analisarTecnica } from './analise/tecnica.js';
import { assistencias, constancia, dificuldadeDe, nivelIA, preparoVolta } from './analise/piloto.js';
import { Engenheiro, relatorio } from './analise/engenheiro.js';
import { resumoRivais, ritmoRecente, tabelaRivais } from './analise/rivais.js';
import { GuiaEnergia, planoEnergia } from './analise/energia.js';
import { CLIMAS, PISTAS, SESSOES, ehCorrida, ehPneuDeChuva, nomeComposto, nomePiloto } from './constantes.js';
import { mediana } from './analise/util.js';
import { voltaCompleta } from './gravador.js';

const MAX_VOLTAS_ANALISE = 12;

export class Servico {
  constructor(arm, gravador) {
    this.arm = arm;
    this.gravador = gravador;
    this.cache = new Map();
    this.ultimoDebrief = null;
    this.estrategiaCache = null;
    this.engenheiro = new Engenheiro();
    this.planoRadio = null;
    this.energiaCache = null;
    gravador.on('volta', ({ sessao, volta }) => {
      this.cache.delete(`${sessao.id}/${volta.numero}`);
      for (const nome of ['rival', 'frente', 'tras']) this.cache.delete(`${sessao.id}/${nome}`);
      this.refAoVivo = null;
      this.energiaCache = null;
    });
    gravador.on('retorno', () => { this.refAoVivo = null; });
    gravador.on('sessao', (s) => {
      this.refAoVivo = null; this.ultimoDebrief = null;
      // A dificuldade costuma ser a mesma de uma corrida para a outra: vale a última informada.
      const { dificuldade } = arm.lerPreferencias();
      if (dificuldade != null && s.dificuldadeInformada === undefined && this.#contraIA(s)) s.dificuldadeInformada = dificuldade;
    });
  }

  #contraIA(s) { return !s.online && !s.contraRelogio; }

  dificuldade(id) {
    const s = this.sessao(id);
    if (!s) return null;
    return { sessaoId: s.id, atual: dificuldadeDe(s), doJogo: Boolean(s.dificuldadeIA), vale: this.#contraIA(s) };
  }

  /** O piloto diz em que dificuldade joga, quando o jogo não informa. Vale para esta sessão e para as próximas. */
  informarDificuldade(id, valor) {
    if (!Number.isInteger(valor) || valor < 0 || valor > 110) throw new Error('A dificuldade vai de 0 a 110');
    const s = this.sessao(id);
    if (!s) throw new Error('Sessão não encontrada');
    s.dificuldadeInformada = valor;
    if (s.voltas.length) this.arm.salvarSessao(s); // sem voltas, ela é salva junto com a primeira
    this.arm.salvarPreferencias({ ...this.arm.lerPreferencias(), dificuldade: valor });
    return this.dificuldade(id);
  }

  /** Mapa com as curvas numeradas e como reconhecer cada uma. */
  mapaDaSessao(id) {
    const s = this.sessao(id);
    if (!s) return null;
    const mapa = this.mapa(s);
    if (!mapa) return { sessaoId: id, vazio: 'Complete uma volta inteira nesta pista para o app desenhar o mapa.' };
    const sobre = descreverCurvas(mapa);
    return { sessaoId: id, pista: s.nomePista, passo: PASSO, mapa: { ...mapa, curvas: mapa.curvas.map((c, i) => ({ ...c, ...sobre[i] })) } };
  }

  sessao(id) {
    const viva = this.gravador.sessao;
    if (viva && viva.id === id && viva.pista !== undefined) return viva;
    return this.arm.lerSessao(id);
  }

  sessoes() {
    const g = this.gravador, viva = g.sessao;
    const agora = viva?.pista !== undefined && g.recebendo && !viva.resultado;
    // A sessão aberta entra desde o começo: no disco ela só aparece quando a primeira volta termina.
    const lista = this.arm.listarSessoes().filter((s) => s.pista !== undefined && !(agora && s.id === viva.id));
    if (agora) lista.unshift(viva);
    return lista.map((s) => {
      const limpas = s.voltas.filter((v) => this.limpa(v));
      return {
        id: s.id, inicio: s.inicio, pista: s.nomePista, tipo: SESSOES[s.tipo] ?? 'Sessão', corrida: ehCorrida(s.tipo), voltas: s.voltas.length,
        melhor: limpas.length ? Math.min(...limpas.map((v) => v.tempo)) : null, posicao: s.resultado?.posicao ?? null, online: Boolean(s.online), tamanho: this.arm.tamanho(s.id), aoVivo: agora && s.id === viva.id,
      };
    });
  }

  apagarSessoes(ids) {
    if (!Array.isArray(ids) || !ids.length) throw new Error('Nenhuma sessão escolhida');
    const g = this.gravador, atual = ids.includes(g.sessao?.id);
    if (atual && g.recebendo) throw new Error('Esta sessão ainda está aberta no jogo. Saia dela para poder apagar');
    if (atual) g.esquecer(); // senão ela seria salva de novo ao fechar o app
    for (const id of ids) {
      this.arm.apagarSessao(id);
      for (const k of this.cache.keys()) if (k.startsWith(`${id}/`)) this.cache.delete(k);
    }
    this.refAoVivo = this.energiaCache = null;
  }

  limpa(v) { return v.completa && v.valida && !v.box && !v.garagem && !v.sc && !v.largada; }

  grade(sessao, nome) {
    const chave = `${sessao.id}/${nome}`;
    if (this.cache.has(chave)) return this.cache.get(chave);
    const amostras = this.arm.lerVolta(sessao.id, nome);
    if (!amostras || !voltaCompleta(amostras.d, sessao.comprimento)) return null;
    const tempo = nome === 'rival' ? sessao.rivalMelhor?.tempo : sessao.vizinhos?.[nome]?.tempo ?? sessao.voltas.find((v) => v.numero === Number(nome))?.tempo;
    const g = reamostrar(amostras, sessao.comprimento, tempo);
    g.cambioAutomatico = sessao.assistencias?.cambio === 3;
    this.cache.set(chave, g);
    if (this.cache.size > 80) this.cache.delete(this.cache.keys().next().value);
    return g;
  }

  /** Mapa de curvas da pista: criado uma vez, a partir da melhor volta sem sair da pista, e depois fixo. */
  mapa(sessao) {
    const salvo = this.arm.lerPista(sessao.pista);
    if (salvo && Math.abs(salvo.comprimento - sessao.comprimento) < 50) return salvo;
    const candidatas = sessao.voltas.filter((v) => v.completa && !v.box).sort((a, b) => b.valida - a.valida || a.tempo - b.tempo);
    for (const v of candidatas) {
      const g = this.grade(sessao, v.numero);
      if (!g?.x) continue;
      const mapa = detectarCurvas(g);
      if (!mapa) continue;
      mapa.oficiais = PISTAS[sessao.pista]?.[1] ?? null;
      // O desenho da pista vai junto para o mapa na tela.
      mapa.tracado = { x: g.x.map(Math.round), z: g.z.map((z) => Math.round(mapa.espelhado ? -z : z)) };
      if (v.valida && !g.fora.some((f) => f >= 3)) this.arm.salvarPista(sessao.pista, mapa);
      return mapa;
    }
    return null;
  }

  renomearCurva(pista, n, nome) {
    const mapa = this.arm.lerPista(pista);
    const curva = mapa?.curvas.find((c) => c.n === n);
    if (!curva) throw new Error('Curva não encontrada');
    curva.nome = nome.trim().slice(0, 40) || `Curva ${n}`;
    this.arm.salvarPista(pista, mapa);
  }

  recalcularCurvas(pista) { this.arm.apagarPista(pista); }

  /** Sua melhor volta nesta pista em todas as sessões, com o mesmo tipo de carro e de piso. */
  melhorHistorica(sessao, molhado) {
    let melhor = null;
    for (const s of this.arm.listarSessoes()) {
      if (s.pista !== sessao.pista || s.formula !== sessao.formula) continue;
      for (const v of s.voltas) {
        if (this.limpa(v) && ehPneuDeChuva(v.composto) === molhado && (!melhor || v.tempo < melhor.volta.tempo)) melhor = { sessao: s, volta: v };
      }
    }
    return melhor;
  }

  /**
   * Referência da comparação. 'auto' usa o adversário mais rápido se ele for melhor que você;
   * senão, a sua volta ideal (o melhor de cada trecho).
   */
  referencia(sessao, mapa, tipo, volta) {
    const molhado = ehPneuDeChuva(volta.composto);
    const rival = () => {
      const g = sessao.rivalMelhor && this.grade(sessao, 'rival');
      return g && { tipo: 'rival', nome: `${sessao.rivalMelhor.nome} (volta ${sessao.rivalMelhor.volta})`, tempo: sessao.rivalMelhor.tempo, grade: g };
    };
    const historica = () => {
      const h = this.melhorHistorica(sessao, molhado);
      const g = h && this.grade(h.sessao, h.volta.numero);
      return g && {
        tipo: 'historica', tempo: h.volta.tempo, grade: g,
        nome: h.sessao.id === sessao.id ? `Sua melhor volta (volta ${h.volta.numero})` : `Seu recorde na pista (${new Date(h.sessao.inicio).toLocaleDateString('pt-BR')})`,
      };
    };
    const ideal = () => {
      const limpas = this.voltasLimpas(sessao, molhado);
      if (limpas.length < 2) return null;
      const grades = limpas.map((v) => this.grade(sessao, v.numero)).filter(Boolean);
      if (grades.length < 2) return null;
      const i = voltaIdeal(grades, mapa);
      const base = grades.reduce((a, b) => (b.tempo < a.tempo ? b : a));
      return { tipo: 'ideal', nome: 'Sua volta ideal (melhor de cada trecho)', tempo: i.tempo, grade: base, refDe: i.refDe };
    };
    if (tipo === 'frente' || tipo === 'tras') {
      const viz = sessao.vizinhos?.[tipo];
      const g = viz && this.grade(sessao, tipo);
      return g && { tipo, nome: `${viz.nome}, ${tipo === 'frente' ? 'à sua frente' : 'atrás de você'} (volta ${viz.volta})`, tempo: viz.tempo, grade: g };
    }
    if (tipo === 'rival') return rival();
    if (tipo === 'historica') return historica();
    if (tipo === 'ideal') return ideal();
    const r = rival();
    const h = historica();
    // Sem os pedais dele não dá para dizer o que fazer diferente: aí vale mais a sua própria volta ideal.
    if (r && !r.grade.semPedais && (!h || r.tempo < h.tempo)) return r;
    return ideal() ?? h ?? r;
  }

  voltasLimpas(sessao, molhado) {
    return sessao.voltas.filter((v) => this.limpa(v) && ehPneuDeChuva(v.composto) === molhado);
  }

  analise(id, { volta: numero, ref: tipoRef = 'auto' } = {}) {
    const s = this.sessao(id);
    if (!s) return null;
    const mapa = this.mapa(s);
    const base = { sessao: resumoSessao(s), voltas: s.voltas.map((v) => ({ ...v, nomeComposto: nomeComposto(v.composto), limpa: this.limpa(v) })) };
    const comparaveis = s.voltas.filter((v) => v.completa);
    if (!mapa || !comparaveis.length) return { ...base, vazio: 'Complete uma volta inteira sem passar pelo box para liberar a análise.' };

    const limpas = comparaveis.filter((v) => this.limpa(v));
    const volta = comparaveis.find((v) => v.numero === Number(numero)) ?? (limpas.length ? limpas : comparaveis).reduce((a, b) => (b.tempo < a.tempo ? b : a));
    const g = this.grade(s, volta.numero);
    const ref = this.referencia(s, mapa, tipoRef, volta) ?? this.referencia(s, mapa, 'auto', volta);
    const refs = {
      rival: Boolean(s.rivalMelhor), historica: Boolean(this.melhorHistorica(s, ehPneuDeChuva(volta.composto))),
      ideal: this.voltasLimpas(s, ehPneuDeChuva(volta.composto)).length >= 2,
      frente: Boolean(s.vizinhos?.frente), tras: Boolean(s.vizinhos?.tras),
    };
    const comum = { ...base, mapa, volta: volta.numero, referencias: refs };
    if (!g || !ref) return { ...comum, vazio: 'Falta uma segunda volta limpa para ter com o que comparar.' };

    const comparacao = compararVoltas(g, ref.grade, mapa, ref.refDe);
    const recentes = this.voltasLimpas(s, ehPneuDeChuva(volta.composto)).slice(-MAX_VOLTAS_ANALISE);
    const comps = recentes.map((v) => this.grade(s, v.numero)).filter(Boolean).map((x) => compararVoltas(x, ref.grade, mapa, ref.refDe));
    const colunas = (x) => ({ t: x.t.map(Math.round), v: x.v.map(Math.round), acel: x.semPedais ? x.acel.map(() => null) : x.acel, freio: x.semPedais ? x.freio.map(() => null) : x.freio, marcha: x.marcha });
    const ideal = tipoRef === 'ideal' || ref.tipo === 'ideal' ? ref : this.referencia(s, mapa, 'ideal', volta);
    return {
      ...comum, passo: PASSO,
      referencia: { tipo: ref.tipo, nome: ref.nome, tempo: ref.tempo },
      comparacao, prioridades: prioridades(comps.length ? comps : [comparacao], mapa),
      ideal: ideal?.tempo ?? null,
      graficos: { voce: colunas(g), ref: colunas(ref.grade), refNome: ref.tipo === 'ideal' ? 'Sua melhor volta' : ref.nome },
    };
  }

  acerto(id) {
    const s = this.sessao(id);
    if (!s) return null;
    const mapa = this.mapa(s);
    const completas = s.voltas.filter((v) => v.completa && !v.box && !v.garagem && !v.sc && !v.largada);
    const atual = this.gravador.sessao?.id === id && this.gravador.eu.acerto?.pressaoFreio ? this.gravador.eu.acerto : null;
    const ultimo = s.voltas.findLast((v) => v.acerto)?.acerto ?? atual;
    const chave = chaveAcerto(ultimo);
    const comEsse = completas.filter((v) => chaveAcerto(v.acerto) === chave).slice(-MAX_VOLTAS_ANALISE);
    const medidas = !mapa ? [] : comEsse.map((v) => this.grade(s, v.numero)).filter((g) => g?.desF)
      .map((g) => mapa.curvas.map((c) => ({ curva: c.n, medida: medirCurva(g, c) })));
    const diag = sugerirAcerto({ voltas: comEsse, medidas, acerto: ultimo, radarRivais: Object.values(s.rivais).map((r) => r.radar) });
    const historico = this.arm.listarSessoes().filter((x) => x.pista === s.pista && x.formula === s.formula).sort((x, y) => x.inicio - y.inicio)
      .flatMap((x) => x.voltas.filter((v) => this.limpa(v)).map((v) => ({ ...v, nomeSessao: `${SESSOES[x.tipo] ?? 'Sessão'} de ${new Date(x.inicio).toLocaleDateString('pt-BR')}` })));
    const molhado = s.voltas.length ? ehPneuDeChuva(s.voltas.at(-1).composto) : s.clima >= 3;
    return {
      sessao: resumoSessao(s), campos: CAMPOS, atual: ultimo, base: acertoBase(s.pista, molhado), molhado, carro2026: s.formula === 13,
      voltasAvaliadas: comEsse.length, parcFerme: Boolean(s.parcFerme) && ehCorrida(s.tipo), ...diag, comparacao: compararAcertos(historico), testeAB: testeAB(historico),
    };
  }

  corrida(id) {
    const s = this.sessao(id);
    if (!s) return null;
    const mapa = this.mapa(s);
    const comps = new Map();
    if (mapa) for (const v of s.voltas) {
      if (!v.completa || v.box || v.sc) continue;
      const g = this.grade(s, v.numero);
      const limpas = this.voltasLimpas(s, ehPneuDeChuva(v.composto));
      const melhor = limpas.length ? limpas.reduce((a, b) => (b.tempo < a.tempo ? b : a)) : null;
      const r = melhor && this.grade(s, melhor.numero);
      if (g && r) comps.set(v.numero, compararVoltas(g, r, mapa));
    }
    return {
      sessao: resumoSessao(s), resultado: s.resultado, eventos: s.eventos,
      voltas: s.voltas.map((v) => ({ numero: v.numero, tempo: v.tempo, posicao: v.posicao, box: v.box, sc: v.sc, largada: v.largada, composto: v.composto, nomeComposto: nomeComposto(v.composto), desgaste: v.desgasteFim && Math.max(...v.desgasteFim) })),
      ...analisarCorrida(s, comps, mapa, medirPerdaBox(s)),
      largada: s.largada ? analisarLargada(this.arm.lerVolta(s.id, 'largada'), s.largada, mapa) : null,
      duelos: this.duelos(s, mapa),
    };
  }

  /** Você contra o carro logo à frente e o logo atrás, na última volta de cada um. */
  duelos(s, mapa) {
    const viz = s.vizinhos;
    const minha = viz && s.voltas.find((v) => v.numero === viz.minha);
    const g = mapa && minha?.completa && !minha.box ? this.grade(s, minha.numero) : null;
    if (!g) return [];
    const seg = (ms) => (Math.abs(ms) / 1000).toFixed(2).replace('.', ',');
    const vMax = (x) => Math.round(x.v.reduce((a, b) => Math.max(a, b), 0));
    return ['frente', 'tras'].flatMap((lado) => {
      const r = viz[lado] && this.grade(s, lado);
      if (!r) return [];
      const trechos = compararVoltas(g, r, mapa).trechos.map((t) => ({ n: t.n, nome: t.nome, dif: t.perda }));
      const ganha = trechos.filter((t) => t.dif <= -40).sort((a, b) => a.dif - b.dif).slice(0, 2);
      const perde = trechos.filter((t) => t.dif >= 40).sort((a, b) => b.dif - a.dif).slice(0, 2);
      const reta = { voce: vMax(g), ele: vMax(r) };
      const conselho = lado === 'frente'
        ? ganha.length ? `Você é ${seg(ganha[0].dif)} s mais rápido na ${ganha[0].nome}. Saia colado dali e ataque na freada seguinte.`
          : reta.voce - reta.ele >= 4 ? `Você chega ${reta.voce - reta.ele} km/h mais rápido no fim da reta: ataque na freada.` : 'Ele é igual ou mais rápido em todos os trechos. Siga de perto e espere um erro ou a parada.'
        : perde.length ? `Ele ganha ${seg(perde[0].dif)} s na ${perde[0].nome}. Proteja o lado de dentro na freada seguinte.`
          : 'Você é igual ou mais rápido em todos os trechos. Mantenha o ritmo e não defenda sem precisar.';
      return [{ lado, ...viz[lado], meuTempo: minha.tempo, minhaVolta: minha.numero, ganha, perde, reta, conselho }];
    });
  }

  /** Como você pilota: técnica de pedal e câmbio, preparo da volta rápida, nível da IA e assistências. */
  pilotagem(id, { volta: numero } = {}) {
    const s = this.sessao(id);
    if (!s) return null;
    const corrida = ehCorrida(s.tipo);
    const mapa = this.mapa(s);
    const limpas = s.voltas.filter((v) => this.limpa(v));
    const completas = s.voltas.filter((v) => v.completa && !v.box);
    const candidatas = limpas.length ? limpas : completas;
    const v = completas.find((x) => x.numero === Number(numero)) ?? (candidatas.length ? candidatas.reduce((a, b) => (b.tempo < a.tempo ? b : a)) : null);
    let tecnica = null, referencia = null;
    const g = mapa && v ? this.grade(s, v.numero) : null;
    if (g) {
      const ref = this.referencia(s, mapa, 'auto', v);
      const outra = ref && ref.grade !== g && ref.tipo !== 'ideal' && !ref.grade.semPedais ? ref : null;
      referencia = outra?.nome ?? null;
      tecnica = analisarTecnica(g, mapa, { ref: outra?.grade, rpmMax: s.rpmMax, cambioAutomatico: s.assistencias?.cambio === 3 });
    }
    const todas = s.voltas.filter((x) => x.completa && !x.box && !x.sc && !x.largada);
    return {
      sessao: resumoSessao(s), volta: v?.numero ?? null, tempo: v?.tempo ?? null, referencia, tecnica,
      voltas: completas.map((x) => ({ numero: x.numero, tempo: x.tempo })),
      preparo: corrida ? null : preparoVolta(v),
      dificuldade: this.dificuldade(s.id), ia: nivelIA(s, limpas.map((x) => x.tempo), corrida),
      assistencias: assistencias({ ...s.assistencias, tracao: s.tracao, abs: s.abs }, constancia(limpas.map((x) => x.tempo)), todas.length ? todas.filter((x) => !x.valida).length / todas.length : 0),
    };
  }

/** Está acontecendo agora? */
  #viva(s) { return this.gravador.sessao?.id === s.id && !s.resultado && Boolean(this.gravador.eu.volta); }

  /** Voltas de combustível além do fim da corrida. O consumo medido vale mais que o número do jogo. */
  margemCombustivel(s) {
    const { status, volta } = this.gravador.eu;
    if (!status || !volta || !s.totalVoltas || !ehCorrida(s.tipo)) return null;
    const restantes = s.totalVoltas - volta.numVolta + 1 - Math.max(0, volta.distancia) / s.comprimento;
    const porVolta = calcularCombustivel(s.voltas, 1)?.porVolta;
    if (porVolta && status.combustivel > 0) return status.combustivel / porVolta - restantes;
    return status.voltasCombustivel;
  }

  rivais(id) {
    const s = this.sessao(id);
    if (!s) return null;
    const viva = this.#viva(s);
    return { sessao: resumoSessao(s), online: Boolean(s.online), aoVivo: viva, tabela: viva ? tabelaRivais(this.gravador.carros, this.gravador.jogador, s) : null, resumo: viva ? null : resumoRivais(s) };
  }

  /** Plano de energia com as suas últimas voltas; ao vivo na corrida, reparte a carga que resta. */
  energia(s) {
    const viva = this.#viva(s), corrida = ehCorrida(s.tipo);
    const { status, volta } = this.gravador.eu;
    const chave = `${s.id}/${s.voltas.length}/${viva}`;
    if (this.energiaCache?.chave === chave) return this.energiaCache.plano;
    const mapa = this.mapa(s);
    const grades = mapa ? s.voltas.filter((v) => v.completa && !v.box && !v.sc && !v.largada).slice(-5).map((v) => this.grade(s, v.numero)).filter(Boolean) : [];
    const plano = planoEnergia(grades, mapa, {
      automatico: s.assistencias?.ers === 1, atual: viva && status ? status.ersEnergia / 1e6 : null,
      restantes: viva && corrida && s.totalVoltas ? Math.max(1, s.totalVoltas - volta.numVolta + 1) : null,
    });
    this.energiaCache = { chave, plano };
    return plano;
  }

  clima(s) {
    const viva = this.#viva(s);
    const { volta, status } = this.gravador.eu;
    const montado = viva ? this.gravador.jogosPneus?.find((j) => j.montado) : null;
    const tempos = s.voltas.filter((v) => !v.box && v.completa).map((v) => v.tempo);
    return planoClima(s, {
      voltaMs: mediana(tempos.length ? tempos : Object.values(s.rivais).flatMap((r) => r.voltas.map((v) => v.tempo))), voltaAtual: viva ? volta.numVolta : 1,
      vidaRestante: montado ? montado.vidaRestante : status && viva && s.totalVoltas ? Math.round(0.45 * s.totalVoltas) - status.idadePneu : null, perdaBox: medirPerdaBox(s).ms,
    });
  }

  /** Resposta falada a um pedido do piloto (botão do volante ou do painel). */
  relatorio(tipo) {
    const g = this.gravador, s = g.sessao;
    if (!s || s.pista === undefined || !this.#viva(s)) return ['Nenhuma sessão em andamento.'];
    const corrida = ehCorrida(s.tipo);
    return relatorio(tipo, {
      tabela: tabelaRivais(g.carros, g.jogador, s), corrida, numVolta: g.eu.volta.numVolta, totalVoltas: s.totalVoltas, combVoltas: this.margemCombustivel(s),
      estrategia: tipo === 'estrategia' && corrida ? this.estrategia(s.id) : null, clima: tipo === 'clima' ? this.clima(s) : null, energia: tipo === 'energia' ? this.energia(s) : null, guia: tipo === 'energia' ? this.modoEnergia() : null,
    });
  }

  /** Modo de bateria recomendado agora. Com a assistência de ERS ligada, quem decide é o jogo. */
  modoEnergia() {
    const g = this.gravador, s = g.sessao;
    const { volta, status, tel2 } = g.eu;
    if (!s?.assistencias || !volta || !status) return null;
    if (s.assistencias.ers === 1) return { automatico: true, atual: status.ersModo };
    if (this.guiaEnergia?.id !== s.id) this.guiaEnergia = { id: s.id, guia: new GuiaEnergia() };
    const corrida = ehCorrida(s.tipo);
    const vizinho = (pos) => (corrida ? g.carros.find((c, i) => i !== g.jogador && c?.volta?.posicao === pos && c.volta.resultado === 2) : null);
    const frente = vizinho(volta.posicao - 1), tras = vizinho(volta.posicao + 1);
    const parada = this.planoRadio?.id === s.id ? this.planoRadio.plano?.paradas[0] : null;
    return {
      atual: status.ersModo,
      ...this.guiaEnergia.guia.avaliar({
        corrida, numVolta: volta.numVolta, restantes: s.totalVoltas ? s.totalVoltas - volta.numVolta + 1 : null, pct: Math.round(status.ersEnergia / 4e4),
        gapFrente: frente ? volta.frenteMin * 60000 + volta.frenteMs : 0, nomeFrente: frente && nomePiloto(frente.part, g.carros.indexOf(frente)),
        gapTras: tras ? tras.volta.frenteMin * 60000 + tras.volta.frenteMs : 0, nomeTras: tras && nomePiloto(tras.part, g.carros.indexOf(tras)),
        sc: g.info.safetyCar === 1 || g.info.safetyCar === 2, boxNesta: Boolean(parada && !parada.clima && parada.volta === volta.numVolta), statusPiloto: volta.statusPiloto,
        retas: this.energia(s)?.retas, distancia: volta.distancia, comprimento: s.comprimento, regras2026: tel2?.regras2026 === 1, ultrapassagemDisponivel: tel2?.ultrapassagemDisponivel > 0,
      }),
    };
  }

  /** Muda quando algo pede um plano novo já, sem esperar o próximo ciclo. */
  urgencia() {
    const g = this.gravador, d = g.eu.danos;
    return [g.sessao?.id, g.info?.safetyCar, g.sessao?.clima >= 3, d ? Math.floor(Math.max(d.asaDE, d.asaDD) / 10) : 0, g.retornos].join('/');
  }

  /** Recados novos do engenheiro. Chamado quatro vezes por segundo enquanto o jogo envia dados. */
  radio() {
    const g = this.gravador, s = g.sessao;
    const { volta, status, danos, tel } = g.eu;
    if (!s || s.pista === undefined || s.resultado || g.congelada || !volta || !status || volta.resultado !== 2) return [];
    const corrida = ehCorrida(s.tipo);
    const vizinho = (pos) => (corrida ? g.carros.find((c, i) => i !== g.jogador && c?.volta?.posicao === pos && c.volta.resultado === 2) : null);
    const frente = vizinho(volta.posicao - 1), tras = vizinho(volta.posicao + 1);
    const desgastes = danos?.desgaste ?? [0, 0, 0, 0];
    const desgaste = Math.max(...desgastes);
    const tabela = corrida ? tabelaRivais(g.carros, g.jogador, s) : null;
    if (corrida && s.totalVoltas && volta.numVolta > 1) {
      // Refaz o plano duas vezes por volta e sempre que algo muda na corrida.
      const asa = danos ? Math.max(danos.asaDE, danos.asaDD) : 0;
      const chave = [s.id, volta.numVolta, volta.distancia > s.comprimento * 0.6, g.info.safetyCar, s.clima >= 3, Math.floor(asa / 10), volta.paradas, tabela.filter((c) => c.noBox).map((c) => c.i)].join('/');
      if (this.planoRadio?.chave !== chave) {
        const e = this.estrategia(s.id), p = e.planos[0];
        this.planoRadio = { id: s.id, chave, seq: p?.paradas.map((x) => x.composto).join(), plano: p ? { ...e.decisao, paradas: p.paradas } : null };
      }
    } else this.planoRadio = null;
    const plano = this.planoRadio?.plano ?? null;
    const guia = this.modoEnergia();
    return this.engenheiro.avaliar({
      agora: g.tempoSessao, retornos: g.retornos, id: s.id, corrida, numVolta: volta.numVolta, totalVoltas: s.totalVoltas, distancia: volta.distancia, comprimento: s.comprimento, posicao: volta.posicao,
      gapFrente: frente ? volta.frenteMin * 60000 + volta.frenteMs : 0, nomeFrente: frente && nomePiloto(frente.part, g.carros.indexOf(frente)),
      gapTras: tras ? tras.volta.frenteMin * 60000 + tras.volta.frenteMs : 0, nomeTras: tras && nomePiloto(tras.part, g.carros.indexOf(tras)),
      combVoltas: this.margemCombustivel(s), consumo: calcularCombustivel(s.voltas, 1)?.porVolta ?? null,
      avisos: volta.avisosCorte, penalidades: volta.penalidades, driveThrough: volta.driveThrough, stopGo: volta.stopGo, invalida: volta.invalida === 1,
      danos: danos && { asa: Math.max(danos.asaDE, danos.asaDD), assoalho: danos.assoalho, difusor: danos.difusor, lateral: danos.lateral },
      desgaste, rodaGasta: desgastes.indexOf(desgaste), tempSup: tel?.tempPneuSup ?? null, bandeira: status.bandeira, sc: [1, 2].includes(g.info.safetyCar), plano, paradas: volta.paradas, guia,
      carros: tabela,
      chovendo: s.clima >= 3, mudancaClima: this.#mudancaClima(s), saidaPista: this.#saidaPista(s),
    });
  }

  /** Última saída de pista, com o nome da curva quando o mapa já existe. */
  #saidaPista(s) {
    const f = this.gravador.saidaPista;
    if (!f) return null;
    if (this.saidaNomeada?.f !== f) this.saidaNomeada = { f, curva: this.mapa(s)?.curvas.find((c) => f.d / PASSO >= c.segIni && f.d / PASSO <= c.segFim)?.nome ?? null };
    return { n: f.n, curva: this.saidaNomeada.curva };
  }

  /** Estratégia: durante a corrida, a partir de agora; fora dela, para uma corrida de `totalVoltas`. */
  estrategia(id, { totalVoltas } = {}) {
    const s = this.sessao(id);
    if (!s) return null;
    const g = this.gravador;
    const viva = g.sessao?.id === id && !s.resultado;
    const corrida = ehCorrida(s.tipo);
    const total = corrida ? s.totalVoltas : Math.min(78, Math.max(3, Number(totalVoltas) || 0)) || null;
    const perda = medirPerdaBox(s);
    const degradacao = medirDegradacao(s.voltas);
    const comum = {
      sessao: resumoSessao(s), corrida, aoVivo: viva && corrida, totalVoltas: total, perdaBox: perda, combustivel: calcularCombustivel(s.voltas, total),
      clima: this.clima(s), energia: this.energia(s),
      degradacao: Object.entries(degradacao).map(([c, d]) => ({ composto: Number(c), nome: nomeComposto(Number(c)), ...d })),
    };
    if (!total) return { ...comum, planos: [] };

    const eu = g.eu;
    const emCurso = comum.aoVivo && eu.status && eu.volta;
    const molhado = s.clima >= 3;
    const jogos = viva && g.jogosPneus ? g.jogosPneus : null;
    const montado = emCurso ? jogos?.find((j) => j.montado) : null;
    const usados = corrida ? [...new Set(s.voltas.map((v) => v.composto))] : [];
    const exigeDois = corrida ? regraDoisCompostos(s) && !usados.some(ehPneuDeChuva) : total >= 12;
    const args = { totalVoltas: total, jogosPneus: jogos, degradacao, exigeDois, molhado };

    if (emCurso) {
      const feitas = eu.volta.numVolta - 1;
      const sc = g.info.safetyCar === 1 || g.info.safetyCar === 2;
      const perdaAgora = sc ? Math.round(perda.ms * 0.55) : perda.ms;
      const danoAsa = eu.danos ? Math.max(eu.danos.asaDE, eu.danos.asaDD) : 0;
      const base = {
        ...args, perdaPrimeira: sc ? perdaAgora : null, danoAsa: danoAsa >= 10 ? danoAsa : 0, voltasFeitas: feitas, usados, perdaBox: perda.ms,
        atual: { composto: eu.status.compostoVisual, idade: eu.status.idadePneu, vidaUtil: montado?.vidaUtil, vida: montado ? Math.max(1, montado.vidaRestante) : undefined },
      };
      const voltaAtual = eu.volta.numVolta;
      const tabela = tabelaRivais(g.carros, g.jogador, s);
      const ctx = { voltaAtual, perdaBox: perda.ms, ritmo: ritmoRecente(s.voltas.map((v) => ({ n: v.numero, ...v }))), undercut: undercut(tabela, degradacao) };
      const { planos, janela, decisao } = this.#decidir(base, tabela, ctx, s, sc ? perda.ms - perdaAgora : 0);
      const alertas = alertasClima(s, mediana(s.voltas.filter((v) => !v.box).map((v) => v.tempo)), eu.volta.numVolta, eu.status.compostoVisual);
      if (sc && planos[0]) {
        const nome = g.info.safetyCar === 1 ? 'Safety car' : 'Safety car virtual', ja = planos[0].paradas[0];
        alertas.unshift({ nivel: 'alto', tema: 'estrategia', texto: ja?.volta === voltaAtual
          ? `${nome}: pare agora e coloque ${ja.nome.toLowerCase()}. Custa cerca de ${Math.round(perdaAgora / 1000)} s em vez de ${Math.round(perda.ms / 1000)} s.` : `${nome}: fique na pista. Parar agora não compensa.` });
      }
      const desgaste = eu.danos ? Math.max(...eu.danos.desgaste) : null;
      if (desgaste > 70) alertas.unshift({ nivel: 'alto', tema: 'pneus', texto: 'Pneu acima de 70% de desgaste: ritmo caindo e risco de furo.' });
      return {
        ...comum, exigeDois, janela, decisao, undercut: ctx.undercut, opcoes: opcoesDeParada(janela, tabela, ctx), voltaAtual, planos, alertas, seParar: posicaoAposParada(g.carros, g.jogador, perdaAgora),
        jogo: g.info.janelaIdeal ? { ideal: g.info.janelaIdeal, limite: g.info.janelaLimite, retorno: g.info.posicaoRetorno } : null,
      };
    }
    // Planejamento antes da corrida (ou revisão depois dela): testa cada pneu de largada.
    const planos = [];
    for (const composto of molhado ? [7, 8] : [16, 17, 18]) {
      const j = jogos?.filter((x) => x.disponivel && x.compostoVisual === composto).sort((a, b) => a.desgaste - b.desgaste)[0];
      const alvo = { composto, idade: 0, vidaUtil: j?.vidaUtil, vida: j?.vidaRestante || undefined };
      planos.push(...planejar({ ...args, jogosPneus: null, voltasFeitas: 0, perdaBox: perda.ms, atual: alvo }).map((p) => ({ ...p, largada: nomeComposto(composto) })));
    }
    planos.sort((a, b) => a.custo - b.custo);
    const melhores = planos.slice(0, 4).map((p) => ({ ...p, diferenca: p.custo - planos[0].custo }));
    const feito = corrida && s.voltas.length ? stintsFeitos(s) : null;
    return { ...comum, exigeDois, planos: melhores, alertas: [], feito };
  }

  /** Escolhe o plano do momento: o mais rápido no papel, corrigido por safety car, clima, dano e adversários. */
  #decidir(base, tabela, ctx, s, economiaSC) {
    let planos = planejar(base);
    if (!planos.length) return { planos, janela: null, decisao: null };
    // Entre planos quase iguais, fica com o que já foi anunciado: trocar por décimos só confunde.
    const seq = (p) => p.paradas.map((x) => x.composto).join();
    const manter = planos.find((p) => this.planoRadio?.id === s.id && seq(p) === this.planoRadio.seq);
    if (manter && manter.diferenca > 0 && manter.diferenca < 800) planos = [{ ...manter, diferenca: 0 }, ...planos.filter((p) => p !== manter)];

    const pronto = (plano, tipo, motivo, janela, resto = planos.slice(1)) => ({ planos: [{ ...plano, motivo }, ...resto], janela, decisao: { tipo, motivo } });
    const [p] = planos, ja = p.paradas[0]?.volta === ctx.voltaAtual;
    if (ehPneuDeChuva(base.atual.composto) !== base.molhado) return pronto(p, 'pneu', 'o pneu atual não serve para esta pista', null);
    if (ja && economiaSC) return pronto(p, 'sc', `com o safety car a parada custa cerca de ${Math.round(economiaSC / 1000)} s a menos`, null);

    const m = this.#mudancaClima(s);
    if (m?.volta && (m.clima < 3 || m.chuva >= 50)) {
      const comClima = planejarComMudanca(base, { ...m, volta: Math.max(m.volta, ctx.voltaAtual) });
      const seca = m.clima < 3;
      if (comClima) return pronto(comClima, 'clima', seca ? `a pista deve secar por volta da volta ${m.volta}` : `chuva prevista para a volta ${m.volta}, ${m.chuva}% de chance`, null, planos.slice(0, 2).map((x) => ({ ...x, rotulo: seca ? 'Se continuar molhado' : 'Se não chover' })));
    }
    const janela = janelaDeParada(base, p);
    const ajuste = economiaSC ? null : ajustarAosRivais(janela, tabela, ctx);
    if (ajuste) {
      const [novo] = planejar({ ...base, sequencia: p.paradas.map((x) => x.composto), primeiraParada: ajuste.volta - base.voltasFeitas });
      if (novo) return pronto(novo, ajuste.tipo, ajuste.motivo, janela);
    }
    if (base.danoAsa && p.paradas.length) {
      const [sem] = planejar({ ...base, danoAsa: 0 });
      if (sem.paradas[0]?.volta !== p.paradas[0].volta) return pronto(p, 'dano', `a asa dianteira está com ${base.danoAsa}% de dano`, janela);
    }
    return pronto(p, 'ritmo', null, janela);
  }

  /** Chamado ao fim de cada volta: analisa e prepara o recado do engenheiro. */
  debrief(sessao, volta) {
    const a = this.analise(sessao.id, { volta: volta.numero });
    if (!a?.comparacao || a.volta !== volta.numero || !this.limpa({ ...volta, valida: true })) return null;
    const piores = a.comparacao.trechos.filter((t) => t.perda >= 30).sort((x, y) => y.perda - x.perda).slice(0, 3);
    this.ultimoDebrief = {
      volta: volta.numero, tempo: volta.tempo, valida: volta.valida, referencia: a.referencia, trechos: piores,
      frases: resumoRadio(volta, a.comparacao, a.referencia), frasesSimples: resumoRadio(volta, a.comparacao, a.referencia, true),
    };
    return this.ultimoDebrief;
  }

  #mudancaClima(s) {
    const chovendo = s.clima >= 3;
    return this.clima(s).linha.find((p) => p.minutos > 0 && (p.clima >= 3) !== chovendo && (chovendo || p.chuva >= 40)) ?? null;
  }

  #referenciaAoVivo() {
    if (this.refAoVivo) return this.refAoVivo;
    const s = this.gravador.sessao;
    const mapa = this.mapa(s);
    const composto = this.gravador.eu.status?.compostoVisual;
    const ref = mapa && this.referencia(s, mapa, 'auto', { composto });
    this.refAoVivo = ref
      ? { nome: ref.nome, grade: ref.grade, mapa, alvos: mapa.curvas.map((c, i) => ({ c, onde: descreverCurvas(mapa)[i].onde, m: medirCurva((ref.refDe ?? (() => ref.grade))(c), c) })) }
      : { vazia: true };
    return this.refAoVivo;
  }

  /** Estado do carro, vizinhos, clima e parada, para a tela Ao vivo. */
  #painelAoVivo(s) {
    const g = this.gravador, { volta, danos: d } = g.eu;
    const corrida = ehCorrida(s.tipo);
    const setor = (min, ms) => min * 60000 + ms || null;
    const tabela = corrida ? tabelaRivais(g.carros, g.jogador, s) : [];
    const eu = tabela.find((c) => c.eu);
    const vizinho = (dif) => {
      const c = eu && tabela.find((x) => x.pos === eu.pos + dif && !x.fora);
      return c ? { nome: c.nome, pos: c.pos, gap: Math.abs(c.gap), composto: c.composto, nomePneu: c.nomePneu, idade: c.idade, paradas: c.paradas, noBox: c.noBox, pena: c.pena, bateria: c.bateria, ritmo: c.ritmo && eu.ritmo ? c.ritmo - eu.ritmo : null } : null;
    };
    const plano = this.planoRadio?.id === s.id ? this.planoRadio.plano : null;
    const muda = this.#mudancaClima(s);
    return {
      danos: d ? {
        asaDE: d.asaDE, asaDD: d.asaDD, asaT: d.asaT, assoalho: d.assoalho, difusor: d.difusor, lateral: d.lateral, cambio: d.cambio, motor: d.motor,
        pneus: d.danoPneu, freios: d.danoFreio, bolhas: d.bolhas, falhaDRS: d.falhaDRS === 1, falhaERS: d.falhaERS === 1, estourado: d.motorEstourado === 1, travado: d.motorTravado === 1,
        pecas: { ice: d.ice, mguk: d.mguk, mguh: d.mguh, es: d.es, ce: d.ce, tc: d.tc },
      } : null,
      s1: setor(volta.s1min, volta.s1ms), s2: setor(volta.s2min, volta.s2ms), setor: volta.setor, avisos: volta.avisosCorte, pendentes: volta.driveThrough + volta.stopGo,
      bandeira: g.eu.status?.bandeira ?? 0, frente: vizinho(-1), tras: vizinho(1),
      parada: plano ? plano.paradas[0] ?? { fim: true } : null, tempoClima: CLIMAS[s.clima] ?? null,
      mudaClima: muda ? { minutos: muda.minutos, volta: muda.volta, nome: muda.nome, chuva: muda.chuva } : null,
    };
  }

  /** Quadro enviado ao painel ~10 vezes por segundo. */
  aoVivo() {
    const g = this.gravador;
    const { volta, tel, status, danos, tel2 } = g.eu;
    const s = g.sessao;
    if (!s || s.pista === undefined || !volta || !tel) return null;
    const saida = {
      sessaoId: s.id, pista: s.nomePista, tipo: SESSOES[s.tipo], corrida: ehCorrida(s.tipo), totalVoltas: s.totalVoltas, clima: s.clima,
      tempPista: s.tempPista, tempAr: s.tempAr, sc: g.info.safetyCar, numVolta: volta.numVolta, posicao: volta.posicao, carros: g.ativos ?? null,
      tempo: volta.tempoAtual, ultima: volta.ultimaVolta, invalida: volta.invalida === 1, distancia: Math.round(volta.distancia),
      velocidade: tel.velocidade, marcha: tel.marcha, rpm: tel.rpm, leds: tel.ledsPct, acel: tel.acelerador, freio: tel.freio, volante: tel.volante,
      asa: tel.drs || tel2?.aeroModo ? 1 : 0, tempSup: tel.tempPneuSup, tempInt: tel.tempPneuInt, tempFreios: tel.tempFreios,
      desgaste: danos?.desgaste ?? null, gapFrente: volta.frenteMin * 60000 + volta.frenteMs,
      composto: status ? nomeComposto(status.compostoVisual) : null, compostoId: status?.compostoVisual, idadePneu: status?.idadePneu,
      combustivel: ehCorrida(s.tipo) ? this.margemCombustivel(s) : status?.voltasCombustivel ?? null, ers: status ? status.ersEnergia / 4e6 : null, guia: this.modoEnergia(), penalidades: volta.penalidades,
    };
    Object.assign(saida, this.#painelAoVivo(s));
    const limpas = s.voltas.filter((v) => this.limpa(v));
    saida.melhor = limpas.length ? Math.min(...limpas.map((v) => v.tempo)) : null;
    const ref = this.#referenciaAoVivo();
    if (!ref.vazia && volta.distancia >= 0) {
      const i = volta.distancia / PASSO;
      const a = Math.floor(i);
      const { t, n } = ref.grade;
      if (a < n - 1) saida.delta = Math.round(volta.tempoAtual - (t[a] + (t[a + 1] - t[a]) * (i - a)));
      saida.refNome = ref.nome;
      const prox = ref.alvos.find(({ c }) => c.apice > i) ?? ref.alvos[0];
      const alvo = prox.m.freada;
      saida.proxima = {
        n: prox.c.n, nome: prox.c.nome, lado: prox.c.lado, onde: prox.onde, vMin: Math.round(prox.m.vMin), marcha: prox.m.marcha,
        freadaEm: alvo === null ? null : Math.round((alvo - i) * PASSO), semFreio: alvo === null && !prox.m.semPedais, semAlvo: prox.m.semPedais,
      };
    }
    return saida;
  }
}

function stintsFeitos(s) {
  const stints = [];
  for (const v of s.voltas) {
    const ult = stints.at(-1);
    if (ult && ult.composto === v.composto && !ult.fechado) ult.ate = v.numero;
    else stints.push({ de: v.numero, ate: v.numero, composto: v.composto, nome: nomeComposto(v.composto) });
    if (v.box) stints.at(-1).fechado = true;
  }
  return stints.map(({ fechado, ...x }) => x);
}

function resumoSessao(s) {
  return {
    id: s.id, pistaId: s.pista, pista: s.nomePista, tipo: SESSOES[s.tipo], corrida: ehCorrida(s.tipo), inicio: s.inicio, clima: s.clima,
    totalVoltas: s.totalVoltas, comprimento: s.comprimento, rival: s.rivalMelhor ?? null, simulada: Boolean(s.simulada),
  };
}
