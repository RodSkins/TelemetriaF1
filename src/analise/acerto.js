// Sugestões de acerto a partir do comportamento medido do carro.
import { SIGNIFICATIVO, acimaDeUm, acimaDoLimite, confiancaDoP, diferentes, holm, textoP, maiorQue } from './estatistica.js';
import { ACERTOS_BASE, CAMPOS_BASE } from './acertosBase.js';
import { LIMITE_PATINA, LIMITE_TRAVA } from './voltas.js';
import { ehPneuDeChuva, nomeComposto } from '../constantes.js';
import { limitar, media, mediana } from './util.js';

// [rótulo, mínimo, máximo, casas, unidade] — faixas do menu de acerto do F1 25.
export const CAMPOS = {
  asaDianteira: ['Asa dianteira', 0, 50, 0, ''], asaTraseira: ['Asa traseira', 0, 50, 0, ''],
  difAcelerando: ['Diferencial acelerando', 10, 100, 0, '%'], difSoltando: ['Diferencial sem acelerar', 10, 100, 0, '%'],
  cambagemDianteira: ['Cambagem dianteira', -3.5, -2.5, 2, '°'], cambagemTraseira: ['Cambagem traseira', -2.2, -0.7, 2, '°'],
  convergenciaDianteira: ['Convergência dianteira', 0, 0.5, 2, '°'], convergenciaTraseira: ['Convergência traseira', 0, 0.5, 2, '°'],
  suspensaoDianteira: ['Suspensão dianteira', 1, 41, 0, ''], suspensaoTraseira: ['Suspensão traseira', 1, 41, 0, ''],
  barraDianteira: ['Barra estabilizadora dianteira', 1, 21, 0, ''], barraTraseira: ['Barra estabilizadora traseira', 1, 21, 0, ''],
  alturaDianteira: ['Altura dianteira', 10, 40, 0, ''], alturaTraseira: ['Altura traseira', 40, 100, 0, ''],
  pressaoFreio: ['Pressão do freio', 80, 100, 0, '%'], balancoFreio: ['Balanço de freio (dianteira)', 50, 70, 0, '%'],
  freioMotor: ['Freio motor', 0, 100, 0, '%'],
  pressaoDD: ['Pressão pneu diant. direito', 22.5, 29.5, 1, ' psi'], pressaoDE: ['Pressão pneu diant. esquerdo', 22.5, 29.5, 1, ' psi'],
  pressaoTD: ['Pressão pneu tras. direito', 20.5, 26.5, 1, ' psi'], pressaoTE: ['Pressão pneu tras. esquerdo', 20.5, 26.5, 1, ' psi'],
};

// Diferença de deriva dianteira − traseira (rad). Positivo = sai de frente. Ponto de partida, a calibrar com uso real.
export const SAI_DE_FRENTE = 0.02;
export const SAI_DE_TRASEIRA = -0.012;
const JANELA_PNEU = [85, 105]; // °C no miolo, slicks

// Traseira escorregando 3° a mais que a dianteira. Nas corridas reais, um acerto estável dá menos de 1 por volta e um solto passa de 2.
const ESCAPADA = 0.05;
const ESCAPADAS_DEMAIS = 1.5; // por volta

/** Momentos da volta em que a traseira escapou. A média da curva esconde isso: a escapada dura poucos metros. */
export function escapadas(g, mapa) {
  const lista = [];
  if (!g?.escF || !g.gLat) return lista;
  let aberta = null, fim = -9;
  for (let i = 0; i < g.n; i++) {
    const x = Math.abs(g.gLat[i]) > 1 && g.v[i] > 60 && !(g.fora?.[i] >= 2) ? g.escT[i] - g.escF[i] : 0;
    if (x > ESCAPADA) {
      if (!aberta || i - fim > 6) {
        aberta = { curva: mapa.curvas.find((c) => i >= c.segIni && i <= c.segFim)?.n ?? null, saida: g.acel[i] > 0.3, pico: x };
        lista.push(aberta);
      }
      aberta.pico = Math.max(aberta.pico, x);
      fim = i;
    }
  }
  return lista;
}

/** O ponto de partida deixa a traseira bem mais solta que o acerto de hoje? */
export const soltaMais = (base, atual) => Boolean(base && atual) && (atual.asaTraseira - base.asaTraseira >= 3 || base.barraTraseira - atual.barraTraseira >= 5);

