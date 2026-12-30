// Relatório depois da corrida: para onde foi o tempo, se a estratégia estava certa e o que treinar para a próxima.
import { nomeComposto } from '../constantes.js';
import { DESGASTE_CRITICO, custoDoPlano, medirDesgaste, planejar, tempoDoDesgaste } from './estrategia.js';
import { MS_COMBUSTIVEL } from './aprendizado.js';
import { carroInteiro, danoQuePesa } from './danos.js';
import { mediana, seg } from './util.js';

const NORMAL = 400; // ms: até aqui a volta está dentro do esperado
const s1 = (ms) => seg(ms, 1);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const maior = (d) => (d ? Math.max(...d) : null);

/** Trechos corridos com o mesmo jogo de pneus. Na volta da parada, `desgasteFim` já é do pneu novo: vale a anterior. */
export function stintsDaCorrida(voltas) {
  const stints = [];
  for (const v of voltas) {
    const u = stints.at(-1);
    if (u && u.composto === v.composto && v.idadePneu > u.idade) { u.ate = v.numero; u.idade = v.idadePneu; u.voltas.push(v); }
    else stints.push({ de: v.numero, ate: v.numero, composto: v.composto, nome: nomeComposto(v.composto), idade: v.idadePneu ?? 0, voltas: [v] });
  }
  return stints.map(({ idade, voltas: vs, ...x }) => {
    const limpas = carroInteiro(vs.filter((v) => v.completa && !v.box && !v.sc && !v.largada));
    const gastos = vs.filter((v) => !(v.box && v.numero === x.ate)).map((v) => maior(v.desgasteFim)).filter((d) => d !== null);
    const parou = x.ate !== voltas.at(-1).numero && gastos.length, taxa = medirDesgaste(vs)[x.composto] ?? 0;
    return { ...x, desgaste: gastos.length ? Math.min(100, Math.round(Math.max(...gastos) + (parou ? taxa : 0))) : null, taxa, ritmo: limpas.length ? Math.round(mediana(limpas.map((v) => v.tempo))) : null };
  });
}

/** Quanto cada volta fugiu do que o pneu e o combustível daquele momento permitiam, e por quê. */
export function explicarVoltas({ voltas, eventos, curvas, stints }) {
  const limpa = (v) => v.completa && !v.box && !v.sc && !v.largada;
  // O que sobra do tempo depois de tirar pneu gasto e peso: o ritmo de fundo do piloto.
  const fundo = (v) => v.tempo - tempoDoDesgaste(maior(v.desgasteFim) ?? 0) + MS_COMBUSTIVEL * v.numero;
  const todas = voltas.filter(limpa);
  if (todas.length < 3) return null;
  const base = carroInteiro(todas, 2), geral = mediana(base.map(fundo));
  const porPneu = new Map(stints.map((s) => { const l = base.filter((v) => v.numero >= s.de && v.numero <= s.ate); return [s.composto, l.length >= 3 ? mediana(l.map(fundo)) : geral]; }));
  return voltas.map((v, i) => {
    const pneu = v.box ? 0 : tempoDoDesgaste(maior(v.desgasteFim) ?? 0);
    const dif = Math.round(v.tempo - (porPneu.get(v.composto) + pneu - MS_COMBUSTIVEL * v.numero));
    const r = { numero: v.numero, tempo: v.tempo, dif, pneu: Math.round(pneu), tipo: 'normal', motivo: 'Dentro do esperado' };
    const doVolta = eventos.filter((e) => e.volta === v.numero);
    const nomes = (tipo) => doVolta.filter((e) => e.tipo === tipo);
    const passou = nomes('ultrapassou').length, perdeu = nomes('ultrapassado').length, toques = nomes('colisao').length;
    const aqui = (curvas ?? []).flatMap((c) => c.pontuais.filter((p) => p.volta === v.numero).map((p) => ({ ...p, nome: c.nome }))).sort((a, b) => b.perda - a.perda);
    const fora = aqui.find((p) => p.codigo === 'fora');
    const set = (tipo, motivo) => Object.assign(r, { tipo, motivo });
    if (v.recuperada) return Object.assign(r, { motivo: 'Só o tempo é conhecido: a volta não ficou gravada' });
    if (v.box) return set('box', voltas[i - 1]?.box ? 'Saída do box, com pneu frio' : 'Entrada no box e parada');
    if (v.sc) return set('sc', 'Safety car');
    if (v.largada) return set('largada', 'Largada, com o pelotão junto');
    if (dif < -NORMAL) return set('boa', 'Mais rápida que o seu normal');
    const dano = danoQuePesa(v.danos);
    if (dano && dif > NORMAL) return set('dano', `${dano.nome[0].toUpperCase()}${dano.nome.slice(1)} com ${dano.pct}% de dano${danoQuePesa(voltas[i - 1]?.danos) ? '' : ', a partir desta volta'}`);
    if (fora) return set('erro', `Saiu da pista na ${fora.nome}`);
    if (dif <= NORMAL) return r;
    if (v.amarelas?.length && !(aqui[0]?.perda >= dif / 2)) return set('amarela', 'Bandeira amarela na pista');
    if (aqui[0]) return set('erro', `${aqui[0].nome}: ${(aqui[0].titulo ?? 'erro só desta volta').toLowerCase()}`);
    if (passou + perdeu + toques) return set('transito', `No meio dos carros: ${[passou && plural(passou, 'ultrapassagem', 'ultrapassagens'), perdeu && plural(perdeu, 'posição perdida', 'posições perdidas'), toques && plural(toques, 'toque', 'toques')].filter(Boolean).join(', ')}`);
    if (v.gapFrente > 0 && v.gapFrente < 1500) return set('transito', 'Preso atrás de outro carro');
    return set('ritmo', 'Mais lenta no geral, sem um erro que explique');
  });
}

