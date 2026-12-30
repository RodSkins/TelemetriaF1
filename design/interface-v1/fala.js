// Prepara o texto e escolhe a voz do rádio. Sem acesso à página, para poder ser testado sozinho.

const DEZENAS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
/** "2 voltas" lido pela voz sai "dois voltas". */
function feminino(n) {
  if (n % 10 !== 1 && n % 10 !== 2 || n === 11 || n === 12) return String(n);
  const u = n % 10 === 1 ? 'uma' : 'duas';
  return n < 10 ? u : `${DEZENAS[Math.floor(n / 10)]} e ${u}`;
}
/** Diferenças de tempo como se fala no rádio: "3 décimos" em vez de "zero vírgula três segundos". */
function tempoFalado(_, inteiro, decimo) {
  const s = Number(inteiro), d = Number(decimo);
  if (d === 0) return `${s} ${s === 1 ? 'segundo' : 'segundos'}`;
  if (s > 0) return `${s},${d} segundos`;
  return d === 5 ? 'meio segundo' : `${d} ${d === 1 ? 'décimo' : 'décimos'}`;
}

/** Siglas viram palavras: "30 m" lido por uma voz sintética sai "trinta eme". */
export function textoFalado(texto) {
  const unidade = (t, sigla, um, varios) => t.replace(
    new RegExp(`(\\d+(?:,\\d+)?) ?${sigla}(?![\\wÀ-ú/])`, 'g'), (_, n) => `${n} ${n === '1' ? um : varios}`,
  );
  let t = texto.replace(/\bVSC\b/g, 'safety car virtual');
  t = unidade(t, 'km/h', 'quilômetro por hora', 'quilômetros por hora');
  t = unidade(t, 'm', 'metro', 'metros');
  t = unidade(t, 's', 'segundo', 'segundos');
  t = t.replace(/(tirou|abriu) (\d+,\d)(?![\d ])/g, '$1 $2 segundos');
  // Sem a pausa, "SILVA à frente" emenda e sai "Silv à frente".
  t = t.replace(/(\p{Lu}{2,}) (à frente|atrás)(?: (?=a \d))?/gu, (tudo, nome, onde) => `${nome}, ${onde}${tudo.endsWith(' ') ? ', ' : ''}`);
  t = t.replace(/\ba 0,0 segundos/g, 'colado').replace(/(?<![\d,])(\d+),(\d) segundos?/g, tempoFalado);
  t = t.replace(/(?<![\d,])(\d{1,2}) (volta|parada|marcha)s?(?![\wÀ-ú])/g, (_, n, nome) => `${feminino(Number(n))} ${nome}${n === '1' ? '' : 's'}`);
  return t;
}

/** O Piper lê palavras estrangeiras como se fossem portuguesas: aqui elas são escritas como se fala. */
const PRONUNCIA = {
  'safety car': 'sêifti car', undercut: 'ândercâte', slick: 'islíque', megajoules: 'megajáules',
  russell: 'Rásseu', leclerc: 'Leclér', sainz: 'Sáins', norris: 'Nóris', lawson: 'Lósson', hulkenberg: 'Rúlkenberg', hülkenberg: 'Rúlkenberg', hamilton: 'Rêmilton',
  bearman: 'Bírman', albon: 'Álbon', verstappen: 'Verstápen', doohan: 'Dúan', bottas: 'Bótas', lindblad: 'Lindblá', tsunoda: 'Tsunôda',
  piastri: 'Piástri', bortoleto: 'Bortolêto', stroll: 'Stról', zhou: 'Jôu', magnussen: 'Mágnussen', ricciardo: 'Ricárdo', schumacher: 'Xumárrer', sargeant: 'Sárdjan',
  crawford: 'Cráufor', aron: 'Áron', fornaroli: 'Fornaróli', dunne: 'Dâni',
};
const ESTRANGEIRAS = new RegExp(`(?<![\\wÀ-ú])(${Object.keys(PRONUNCIA).join('|')})(?![\\wÀ-ú])`, 'gi');
export const textoPiper = (texto) => textoFalado(texto).replace(ESTRANGEIRAS, (p) => PRONUNCIA[p.toLowerCase()]);

/** Vozes em português, da mais natural para a mais robótica. */
export function ordenarVozes(vozes) {
  const nota = (v) => (/natural/i.test(v.name) ? 3 : /google/i.test(v.name) ? 2 : /desktop/i.test(v.name) ? 0 : 1)
    + (/^pt[-_]BR/i.test(v.lang) ? 0.5 : 0);
  return vozes.filter((v) => /^pt/i.test(v.lang)).sort((a, b) => nota(b) - nota(a));
}