export function acertoBase(pista, molhado, carro2026 = false) {
  const valores = ACERTOS_BASE[carro2026 ? 2026 : 2025][pista]?.[molhado ? 1 : 0];
  return valores ? Object.fromEntries(CAMPOS_BASE.map((c, i) => [c, valores[i]])) : null;
}

export const CONTROLES = { controle: 'Controle', teclado: 'Teclado', volante: 'Volante' };

/**
 * Adapta o ponto de partida às assistências ligadas e a como a pessoa joga, e diz o que cada coisa muda no acerto.
 * Controle: guias da comunidade pedem 10 a 15 pontos a menos no diferencial e mais asa traseira. Os outros limites são estimativas.
 * @param aux { tracao, abs, cambio, freio, direcao }
 * @param controle chave de CONTROLES, ou null se a pessoa ainda não disse
 * @returns { valores, itens: [{ nome, texto, campos }] }
 */
export function acertoParaAuxilios(base, aux = {}, controle = null) {
  const valores = base && { ...base }, itens = [];
  const teto = (campo, max) => { if (!valores || !(valores[campo] > max)) return []; valores[campo] = max; return [campo]; };
  const somar = (campo, delta) => { if (valores) valores[campo] = limitar(valores[campo] + delta, CAMPOS[campo][1], CAMPOS[campo][2]); return campo; };
  const add = (nome, texto, campos = []) => itens.push({ nome, texto, campos });
  if (aux.tracao === 0) add('Controle de tração desligado', 'Quem segura as rodas de trás é o seu pé. Um diferencial mais aberto ao acelerar deixa a saída de curva mais fácil de controlar.', teto('difAcelerando', 60));
  else if (aux.tracao === 1) add('Controle de tração médio', 'O jogo só ajuda em parte: o diferencial ao acelerar fica um pouco mais aberto que o publicado.', teto('difAcelerando', 80));
  else if (aux.tracao === 2) add('Controle de tração total', 'O jogo não deixa patinar, então dá para usar o diferencial mais fechado e ganhar tração.');
  if (aux.abs === 0) add('ABS desligado', 'A roda trava se você pisar tudo. Menos pressão de freio dá margem para pisar forte sem travar.', teto('pressaoFreio', 95));
  else if (aux.abs === 1) { if (valores) valores.pressaoFreio = 100; add('ABS ligado', 'A roda não trava: use 100% de pressão de freio.', ['pressaoFreio']); }
  if (aux.freio > 0) add('Assistência de frenagem ligada', 'O jogo freia junto com você, então mexer no freio quase não muda nada. O app não sugere mudanças nos freios.');
  if (aux.cambio === 3) add('Câmbio automático', 'O jogo escolhe a marcha. O app não cobra marcha errada, e as reduções dele pedem uma traseira firme: não abra demais o diferencial sem acelerar.');
  if (aux.direcao === 1) add('Assistência de direção ligada', 'O jogo vira junto com você. As medidas de sair de frente e de traseira ficam menos confiáveis.');
  // Com controle de tração total o jogo já segura as rodas: o diferencial pode ficar como está.
  const dif = (delta) => (aux.tracao === 2 ? [] : [somar('difAcelerando', delta)]);
  if (controle === 'controle') add('Você joga no controle', 'O gatilho é curto e o analógico vira rápido: é mais fácil soltar a traseira do que no volante. O ponto de partida ganha asa traseira e, se o controle de tração não for total, um diferencial mais aberto.', [somar('asaTraseira', 2), ...dif(-10)]);
  else if (controle === 'teclado') add('Você joga no teclado', 'A tecla é tudo ou nada: acelera, freia e vira de uma vez. O ponto de partida fica ainda mais estável atrás e, sem ABS, com menos pressão de freio. São estimativas do app: não há guia confiável para teclado.', [somar('asaTraseira', 4), ...dif(-20), ...(aux.abs === 0 ? teto('pressaoFreio', 90) : [])]);
  else if (controle === 'volante') add('Você joga no volante', 'Os pedais dão controle fino, e é com volante que muitos desses acertos são feitos. O ponto de partida não muda por isso.');
  return { valores, itens };
}

export const chaveAcerto = (a) => (a ? Object.keys(CAMPOS).map((c) => a[c]).join('|') : null);

const faixa = (v) => (v < 130 ? 'lentas' : v < 200 ? 'médias' : 'rápidas');
const pct = (x) => Math.round(x * 100);