/** A estratégia que você fez contra a melhor possível, com o desgaste que o seu carro teve de verdade. */
export function avaliarEstrategia({ sessao: s, stints, perdaBox, exigeDois, desgasteAnterior, ritmoPneu }) {
  const total = s.totalVoltas;
  if (!total || s.voltas.at(-1).numero < total || s.voltas[0].numero !== 1 || s.voltas.some((v) => v.sc || v.composto === 7 || v.composto === 8)) return null;
  const desgaste = medirDesgaste(s.voltas);
  const args = { totalVoltas: total, voltasFeitas: 0, desgaste, desgasteAnterior, ritmoPneu, perdaBox: perdaBox.ms, exigeDois };
  const paradas = stints.slice(1).map((x) => ({ volta: x.de - 1, composto: x.composto, nome: x.nome }));
  const custo = custoDoPlano({ ...args, composto: stints[0].composto, paradas });
  const opcoes = [16, 17, 18].flatMap((c) => planejar({ ...args, atual: { composto: c, idade: 0, desgaste: 0 } }).map((p) => ({ largada: c, nomeLargada: nomeComposto(c), paradas: p.paradas, stints: p.stints, custo: p.custo, tempo: custoDoPlano({ ...args, composto: c, paradas: p.paradas }) }))).sort((a, b) => a.custo - b.custo);
  const mesmoPneu = opcoes.find((o) => o.largada === stints[0].composto) ?? opcoes[0];
  const notas = [], perdeu = Math.max(0, Math.round(custo - mesmoPneu.tempo));
  const outros = Object.values(s.rivais ?? {}).map((r) => r.voltas.find((v) => v.box)?.n).filter(Boolean);
  const deles = outros.length >= 3 ? Math.round(mediana(outros)) : null;
  const [minha] = paradas, [boa] = mesmoPneu.paradas;
  if (minha && boa) {
    const dif = minha.volta - boa.volta, gasto = stints[0].desgaste;
    if (Math.abs(dif) >= 2) {
      notas.push({ nivel: 'ruim', titulo: `Parou ${plural(Math.abs(dif), 'volta', 'voltas')} ${dif < 0 ? 'cedo' : 'tarde'} demais`,
        texto: `Você entrou na volta ${minha.volta}, com o ${stints[0].nome.toLowerCase()} a ${gasto}%. O melhor era por volta da ${boa.volta}.${deles ? ` A maioria dos adversários parou na ${deles}.` : ''}` });
    } else notas.push({ nivel: 'bom', titulo: 'Parou na hora certa', texto: `Volta ${minha.volta}, a ${Math.abs(dif)} do ideal calculado.` });
  }
  const antes = minha && s.voltas.find((v) => v.numero === minha.volta - 1)?.posicao, depois = minha && s.voltas.find((v) => v.numero === minha.volta + 1)?.posicao;
  if (antes && depois - antes >= 5) notas.push({ nivel: 'ruim', titulo: `Voltou no meio do trânsito: P${antes} → P${depois}`, texto: 'Quase ninguém tinha parado ainda. Parando junto com os outros, você volta mais perto da sua posição.' });
  const ultimo = stints.at(-1);
  if (ultimo.desgaste >= 70) {
    notas.push({ nivel: 'ruim', titulo: `Terminou com o ${ultimo.nome.toLowerCase()} a ${ultimo.desgaste}%`,
      texto: `Foram ${ultimo.ate - ultimo.de + 1} voltas com ele. Na última o desgaste custava cerca de ${s1(tempoDoDesgaste(ultimo.desgaste))} s a mais que pneu novo${ultimo.desgaste >= DESGASTE_CRITICO ? ', e nesse ponto já há risco de furo' : ''}.` });
  }
  const app = (s.planos ?? []).findLast((p) => minha && p.volta <= minha.volta && p.paradas[0]);
  if (app) notas.push({ nivel: 'info', titulo: 'O que o app recomendou', texto: `Na volta ${app.volta}, o plano era parar na ${app.paradas[0].volta} e colocar ${nomeComposto(app.paradas[0].composto).toLowerCase()}.` });
  return { perdeu, melhor: mesmoPneu, outraLargada: opcoes[0].largada !== mesmoPneu.largada && mesmoPneu.tempo - opcoes[0].tempo > 500 ? { ...opcoes[0], ganho: Math.round(mesmoPneu.tempo - opcoes[0].tempo) } : null, notas, desgaste };
}

