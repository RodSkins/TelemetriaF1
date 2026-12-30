// Junta gravação e análises: é o que o servidor e o modo ao vivo consultam.
import { PASSO, descreverCurvas, detectarCurvas, reamostrar, saidasDePista } from './analise/curvas.js';
import { compararVoltas, habitos, medirCurva, naAmarela, prioridades, resumoRadio, tempoTrecho, voltaIdeal } from './analise/voltas.js';
import { CAMPOS, CONTROLES, acertoBase, acertoParaAuxilios, chaveAcerto, escapadas, soltaMais, compararAcertos, sugerirAcerto, testeAB } from './analise/acerto.js';
import { ajustarAosRivais, alertasClima, calcularCombustivel, custoTrafego, desgastePorVolta, fraseRetorno, janelaDeParada, opcoesDeParada, planoClima, preverRetorno, undercut, medirDegradacao, medirDesgaste, medirPerdaBox, planejar, planejarComMudanca, posicaoAposParada, regraDoisCompostos } from './analise/estrategia.js';
import { aprender, ritmoDosPneus } from './analise/aprendizado.js';
import { comConfianca, corrigir, provas } from './analise/confianca.js';
import { analisarCorrida, analisarLargada } from './analise/corrida.js';
import { relatorioCorrida } from './analise/posCorrida.js';
import { danoQuePesa } from './analise/danos.js';
import { analisarDesgaste, dicaDePneu } from './analise/desgaste.js';
import { ANTES_MAXIMO, ANTES_MINIMO, VOLTAS_TREINO, avaliarTreino, falaTreino, naCurva, tempoTipico, textoTreino, voltasBastam } from './analise/treino.js';
import { NOME_GRUPO, auxiliosDa, chaveAuxilios, efeitoDosAuxilios, ehAmigo, grupoDaSessao, listaAuxilios, montarPlacar } from './analise/tomada.js';
import { analisarTecnica } from './analise/tecnica.js';
import { assistencias, constancia, dificuldadeDe, nivelIA, preparoVolta } from './analise/piloto.js';
import { Engenheiro, relatorio } from './analise/engenheiro.js';
import { resumoRivais, ritmoRecente, tabelaRivais } from './analise/rivais.js';
import { GuiaEnergia, planoEnergia } from './analise/energia.js';
import { CLIMAS, PISTAS, SESSOES, ehCorrida, ehPneuDeChuva, nomeComposto, nomePiloto } from './constantes.js';
import { limitar, media, mediana } from './analise/util.js';
import { ultimaVoltaQueFalta, voltaCompleta } from './gravador.js';