/**
 * @param voltas voltas com o acerto em avaliação
 * @param medidas por volta, lista de { curva, medida } (medirCurva)
 * @param soltas por volta, o resultado de escapadas()
 * @param soltasAntes o mesmo, com os outros acertos usados nesta pista
 */
export function sugerirAcerto({ voltas, medidas, acerto, radarRivais = [], auxilios = {}, soltas = [], soltasAntes = [] }) {
  if (!voltas.length) return { sugestoes: [], sintomas: [], traseira: null };
  const sintomas = [];
  const propostas = [];
  const testes = [];
  // Todo sintoma medido entra na correção, mesmo o que não passou do limite.
  const testar = (valores, limite, piso) => { const t = { bruto: acimaDoLimite(valores, limite, piso) }; testes.push(t); return t; };
  const porVolta = (filtro, valor) => medidas.map((m) => m.filter(filtro).map(valor)).filter((l) => l.length);
  // Sem teste = regra do jogo, que não depende de medição.
  const propor = (campo, delta, motivo, peso, teste = null) => propostas.push({ campo, delta, motivo, peso, teste });
  const chuva = voltas.some((v) => ehPneuDeChuva(v.composto));

  const passagens = medidas.flat();
  const porFaixa = {};
  for (const p of passagens) {
    if (p.medida.equilibrio === null || p.medida.fora >= 3) continue;
    (porFaixa[faixa(p.medida.vMin)] ??= []).push(p.medida.equilibrio);
  }
  for (const [nome, lista] of Object.entries(porFaixa)) {
    if (lista.length < 3) continue;
    const eq = mediana(lista);
    const daVolta = porVolta(({ medida: m }) => m.equilibrio !== null && !(m.fora >= 3) && faixa(m.vMin) === nome, (x) => x.medida.equilibrio * Math.sign(eq)).map(mediana);
    const t = testar(daVolta, eq > 0 ? SAI_DE_FRENTE : -SAI_DE_TRASEIRA, 0.001);
    if (eq > SAI_DE_FRENTE) {
      const txt = `Sai de frente nas curvas ${nome}`;
      sintomas.push({ texto: txt, valor: `${(eq * 57.3).toFixed(1)}° a mais de deriva na dianteira`, nivel: eq > 2 * SAI_DE_FRENTE ? 'alto' : 'medio', teste: t });
      if (nome === 'lentas') { propor('barraDianteira', -2, txt, 60, t); propor('difSoltando', -5, txt, 50, t); }
      else { propor('asaDianteira', nome === 'rápidas' ? 3 : 2, txt, 70, t); propor('barraDianteira', -1, txt, 40, t); }
    } else if (eq < SAI_DE_TRASEIRA) {
      const txt = `Sai de traseira nas curvas ${nome}`;
      sintomas.push({ texto: txt, valor: `${(-eq * 57.3).toFixed(1)}° a mais de deriva na traseira`, nivel: eq < 2 * SAI_DE_TRASEIRA ? 'alto' : 'medio', teste: t });
      if (nome === 'lentas') { propor('barraTraseira', -2, txt, 60, t); propor('difSoltando', 5, txt, 50, t); }
      else { propor('asaTraseira', nome === 'rápidas' ? 3 : 2, txt, 70, t); propor('barraTraseira', -1, txt, 40, t); }
    }
  }

  // Traseira escapando: demais em si, ou bem mais que com os outros acertos que você usou aqui.
  let traseira = null;
  if (soltas.length) {
    const n = soltas.map((l) => l.length), antes = soltasAntes.map((l) => l.length), agora = media(n), comparar = antes.length >= 3 && n.length >= 3;
    const ps = [acimaDoLimite(n, ESCAPADAS_DEMAIS, 0.5), comparar ? maiorQue(n, antes, 0.5) : null].filter((p) => p !== null);
    const t = { bruto: ps.length ? Math.min(1, Math.min(...ps) * ps.length) : null };
    testes.push(t);
    const mais = comparar && agora - media(antes) >= 1;
    if (agora > ESCAPADAS_DEMAIS || (mais && agora >= 1)) {
      const todas = soltas.flat(), saindo = todas.filter((x) => x.saida).length, naSaida = saindo >= todas.length / 2;
      const curvas = [...Map.groupBy(todas.filter((x) => x.curva), (x) => x.curva)].sort((a, b) => b[1].length - a[1].length).slice(0, 2).map(([c]) => c);
      const f = (x) => x.toFixed(1).replace('.', ','), txt = `Traseira escapando na ${naSaida ? 'saída' : 'entrada'} de curva`;
      traseira = { naSaida, curvas, teste: t };
      sintomas.push({ texto: txt, valor: `${f(agora)} ${agora < 2 ? 'vez' : 'vezes'} por volta${antes.length >= 3 ? `, contra ${f(media(antes))} com os outros acertos que você usou aqui` : ''}`, nivel: agora > 2 * ESCAPADAS_DEMAIS ? 'alto' : 'medio', teste: t });
      if (naSaida) { propor('difAcelerando', -10, txt, 80, t); propor('barraTraseira', -3, txt, 75, t); propor('asaTraseira', 2, txt, 60, t); }
      else { propor('difSoltando', 5, txt, 80, t); propor('balancoFreio', 1, txt, 70, t); propor('asaTraseira', 2, txt, 60, t); }
    }
  }

  const freadas = passagens.filter((p) => p.medida.freada !== null && p.medida.pressao > 0.4);
  const travadas = freadas.filter((p) => p.medida.trava > LIMITE_TRAVA).length / (freadas.length || 1);
  const testeTrava = testar(porVolta((x) => x.medida.freada !== null && x.medida.pressao > 0.4, (x) => (x.medida.trava > LIMITE_TRAVA ? 1 : 0)).map(media), 0.2, 0.03);
  // Com ABS ou frenagem assistida, quem controla o freio é o jogo: não há o que ajustar.
  if (freadas.length >= 5 && travadas > 0.2 && auxilios.abs !== 1 && !auxilios.freio) {
    const txt = `Trava a dianteira em ${pct(travadas)}% das freadas fortes`;
    sintomas.push({ texto: 'Dianteira travando', valor: `${pct(travadas)}% das freadas fortes`, nivel: travadas > 0.4 ? 'alto' : 'medio', teste: testeTrava });
    propor('balancoFreio', -1, txt, 65, testeTrava);
    propor('pressaoFreio', -3, txt, 55, testeTrava);
  }
  const saidas = passagens.filter((p) => p.medida.vMin < 180);
  const patinadas = saidas.filter((p) => p.medida.patina > LIMITE_PATINA).length / (saidas.length || 1);
  const testePatina = testar(porVolta((x) => x.medida.vMin < 180, (x) => (x.medida.patina > LIMITE_PATINA ? 1 : 0)).map(media), 0.25, 0.03);
  if (saidas.length >= 5 && patinadas > 0.25 && auxilios.tracao !== 2) {
    const txt = `Patina em ${pct(patinadas)}% das saídas de curva`;
    sintomas.push({ texto: 'Traseira patinando', valor: `${pct(patinadas)}% das saídas`, nivel: patinadas > 0.5 ? 'alto' : 'medio', teste: testePatina });
    propor('difAcelerando', auxilios.tracao === 1 ? -5 : -10, txt, 65, testePatina);
    propor('suspensaoTraseira', -2, txt, 35, testePatina);
  }

  // Temperatura do miolo dos pneus
  if (!chuva) {
    const comTemp = voltas.filter((v) => v.tempInt?.some((t) => t > 0));
    if (comTemp.length) {
      const eixo = (a, b) => comTemp.map((v) => (v.tempInt[a] + v.tempInt[b]) / 2);
      for (const [nome, lista, campos] of [['dianteiros', eixo(2, 3), ['pressaoDD', 'pressaoDE']], ['traseiros', eixo(0, 1), ['pressaoTD', 'pressaoTE']]]) {
        const t = media(lista), quente = t > JANELA_PNEU[1], frio = t < JANELA_PNEU[0];
        const teste = quente || t > media(JANELA_PNEU) ? testar(lista, JANELA_PNEU[1], 0.5) : testar(lista.map((x) => -x), -JANELA_PNEU[0], 0.5);
        if (!quente && !frio) continue;
        const txt = `Pneus ${nome} ${quente ? 'quentes' : 'frios'} demais`;
        sintomas.push({ texto: txt, valor: `${Math.round(t)} °C no miolo (ideal ${JANELA_PNEU.join(' a ')} °C)`, nivel: 'medio', teste });
        for (const c of campos) propor(c, quente ? -0.6 : 0.6, txt, 45, teste);
      }
    }
  }

  // Desgaste: compara eixos usando só voltas em que o pneu não foi trocado
  const taxas = voltas.filter((v) => !v.box && v.desgasteIni && v.desgasteFim)
    .map((v) => v.desgasteFim.map((x, i) => x - v.desgasteIni[i])).filter((t) => t.every((x) => x >= 0) && media(t) > 0.2);
  if (taxas.length >= 3) {
    const diant = media(taxas.map((t) => (t[2] + t[3]) / 2));
    const tras = media(taxas.map((t) => (t[0] + t[1]) / 2));
    const eixos = taxas.map((x) => [(x[2] + x[3]) / 2, (x[0] + x[1]) / 2]), t = testar(eixos.map(([d, r]) => (diant > tras ? d - 1.35 * r : r - 1.35 * d)), 0, 0.05);
    if (diant > tras * 1.35) {
      sintomas.push({ texto: 'Dianteira gasta mais que a traseira', valor: `${diant.toFixed(1)}% contra ${tras.toFixed(1)}% por volta`, nivel: 'medio', teste: t });
      propor('barraDianteira', -1, 'Pneu dianteiro gasta mais rápido', 35, t);
    } else if (tras > diant * 1.35) {
      sintomas.push({ texto: 'Traseira gasta mais que a dianteira', valor: `${tras.toFixed(1)}% contra ${diant.toFixed(1)}% por volta`, nivel: 'medio', teste: t });
      propor('difAcelerando', -5, 'Pneu traseiro gasta mais rápido', 35, t);
    }
  }

  // Velocidade de reta contra os adversários
  const meuRadar = Math.max(0, ...voltas.map((v) => v.radar ?? 0));
  const rivais = radarRivais.filter((x) => x > 0);
  if (meuRadar && rivais.length >= 5) {
    const dif = meuRadar - mediana(rivais), t = { bruto: acimaDeUm(rivais, meuRadar, 1) };
    testes.push(t);
    if (dif <= -6) {
      sintomas.push({ texto: 'Lento de reta', valor: `${Math.round(-dif)} km/h abaixo da mediana do grid no radar`, nivel: dif < -12 ? 'alto' : 'medio', teste: t });
      propor('asaTraseira', -2, 'Lento de reta', 45, t);
      propor('asaDianteira', -2, 'Lento de reta', 45, t);
    }
  }

  if (auxilios.abs === 1 && acerto?.pressaoFreio < 100) propor('pressaoFreio', 100 - acerto.pressaoFreio, 'Com o ABS ligado a roda não trava: use toda a pressão', 40);
  if (auxilios.tracao === 2 && acerto?.difAcelerando < 70) propor('difAcelerando', 10, 'Com o controle de tração total, o diferencial mais fechado empurra melhor na saída', 30);

  holm(testes.map((t) => t.bruto)).forEach((p, i) => { testes[i].p = p; });
  const uteis = traseira ? propostas.filter((p) => !(SOLTA_TRASEIRA[p.campo] * p.delta > 0)) : propostas;
  return { sintomas: sintomas.map(({ teste, ...x }) => ({ ...x, p: teste.p, confianca: confiancaDoP(teste.p) })), sugestoes: acerto ? consolidar(uteis, acerto) : [], traseira: traseira && { naSaida: traseira.naSaida, curvas: traseira.curvas, confianca: confiancaDoP(traseira.teste.p) } };
}

