// Simula o jogo: envia pacotes UDP no formato real, com erros de pilotagem conhecidos.
// Serve para a demonstração e para conferir, nos testes, se a análise acha os erros certos.
import dgram from 'node:dgram';
import { FORMATOS, ID, codificar } from './protocolo.js';

const DS = 2; // metros
const V_MAX = 92; // m/s (~331 km/h)
const A_LAT = 32, A_FREIO = 38;

// Pontos de controle de um circuito fechado fictício (metros).
const PONTOS = [
  [0, 0], [300, 0], [600, 0], [860, 20], [930, 130], [840, 230], [700, 260], [640, 360], [720, 470], [900, 520], [1000, 640],
  [930, 780], [760, 800], [560, 760], [380, 770], [300, 680], [360, 560], [320, 450], [180, 430], [60, 520], [-80, 640],
  [-240, 620], [-300, 480], [-260, 300], [-280, 120], [-190, 20],
];

function tracar() {
  const n = PONTOS.length;
  const densos = [];
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((k) => PONTOS[(i + k + n) % n]);
    for (let u = 0; u < 1; u += 0.01) {
      densos.push([0, 1].map((k) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u * u + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * u ** 3)));
    }
  }
  const x = [], z = [];
  let acum = 0, alvo = 0;
  for (let i = 0; i < densos.length; i++) {
    const a = densos[i], b = densos[(i + 1) % densos.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (alvo <= acum + l) {
      const f = (alvo - acum) / (l || 1);
      x.push(a[0] + (b[0] - a[0]) * f); z.push(a[1] + (b[1] - a[1]) * f);
      alvo += DS;
    }
    acum += l;
  }
  const m = x.length;
  const rumo = x.map((_, i) => Math.atan2(z[(i + 4) % m] - z[(i - 4 + m) % m], x[(i + 4) % m] - x[(i - 4 + m) % m]));
  const k = rumo.map((_, i) => {
    const d = rumo[(i + 4) % m] - rumo[(i - 4 + m) % m];
    return Math.atan2(Math.sin(d), Math.cos(d)) / (8 * DS);
  });
  return { x, z, k, n: m, comprimento: m * DS };
}
export const TRACADO = tracar();

/** Ápice de cada curva do traçado (ponto mais lento de cada trecho virado para o mesmo lado). */
export const APICES = (() => {
  const { k, n } = TRACADO;
  const { v } = perfil({});
  const lista = [];
  let lado = 0;
  for (let i = 0; i < n; i++) {
    const s = Math.abs(k[i]) > 0.003 ? Math.sign(k[i]) : 0;
    if (s && s !== lado) lista.push(i);
    else if (s && v[i] < v[lista.at(-1)]) lista[lista.length - 1] = i;
    lado = s;
  }
  return lista.filter((i) => Math.abs(k[i]) > 0.004);
})();

/** Volta completa. `erros`: [{ apice, tipo: 'cedo'|'lento'|'tarde-acel'|'fora', valor }] */
function perfil({ aderencia = 1, erros = [], parado = false }) {
  const { k, n } = TRACADO;
  const lim = k.map((c) => Math.min(V_MAX, Math.sqrt((A_LAT * aderencia) / Math.max(1e-5, Math.abs(c)))));
  for (const e of erros) {
    if (e.tipo !== 'lento' && e.tipo !== 'fora') continue;
    for (let i = e.apice - 25; i <= e.apice + 25; i++) lim[i] = Math.min(lim[i], lim[e.apice] * (1 - e.valor) + Math.abs(i - e.apice) * 0.2);
  }
  const v = lim.slice();
  const frear = () => { for (let i = 2 * n - 2; i >= 0; i--) { const a = i % n, b = (i + 1) % n; v[a] = Math.min(v[a], Math.sqrt(v[b] ** 2 + 2 * A_FREIO * aderencia * DS)); } };
  frear();
  for (const e of erros) {
    const passos = Math.round(e.valor / DS);
    if (e.tipo === 'cedo') {
      const copia = v.slice();
      for (let i = e.apice - 120; i <= e.apice; i++) if (i >= 0) v[i] = Math.min(copia[i], copia[Math.min(i + passos, e.apice)]);
    }
    if (e.tipo === 'tarde-acel') for (let i = e.apice; i <= e.apice + passos; i++) v[i] = Math.min(v[i], v[e.apice]);
  }
  const forca = (vel) => 16 * (1 - (vel / (V_MAX * 1.03)) ** 2) + 0.3;
  if (parado) v[0] = 3;
  for (let i = parado ? 1 : 0; i < (parado ? n : 2 * n); i++) {
    const a = (i - 1 + n) % n, b = i % n;
    v[b] = Math.min(v[b], Math.sqrt(v[a] ** 2 + 2 * forca(v[a]) * aderencia * DS));
  }
  const t = [0], acel = [], freio = [];
  for (let i = 0; i < n; i++) {
    const prox = v[(i + 1) % n];
    t.push(t[i] + (2 * DS) / (v[i] + prox));
    const a = (prox ** 2 - v[i] ** 2) / (2 * DS);
    freio.push(a < -3 ? Math.min(1, -a / (A_FREIO * aderencia)) : 0);
    acel.push(a >= -0.5 ? (v[i] > V_MAX * 0.97 ? 1 : Math.min(1, Math.max(a, 0) / (forca(v[i]) * aderencia) + 0.15)) : 0);
  }
  return { v, t, acel, freio, tempo: t[n] };
}