// ---------- Perfis de comunicação ----------
export const QUANTO = [['tudo', 'Tudo'], ['resumido', 'Resumido'], ['urgente', 'Só o urgente']];
const TODOS = ['curvas', 'posicao', 'rivais', 'estrategia', 'energia', 'combustivel', 'clima', 'pneus', 'avisos'];
export const PERFIS = [
  { id: 'maxima', nome: 'Máxima', quanto: 'tudo', assuntos: TODOS, sobre: 'Fala de tudo, em toda volta.' },
  { id: 'normal', nome: 'Normal', quanto: 'resumido', assuntos: TODOS, sobre: 'Todos os assuntos, em menos palavras: só a pior curva da volta, e posição a cada 3 voltas ou quando há disputa.' },
  { id: 'baixa', nome: 'Baixa', quanto: 'resumido', assuntos: ['estrategia', 'combustivel', 'clima', 'pneus', 'avisos'], sobre: 'Só o que muda a corrida: paradas, combustível, clima, pneus e punições.' },
  { id: 'minima', nome: 'Só o urgente', quanto: 'urgente', assuntos: TODOS, sobre: 'Silêncio, a não ser no que pede ação já: box, punição, dano grave, chuva começando, combustível faltando. O resto fica só na tela.' },
  { id: 'disputa', nome: 'Disputa', quanto: 'tudo', assuntos: TODOS.filter((t) => t !== 'curvas'), sobre: 'Para brigar por posição: rivais, diferenças, bateria e estratégia, sem dicas de curva.' },
  { id: 'treino', nome: 'Treino', quanto: 'tudo', assuntos: ['curvas', 'energia', 'clima', 'pneus', 'avisos'], sobre: 'Para baixar o tempo: curvas, bateria e pneus, sem falar da corrida dos outros.' },
];

export const PADRAO = PERFIS.find((p) => p.id === 'normal'); // enquanto nada foi escolhido

/** Perfil que corresponde às escolhas de agora; undefined = combinação própria. */
export const perfilAtual = (desligados, quanto) => PERFIS.find((p) => p.quanto === quanto && TODOS.every((t) => p.assuntos.includes(t) !== desligados.has(t)));

/** Próximo perfil no botão do volante: do que fala mais ao que fala menos, e volta ao começo. */
const NIVEIS = ['maxima', 'normal', 'baixa', 'minima'];
export const proximoPerfil = (atual) => PERFIS.find((p) => p.id === (NIVEIS.includes(atual?.id) ? NIVEIS[(NIVEIS.indexOf(atual.id) + 1) % NIVEIS.length] : 'normal'));

/** Recados do rádio que devem ser ditos em voz alta. */
export function recadosFalados(mensagens, { desligados, quanto, volta }) {
  return mensagens.filter((m) => !desligados.has(m.tema) && (m.nivel === 'alto' || quanto === 'tudo' || (quanto === 'resumido' && (!m.rotina || volta % 3 === 0))));
}
/** Importância do recado para a corrida: 0 é o que vem primeiro. */
export function prioridade({ nivel, tema, texto = '' }) {
  if (nivel === 'alto') return ['estrategia', 'clima'].includes(tema) || /^Bandeira/.test(texto) ? 0 : 1; // box, safety car, chuva e bandeira; depois punição, dano, combustível
  if (tema === 'energia') return 2;
  return { curvas: 5, posicao: 4, rivais: 4 }[tema] ?? 3;
}
const INTERROMPE = 2; // até aqui, entra entre duas frases de um recado menos importante
const VALIDADE = { 4: 20000, 5: 40000 }; // ms de espera na fila até o recado ficar velho demais para ser dito
/** Próximo recado a falar; undefined se não sobra nenhum que ainda valha. Itens: { prioridade, ordem, chegou, iniciado }. */
export function escolherRecado(fila, agora) {
  const antes = (a, b) => (b.prioridade - a.prioridade || b.ordem - a.ordem) > 0;
  const primeiro = (lista) => lista.reduce((m, x) => (!m || antes(x, m) ? x : m), undefined);
  const melhor = primeiro(fila.filter((x) => x.iniciado || agora - x.chegou <= (VALIDADE[x.prioridade] ?? Infinity)));
  const emCurso = primeiro(fila.filter((x) => x.iniciado));
  return emCurso && !(melhor.prioridade < emCurso.prioridade && melhor.prioridade <= INTERROMPE) ? emCurso : melhor;
}
/** Resumo do fim da volta: o tempo e as duas piores curvas; no resumido, só a pior. */
export const resumoFalado = (frases, quanto) => (quanto === 'urgente' ? [] : quanto === 'resumido' ? frases.slice(0, 2) : frases);

/** Uma frase por áudio: a primeira toca enquanto as outras são geradas. */
export const dividirFrases = (frases) => frases.flatMap((f) => f.split(/(?<=[.!?])\s+/)).filter(Boolean);
/** Frases que se repetem em toda corrida: o app as deixa prontas ao abrir. */
export const FRASES_COMUNS = [
  ...Array.from({ length: 22 }, (_, i) => `P${i + 1}.`), 'Está na zona de ataque.', 'Defenda.', 'Última volta.', 'Faltam 5 voltas.', 'Faltam 3 voltas.', 'Volta anulada.', 'No resto da volta, normal.',
  'Começou a chover.', 'Bandeira amarela: não ultrapasse.', 'Bandeira verde: pista liberada.', 'Bandeira azul: deixe o carro de trás passar.', 'O próximo vira punição.', 'Pista livre: force agora.', 'Você está no modo normal.', 'Modo normal.', 'Modo nenhum.', 'Modo volta rápida.', 'Ainda não parou.',
];
