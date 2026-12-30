// Formato dos pacotes UDP do F1 25 (packetFormat 2025) e do 2026 Season Pack (2026).
// Fonte do 2026: PDF oficial da EA "Data Output from F1 25: 2026 Season Pack" v1.2.
// Tudo é little-endian e sem preenchimento entre campos.

const TIPOS = {
  u8: [1, (v, o) => v.getUint8(o), (v, o, x) => v.setUint8(o, x)],
  i8: [1, (v, o) => v.getInt8(o), (v, o, x) => v.setInt8(o, x)],
  u16: [2, (v, o) => v.getUint16(o, true), (v, o, x) => v.setUint16(o, x, true)],
  i16: [2, (v, o) => v.getInt16(o, true), (v, o, x) => v.setInt16(o, x, true)],
  u32: [4, (v, o) => v.getUint32(o, true), (v, o, x) => v.setUint32(o, x, true)],
  f32: [4, (v, o) => v.getFloat32(o, true), (v, o, x) => v.setFloat32(o, x, true)],
  f64: [8, (v, o) => v.getFloat64(o, true), (v, o, x) => v.setFloat64(o, x, true)],
  u64: [8, (v, o) => v.getBigUint64(o, true), (v, o, x) => v.setBigUint64(o, BigInt(x), true)],
  // g em inteiro de 16 bits, dividido por 1000 (só no formato 2026)
  g16: [2, (v, o) => v.getInt16(o, true) / 1000, (v, o, x) => v.setInt16(o, Math.round(x * 1000), true)],
  nome: [32, lerNome, gravarNome],
};

function lerNome(v, o) {
  const bytes = new Uint8Array(v.buffer, v.byteOffset + o, 32);
  const fim = bytes.indexOf(0);
  return new TextDecoder().decode(bytes.subarray(0, fim < 0 ? 32 : fim));
}
function gravarNome(v, o, texto) {
  new Uint8Array(v.buffer, v.byteOffset + o, 31).set(new TextEncoder().encode(texto).subarray(0, 31));
}

/** Campos no formato 'nome:tipo' ou 'nome:tipo*quantidade'; objetos aninhados em [nome, estrutura, n]. */
function estrutura(...definicoes) {
  const campos = [];
  let tamanho = 0;
  for (const def of definicoes) {
    if (!def) continue;
    let nome, tipo, n = null;
    if (typeof def === 'string') {
      let resto;
      [nome, resto] = def.split(':');
      const [t, q] = resto.split('*');
      tipo = TIPOS[t];
      if (!tipo) throw new Error(`Tipo desconhecido em ${def}`);
      n = q ? Number(q) : null;
    } else {
      const [nomeSub, sub, q] = def;
      nome = nomeSub;
      n = q ?? null;
      tipo = [sub.tamanho, (v, o) => sub.ler(v, o), (v, o, x) => sub.gravar(v, o, x)];
    }
    campos.push({ nome, tipo, n, pos: tamanho });
    tamanho += tipo[0] * (n ?? 1);
  }
  return {
    tamanho,
    ler(v, base = 0) {
      const obj = {};
      for (const { nome, tipo, n, pos } of campos) {
        if (n === null) obj[nome] = tipo[1](v, base + pos);
        else {
          const lista = new Array(n);
          for (let i = 0; i < n; i++) lista[i] = tipo[1](v, base + pos + i * tipo[0]);
          obj[nome] = lista;
        }
      }
      return obj;
    },
    gravar(v, base, obj) {
      for (const { nome, tipo, n, pos } of campos) {
        const valor = obj[nome];
        if (valor === undefined) continue;
        if (n === null) tipo[2](v, base + pos, valor);
        else for (let i = 0; i < n && i < valor.length; i++) {
          if (valor[i] !== undefined) tipo[2](v, base + pos + i * tipo[0], valor[i]);
        }
      }
    },
  };
}

const cabecalho = estrutura(
  'formato:u16', 'anoJogo:u8', 'versaoMaior:u8', 'versaoMenor:u8', 'versaoPacote:u8', 'id:u8',
  'sessaoUID:u64', 'tempoSessao:f32', 'quadro:u32', 'quadroGeral:u32', 'jogador:u8', 'jogador2:u8',
);

export const ID = {
  movimento: 0, sessao: 1, volta: 2, evento: 3, participantes: 4, acertos: 5, telemetria: 6, status: 7,
  classificacao: 8, lobby: 9, danos: 10, historico: 11, jogosPneus: 12, movimentoEx: 13, contraRelogio: 14,
  posicoes: 15, telemetria2: 16,
};