// Para que lado cada item deixa a traseira mais solta. Com ela já escapando, nada disso é sugerido.
const SOLTA_TRASEIRA = { difAcelerando: 1, asaTraseira: -1, asaDianteira: 1, barraTraseira: 1, barraDianteira: -1 };

/** Junta propostas do mesmo item; quando se contradizem, fica só o saldo. */
function consolidar(propostas, acerto) {
  const porCampo = new Map();
  for (const p of propostas) {
    const x = porCampo.get(p.campo) ?? { campo: p.campo, delta: 0, peso: 0, motivos: new Set(), provas: [] };
    x.delta += p.delta;
    x.peso = Math.max(x.peso, p.peso);
    x.motivos.add(p.motivo);
    x.provas.push(p);
    porCampo.set(p.campo, x);
  }
  const saida = [];
  for (const { campo, delta, peso, motivos, provas } of porCampo.values()) {
    const [rotulo, min, max, casas, unidade] = CAMPOS[campo];
    const de = acerto[campo];
    if (de == null) continue;
    const para = Number(limitar(de + delta, min, max).toFixed(casas));
    if (Math.abs(para - de) < 0.01) continue; // já está no limite do menu
    // Só contam os motivos que empurram para o lado da sugestão.
    const lado = provas.filter((x) => Math.sign(x.delta) === Math.sign(para - de)), regra = lado.some((x) => !x.teste), ps = lado.map((x) => x.teste?.p).filter((x) => x != null);
    const p = regra || !ps.length ? null : Math.min(...ps);
    saida.push({ campo, rotulo, de, para, unidade, motivo: [...motivos].join('; '), peso, p, regra, confianca: regra ? 'alta' : confiancaDoP(p) });
  }
  return saida.sort((a, b) => (a.confianca === 'baixa') - (b.confianca === 'baixa') || b.peso - a.peso);
}