const MAX_VOLTAS_ANALISE = 20;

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
      for (const k of this.cache.keys()) if (/\/(rival|frente|tras|carro\d+)$/.test(k) && k.startsWith(`${sessao.id}/`)) this.cache.delete(k);
      this.refAoVivo = null;
      this.energiaCache = null;
    });
    gravador.on('retorno', () => { this.refAoVivo = null; });
    gravador.on('fantasma', ({ sessao, fantasma }) => this.#anotarFantasma(sessao, fantasma));
    gravador.on('voltaFantasma', ({ sessao, amostras }) => {
      const b = arm.lerFantasmas(), f = b.voltas.find((x) => x.id === sessao.fantasmaId);
      this.cache.delete(`${sessao.id}/rival`);
      this.refAoVivo = null;
      if (!f) return;
      arm.salvarVoltaFantasma(f.id, amostras);
      f.temVolta = true;
      arm.salvarFantasmas(b);
    });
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

  /** O jogo não diz se a pessoa usa controle, teclado ou volante. A resposta vale para todas as sessões. */
  informarControle(valor) {
    if (!Object.hasOwn(CONTROLES, valor)) throw new Error('Escolha controle, teclado ou volante');
    this.arm.salvarPreferencias({ ...this.arm.lerPreferencias(), controle: valor });
    return { controle: valor };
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
      const limpas = s.voltas.filter((v) => this.valeTempo(v));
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

  /** O tempo conta como melhor volta. */
  valeTempo(v) { return v.completa && v.valida && !v.box && !v.garagem && !v.sc && !v.largada; }

  /** Além disso, a volta mede a pilotagem: com o carro quebrado, a perda é do carro; com auxílio trocado no meio, ela não representa nenhum dos dois jeitos. */
  limpa(v) { return this.valeTempo(v) && !danoQuePesa(v.danos) && !v.auxiliosMudaram; }

  grade(sessao, nome) {
    const chave = `${sessao.id}/${nome}`;
    if (this.cache.has(chave)) return this.cache.get(chave);
    const amostras = this.arm.lerVolta(sessao.id, nome);
    if (!amostras || !voltaCompleta(amostras.d, sessao.comprimento)) return null;
    const carro = /^carro(\d+)$/.exec(nome);
    const tempo = carro ? sessao.rivais?.[carro[1]]?.melhor?.tempo : nome === 'rival' ? sessao.rivalMelhor?.tempo : nome === 'recorde' ? sessao.recordeVolta?.tempo : sessao.vizinhos?.[nome]?.tempo ?? sessao.voltas.find((v) => v.numero === Number(nome))?.tempo;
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

  /** Sua melhor volta nesta pista em todas as sessões, com o mesmo tipo de carro e de piso. `outras` deixa de fora a própria sessão. */
  melhorHistorica(sessao, molhado, outras = false, serve = () => true) {
    let melhor = null;
    for (const s of this.arm.listarSessoes()) {
      if (s.pista !== sessao.pista || s.formula !== sessao.formula || (outras && s.id === sessao.id)) continue;
      for (const v of s.voltas) {
        if (this.valeTempo(v) && ehPneuDeChuva(v.composto) === molhado && serve(s, v) && (!melhor || v.tempo < melhor.volta.tempo)) melhor = { sessao: s, volta: v };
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
      return g && { tipo: 'rival', nome: sessao.contraRelogio ? sessao.rivalMelhor.nome : `${sessao.rivalMelhor.nome} (volta ${sessao.rivalMelhor.volta})`, tempo: sessao.rivalMelhor.tempo, grade: g };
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
    if (/^fantasma\d+$/.test(tipo)) {
      const f = this.arm.lerFantasmas().voltas.find((x) => x.id === Number(tipo.slice(8)) && x.pista === sessao.pista && x.formula === sessao.formula), g = f && this.#gradeFantasma(f, sessao.comprimento);
      return g && { tipo, nome: `${f.nome ?? 'Rival'} (tomada de tempo)`, tempo: f.tempo, grade: g };
    }
    if (/^carro\d+$/.test(tipo)) {
      const r = sessao.rivais?.[tipo.slice(5)], g = r?.melhor && this.grade(sessao, tipo);
      return g && { tipo, nome: `${r.nome} (volta ${r.melhor.volta})`, tempo: r.melhor.tempo, grade: g };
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

  /** O que as suas voltas mostram contra o seu recorde de outro dia e contra o adversário mais rápido. */
  #evidencias(s, mapa, voltas) {
    if (voltas.length < 3) return { recorde: null, rival: null };
    // `outras` = mais voltas do mesmo lado da referência: um grupo contra outro prova muito mais que uma volta só.
    const contra = (nome, grade, outras) => {
      if (!grade) return null;
      const comps = voltas.map((v) => compararVoltas(this.grade(s, v.numero), grade, mapa, undefined, v));
      const deles = outras.filter((x) => x.grade).map((x) => compararVoltas(x.grade, grade, mapa, undefined, x.volta));
      return { nome, comps, grupo: deles.length >= 3, provas: provas(comps, mapa.curvas.map((c) => tempoTrecho(grade, c)), deles) };
    };
    // Com outros auxílios o carro se comporta diferente: não serve de prova. Entre as que servem, a do mesmo tipo de sessão vale mais.
    const molhado = ehPneuDeChuva(voltas.at(-1).composto), aux = chaveAuxilios(auxiliosDa(s, voltas.at(-1))), iguais = (x, v) => chaveAuxilios(auxiliosDa(x, v)) === aux;
    const h = this.melhorHistorica(s, molhado, true, (x, v) => grupoDaSessao(x) === grupoDaSessao(s) && iguais(x, v)) ?? this.melhorHistorica(s, molhado, true, iguais), dia = h && new Date(h.sessao.inicio).toLocaleDateString('pt-BR');
    const doDia = h ? this.voltasLimpas(h.sessao, molhado).filter((v) => iguais(h.sessao, v)).slice(-20).map((v) => ({ grade: this.grade(h.sessao, v.numero), volta: v })) : [];
    const carros = Object.entries(s.rivais ?? {}).filter(([, r]) => r.melhor).map(([i]) => ({ grade: this.grade(s, `carro${i}`) }));
    const r = {
      recorde: contra(doDia.length >= 3 ? `dia do seu recorde (${dia})` : `seu recorde de ${dia}`, h && this.grade(h.sessao, h.volta.numero), doDia),
      rival: contra(carros.length >= 3 ? 'Os outros pilotos, em geral' : s.rivalMelhor?.nome, s.rivalMelhor && this.grade(s, 'rival'), carros),
    };
    corrigir(r.recorde?.provas, r.rival?.provas);
    return r;
  }

  /** Números medidos nas corridas guardadas desta pista, com o mesmo tipo de carro: pneu e trânsito mudam muito de uma pista para outra. */
  aprendizado(s) {
    const iguais = this.arm.listarSessoes().filter((x) => x.pista === s.pista && x.formula === s.formula && !x.simulada === !s.simulada);
    const chave = `${s.pista}/${s.formula}:` + iguais.map((x) => `${x.id}/${x.voltas.length}`).join();
    if (this.aprendido?.chave !== chave) this.aprendido = { chave, dados: aprender(iguais) };
    return this.aprendido.dados;
  }

  voltasLimpas(sessao, molhado) {
    return sessao.voltas.filter((v) => this.limpa(v) && ehPneuDeChuva(v.composto) === molhado);
  }

  analise(id, { volta: numero, ref: tipoRef = 'auto' } = {}) {
    const s = this.sessao(id);
    if (!s) return null;
    const mapa = this.mapa(s);
    const base = { sessao: resumoSessao(s), voltas: s.voltas.map((v) => ({ ...v, nomeComposto: nomeComposto(v.composto), limpa: this.limpa(v), valeTempo: this.valeTempo(v), dano: danoQuePesa(v.danos) })) };
    const comparaveis = s.voltas.filter((v) => v.completa);
    if (!mapa || !comparaveis.length) return { ...base, dados: voltasBastam(0, [], true), vazio: 'Complete uma volta inteira sem passar pelo box para liberar a análise.' };

    const limpas = comparaveis.filter((v) => this.limpa(v));
    const volta = comparaveis.find((v) => v.numero === Number(numero)) ?? (limpas.length ? limpas : comparaveis).reduce((a, b) => (b.tempo < a.tempo ? b : a));
    const g = this.grade(s, volta.numero);
    const ref = this.referencia(s, mapa, tipoRef, volta) ?? this.referencia(s, mapa, 'auto', volta);
    const refs = {
      rival: Boolean(s.rivalMelhor), historica: Boolean(this.melhorHistorica(s, ehPneuDeChuva(volta.composto))),
      ideal: this.voltasLimpas(s, ehPneuDeChuva(volta.composto)).length >= 2,
      fantasmas: this.#fantasmasDe(s).filter((f) => f.temVolta).map((f) => ({ ref: `fantasma${f.id}`, nome: f.nome ?? 'Rival sem nome', tempo: f.tempo })),
      frente: Boolean(s.vizinhos?.frente), tras: Boolean(s.vizinhos?.tras),
      pilotos: Object.entries(s.rivais ?? {}).filter(([, r]) => r.melhor).map(([i, r]) => ({ ref: `carro${i}`, nome: r.nome, tempo: r.melhor.tempo, pos: r.voltas.at(-1)?.pos ?? null })).sort((x, y) => (x.pos ?? 99) - (y.pos ?? 99)),
    };
    const molhado = ehPneuDeChuva(volta.composto);
    const comum = { ...base, mapa, volta: volta.numero, referencias: refs };
    if (!g || !ref) return { ...comum, dados: this.#dados(s, molhado, []), vazio: 'Falta uma segunda volta limpa para ter com o que comparar.' };

    const comparacao = compararVoltas(g, ref.grade, mapa, ref.refDe, volta);
    const aux = chaveAuxilios(auxiliosDa(s, volta));
    const recentes = this.voltasLimpas(s, ehPneuDeChuva(volta.composto)).filter((v) => chaveAuxilios(auxiliosDa(s, v)) === aux).slice(-MAX_VOLTAS_ANALISE);
    const comGrade = recentes.filter((v) => this.grade(s, v.numero));
    const comps = comGrade.map((v) => compararVoltas(this.grade(s, v.numero), ref.grade, mapa, ref.refDe, v));
    const colunas = (x) => ({ t: x.t.map(Math.round), v: x.v.map(Math.round), acel: x.semPedais ? x.acel.map(() => null) : x.acel, freio: x.semPedais ? x.freio.map(() => null) : x.freio, marcha: x.marcha });
    const ideal = tipoRef === 'ideal' || ref.tipo === 'ideal' ? ref : this.referencia(s, mapa, 'ideal', volta);
    const porCurva = prioridades(comps.length ? comps : [comparacao], mapa, comps.length ? comGrade.map((v) => v.numero) : [volta.numero]);
    return {
      ...comum, passo: PASSO, dados: this.#dados(s, molhado, porCurva),
      referencia: { tipo: ref.tipo, nome: ref.nome, tempo: ref.tempo },
      comparacao, prioridades: comConfianca(porCurva, this.#evidencias(s, mapa, comGrade)), habitos: comps.length ? habitos(comGrade.at(-1).numero === volta.numero ? comps : [...comps, comparacao]) : null,
      observacao: volta.box ? 'Você passou pelo box nesta volta: o tempo a mais na entrada, na parada e na saída não conta como erro.' : volta.largada ? 'Volta de largada: começa parado e no meio do pelotão. O tempo a mais no começo é normal.' : volta.sc ? 'Volta com safety car: não serve para avaliar a pilotagem.'
        : danoQuePesa(volta.danos) ? `Carro danificado nesta volta (${danoQuePesa(volta.danos).nome} com ${danoQuePesa(volta.danos).pct}%): o tempo perdido não conta como erro seu.` : null,
      ideal: ideal?.tempo ?? null,
      graficos: { voce: colunas(g), ref: colunas(ref.grade), refNome: ref.tipo === 'ideal' ? 'Sua melhor volta' : ref.nome },
    };
  }

  /** As voltas desta sessão bastam para conselhos concretos? */
  #dados(s, molhado, porCurva) {
    const r = voltasBastam(this.voltasLimpas(s, molhado).length, porCurva.filter((p) => p.voltas >= 4).map((p) => p.variacao), Boolean(s.rivalMelhor || this.melhorHistorica(s, molhado, true)));
    const quebrado = s.voltas.filter((v) => this.valeTempo(v) && danoQuePesa(v.danos)).length;
    if (r.texto && quebrado) r.texto += ` ${quebrado === 1 ? 'Uma volta ficou' : `${quebrado} voltas ficaram`} de fora porque o carro estava danificado.`;
    return r;
  }

  /** Tempo da volta em cada curva; null se ela não serve para medir a curva `n`. */
  #temposPorCurva(s, v, mapa, n) {
    const g = this.grade(s, v.numero), c = mapa.curvas.find((x) => x.n === n);
    if (!g || !c || naAmarela(v, c) || saidasDePista(g).some((x) => x.ini <= c.segFim && x.fim >= c.segIni)) return null;
    return mapa.curvas.map((x) => tempoTrecho(g, x));
  }

  /** Voltas que valem para o treino, da mais antiga para a mais nova. */
  #voltasDoTreino(t, mapa, depois) {
    return this.arm.listarSessoes().filter((s) => s.pista === t.pista && s.formula === t.formula).sort((a, b) => a.inicio - b.inicio)
      .flatMap((s) => this.voltasLimpas(s, t.molhado).filter((v) => (s.id === t.sessao ? v.numero > t.volta : s.inicio > t.inicio) === depois && (t.auxilios === undefined || chaveAuxilios(auxiliosDa(s, v)) === t.auxilios)).map((v) => this.#temposPorCurva(s, v, mapa, t.curva)))
      .filter(Boolean);
  }

  #avaliar(t) {
    const mapa = this.arm.lerPista(t.pista), i = mapa?.curvas.findIndex((c) => c.n === t.curva) ?? -1;
    // Curvas detectadas de novo depois do começo: os tempos guardados são de outros trechos.
    if (i < 0 || mapa.curvas.length !== t.tipico.length || mapa.curvas[i].segIni !== t.trecho[0] || mapa.curvas[i].segFim !== t.trecho[1]) return null;
    const depois = this.#voltasDoTreino(t, mapa, true).slice(0, VOLTAS_TREINO).map((x) => naCurva(x, t.tipico, i));
    return { r: avaliarTreino(t.antes, depois), nome: mapa.curvas[i].nome, i, mapa };
  }

  #treinoAtivo(s) { return this.arm.lerTreinos().find((t) => !t.fim && t.pista === s.pista && t.formula === s.formula) ?? null; }

  #fecharTreino(id, resultado) {
    this.arm.salvarTreinos(this.arm.lerTreinos().map((t) => (t.id === id ? { ...t, fim: Date.now(), resultado } : t)));
  }

  treino(id) {
    const s = this.sessao(id);
    if (!s) return null;
    const lista = this.arm.lerTreinos(), daPista = (t) => t.pista === s.pista && t.formula === s.formula;
    const mostrar = (t) => {
      const a = t.fim ? { r: t.resultado, nome: t.nome } : this.#avaliar(t);
      return { id: t.id, curva: t.curva, nome: a?.nome ?? t.nome, pista: t.nomePista, inicio: t.inicio, dica: t.dica, codigo: t.codigo, resultado: a?.r ?? null,
        texto: a?.r ? textoTreino(a.r, a.nome) : t.fim ? 'Encerrado antes de dar para conferir.' : 'As curvas desta pista foram detectadas de novo e as medições antigas não valem mais. Encerre e comece outro treino.' };
    };
    const ativo = lista.find((t) => !t.fim && daPista(t));
    // Dicas que já foram testadas até o fim: o que funciona com este piloto.
    const testadas = lista.filter((t) => t.fim && t.resultado && t.resultado.veredito !== 'faltam');
    return { sessaoId: s.id, total: VOLTAS_TREINO, ativo: ativo ? mostrar(ativo) : null, feitos: testadas.reverse().map(mostrar) };
  }

  comecarTreino(id, curva) {
    const s = this.sessao(id), a = s && this.analise(id);
    const p = a?.prioridades?.find((x) => x.n === curva), c = a?.mapa?.curvas.find((x) => x.n === curva);
    if (!p || !c) throw new Error('Curva não encontrada nesta sessão');
    if (this.#treinoAtivo(s)) throw new Error('Já existe um treino aberto nesta pista. Encerre-o antes de começar outro');
    // "Depois" é a partir de agora, mesmo que a curva tenha sido escolhida olhando uma sessão antiga.
    const recente = this.arm.listarSessoes().find((x) => x.pista === s.pista && x.formula === s.formula) ?? s;
    const t = { id: `${Date.now()}`, pista: s.pista, nomePista: s.nomePista, formula: s.formula, molhado: ehPneuDeChuva(a.voltas.find((v) => v.numero === a.volta).composto), sessao: recente.id, volta: recente.voltas.at(-1).numero, inicio: Date.now(), auxilios: chaveAuxilios(auxiliosDa(recente, recente.voltas.at(-1))),
      curva, nome: c.nome, trecho: [c.segIni, c.segFim], codigo: p.causa?.codigo ?? null, dica: p.causa ? { titulo: p.causa.titulo, faca: p.causa.simples?.faca ?? p.causa.acao } : null };
    const voltas = this.#voltasDoTreino(t, a.mapa, false).slice(-ANTES_MAXIMO);
    if (voltas.length < ANTES_MINIMO) throw new Error(`Dê pelo menos ${ANTES_MINIMO} voltas limpas nesta pista antes de treinar: o app precisa saber como você faz a curva hoje`);
    t.tipico = tempoTipico(voltas);
    t.antes = voltas.map((x) => Math.round(naCurva(x, t.tipico, a.mapa.curvas.indexOf(c))));
    this.arm.salvarTreinos([...this.arm.lerTreinos(), t]);
    return this.treino(id);
  }

  encerrarTreino(id) {
    const t = this.arm.lerTreinos().find((x) => x.id === String(id) && !x.fim);
    if (!t) throw new Error('Treino não encontrado');
    this.#fecharTreino(t.id, this.#avaliar(t)?.r ?? null);
    return { ok: true };
  }

  /** No fim de cada volta: como foi a curva treinada e, quando dá para saber, se funcionou. */
  recadoTreino(s, volta) {
    const t = this.#treinoAtivo(s), a = t && this.#avaliar(t);
    const outros = (v) => t?.auxilios !== undefined && chaveAuxilios(auxiliosDa(s, v)) !== t.auxilios;
    if (a && outros(volta)) {
      const antes = s.voltas.findLast((v) => v.numero < volta.numero);
      return antes && outros(antes) ? null : { nivel: 'info', tema: 'treino', texto: 'Você mudou os auxílios: estas voltas não entram no treino da curva.' };
    }
    if (!a || !this.limpa(volta) || ehPneuDeChuva(volta.composto) !== t.molhado) return null;
    const tempos = this.#temposPorCurva(s, volta, a.mapa, t.curva);
    if (a.r.veredito !== 'faltam') this.#fecharTreino(t.id, a.r);
    const texto = falaTreino(a.r, a.nome, tempos && naCurva(tempos, t.tipico, a.i));
    return texto && { nivel: 'info', tema: 'treino', texto };
  }

  acerto(id) {
    const s = this.sessao(id);
    if (!s) return null;
    const mapa = this.mapa(s);
    const completas = s.voltas.filter((v) => v.completa && !v.box && !v.garagem && !v.sc && !v.largada && !danoQuePesa(v.danos));
    const atual = this.gravador.sessao?.id === id && this.gravador.eu.acerto?.pressaoFreio ? this.gravador.eu.acerto : null;
    const ultimo = s.voltas.findLast((v) => v.acerto)?.acerto ?? atual;
    const chave = chaveAcerto(ultimo);
    const auxilios = auxiliosDa(s, s.voltas.at(-1)) ?? {}, aux = chaveAuxilios(auxilios), grupo = grupoDaSessao(s);
    const comEsse = completas.filter((v) => chaveAcerto(v.acerto) === chave && chaveAuxilios(auxiliosDa(s, v)) === aux).slice(-MAX_VOLTAS_ANALISE);
    const grades = !mapa ? [] : comEsse.map((v) => this.grade(s, v.numero)).filter((g) => g?.desF);
    const medidas = grades.map((g) => mapa.curvas.map((c) => ({ curva: c.n, medida: medirCurva(g, c) })));
    const diag = sugerirAcerto({ soltas: grades.map((g) => escapadas(g, mapa)), soltasAntes: mapa ? this.#escapadasAntes(s, mapa, chave, comEsse.at(-1)) : [], auxilios, voltas: comEsse, medidas, acerto: ultimo, radarRivais: Object.values(s.rivais).map((r) => r.radar) });
    // Combustível, pneu e auxílios mudam o tempo mais que o acerto: só entram voltas do mesmo tipo de sessão e com os mesmos auxílios.
    const todas = this.arm.listarSessoes().filter((x) => x.pista === s.pista && x.formula === s.formula).sort((x, y) => x.inicio - y.inicio)
      .flatMap((x) => x.voltas.filter((v) => this.limpa(v)).map((v) => ({ ...v, serve: grupoDaSessao(x) === grupo && chaveAuxilios(auxiliosDa(x, v)) === aux, nomeSessao: `${SESSOES[x.tipo] ?? 'Sessão'} de ${new Date(x.inicio).toLocaleDateString('pt-BR')}` })));
    const historico = todas.filter((v) => v.serve), comparadoCom = { grupo: NOME_GRUPO[grupo], deFora: todas.length - historico.length };
    const molhado = s.voltas.length ? ehPneuDeChuva(s.voltas.at(-1).composto) : s.clima >= 3;
    const controle = this.arm.lerPreferencias().controle ?? null;
    const partida = acertoParaAuxilios(acertoBase(s.pista, molhado, s.formula === 13), auxilios, controle);
    return {
      sessao: resumoSessao(s), campos: CAMPOS, atual: ultimo, base: partida.valores, baseSolta: soltaMais(partida.valores, ultimo), auxilios: partida.itens, controle, controles: CONTROLES, molhado, carro2026: s.formula === 13,
      voltasAvaliadas: comEsse.length, dados: voltasBastam(comEsse.length, [80], true), // o comportamento do carro varia menos que o tempo: 8 voltas bastam
      parcFerme: Boolean(s.parcFerme) && ehCorrida(s.tipo), ...diag, comparadoCom, comparacao: compararAcertos(historico), testeAB: testeAB(historico),
    };
  }

  /** Escapadas de traseira com os outros acertos usados nesta pista, no mesmo tipo de sessão. Vale mesmo com outros auxílios: o que importa é como o carro andava. */
  #escapadasAntes(s, mapa, chave, volta) {
    if (!volta) return [];
    const molhado = ehPneuDeChuva(volta.composto);
    return this.arm.listarSessoes().filter((x) => x.pista === s.pista && x.formula === s.formula && grupoDaSessao(x) === grupoDaSessao(s)).sort((a, b) => b.inicio - a.inicio)
      .flatMap((x) => this.voltasLimpas(x, molhado).filter((v) => v.acerto && chaveAcerto(v.acerto) !== chave).map((v) => [x, v])).slice(0, MAX_VOLTAS_ANALISE)
      .map(([x, v]) => this.grade(x, v.numero)).filter((g) => g?.escF).map((g) => escapadas(g, mapa));
  }

  /** Uma vez por sessão: a traseira está escapando por causa do acerto, o que fazer agora e o que mudar depois. */
  recadoAcerto(s, volta) {
    if (this.acertoDito === s.id || !this.limpa(volta)) return null;
    const { traseira: t, sugestoes } = this.acerto(s.id);
    if (!t || t.confianca === 'baixa') return null;
    this.acertoDito = s.id;
    const nomes = t.curvas.map((n) => this.mapa(s).curvas.find((c) => c.n === n)?.nome).filter(Boolean), m = sugestoes[0];
    const faca = t.naSaida ? 'Por enquanto, acelere mais aos poucos na saída.' : 'Por enquanto, solte o freio mais devagar na entrada.';
    return { nivel: 'info', tema: 'curvas', texto: `A traseira está escapando na ${t.naSaida ? 'saída' : 'entrada'} de curva${nomes.length ? `, mais na ${nomes.join(' e na ')}` : ''}. ${faca}${m ? ` Depois, mude o acerto: ${m.rotulo.toLowerCase()} de ${m.de} para ${m.para}.` : ''}` };
  }

  /** Voltas de outros pilotos vistas nesta pista, com o mesmo tipo de carro. */
  #fantasmasDe(s) { return this.arm.lerFantasmas().voltas.filter((f) => f.pista === s.pista && f.formula === s.formula); }

  #gradeFantasma(f, comprimento) {
    const chave = `fantasma/${f.id}`;
    if (this.cache.has(chave)) return this.cache.get(chave);
    const amostras = f.temVolta ? this.arm.lerVoltaFantasma(f.id) : null;
    if (!amostras || !voltaCompleta(amostras.d, comprimento)) return null;
    const g = reamostrar(amostras, comprimento, f.tempo);
    this.cache.set(chave, g);
    return g;
  }

  #novoFantasma(b, dados) {
    const f = { id: b.voltas.reduce((m, x) => Math.max(m, x.id), 0) + 1, visto: Date.now(), temVolta: false, ...dados };
    b.voltas.push(f);
    return f;
  }

  #anotarFantasma(s, f) {
    const b = this.arm.lerFantasmas(), igual = b.voltas.find((x) => x.pista === s.pista && x.formula === s.formula && x.tempo === f.tempo && x.s1 === f.s1);
    if (igual) Object.assign(igual, { ...f, visto: Date.now(), nome: f.nome ?? igual.nome });
    s.fantasmaId = (igual ?? this.#novoFantasma(b, { ...f, pista: s.pista, formula: s.formula })).id;
    this.arm.salvarFantasmas(b);
  }

  /** Mudanças pedidas na tela: marcar amigo, dar nome a um rival, anotar um tempo à mão ou apagar. */
  mudarFantasma({ acao, sessao, id, nome, sim, tempo, setores }) {
    const b = this.arm.lerFantasmas(), f = b.voltas.find((x) => x.id === Number(id)), n = String(nome ?? '').trim().slice(0, 40);
    const amigar = () => { if (!ehAmigo(b.amigos, n)) b.amigos.push(n); };
    if (acao !== 'apagar' && !n) throw new Error('Escreva o nome do piloto');
    if (acao === 'amigo') { if (sim) amigar(); else b.amigos = b.amigos.filter((x) => !ehAmigo([x], n)); }
    else if (acao === 'renomear' || acao === 'apagar') {
      if (!f) throw new Error('Volta não encontrada');
      if (acao === 'renomear') f.nome = n;
      else { b.voltas = b.voltas.filter((x) => x !== f); this.arm.apagarVoltaFantasma(f.id); this.cache.delete(`fantasma/${f.id}`); }
    } else if (acao === 'anotar') {
      const s = this.sessao(sessao), partes = (setores ?? []).map(Number);
      if (!s) throw new Error('Sessão não encontrada');
      if (!Number.isInteger(tempo) || tempo < 20000 || tempo > 600000) throw new Error('Escreva o tempo assim: 1:23.456');
      if (partes.length && (partes.length !== 3 || partes.some((x) => !(x > 0)) || Math.abs(partes[0] + partes[1] + partes[2] - tempo) > 5)) throw new Error('A soma dos três setores não bate com o tempo da volta');
      amigar();
      b.voltas = b.voltas.filter((x) => !(x.manual && x.pista === s.pista && x.formula === s.formula && ehAmigo([x.nome], n)));
      this.#novoFantasma(b, { pista: s.pista, formula: s.formula, nome: n, tempo, s1: partes[0] ?? 0, s2: partes[1] ?? 0, s3: partes[2] ?? 0, manual: true });
    } else throw new Error('Ação desconhecida');
    this.arm.salvarFantasmas(b);
    return { ok: true };
  }

  /** Aba Tomada de tempo: placar com amigos e rival, seus setores, evolução e efeito dos auxílios. */
  tomada(id, { contra } = {}) {
    const s = this.sessao(id);
    if (!s) return null;
    const viva = this.gravador.sessao, sessoes = this.arm.listarSessoes().filter((x) => x.id !== viva?.id);
    if (viva?.pista !== undefined) sessoes.push(viva);
    const minhas = sessoes.filter((x) => x.contraRelogio && x.pista === s.pista && x.formula === s.formula).sort((a, b) => a.inicio - b.inicio);
    const voltas = minhas.flatMap((x) => x.voltas.filter((v) => this.limpa(v)).map((v) => ({ sessao: x.id, inicio: x.inicio, numero: v.numero, tempo: v.tempo, s1: v.s1, s2: v.s2, s3: v.s3, auxilios: auxiliosDa(x, v) })));
    const melhor = voltas.reduce((m, v) => (!m || v.tempo < m.tempo ? v : m), null), doJogo = minhas.map((x) => x.recordeJogo).filter(Boolean).reduce((m, r) => (!m || r.tempo < m.tempo ? r : m), null);
    const ultima = voltas.at(-1) ?? null, auxilios = ultima?.auxilios ?? null;
    // O recorde do jogo pode ser de antes do app: dele só se conhecem três auxílios.
    const eu = doJogo && (!melhor || doJogo.tempo < melhor.tempo) ? { ...doJogo, doJogo: true, auxilios: { tracao: doJogo.tracao, abs: doJogo.abs, cambio: doJogo.cambio ? 3 : 1 } } : melhor && { ...melhor, igual: doJogo?.igual };
    const b = this.arm.lerFantasmas(), daPista = this.#fantasmasDe(s);
    const rivalId = daPista.find((f) => f.id === s.fantasmaId)?.id ?? daPista.filter((f) => !f.manual).sort((x, y) => y.visto - x.visto)[0]?.id ?? null;
    const placar = montarPlacar({ eu, voltas: daPista, amigos: b.amigos, rivalId });
    const menor = (k) => Math.min(...voltas.map((v) => v[k]).filter((x) => x > 0)), soma = menor('s1') + menor('s2') + menor('s3');
    return {
      sessao: resumoSessao(s), sessoes: minhas.length, voltas: voltas.slice(-40).map(({ auxilios: a, ...v }) => ({ ...v, auxilios: chaveAuxilios(a) })), total: voltas.length, melhor, doJogo, ultima,
      ideal: Number.isFinite(soma) ? { tempo: soma, s1: menor('s1'), s2: menor('s2'), s3: menor('s3') } : null, placar, amigos: b.amigos,
      auxilios: listaAuxilios(auxilios), efeito: efeitoDosAuxilios(voltas), curvas: melhor ? this.#curvasContra(minhas.find((x) => x.id === melhor.sessao), melhor, placar.filter((p) => p.temVolta), Number(contra)) : null,
    };
  }

  /** Sua melhor volta contra a de um amigo ou do rival, curva por curva. */
  #curvasContra(s, volta, opcoes, contra) {
    const mapa = this.mapa(s), g = this.grade(s, volta.numero), f = opcoes.find((x) => x.id === contra) ?? opcoes.find((x) => x.rival) ?? opcoes[0];
    const ref = f && this.#gradeFantasma(f, s.comprimento);
    if (!mapa || !g || !ref) return null;
    const { trechos } = compararVoltas(g, ref, mapa, undefined, s.voltas.find((v) => v.numero === volta.numero));
    return { contra: f.id, nome: f.nome ?? 'Rival sem nome', opcoes: opcoes.map((x) => ({ id: x.id, nome: x.nome ?? 'Rival sem nome' })), sessao: s.id, volta: volta.numero, trechos: trechos.map((t) => ({ n: t.n, nome: t.nome, perda: t.perda, causa: t.causas[0] ?? null })) };
  }

  corrida(id) {
    const gravada = this.sessao(id);
    if (!gravada) return null;
    const falta = ultimaVoltaQueFalta(gravada);
    const s = falta ? { ...gravada, voltas: [...gravada.voltas, voltaRecuperada(gravada, falta)] } : gravada;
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
    const perdaBox = medirPerdaBox(s), analise = analisarCorrida(s, comps, mapa, perdaBox);
    return {
      pneus: this.pneus(s),
      relatorio: ehCorrida(s.tipo) && s.voltas.length >= 3 ? this.#relatorio(s, mapa, perdaBox, analise.erros) : null,
      sessao: resumoSessao(s), resultado: s.resultado, classificacao: s.classificacao ?? null,
      eventos: acontecimentos(s, mapa, (n) => this.grade(s, n)),
      voltas: s.voltas.map((v) => ({ numero: v.numero, tempo: v.tempo, posicao: v.posicao, box: v.box, sc: v.sc, largada: v.largada, recuperada: Boolean(v.recuperada), composto: v.composto, nomeComposto: nomeComposto(v.composto), desgaste: v.desgasteFim && Math.max(...v.desgasteFim) })),
      ...analise,
      largada: s.largada ? analisarLargada(this.arm.lerVolta(s.id, 'largada'), s.largada, mapa) : null,
      duelos: this.duelos(s, mapa),
    };
  }

  #relatorio(s, mapa, perdaBox, erros) {
    const molhado = ehPneuDeChuva(s.voltas.at(-1).composto);
    const limpas = this.voltasLimpas(s, molhado), comGrade = limpas.filter((v) => this.grade(s, v.numero));
    const contra = (ref) => (mapa && ref && comGrade.length >= 3 ? prioridades(comGrade.map((v) => compararVoltas(this.grade(s, v.numero), ref.grade, mapa, ref.refDe, v)), mapa, comGrade.map((v) => v.numero)) : null);
    const base = { composto: s.voltas.at(-1).composto };
    const rival = contra(this.referencia(s, mapa, 'rival', base)), ideal = contra(this.referencia(s, mapa, 'ideal', base));
    const ev = mapa ? this.#evidencias(s, mapa, comGrade) : {};
    const doRecorde = ev.recorde && prioridades(ev.recorde.comps, mapa, comGrade.map((v) => v.numero)).map((c) => ({ ...c, ...ev.recorde.provas.get(c.n) })).filter((c) => c.forca).sort((a, b) => b.perda - a.perda);
    const relatorio = relatorioCorrida({
      sessao: s, curvas: ideal && comConfianca(ideal, ev), perdaBox, ritmoPneu: ritmoDosPneus(this.aprendizado(s)), erros, exigeDois: regraDoisCompostos(s), desgasteAnterior: this.#desgasteAnterior(s, s.totalVoltas),
      contraRival: rival && { nome: s.rivalMelhor.nome, curvas: rival.filter((c) => ev.rival?.provas.get(c.n)?.forca).slice(0, 3).map(({ n, nome, lado, perda, repetiu, voltas, causa }) => ({ n, nome, lado, perda, vezes: repetiu, voltas, causa })) },
      contraRecorde: doRecorde?.length ? { nome: ev.recorde.nome, curvas: doRecorde.slice(0, 4).map(({ n, nome, lado, perda, voltas, forca, p, causa }) => ({ n, nome, lado, perda, voltas, causa, p, confianca: forca > 1 ? 'alta' : 'media' })) } : null,
      combustivel: calcularCombustivel(s.voltas, s.totalVoltas), ia: nivelIA(s, limpas.map((v) => v.tempo), true),
    });
    return relatorio && { ...relatorio, dados: this.#dados(s, molhado, ideal ?? []) };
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
  /** Como o piloto gasta cada pneu que usou na sessão. */
  pneus(s) {
    if (s.contraRelogio) return []; // na tomada de tempo o pneu não gasta
    const mapa = this.mapa(s), normais = s.voltas.filter((v) => v.completa && !v.box && !v.sc && !v.garagem && !v.largada && !ehPneuDeChuva(v.composto) && !danoQuePesa(v.danos));
    return [...new Set(normais.map((v) => v.composto))].map((c) => {
      const voltas = normais.filter((v) => v.composto === c).slice(-MAX_VOLTAS_ANALISE);
      return analisarDesgaste({ voltas, grades: voltas.map((v) => this.grade(s, v.numero)), mapa, rivais: s.rivais });
    }).filter(Boolean);
  }

  /** Dica de poupar pneu no fim de uma volta de corrida, ou null. */
  recadoPneu(s, volta) {
    const { danos } = this.gravador.eu;
    if (!ehCorrida(s.tipo) || !s.totalVoltas || !danos || volta.box || volta.sc || danoQuePesa(volta.danos)) return null;
    const stint = [];
    for (const v of s.voltas.toReversed()) { if (v.box || v.composto !== volta.composto) break; if (!v.sc && !v.largada && v.desgasteIni && v.desgasteFim) stint.unshift(v); }
    const chave = `${s.id}/${s.voltas.filter((v) => v.box).length}`;
    // Pneu novo, ou voltou no tempo: a dica anterior não vale mais.
    if (this.pneuDito?.chave !== chave || this.pneuDito.volta >= volta.numero) this.pneuDito = null;
    const parada = this.planoRadio?.id === s.id ? this.planoRadio.plano?.paradas[0] : null;
    const a = this.pneus(s).find((x) => x.composto === volta.composto);
    const dica = dicaDePneu(a, {
      numVolta: volta.numero, atual: Math.max(...danos.desgaste), ate: parada?.volta ?? s.totalVoltas, dita: this.pneuDito,
      recentes: a ? stint.filter((v) => v.numero > (this.pneuDito?.volta ?? 0)).map((v) => v.desgasteFim[a.pior] - v.desgasteIni[a.pior]) : [],
    });
    if (!dica) return null;
    this.pneuDito = dica.tipo === 'melhorou' ? { ...this.pneuDito, fechada: true } : { chave, volta: volta.numero, taxa: a.taxa };
    return { nivel: 'info', tema: 'pneus', texto: dica.texto };
  }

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
    const todas = s.voltas.filter((x) => x.completa && !x.box && !x.sc && !x.largada && !danoQuePesa(x.danos));
    return {
      sessao: resumoSessao(s), volta: v?.numero ?? null, tempo: v?.tempo ?? null, referencia, tecnica, pneus: this.pneus(s),
      voltas: completas.map((x) => ({ numero: x.numero, tempo: x.tempo })),
      preparo: corrida || s.contraRelogio ? null : preparoVolta(v),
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
    if (s.contraRelogio) {
      const minha = Math.min(...s.voltas.filter((v) => this.valeTempo(v)).map((v) => v.tempo)), r = g.fantasma, nome = r?.nome ?? 'o rival';
      if (!Number.isFinite(minha)) return ['Tomada de tempo: complete uma volta limpa para eu comparar.'];
      const falta = r && minha - r.tempo, seg = (Math.abs(falta) / 1000).toFixed(2).replace('.', ',');
      return [!r ? 'Nenhum rival carregado no jogo.' : falta > 0 ? `Faltam ${seg} segundos para passar ${nome}.` : `Você está ${seg} segundos na frente de ${nome}.`, 'Aqui pneu, combustível e bateria não mudam o tempo: só a pilotagem e o acerto.'];
    }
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
    if (!s?.assistencias || !volta || !status || s.contraRelogio) return null;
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
        this.planoRadio = { id: s.id, chave, seq: p?.paradas.map((x) => x.composto).join(), plano: p ? { ...e.decisao, paradas: p.paradas, retorno: e.retorno?.frase ?? null, desgasteFim: p.stints?.at(-1)?.desgaste ?? null } : null };
        // Fica gravado o que foi recomendado em cada volta, para conferir depois da corrida.
        if (p) s.planos = [...(s.planos ?? []).filter((x) => x.volta < volta.numVolta), { volta: volta.numVolta, tipo: e.decisao.tipo, motivo: e.decisao.motivo ?? null, paradas: p.paradas.map(({ volta: v, composto }) => ({ volta: v, composto })) }];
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
      danos: danos && { asa: Math.max(danos.asaDE, danos.asaDD), asaT: danos.asaT, assoalho: danos.assoalho, difusor: danos.difusor, lateral: danos.lateral },
      desgaste: s.contraRelogio ? 0 : desgaste, rodaGasta: desgastes.indexOf(desgaste), tempSup: s.contraRelogio ? null : tel?.tempPneuSup ?? null, bandeira: status.bandeira, sc: [1, 2].includes(g.info.safetyCar), plano, paradas: volta.paradas, guia,
      carros: tabela,
      chovendo: s.clima >= 3, mudancaClima: s.contraRelogio ? null : this.#mudancaClima(s), saidaPista: this.#saidaPista(s),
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
    const usados = corrida ? [...new Set(s.voltas.map((v) => v.composto))] : [];
    const exigeDois = corrida ? regraDoisCompostos(s) && !usados.some(ehPneuDeChuva) : total >= 12;
    // Ao vivo valem as últimas voltas: se você passa a poupar (ou a forçar), o plano acompanha.
    const desgaste = medirDesgaste(s.voltas, emCurso ? 5 : undefined), desgasteAnterior = this.#desgasteAnterior(s, total), aprendido = this.aprendizado(s);
    const args = { totalVoltas: total, jogosPneus: jogos, desgaste, desgasteAnterior, msPorDesgaste: msPorDesgaste(degradacao) ?? aprendido.msPorDesgaste.valor, ritmoPneu: ritmoDosPneus(aprendido), exigeDois, molhado };
    comum.aprendido = aprendido;
    comum.desgaste = (molhado ? [7, 8] : [16, 17, 18]).map((c) => ({ composto: c, nome: nomeComposto(c), porVolta: Number(desgastePorVolta(c, desgaste, desgasteAnterior, total).toFixed(1)), fonte: desgaste[c] ? 'medido' : Object.keys(desgaste).length ? 'proporcao' : Object.keys(desgasteAnterior).length ? 'anterior' : 'tabela' }));

    if (emCurso) {
      const feitas = eu.volta.numVolta - 1;
      const sc = g.info.safetyCar === 1 || g.info.safetyCar === 2;
      const perdaAgora = sc ? Math.round(perda.ms * 0.55) : perda.ms;
      const danoAsa = eu.danos ? Math.max(eu.danos.asaDE, eu.danos.asaDD) : 0;
      const base = {
        ...args, perdaPrimeira: sc ? perdaAgora : null, danoAsa: danoAsa >= 10 ? danoAsa : 0, voltasFeitas: feitas, usados, perdaBox: perda.ms,
        atual: { composto: eu.status.compostoVisual, idade: eu.status.idadePneu, desgaste: eu.danos ? desgasteNoInicioDaVolta(eu, s, desgaste) : undefined },
      };
      const voltaAtual = eu.volta.numVolta;
      const tabela = tabelaRivais(g.carros, g.jogador, s);
      const ctx = { voltaAtual, msPorCarro: aprendido.msPorCarro.valor, perdaBox: perda.ms, ritmo: ritmoRecente(s.voltas.map((v) => ({ n: v.numero, ...v }))), undercut: undercut(tabela, degradacao) };
      if (!sc) base.trafego = custoTrafego(tabela, ctx); // com safety car o pelotão se junta de qualquer jeito
      const { planos, janela, decisao } = this.#decidir(base, tabela, ctx, s, sc ? perda.ms - perdaAgora : 0);
      const alertas = alertasClima(s, mediana(s.voltas.filter((v) => !v.box).map((v) => v.tempo)), eu.volta.numVolta, eu.status.compostoVisual);
      if (sc && planos[0]) {
        const nome = g.info.safetyCar === 1 ? 'Safety car' : 'Safety car virtual', ja = planos[0].paradas[0];
        alertas.unshift({ nivel: 'alto', tema: 'estrategia', texto: ja?.volta === voltaAtual
          ? `${nome}: pare agora e coloque ${ja.nome.toLowerCase()}. Custa cerca de ${Math.round(perdaAgora / 1000)} s em vez de ${Math.round(perda.ms / 1000)} s.` : `${nome}: fique na pista. Parar agora não compensa.` });
      }
      if (eu.danos && Math.max(...eu.danos.desgaste) > 70) alertas.unshift({ nivel: 'alto', tema: 'pneus', texto: 'Pneu acima de 70% de desgaste: ritmo caindo e risco de furo.' });
      const ja = planos[0]?.paradas[0];
      const retorno = ja ? preverRetorno(tabela, ja.volta, { ...ctx, perdaBox: ja.volta === voltaAtual ? perdaAgora : perda.ms }) : null;
      return {
        ...comum, exigeDois, retorno: retorno && { ...retorno, volta: ja.volta, frase: fraseRetorno(retorno) }, janela, decisao, undercut: ctx.undercut, opcoes: opcoesDeParada(janela, tabela, ctx), voltaAtual, planos, alertas, seParar: posicaoAposParada(g.carros, g.jogador, perdaAgora),
        jogo: g.info.janelaIdeal ? { ideal: g.info.janelaIdeal, limite: g.info.janelaLimite, retorno: g.info.posicaoRetorno } : null,
      };
    }
    // Planejamento antes da corrida (ou revisão depois dela): testa cada pneu de largada.
    const planos = [];
    for (const composto of molhado ? [7, 8] : [16, 17, 18]) {
      const alvo = { composto, idade: 0, desgaste: 0 };
      planos.push(...planejar({ ...args, jogosPneus: null, voltasFeitas: 0, perdaBox: perda.ms, atual: alvo }).map((p) => ({ ...p, largada: nomeComposto(composto) })));
    }
    planos.sort((a, b) => a.custo - b.custo);
    const melhores = planos.slice(0, 4).map((p) => ({ ...p, diferenca: p.custo - planos[0].custo }));
    const feito = corrida && s.voltas.length ? stintsFeitos(s) : null;
    return { ...comum, exigeDois, planos: melhores, alertas: [], feito };
  }

  /** Desgaste por volta em corridas anteriores do mesmo tamanho nesta pista. */
  #desgasteAnterior(s, total) {
    const chave = `${s.id}/${total}`;
    if (this.desgasteCache?.chave !== chave) {
      const parecidas = this.arm.listarSessoes().filter((x) => x.id !== s.id && x.pista === s.pista && !x.simulada === !s.simulada && ehCorrida(x.tipo) && x.totalVoltas && Math.abs(x.totalVoltas - total) <= total * 0.25 && x.formula === s.formula);
      this.desgasteCache = { chave, taxas: medirDesgaste(parecidas.flatMap((x) => x.voltas)) };
    }
    return this.desgasteCache.taxas;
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
    // Já anunciou uma volta e ela continua boa: não fica trocando por uma diferença que o piloto não sente.
    const dita = this.planoRadio?.id === s.id && seq(p) === this.planoRadio.seq ? this.planoRadio.plano?.paradas[0]?.volta : null;
    if (janela && dita && dita !== janela.ideal && janela.voltas.find((v) => v.volta === dita)?.dif <= 800) {
      const [igual] = planejar({ ...base, sequencia: p.paradas.map((x) => x.composto), primeiraParada: dita - base.voltasFeitas });
      if (igual) return pronto(igual, 'ritmo', null, janela);
    }
    if (base.danoAsa && p.paradas.length) {
      const [sem] = planejar({ ...base, danoAsa: 0 });
      if (sem.paradas[0]?.volta !== p.paradas[0].volta) return pronto(p, 'dano', `a asa dianteira está com ${base.danoAsa}% de dano`, janela);
    }
    return pronto(p, 'ritmo', null, janela);
  }

  /** Chamado ao fim de cada volta: analisa e prepara o recado do engenheiro. */
  debrief(sessao, volta) {
    const dano = danoQuePesa(volta.danos);
    if (dano) return this.#debriefComDano(sessao, volta, dano);
    const a = this.analise(sessao.id, { volta: volta.numero });
    if (!a?.comparacao || a.volta !== volta.numero || !this.limpa({ ...volta, valida: true })) return null;
    // Não repete a mesma curva em voltas seguidas: dá tempo de você corrigir.
    if (this.curvasDitas?.id !== sessao.id) this.curvasDitas = { id: sessao.id, em: new Map() };
    const { em } = this.curvasDitas, evitar = new Set([...em].filter(([, n]) => volta.numero > n && volta.numero - n < 3).map(([n]) => n));
    const confiancas = new Map(a.prioridades.map((p) => [p.n, p.confianca]));
    // Durante um treino, só a curva treinada importa: das outras, ele só avisa a saída de pista.
    const treinando = Boolean(this.#treinoAtivo(sessao));
    const frases = (simples) => resumoRadio(volta, a.comparacao, a.referencia, simples, a.habitos, evitar, confiancas).filter((f, i) => !treinando || !i || f.startsWith('Você saiu da pista'));
    const normais = frases(false);
    for (const t of a.comparacao.trechos) if (normais.some((f) => f.includes(`${t.nome}: perdeu`) && !f.includes('deslize'))) em.set(t.n, volta.numero);
    const piores = a.comparacao.trechos.map((t) => ({ ...t, perda: t.propria })).filter((t) => t.perda >= 30 && !t.especial).sort((x, y) => y.perda - x.perda).slice(0, 3);
    this.ultimoDebrief = {
      volta: volta.numero, tempo: volta.tempo, valida: volta.valida, referencia: a.referencia, trechos: piores,
      frases: normais, frasesSimples: frases(true),
    };
    return this.ultimoDebrief;
  }

  /** Carro quebrado: diz uma vez que a perda é do carro e o que fazer, e não cobra curva nenhuma até consertar. */
  #debriefComDano(s, volta, dano) {
    if (volta.box || volta.garagem || volta.sc) return null;
    const antes = s.voltas.findLast((v) => v.numero < volta.numero), d = danoQuePesa(antes?.danos);
    if (d && d.peca === dano.peca && dano.pct - d.pct < 10 && this.danoDito === s.id) return null;
    this.danoDito = s.id;
    const plano = this.planoRadio?.id === s.id ? this.planoRadio.plano : null, para = plano?.paradas[0];
    const conserto = dano.peca !== 'asaD' ? null : !ehCorrida(s.tipo) ? 'Volte ao box para trocar a asa.' : para ? `A asa é trocada na parada, volta ${para.volta}.` : plano ? 'Parar só para trocar a asa não compensa: leve assim até o fim.' : null;
    const frases = [`${dano.nome[0].toUpperCase()}${dano.nome.slice(1)} com ${dano.pct}% de dano: o carro está mais lento.`, 'Freie um pouco antes nas curvas. Não conto esses erros como seus até consertar.', conserto].filter(Boolean);
    this.ultimoDebrief = { volta: volta.numero, tempo: volta.tempo, valida: volta.valida, referencia: null, trechos: [], frases, frasesSimples: frases };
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
      parada: plano ? (plano.paradas[0] ? { ...plano.paradas[0], retorno: plano.retorno } : { fim: true }) : null, tempoClima: CLIMAS[s.clima] ?? null,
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
      desgaste: danos?.desgaste ?? null, taxaPneu: medirDesgaste(s.voltas, 5)[status?.compostoVisual] ?? null, gapFrente: volta.frenteMin * 60000 + volta.frenteMs,
      composto: status ? nomeComposto(status.compostoVisual) : null, compostoId: status?.compostoVisual, idadePneu: status?.idadePneu,
      combustivel: ehCorrida(s.tipo) ? this.margemCombustivel(s) : status?.voltasCombustivel ?? null, ers: status ? status.ersEnergia / 4e6 : null, guia: this.modoEnergia(), penalidades: volta.penalidades,
    };
    if (s.contraRelogio) Object.assign(saida, { desgaste: null, taxaPneu: null, combustivel: null, ers: null, tomada: { rival: g.fantasma && { nome: g.fantasma.nome, tempo: g.fantasma.tempo } } }); // nada disso muda na tomada de tempo
    Object.assign(saida, this.#painelAoVivo(s));
    const limpas = s.voltas.filter((v) => this.valeTempo(v));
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

/** Tudo o que aconteceu na corrida, em ordem: o que o jogo avisou e o que as voltas gravadas mostram. `outro` = não foi com você. */
function acontecimentos(s, mapa, gradeDe) {
  const lista = s.eventos.map((e) => ({ ...e }));
  const add = (volta, d, tipo, texto) => lista.push({ volta, d, tipo, texto });
  const curvas = mapa?.curvas ?? [], P = (v) => (v ? `P${v}` : '');
  s.voltas.forEach((v, i) => {
    if (v.largada && v.posIni && v.posicao) add(v.numero, -1, 'largada', `Largou em ${P(v.posIni)} e fechou a volta 1 em ${P(v.posicao)}`);
    if (v.box && !s.voltas[i - 1]?.box) {
      const depois = s.voltas[i + 1];
      add(v.numero, Infinity, 'box', depois && ehCorrida(s.tipo) ? `Parou no box: ${nomeComposto(v.composto).toLowerCase()} → ${nomeComposto(depois.composto).toLowerCase()}${depois.posicao ? `. Fechou a volta seguinte em ${P(depois.posicao)}` : ''}` : 'Passou pelo box');
    }
    if (v.amarelas?.length) {
      const nela = curvas.filter((c) => naAmarela(v, c)).map((c) => c.nome);
      add(v.numero, v.amarelas[0][0], 'amarela', `Bandeira amarela${nela.length > 1 ? `, da ${nela[0]} à ${nela.at(-1)}` : nela.length ? `, na ${nela[0]}` : ''}`);
    }
    const g = curvas.length && v.completa && !v.box ? gradeDe(v.numero) : null;
    for (const x of g ? saidasDePista(g) : []) {
      const c = curvas.find((k) => x.ini >= k.segIni && x.ini <= k.segFim);
      add(v.numero, x.ini * PASSO, 'fora', `Saiu da pista${c ? ` na ${c.nome}` : ''}`);
    }
  });
  if (s.resultado) add(s.voltas.at(-1).numero, Infinity, 'chegada', `Bandeirada: ${P(s.resultado.posicao)}`);
  return lista.sort((a, b) => a.volta - b.volta || (a.d ?? 0) - (b.d ?? 0));
}

/** Volta que o jogo contou no resultado e o app não gravou: só o tempo é certo; o desgaste segue o das voltas anteriores. */
function voltaRecuperada(s, { numero, tempo }) {
  const u = s.voltas.at(-1), taxa = u.desgasteFim && u.desgasteIni && !u.box ? u.desgasteFim.map((x, i) => x - u.desgasteIni[i]) : null;
  return {
    numero, tempo, s1: 0, s2: 0, s3: 0, valida: true, completa: false, recuperada: true, box: false, sc: false, garagem: false, largada: false, composto: u.composto, idadePneu: (u.idadePneu ?? 0) + 1,
    desgasteIni: u.desgasteFim, desgasteFim: taxa && u.desgasteFim.map((x, i) => Math.min(100, x + taxa[i])), posicao: s.resultado.posicao, voltasCombustivel: u.voltasCombustivel, ersMin: null, danos: u.danos,
  };
}

/** Sensibilidade do piloto ao pneu gasto (ms por volta a cada 1%), quando já há voltas para medir. */
function msPorDesgaste(degradacao) {
  const medidas = Object.values(degradacao).filter((d) => d.amostras >= 5 && d.desgastePorVolta > 1).map((d) => d.taxa / d.desgastePorVolta);
  return medidas.length ? limitar(media(medidas), 20, 50) : undefined;
}

/** O plano conta voltas inteiras a partir do começo da atual: tira o que ela já gastou. */
function desgasteNoInicioDaVolta({ danos, status, volta }, s, medido) {
  const agora = Math.max(...danos.desgaste), feito = limitar(volta.distancia / s.comprimento, 0, 1);
  return Math.max(0, agora - feito * desgastePorVolta(status.compostoVisual, medido, {}, s.totalVoltas));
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