/** Seu ritmo contra o dos carros que terminaram perto, volta contra volta, sem box nem largada. */
export function compararRitmo(s) {
  const serve = (v) => v.completa && !v.box && !v.sc;
  const minhas = new Map(carroInteiro(s.voltas.filter((v) => serve(v) && !v.largada), 3).map((v) => [v.numero, v.tempo]));
  return Object.values(s.rivais ?? {}).map((r) => {
    const difs = r.voltas.filter((v) => v.n > 1 && serve(v) && minhas.has(v.n)).map((v) => minhas.get(v.n) - v.tempo);
    return { nome: r.nome, pos: r.voltas.at(-1)?.pos ?? 99, dif: difs.length >= 3 ? Math.round(mediana(difs)) : null, voltas: difs.length };
  }).filter((r) => r.dif !== null).sort((a, b) => a.pos - b.pos).slice(0, 5);
}

/** Junta tudo e escolhe o que mais rende para a próxima corrida. */
export function relatorioCorrida({ sessao: s, curvas, contraRival, contraRecorde = null, perdaBox, exigeDois, desgasteAnterior, ritmoPneu, combustivel, ia, erros }) {
  const stints = stintsDaCorrida(s.voltas);
  const voltas = explicarVoltas({ voltas: s.voltas, eventos: s.eventos, curvas, stints });
  const estrategia = avaliarEstrategia({ sessao: s, stints, perdaBox, exigeDois, desgasteAnterior, ritmoPneu });
  const constantes = (curvas ?? []).filter((c) => c.constante && c.perda >= 40 && c.causa && c.confianca !== 'baixa')
    .map((c) => ({ n: c.n, nome: c.nome, lado: c.lado, perda: c.perda, total: c.perda * c.voltas, vezes: c.repetiu, voltas: c.voltas, causa: c.causa, confianca: c.confianca, p: c.p, porque: c.porque }));
  // Perde tempo, mas oscila tanto que não dá para chamar de vício.
  const irregulares = (curvas ?? []).filter((c) => c.perda >= 40 && c.voltas >= 3 && c.confianca === 'baixa').slice(0, 3).map((c) => ({ n: c.n, nome: c.nome, perda: c.perda, variacao: c.variacao, p: c.p }));
  const pontuais = (curvas ?? []).flatMap((c) => c.pontuais.map((p) => ({ ...p, n: c.n, nome: c.nome }))).sort((a, b) => b.perda - a.perda);
  // Voltar à pista depois de sair custa tempo na curva seguinte: é o mesmo erro, contado uma vez.
  for (const p of pontuais.filter((x) => x.codigo === 'recuperando')) {
    const origem = pontuais.find((x) => x.volta === p.volta && x.codigo === 'fora');
    if (origem) { origem.perda += p.perda; p.juntado = true; }
  }
  const deslizes = pontuais.filter((p) => !p.juntado).sort((a, b) => b.perda - a.perda);
  const soma = (l, f) => l.reduce((a, x) => a + f(x), 0);
  const punicoes = soma(erros.filter((e) => e.tipo === 'punicao'), (e) => e.perda);
  const transito = soma((voltas ?? []).filter((v) => v.tipo === 'transito' && v.dif > 0), (v) => v.dif);
  const tempo = [
    { id: 'estrategia', nome: 'Estratégia', ms: estrategia?.perdeu ?? 0, texto: 'só pneu e parada; o trânsito e o risco de furo não entram' },
    { id: 'constantes', nome: 'Erros que se repetem', ms: soma(constantes, (c) => c.total), texto: plural(constantes.length, 'curva em que você perde quase sempre', 'curvas em que você perde quase sempre') },
    { id: 'pontuais', nome: 'Deslizes', ms: soma(deslizes, (p) => p.perda), texto: plural(deslizes.length, 'erro de uma volta só', 'erros de uma volta só') },
    { id: 'transito', nome: 'Trânsito', ms: transito, texto: 'voltas presas ou disputando posição' },
    { id: 'punicoes', nome: 'Punições', ms: punicoes, texto: punicoes ? 'somadas ao seu tempo' : 'nenhuma que custasse tempo' },
  ].map((x) => ({ ...x, ms: Math.round(x.ms) })).sort((a, b) => b.ms - a.ms);

  const proximos = [];
  const propor = (ganho, titulo, texto, aba = null, plano = false) => proximos.push({ ganho: Math.round(ganho), titulo, texto, aba, plano });
  const e = estrategia;
  const planoRuim = e && (e.perdeu >= 1000 || e.notas.some((n) => n.nivel === 'ruim'));
  if (planoRuim) {
    const [p] = e.melhor.paradas;
    propor(e.perdeu, p ? `Pare por volta da ${p.volta}, para ${p.nome.toLowerCase()}` : 'Não pare', `Largando de ${e.melhor.nomeLargada.toLowerCase()}, com o desgaste que você teve, é o melhor plano: o último pneu termina a ${Math.round(e.melhor.stints.at(-1).desgaste)}%${stints.at(-1).desgaste > e.melhor.stints.at(-1).desgaste + 5 ? `, e não a ${stints.at(-1).desgaste}%` : ''}.`, 'estrategia', true);
  }
  const r0 = contraRecorde?.curvas[0];
  if (r0?.perda >= 100) propor(r0.perda * r0.voltas, `Recupere a ${r0.nome}`, `No ${contraRecorde.nome} você fez esta curva ${seg(r0.perda)} s mais rápido.${r0.causa?.simples ? ` ${r0.causa.simples.oque} ${r0.causa.simples.faca}` : ''}`);
  if (constantes[0] && !(r0?.perda >= 100 && r0.n === constantes[0].n)) propor(constantes[0].total, `Treine a ${constantes[0].nome}`, `Você perde tempo nela em ${constantes[0].vezes} de ${constantes[0].voltas} voltas. ${constantes[0].causa.simples ? `${constantes[0].causa.simples.oque} ${constantes[0].causa.simples.faca}` : `${constantes[0].causa.titulo}. ${constantes[0].causa.acao}`}`, 'aprender');
  const fora = deslizes.filter((p) => p.codigo === 'fora');
  if (fora.length) propor(soma(fora, (p) => p.perda), 'Fique na pista', `${plural(fora.length, 'saída', 'saídas')} de pista: ${fora.map((p) => `volta ${p.volta}, ${p.nome}`).join('; ')}. Com o pneu gasto, freie um pouco antes.`);
  if (punicoes >= 3000) propor(punicoes, 'Evite as punições', erros.filter((x) => x.tipo === 'punicao' && x.perda).map((x) => `Volta ${x.volta}: ${x.texto}`).join('. '));
  const sobra = s.voltas.at(-1).voltasCombustivel ?? s.voltas.at(-2)?.voltasCombustivel;
  if (combustivel && sobra > 0.8) {
    const kg = (sobra - combustivel.margem) * combustivel.porVolta;
    propor(kg * 30 * s.voltas.length, `Largue com ${kg.toFixed(1).replace('.', ',')} kg a menos`, `Sobrou combustível para ${sobra.toFixed(1).replace('.', ',')} ${sobra < 2 ? 'volta' : 'voltas'}. Com ${combustivel.recomendado.toFixed(1).replace('.', ',')} kg você termina com folga.`, 'estrategia');
  }
  // A estratégia vem primeiro quando errou: além do tempo, ela decide o trânsito e o risco de furo, que não entram na conta.
  proximos.sort((a, b) => Number(b.plano) - Number(a.plano) || b.ganho - a.ganho);
  return { tempo, voltas, stints, estrategia, constantes, irregulares, pontuais: deslizes, contraRival, contraRecorde, ritmo: compararRitmo(s), proximos: proximos.slice(0, 4), ia: ia?.sugerido != null && Math.abs(ia.passo) >= 2 ? ia : null };
}
