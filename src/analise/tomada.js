// Tomada de tempo (contra o relógio): sem pneu gasto, combustível nem bateria, só a pilotagem, o acerto e os auxílios mudam o tempo.
import { NIVEIS } from './piloto.js';
import { SIGNIFICATIVO, diferentes, textoP } from './estatistica.js';
import { mediana } from './util.js';

/** Sessões que dá para comparar pelo tempo: corrida, treino e tomada de tempo andam com combustível e pneu bem diferentes. */
export const grupoDaSessao = (s) => (s.tipo === 18 ? 'tomada' : s.tipo >= 15 && s.tipo <= 17 ? 'corrida' : 'treino');
export const NOME_GRUPO = { tomada: 'tomadas de tempo', corrida: 'corridas', treino: 'treinos e classificações' };

/** Auxílios da volta. Nas gravações antigas só existe o da sessão inteira. */
export const auxiliosDa = (s, v) => v?.auxilios ?? (s.assistencias ? { ...s.assistencias, tracao: s.tracao, abs: s.abs } : null);

// Só os que mudam o que o carro faz. A linha na pista ajuda o piloto, mas não o carro; câmbio manual com ou sem sugestão é o mesmo.
const QUE_PESAM = ['direcao', 'freio', 'cambio', 'tracao', 'abs', 'ers', 'drs'];
const valor = (a, k) => (k === 'cambio' ? (a[k] === 3 ? 3 : 1) : a[k] ?? 0);
export const chaveAuxilios = (a) => (a ? QUE_PESAM.map((k) => valor(a, k)).join('') : '');
export const listaAuxilios = (a) => (a ? Object.keys(NIVEIS).filter((k) => a[k] != null).map((k) => ({ nome: NIVEIS[k][0], atual: NIVEIS[k][1][a[k]] ?? String(a[k]), pesa: QUE_PESAM.includes(k) })) : []);
export const mudancasAuxilios = (a, b) => (a && b ? QUE_PESAM.filter((k) => valor(a, k) !== valor(b, k)).map((k) => ({ nome: NIVEIS[k][0], de: NIVEIS[k][1][a[k]] ?? String(a[k]), para: NIVEIS[k][1][b[k]] ?? String(b[k]) })) : []);

/**
 * Os auxílios fazem diferença no seu tempo?
 * @param voltas voltas limpas em ordem cronológica: { tempo, auxilios }
 */
export function efeitoDosAuxilios(voltas) {
  const grupos = [...Map.groupBy(voltas.filter((v) => v.auxilios), (v) => chaveAuxilios(v.auxilios)).values()]
    .map((l) => ({ auxilios: l.at(-1).auxilios, tempos: l.map((v) => v.tempo), fim: voltas.lastIndexOf(l.at(-1)) })).sort((a, b) => b.fim - a.fim);
  if (!grupos.length) return null;
  const [atual, antes] = grupos;
  const linhas = grupos.map((g, i) => ({ atual: !i, mudou: i ? mudancasAuxilios(atual.auxilios, g.auxilios) : [], voltas: g.tempos.length, melhor: Math.min(...g.tempos), normal: Math.round(mediana(g.tempos)) }));
  if (!antes) return { linhas, veredito: 'unico', texto: 'Todas as suas voltas aqui foram com os mesmos auxílios. Se mudar algum, o app separa as voltas e mede a diferença.' };
  const mudou = mudancasAuxilios(antes.auxilios, atual.auxilios), oque = mudou.map((m) => `${m.nome.toLowerCase()} (${m.de} → ${m.para})`).join(', ');
  const faltam = Math.max(3 - atual.tempos.length, 3 - antes.tempos.length), p = diferentes(antes.tempos, atual.tempos, 50), delta = linhas[0].normal - linhas[1].normal;
  const s = (Math.abs(delta) / 1000).toFixed(2).replace('.', ',');
  const veredito = faltam > 0 ? 'faltam' : !(p < SIGNIFICATIVO) ? 'inconclusivo' : delta < 0 ? 'melhorou' : 'piorou';
  const texto = `Você mudou: ${oque}. ` + {
    faltam: 'São precisas 3 voltas limpas de cada jeito para comparar.',
    inconclusivo: `A diferença é de ${s} s, mas pode ser acaso (${textoP(p ?? 1)}).`,
    melhorou: `Desde então você está ${s} s mais rápido por volta (${textoP(p ?? 1)}). Uma parte pode ser treino, e não o auxílio.`,
    piorou: `Desde então você está ${s} s mais lento por volta (${textoP(p ?? 1)}). É comum no começo, até acostumar.`,
  }[veredito];
  return { linhas, veredito, p, texto, mudou };
}

/** O que o jogo informa do outro piloto (ligado ou não) contra os seus auxílios. */
export function auxiliosDoFantasma(f, meus) {
  if (!f || f.manual || !meus) return [];
  return [['tracao', 'controle de tração', meus.tracao > 0], ['cambio', 'câmbio automático', meus.cambio === 3], ['abs', 'ABS', meus.abs > 0]]
    .filter(([k, , meu]) => Boolean(f[k]) !== meu).map(([, nome, meu]) => (meu ? `a outra volta foi sem ${nome}, a sua com` : `a outra volta foi com ${nome}, a sua sem`));
}

const mesmo = (a, b) => Boolean(a && b) && a.trim().toLowerCase() === b.trim().toLowerCase();
export const ehAmigo = (amigos, nome) => amigos.some((x) => mesmo(x, nome));
const SETORES = ['s1', 's2', 's3'];

/**
 * Placar da pista: você, todos os amigos e um rival só (o último carregado no jogo).
 * @param eu { tempo, s1, s2, s3, auxilios, igual?, acertoProprio? }
 * @param voltas voltas de outros pilotos nesta pista
 */
export function montarPlacar({ eu, voltas, amigos, rivalId }) {
  const linha = (f, extra) => ({
    ...f, ...extra, dif: eu && f.tempo ? f.tempo - eu.tempo : null, setores: SETORES.map((k) => (eu?.[k] && f[k] ? f[k] - eu[k] : null)),
    avisos: [...auxiliosDoFantasma(f, eu?.auxilios), ...(!f.manual && eu?.igual != null && Boolean(f.igual) !== Boolean(eu.igual) ? [f.igual ? 'a outra volta foi com carros iguais, a sua não' : 'a sua volta foi com carros iguais, a outra não'] : [])],
  });
  const rival = voltas.find((v) => v.id === rivalId) ?? null;
  const deAmigos = amigos.map((nome) => {
    const dele = voltas.filter((v) => mesmo(v.nome, nome));
    if (!dele.length) return { nome, amigo: true, tempo: null };
    const melhor = dele.reduce((a, b) => (b.tempo < a.tempo ? b : a));
    return linha(melhor, { amigo: true, rival: melhor.id === rivalId });
  });
  const lista = [...(eu ? [{ ...eu, nome: 'Você', eu: true, dif: 0, setores: [0, 0, 0], avisos: [] }] : []), ...deAmigos];
  if (rival && !deAmigos.some((x) => x.id === rivalId)) lista.push(linha(rival, { amigo: ehAmigo(amigos, rival.nome), rival: true }));
  return lista.sort((a, b) => (a.tempo ?? Infinity) - (b.tempo ?? Infinity));
}