function criarPacotes(formato) {
  const de2026 = formato === 2026;
  const carros = de2026 ? 24 : 22;
  const g = de2026 ? 'g16' : 'f32';
  const idLongo = de2026 ? 'u16' : 'u8';

  const movimento = estrutura(
    'x:f32', 'y:f32', 'z:f32', 'velX:f32', 'velY:f32', 'velZ:f32',
    'frente:i16*3', 'direita:i16*3', `gLat:${g}`, `gLon:${g}`, `gVert:${g}`, 'guinada:f32', 'arfagem:f32', 'rolagem:f32',
  );
  const zonaMarshal = estrutura('inicio:f32', 'bandeira:i8');
  const zona = estrutura('inicio:f32', 'fim:f32');
  const previsao = estrutura(
    'tipoSessao:u8', 'minutos:u8', 'clima:u8', 'tempPista:i8', 'mudancaPista:i8', 'tempAr:i8', 'mudancaAr:i8', 'chuva:u8',
  );
  const volta = estrutura(
    'ultimaVolta:u32', 'tempoAtual:u32', 's1ms:u16', 's1min:u8', 's2ms:u16', 's2min:u8',
    'frenteMs:u16', 'frenteMin:u8', 'liderMs:u16', 'liderMin:u8',
    'distancia:f32', 'distanciaTotal:f32', 'deltaSC:f32', 'posicao:u8', 'numVolta:u8', 'statusBox:u8', 'paradas:u8',
    'setor:u8', 'invalida:u8', 'penalidades:u8', 'avisos:u8', 'avisosCorte:u8', 'driveThrough:u8', 'stopGo:u8',
    'grid:u8', 'statusPiloto:u8', 'resultado:u8', 'timerBox:u8', 'tempoNoBox:u16', 'tempoParada:u16', 'cumprePena:u8',
    'velMaxRadar:f32', 'voltaRadar:u8',
  );
  const participante = estrutura(
    'ia:u8', `piloto:${idLongo}`, `rede:${idLongo}`, `equipe:${idLongo}`, 'minhaEquipe:u8', 'numero:u8', 'nacionalidade:u8',
    'nome:nome', 'telemetriaPublica:u8', 'mostraNome:u8', 'nivelTec:u16', 'plataforma:u8', 'numCores:u8', 'cores:u8*12',
  );
  const acerto = estrutura(
    'asaDianteira:u8', 'asaTraseira:u8', 'difAcelerando:u8', 'difSoltando:u8',
    'cambagemDianteira:f32', 'cambagemTraseira:f32', 'convergenciaDianteira:f32', 'convergenciaTraseira:f32',
    'suspensaoDianteira:u8', 'suspensaoTraseira:u8', 'barraDianteira:u8', 'barraTraseira:u8',
    'alturaDianteira:u8', 'alturaTraseira:u8', 'pressaoFreio:u8', 'balancoFreio:u8', 'freioMotor:u8',
    'pressaoTE:f32', 'pressaoTD:f32', 'pressaoDE:f32', 'pressaoDD:f32', 'lastro:u8', 'combustivel:f32',
  );
  // Ordem das rodas em todos os vetores: TE, TD, DE, DD.
  const telemetria = estrutura(
    'velocidade:u16', 'acelerador:f32', 'volante:f32', 'freio:f32', 'embreagem:u8', 'marcha:i8', 'rpm:u16', 'drs:u8',
    'ledsPct:u8', 'ledsBits:u16', 'tempFreios:u16*4', 'tempPneuSup:u8*4', 'tempPneuInt:u8*4',
    `tempMotor:${de2026 ? 'u8' : 'u16'}`, 'pressaoPneus:f32*4', 'superficie:u8*4',
  );
  const status = estrutura(
    'controleTracao:u8', 'abs:u8', 'mistura:u8', 'balancoFreio:u8', 'limitador:u8',
    'combustivel:f32', 'capacidade:f32', 'voltasCombustivel:f32', 'rpmMax:u16', 'rpmMin:u16', 'marchas:u8',
    'drsPermitido:u8', 'drsDistancia:u16', 'compostoReal:u8', 'compostoVisual:u8', 'idadePneu:u8', 'bandeira:i8',
    'potenciaICE:f32', 'potenciaMGUK:f32', 'ersEnergia:f32', 'ersModo:u8', 'ersColetadaK:f32', 'ersColetadaH:f32',
    de2026 && 'ersLimiteColeta:f32', 'ersUsada:f32', 'redePausada:u8',
  );
  const classificacao = estrutura(
    'posicao:u8', 'voltas:u8', 'grid:u8', 'pontos:u8', 'paradas:u8', 'resultado:u8', 'motivo:u8',
    'melhorVolta:u32', 'tempoTotal:f64', 'penalidadeSeg:u8', 'numPenalidades:u8', 'numStints:u8',
    'stintReal:u8*8', 'stintVisual:u8*8', 'stintFim:u8*8',
  );
  const danos = estrutura(
    'desgaste:f32*4', 'danoPneu:u8*4', 'danoFreio:u8*4', 'bolhas:u8*4', 'asaDE:u8', 'asaDD:u8', 'asaT:u8',
    'assoalho:u8', 'difusor:u8', 'lateral:u8', 'falhaDRS:u8', 'falhaERS:u8', 'cambio:u8', 'motor:u8',
    'mguh:u8', 'es:u8', 'ce:u8', 'ice:u8', 'mguk:u8', 'tc:u8', 'motorEstourado:u8', 'motorTravado:u8',
  );
  const voltaHist = estrutura(
    'tempo:u32', 's1ms:u16', 's1min:u8', 's2ms:u16', 's2min:u8', 's3ms:u16', 's3min:u8', 'validade:u8',
  );
  const jogoPneu = estrutura(
    'compostoReal:u8', 'compostoVisual:u8', 'desgaste:u8', 'disponivel:u8', 'sessaoRecomendada:u8',
    'vidaRestante:u8', 'vidaUtil:u8', 'deltaMs:i16', 'montado:u8',
  );
  const contraRelogio = estrutura(
    'carro:u8', `equipe:${de2026 ? 'u16' : 'u8'}`, 'tempo:u32', 's1:u32', 's2:u32', 's3:u32',
    'tracao:u8', 'cambio:u8', 'abs:u8', 'igual:u8', 'acertoProprio:u8', 'valida:u8',
  );
  const telemetria2 = estrutura(
    'aeroModo:u8', 'aeroDisponivel:u8', 'aeroDistancia:u16', 'ultrapassagemDisponivel:u8', 'ultrapassagemAtiva:u8',
    'ultrapassagemDistancia:u16', 'regras2026:u8', 'contramao:u8',
  );

  const pacotes = {
    [ID.movimento]: estrutura(['carros', movimento, carros]),
    [ID.sessao]: estrutura(
      'clima:u8', 'tempPista:i8', 'tempAr:i8', 'totalVoltas:u8', 'comprimento:u16', 'tipo:u8', 'pista:i8', 'formula:u8',
      'tempoRestante:u16', 'duracao:u16', 'limiteBox:u8', 'pausado:u8', 'espectador:u8', 'carroEspectador:u8', 'sli:u8',
      'numZonasMarshal:u8', ['zonasMarshal', zonaMarshal, 21], 'safetyCar:u8', 'online:u8',
      'numPrevisoes:u8', ['previsoes', previsao, 64], 'precisaoPrevisao:u8', 'dificuldadeIA:u8',
      'elo:u32*3', 'janelaIdeal:u8', 'janelaLimite:u8', 'posicaoRetorno:u8',
      // direção, freio, câmbio, box, saída do box, ERS, DRS, traçado, tipo de traçado
      'assistencias:u8*9', 'modoJogo:u8', 'regras:u8', 'horaDia:u32', 'duracaoTipo:u8', 'unidades:u8*4',
      'numSC:u8', 'numVSC:u8', 'numBandeiraVermelha:u8', 'desempenhoIgual:u8',
      // recuperação, limite de flashback, superfície, combustível, largada, temp. pneu, sim. pneu no box,
      // dano, taxa de dano, colisões, colisões na 1ª volta, saída insegura, griefing, rigor de corte
      'regrasSessao:u8*14', 'parcFerme:u8',
      // experiência de parada, SC, exp. SC, volta de formação, exp. formação, bandeiras vermelhas, licença ×2
      'regrasSessao2:u8*8', 'numSessoesFds:u8', 'estruturaFds:u8*12', 'inicioS2:f32', 'inicioS3:f32',
      ...(de2026 ? [
        'aeroPista:u8', 'numZonasAero:u8', ['zonasAero', zona, 8], 'numZonasAeroParcial:u8', ['zonasAeroParcial', zona, 8],
        'numZonasDRS:u8', ['zonasDRS', zona, 4], 'reacaoLargada:f32', 'absAssist:u8', 'tracaoAssist:u8',
        'tracadoVisivel:u8', 'tracadoDaltonismo:u8', 'avisoRetorno:u8',
      ] : []),
    ),
    [ID.volta]: estrutura(['carros', volta, carros], 'indicePB:u8', 'indiceRival:u8'),
    [ID.evento]: estrutura('codigo:u8*4', 'dados:u8*12'),
    [ID.participantes]: estrutura('ativos:u8', ['carros', participante, carros]),
    [ID.acertos]: estrutura(['carros', acerto, carros], 'proximaAsa:f32'),
    [ID.telemetria]: estrutura(['carros', telemetria, carros], 'mfd:u8', 'mfd2:u8', 'marchaSugerida:i8'),
    [ID.status]: estrutura(['carros', status, carros]),
    [ID.classificacao]: estrutura('numCarros:u8', ['carros', classificacao, carros]),
    [ID.danos]: estrutura(['carros', danos, carros]),
    [ID.historico]: estrutura(
      'carro:u8', 'numVoltas:u8', 'numStints:u8', 'voltaMelhor:u8', 'voltaMelhorS1:u8', 'voltaMelhorS2:u8', 'voltaMelhorS3:u8',
      ['voltas', voltaHist, 100], 'stints:u8*24',
    ),
    [ID.jogosPneus]: estrutura('carro:u8', ['jogos', jogoPneu, 20], 'montado:u8'),
    [ID.contraRelogio]: estrutura(['conjuntos', contraRelogio, 3]), // melhor da sessão, seu recorde, rival
    [ID.movimentoEx]: estrutura(
      'suspPos:f32*4', 'suspVel:f32*4', 'suspAcel:f32*4', 'velRoda:f32*4', 'deslizamento:f32*4', 'anguloDeriva:f32*4',
      'forcaLat:f32*4', 'forcaLon:f32*4', 'alturaCG:f32', 'velLocal:f32*3', 'velAngular:f32*3', 'acelAngular:f32*3',
      'anguloRodas:f32', 'forcaVert:f32*4', 'alturaAeroD:f32', 'alturaAeroT:f32', 'rolagemD:f32', 'rolagemT:f32',
      'guinadaChassi:f32', 'arfagemChassi:f32', 'cambagem:f32*4', 'ganhoCambagem:f32*4',
    ),
  };
  if (de2026) pacotes[ID.telemetria2] = estrutura(['carros', telemetria2, carros]);
  return { formato, carros, pacotes };
}