const NOMES = ['VOCÊ', 'SILVA', 'ROSSI', 'MÜLLER', 'TANAKA', 'DUBOIS', 'SMITH', 'JANSEN', 'NOVAK', 'LARSEN'];
const PERDA_BOX = 21; // s

/**
 * Roda uma sessão inteira em tempo simulado.
 * @param enviar (buffer) => void | Promise
 * @param velocidade múltiplo do tempo real; 0 = o mais rápido possível
 */
export async function simular({ enviar, formato = 2026, voltas = 12, hz = 60, velocidade = 0, tipo = 15, semente = 7, sinal, paradaNaVolta = 7, aoAndar, online = false, realista = false, fantasmas = null, auxiliosNaVolta = () => ({}) }) {
  let estado = semente;
  const acaso = () => { estado = (estado * 16807) % 2147483647; return estado / 2147483647 - 0.5; };
  const { comprimento, n, x, z, k } = TRACADO;
  const uid = BigInt(Date.now()) * 1000n + BigInt(semente);
  const corrida = tipo >= 15 && tipo <= 17;
  const totalCarros = FORMATOS[formato].carros;
  const [curvaCedo, curvaLenta, curvaSaida] = [APICES[1], APICES[4], APICES[6]];

  const carros = NOMES.map((nome, c) => {
    const eu = c === 0;
    const parada = corrida && voltas >= 8 ? (eu ? paradaNaVolta : 5 + (c % 4)) : 0;
    const lista = [];
    let inicio = 0;
    for (let l = 1; l <= voltas; l++) {
      const idade = parada && l > parada ? l - parada - 1 : l - 1;
      const pneu = parada && l > parada ? 18 : 17;
      const base = (eu ? 0.985 : 1 - c * 0.004) * (1 - 0.0012 * idade - (pneu === 18 ? 0.004 : 0));
      const erros = [];
      if (eu) {
        erros.push({ apice: curvaCedo, tipo: 'cedo', valor: 30 + acaso() * 8 }, { apice: curvaLenta, tipo: 'lento', valor: 0.09 + acaso() * 0.02 },
          { apice: curvaSaida, tipo: 'tarde-acel', valor: 44 + acaso() * 10 });
        if (l === 4) erros.push({ apice: APICES[2], tipo: 'fora', valor: 0.45 });
      }
      const p = perfil({ aderencia: base + acaso() * 0.003, erros, parado: corrida && l === 1 });
      const box = l === parada;
      // Na largada, o tempo parado é a reação (a sua) ou a posição no grid (a dos outros).
      const extra = (box ? PERDA_BOX : 0) + (corrida && l === 1 ? (eu ? 0.42 : c * 0.35) : 0);
      lista.push({ ...p, inicio, tempo: p.tempo + extra, extra, box, pneu, idade, foraEm: erros.find((e) => e.tipo === 'fora')?.apice });
      inicio += p.tempo + extra;
    }
    return { nome, voltas: lista, fim: inicio, vMax: Math.max(...lista.map((v) => Math.max(...v.v))) };
  });

  let quadro = 1, seq = 0;
  const cab = (id, tempo) => ({ formato, anoJogo: 25, versaoMaior: 1, versaoPacote: 1, id, sessaoUID: uid, tempoSessao: tempo, quadro, quadroGeral: quadro, jogador: 0, jogador2: 255 });
  const mandar = async (id, dados, tempo) => { await enviar(codificar(cab(id, tempo), dados)); seq++; };
  const evento = (nome, dados, tempo) => mandar(ID.evento, { codigo: [...nome].map((c) => c.charCodeAt(0)), dados }, tempo);
  const vazios = Array.from({ length: totalCarros });
  const acerto = {
    asaDianteira: 25, asaTraseira: 27, difAcelerando: 70, difSoltando: 40, cambagemDianteira: -3.5, cambagemTraseira: -2, convergenciaDianteira: 0,
    convergenciaTraseira: 0.1, suspensaoDianteira: 30, suspensaoTraseira: 10, barraDianteira: 12, barraTraseira: 8, alturaDianteira: 22, alturaTraseira: 48,
    pressaoFreio: 100, balancoFreio: 55, freioMotor: 60, pressaoTE: 23, pressaoTD: 23, pressaoDE: 26, pressaoDD: 26, combustivel: 30,
  };
  const situacao = (carro, T) => {
    if (T >= carro.fim) {
      const u = carro.voltas.at(-1);
      return { fim: true, l: voltas, u, i: n - 1, dt: u.tempo };
    }
    const l = carro.voltas.findLastIndex((v) => T >= v.inicio);
    const u = carro.voltas[l];
    const dt = T - u.inicio;
    // O tempo extra (box/largada) é gasto parado: no fim da volta, no box; no começo, na largada.
    const mov = u.box ? Math.min(dt, u.t[n - 60]) + Math.max(0, dt - u.t[n - 60] - PERDA_BOX) : Math.max(0, dt - u.extra);
    let a = 0, b = n;
    while (b - a > 1) { const m = (a + b) >> 1; if (u.t[m] <= mov) a = m; else b = m; }
    const f = (mov - u.t[a]) / (u.t[a + 1] - u.t[a]);
    return { l: l + 1, u, i: a, f, dt, noBox: u.box && a >= n - 62, d: (a + f) * DS };
  };

  // Tomada de tempo: o seu recorde (carro 1) e o rival (carro 2) refazem a mesma volta sempre que você começa outra.
  const situacaoFantasma = (c, eu) => {
    const u = carros[c].voltas[0], mov = Math.min(eu.dt, u.tempo - 1e-6);
    const i = Math.min(n - 1, u.t.findLastIndex((t) => t <= mov));
    return { l: 1, u, i, f: 0, dt: eu.dt, noBox: false, d: Math.min(comprimento, (i + (mov - u.t[i]) / (u.t[i + 1] - u.t[i])) * DS) };
  };
  const setores = [Math.round(n / 3), Math.round((2 * n) / 3)];
  const duracao = Math.max(...carros.map((c) => c.fim)) + 2;
  const inicioReal = performance.now();
  let colidiu = false, puniu = false, anterior = [];
  const oculto = (c) => online && c > 0 && c % 2 === 0; // "Sua telemetria: Restrita"
  for (let T = 0; T < duracao && !sinal?.aborted; T += 1 / hz, quadro++) {
    if (velocidade) {
      const espera = (T / velocidade) * 1000 - (performance.now() - inicioReal);
      if (espera > 4) await new Promise((r) => setTimeout(r, espera));
    } else if (quadro % 20 === 0) await new Promise((r) => setImmediate(r));

    // Como no jogo: os adversários só mudam ~2 vezes por segundo.
    const parado = realista && quadro % Math.round(hz / 2) !== 1;
    const sit = carros.map((c, i) => (i && parado ? anterior[i] : situacao(c, T)));
    if (fantasmas) for (const c of [1, 2]) sit[c] = situacaoFantasma(c, sit[0]);
    anterior = sit;
    const total = sit.map((s, c) => (s.fim ? voltas * comprimento + (duracao - carros[c].fim) : (s.l - 1) * comprimento + s.d));
    const ordem = [...total.keys()].sort((a, b) => total[b] - total[a]);
    const eu = sit[0];
    if (quadro % 30 === 1) {
      await mandar(ID.sessao, {
        online: online ? 1 : 0, precisaoPrevisao: 1, clima: 0, tempPista: 38, tempAr: 26, totalVoltas: corrida ? voltas : 0, comprimento, tipo, pista: 100, formula: formato === 2026 ? 13 : 0,
        numPrevisoes: 1, previsoes: [{ tipoSessao: tipo, minutos: online ? 4 : 10, clima: 3, chuva: 55 }], duracaoTipo: 4, dificuldadeIA: 70,
        assistencias: [0, 0, auxiliosNaVolta(eu.l).cambio ?? 1, 0, 0, 0, 1, 2, 0], // câmbio e bateria manuais, asa automática, linha completa
        janelaIdeal: corrida ? 7 : 0, janelaLimite: corrida ? 9 : 0, posicaoRetorno: 6,
      }, T);
      await mandar(ID.acertos, { carros: [acerto] }, T);
      await mandar(ID.participantes, { ativos: carros.length, carros: carros.map((c, i) => online
        // Online: uns mostram o nome e abrem a telemetria, outros não.
        ? { nome: i % 3 === 1 ? 'Player' : c.nome, ia: 0, numero: i + 1, mostraNome: i % 3 === 1 ? 0 : 1, telemetriaPublica: i % 2 }
        : { nome: fantasmas && i === 2 ? fantasmas.rival : c.nome, ia: i ? 1 : 0, numero: i + 1 }) }, T);
      if (fantasmas) {
        const conjunto = (carro) => { const u = carros[carro].voltas[0], ms = (x) => Math.round(x * 1000), [a, b] = setores.map((k) => ms(u.t[k])); return { carro, tempo: ms(u.tempo), s1: a, s2: b - a, s3: ms(u.tempo) - b, tracao: 0, cambio: 0, abs: 1, valida: 1 }; };
        await mandar(ID.contraRelogio, { conjuntos: [{ carro: 0 }, conjunto(1), conjunto(2)] }, T);
      }
      await mandar(ID.jogosPneus, { carro: 0, jogos: [
        { compostoReal: 18, compostoVisual: 17, desgaste: 20, disponivel: 1, vidaRestante: 5, vidaUtil: 8, montado: 1 },
        { compostoReal: 17, compostoVisual: 16, disponivel: 1, vidaRestante: 5, vidaUtil: 5, deltaMs: -500 },
        { compostoReal: 19, compostoVisual: 18, disponivel: 1, vidaRestante: 11, vidaUtil: 11, deltaMs: 400 },
      ] }, T);
    }
    const desgasteDe = (s) => [1, 1.02, 1.25, 1.3].map((f) => (s.u.idade + s.i / n) * 3.4 * f);
    if (quadro % 6 === 1) await mandar(ID.danos, { carros: sit.map((s, c) => (oculto(c) ? {} : { desgaste: desgasteDe(s), ...(c === 0 && colidiu ? { asaDE: 9, lateral: 14 } : {}) })) }, T);
    if (!colidiu && corrida && eu.l === 3 && eu.i > APICES[3]) { colidiu = true; await evento('COLL', [0, 4], T); }
    if (!puniu && corrida && eu.l === 4 && eu.i > APICES[2]) { puniu = true; await evento('PENA', [4, 7, 0, 255, 5, 4, 0], T); }

    await mandar(ID.movimento, { carros: sit.map(({ i, u }) => ({ x: x[i], z: z[i], gLat: (u.v[i] ** 2 * k[i]) / 9.81, gLon: 0 })) }, T);
    await mandar(ID.volta, {
      carros: sit.map((s, c) => {
        const ant = s.fim ? s.u : carros[c].voltas[s.l - 2];
        const setor = s.i < setores[0] ? 0 : s.i < setores[1] ? 1 : 2;
        const s1 = setor > 0 ? Math.round(s.u.t[setores[0]] * 1000) : 0;
        const s2 = setor > 1 ? Math.round((s.u.t[setores[1]] - s.u.t[setores[0]]) * 1000) : 0;
        const pos = ordem.indexOf(c);
        const gap = Math.round(Math.max(0, (total[ordem[0]] - total[c]) / 60) * 1000);
        const frente = pos ? Math.min(59999, Math.round(Math.max(0, (total[ordem[pos - 1]] - total[c]) / 60) * 1000)) : 0;
        const saiu = c === 0 && s.l >= 4 && (s.l > 4 || s.i > s.u.foraEm);
        return {
          ultimaVolta: ant ? Math.round(ant.tempo * 1000) : 0, tempoAtual: Math.round(s.dt * 1000), s1ms: s1 % 60000, s1min: Math.floor(s1 / 60000),
          s2ms: s2 % 60000, s2min: Math.floor(s2 / 60000), distancia: s.fim ? comprimento : s.d, distanciaTotal: total[c], posicao: pos + 1, numVolta: s.l,
          setor, statusBox: s.noBox ? 1 : 0, paradas: carros[c].voltas.slice(0, s.l - 1).filter((x) => x.box).length, statusPiloto: corrida ? 4 : 1, resultado: s.fim ? 3 : 2, grid: c + 1, liderMs: gap % 60000, liderMin: Math.floor(gap / 60000),
          frenteMs: frente, avisosCorte: saiu ? 1 : 0, penalidades: c === 0 && puniu ? 5 : 0,
          velMaxRadar: carros[c].vMax * 3.6 - (c ? 0 : 9), invalida: s.u.foraEm && s.i > s.u.foraEm ? 1 : 0,
        };
      }), indicePB: fantasmas ? 1 : 255, indiceRival: fantasmas ? 2 : 255,
    }, T);
    await mandar(ID.telemetria, {
      carros: sit.map(({ i, u, noBox, l, dt }, c) => ({
        velocidade: noBox ? 80 : corrida && l === 1 && dt < u.extra ? 0 : Math.round(u.v[i] * 3.6), acelerador: realista && c ? 0 : u.acel[i], freio: realista && c ? 0 : u.freio[i], volante: Math.max(-1, Math.min(1, k[i] * 25)),
        marcha: Math.min(8, 1 + Math.floor(u.v[i] / 11)), rpm: 9000 + Math.round((u.v[i] % 11) * 270), ledsPct: Math.round((u.v[i] % 11) * 9),
        tempFreios: [450, 450, 600, 600], tempPneuSup: [98, 98, 104, 105], tempPneuInt: [96, 96, 109, 110], pressaoPneus: [23, 23, 26, 26],
        superficie: u.foraEm && Math.abs(i - u.foraEm) < 25 ? [7, 7, 7, 7] : [0, 0, 0, 0],
      })), marchaSugerida: 0,
    }, T);
    await mandar(ID.status, {
      carros: sit.map((s, c) => (oculto(c) ? { compostoVisual: s.u.pneu, idadePneu: s.u.idade } : {
        controleTracao: 2, abs: 1, ...(c === 0 ? auxiliosNaVolta(s.l) : {}), combustivel: 30 - ((s.l - 1 + s.i / n) * 28) / voltas, voltasCombustivel: 1.1, compostoReal: 18, compostoVisual: s.u.pneu, idadePneu: s.u.idade,
        ersEnergia: (2.4 + 1.2 * Math.sin((s.i / n) * 6.28)) * 1e6, ersModo: 1, rpmMax: 13000,
      })),
    }, T);
    const naCurva = Math.abs(k[eu.i]) > 0.004;
    const v = eu.u;
    await mandar(ID.movimentoEx, {
      // Patina na largada: rodas traseiras em falso até pegar velocidade.
      deslizamento: [...(corrida && eu.l === 1 && eu.dt > v.extra && v.v[eu.i] < 30 ? [0.34, 0.31] : [0.03, 0.03]), v.freio[eu.i] > 0.9 && eu.l % 3 === 0 ? 0.3 : 0.05, 0.05],
      anguloDeriva: naCurva ? [0.05, 0.05, 0.085, 0.085] : [0.005, 0.005, 0.005, 0.005],
    }, T);
    aoAndar?.(T);
  }
  if (sinal?.aborted) return { uid, carros };
  quadro++;
  if (corrida) {
    const chegada = [...carros.keys()].sort((a, b) => carros[a].fim - carros[b].fim);
    await mandar(ID.classificacao, {
      numCarros: carros.length,
      carros: carros.map((c, i) => ({ posicao: chegada.indexOf(i) + 1, voltas, grid: i + 1, paradas: 1, resultado: 3, tempoTotal: c.fim, melhorVolta: Math.round(Math.min(...c.voltas.map((v) => v.tempo)) * 1000) })),
    }, duracao);
  } else await evento('SEND', [], duracao);
  return { uid, carros, erros: { curvaCedo, curvaLenta, curvaSaida }, pacotes: seq };
}

/** Envia por UDP de verdade para a porta do app. */
export async function simularPorUDP(porta, opcoes) {
  const soquete = dgram.createSocket('udp4');
  try {
    return await simular({ ...opcoes, enviar: (b) => new Promise((ok, falha) => soquete.send(b, porta, '127.0.0.1', (e) => (e ? falha(e) : ok()))) });
  } finally {
    soquete.close();
  }
}