/** Desempenho de cada acerto usado, comparando só voltas limpas com o mesmo pneu. */
export function compararAcertos(voltasLimpas) {
  const grupos = new Map();
  for (const v of voltasLimpas) {
    if (!v.acerto) continue;
    const chave = `${chaveAcerto(v.acerto)}#${v.composto}`;
    const g = grupos.get(chave) ?? { acerto: v.acerto, composto: nomeComposto(v.composto), tempos: [], origem: `${v.nomeSessao}, volta ${v.numero}` };
    g.tempos.push(v.tempo);
    grupos.set(chave, g);
  }
  return [...grupos.values()].map(({ tempos, ...g }) => ({
    ...g, voltas: tempos.length, melhor: Math.min(...tempos), mediana: Math.round(mediana(tempos)),
  })).sort((a, b) => a.melhor - b.melhor);
}

/**
 * Teste A/B: o acerto atual contra o anterior, só com voltas limpas do mesmo pneu.
 * @param voltas voltas limpas em ordem cronológica, com `acerto` e `composto`
 */
export function testeAB(voltas) {
  const comAcerto = voltas.filter((v) => v.acerto);
  if (!comAcerto.length) return null;
  const atual = comAcerto.at(-1);
  const chaveB = chaveAcerto(atual.acerto);
  const mesmoPneu = comAcerto.filter((v) => v.composto === atual.composto);
  const b = mesmoPneu.filter((v) => chaveAcerto(v.acerto) === chaveB);
  const anterior = mesmoPneu.findLast((v) => chaveAcerto(v.acerto) !== chaveB);
  if (!anterior) return { faltaMudar: true, voltas: b.length };
  const chaveA = chaveAcerto(anterior.acerto);
  const a = mesmoPneu.filter((v) => chaveAcerto(v.acerto) === chaveA);
  const resumo = (lista) => {
    const t = lista.map((v) => v.tempo), m = mediana(t);
    return { voltas: t.length, mediana: Math.round(m), melhor: Math.min(...t), ruido: Math.round(1.48 * mediana(t.map((x) => Math.abs(x - m)))) };
  };
  const ra = resumo(a), rb = resumo(b);
  const mudancas = Object.keys(CAMPOS).filter((c) => anterior.acerto[c] !== atual.acerto[c])
    .map((c) => ({ campo: c, rotulo: CAMPOS[c][0], de: anterior.acerto[c], para: atual.acerto[c] }));
  const delta = rb.mediana - ra.mediana;
  const ruido = Math.max(ra.ruido, rb.ruido, 80), p = diferentes(a.map((v) => v.tempo), b.map((v) => v.tempo), 50);
  const faltam = Math.max(0, 3 - rb.voltas);
  const veredito = faltam || ra.voltas < 3 ? 'faltam' : !(p < SIGNIFICATIVO) ? 'inconclusivo' : delta < 0 ? 'melhorou' : 'piorou';
  const s = (ms) => (Math.abs(ms) / 1000).toFixed(2).replace('.', ',');
  const texto = {
    faltam: faltam ? `Dê mais ${faltam} ${faltam === 1 ? 'volta limpa' : 'voltas limpas'} com o acerto novo para comparar.` : 'O acerto anterior tem menos de 3 voltas limpas: a comparação não é confiável.',
    inconclusivo: `Diferença de ${s(delta)} s, que pode ser acaso (${p === null ? 'sem teste' : textoP(p)}). Não dá para dizer que mudou: dê mais voltas com cada acerto.`,
    melhorou: `O acerto novo é ${s(delta)} s mais rápido por volta (${textoP(p ?? 1)}). Mantenha a mudança.`,
    piorou: `O acerto novo é ${s(delta)} s mais lento por volta (${textoP(p ?? 1)}). Volte ao valor anterior.`,
  }[veredito];
  return { antes: ra, depois: rb, mudancas, delta, ruido, p, veredito, texto, composto: nomeComposto(atual.composto) };
}