export const FORMATOS = { 2025: criarPacotes(2025), 2026: criarPacotes(2026) };

export function tamanhoPacote(formato, id) {
  const p = FORMATOS[formato]?.pacotes[id];
  return p ? cabecalho.tamanho + p.tamanho : null;
}

/**
 * Decodifica um datagrama. Devolve { cab, dados }, { ignorado } para pacotes que o app não usa
 * ou { erro } quando o conteúdo não é um pacote válido do jogo.
 */
export function decodificar(buffer) {
  if (buffer.length < cabecalho.tamanho) return { erro: 'pacote curto demais' };
  const v = new DataView(buffer.buffer, buffer.byteOffset, buffer.length);
  const cab = cabecalho.ler(v);
  const formato = FORMATOS[cab.formato];
  if (!formato) {
    return cab.formato >= 2018 && cab.formato <= 2040
      ? { erro: `formato UDP ${cab.formato} não suportado`, formato: cab.formato }
      : { erro: 'não é um pacote do F1' };
  }
  const pacote = formato.pacotes[cab.id];
  if (!pacote) return { cab, ignorado: true };
  const minimo = cabecalho.tamanho + pacote.tamanho;
  if (buffer.length < minimo) return { erro: `pacote ${cab.id} com ${buffer.length} bytes (esperado ${minimo})` };
  if (cab.jogador >= formato.carros) return { erro: 'índice do jogador inválido' };
  const dados = pacote.ler(v, cabecalho.tamanho);
  if (cab.id === ID.evento) return { cab, dados: lerEvento(dados) };
  return { cab, dados };
}

function lerEvento({ codigo, dados }) {
  const nome = String.fromCharCode(...codigo);
  const v = new DataView(Uint8Array.from(dados).buffer);
  switch (nome) {
    case 'PENA': return {
      nome, tipo: dados[0], infracao: dados[1], carro: dados[2], outro: dados[3], segundos: dados[4], volta: dados[5],
    };
    case 'BUTN': return { nome, botoes: v.getUint32(0, true) };
    case 'FTLP': return { nome, carro: dados[0], tempo: v.getFloat32(1, true) };
    case 'RTMT': return { nome, carro: dados[0], motivo: dados[1] };
    case 'OVTK': return { nome, carro: dados[0], outro: dados[1] };
    case 'SCAR': return { nome, tipo: dados[0], fase: dados[1] };
    case 'COLL': return { nome, carro: dados[0], outro: dados[1] };
    default: return { nome };
  }
}

/** Monta um datagrama (usado pelo simulador e pelos testes). */
export function codificar(cab, dados) {
  const pacote = FORMATOS[cab.formato].pacotes[cab.id];
  const buffer = Buffer.alloc(cabecalho.tamanho + pacote.tamanho);
  const v = new DataView(buffer.buffer, buffer.byteOffset, buffer.length);
  cabecalho.gravar(v, 0, cab);
  pacote.gravar(v, cabecalho.tamanho, dados);
  return buffer;
}
