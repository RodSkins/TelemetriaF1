// Treino de uma curva: compara as voltas de antes com as de depois e diz se o jeito novo funcionou.
import { SIGNIFICATIVO, maiorQue, textoP } from './estatistica.js';
import { limitar, mediana, seg } from './util.js';

export const ANTES_MINIMO = 3, ANTES_MAXIMO = 20;
// O veredito só sai nestas voltas. Testar a cada volta até "dar certo" acharia melhora onde não há.
const CONFERIR = [4, 8, 12];
export const VOLTAS_TREINO = CONFERIR.at(-1);
const PISO = 20; // ms: a medição por curva não é mais fina que isto
const IGUAL = 30; // ms: diferença que não dá para sentir

/** Tempo típico de cada trecho nas voltas de antes. @param voltas uma lista de tempos por curva para cada volta */
export const tempoTipico = (voltas) => voltas[0].map((_, i) => mediana(voltas.map((v) => v[i])));

/** Quanto a volta perdeu na curva `i` contra o típico, sem o que ela perdeu por igual (combustível, pneu, pressa). */
export function naCurva(tempos, tipico, i) {
  const comum = mediana(tempos.map((t, k) => (t - tipico[k]) / tipico[k]));
  return tempos[i] - tipico[i] * (1 + comum);
}

/**
 * @param antes, depois perda (ms) na curva em cada volta, de naCurva()
 * @returns veredito: 'faltam' | 'melhorou' | 'piorou' | 'semEfeito'
 */
export function avaliarTreino(antes, depois) {
  const base = { antes: antes.length, voltas: depois.length };
  let p = null, conferidas = 0;
  for (const n of CONFERIR) {
    if (depois.length < n) break;
    conferidas = n;
    const grupo = depois.slice(0, n), ganho = Math.round(mediana(antes) - mediana(grupo));
    // Três conferências, três chances de errar por acaso: o p paga por elas.
    const melhor = Math.min(1, maiorQue(antes, grupo, PISO) * CONFERIR.length), pior = Math.min(1, maiorQue(grupo, antes, PISO) * CONFERIR.length);
    p = Math.min(melhor, pior);
    if (p < SIGNIFICATIVO && Math.abs(ganho) >= IGUAL) return { ...base, veredito: ganho > 0 ? 'melhorou' : 'piorou', ganho, p, faltam: 0 };
  }
  const ganho = depois.length ? Math.round(mediana(antes) - mediana(depois)) : null;
  if (conferidas === VOLTAS_TREINO) return { ...base, veredito: 'semEfeito', ganho, p, faltam: 0 };
  return { ...base, veredito: 'faltam', ganho, p, faltam: CONFERIR.find((n) => n > depois.length) - depois.length };
}

export function textoTreino(r, nome) {
  const s = seg(Math.abs(r.ganho ?? 0));
  if (r.veredito === 'melhorou') return `Funcionou: você ganhou ${s} s na ${nome} (${textoP(r.p)}). Guarde esse jeito e passe para a próxima curva.`;
  if (r.veredito === 'piorou') return `Não ajudou: você perdeu ${s} s na ${nome} (${textoP(r.p)}). Volte ao jeito de antes.`;
  if (r.veredito === 'semEfeito') return `Depois de ${VOLTAS_TREINO} voltas, nenhuma mudança comprovada na ${nome} (${textoP(r.p)}). Tente outra coisa ou treine outra curva.`;
  const v = r.faltam === 1 ? 'volta limpa' : 'voltas limpas';
  return `${r.voltas ? `Até agora, ${Math.abs(r.ganho) < IGUAL ? 'igual ao de antes' : `${s} s ${r.ganho > 0 ? 'mais rápido' : 'mais lento'}`}, mas ainda não dá para saber. ` : ''}Dê mais ${r.faltam} ${v} para o app conferir.`;
}

/** Recado do rádio no fim de cada volta do treino. @param perda desta volta, ou null se ela não serve */
export function falaTreino(r, nome, perda) {
  const s = (ms) => seg(Math.abs(ms));
  if (r.veredito === 'melhorou') return `Treino concluído. Funcionou: você ganhou ${s(r.ganho)} segundos na ${nome}. Guarde esse jeito.`;
  if (r.veredito === 'piorou') return `Treino concluído. Não ajudou: você perdeu ${s(r.ganho)} segundos na ${nome}. Volte ao jeito de antes.`;
  if (r.veredito === 'semEfeito') return `Treino concluído. Nada mudou de verdade na ${nome}. Tente outra coisa ou outra curva.`;
  if (perda === null) return null;
  return `${nome}: ${Math.abs(perda) < IGUAL ? 'igual ao seu normal' : `${s(perda)} segundos ${perda < 0 ? 'mais rápido' : 'mais lento'} que o seu normal`}.${r.faltam <= 2 ? ` ${r.faltam === 1 ? 'Falta 1 volta' : `Faltam ${r.faltam} voltas`} para conferir.` : ''}`;
}

const PERDA_ALVO = 150; // ms por volta: a perda que vale a pena conseguir provar
const MIN_VOLTAS = 8;
/**
 * As voltas bastam para conselhos concretos? O alvo sai de quanto o piloto varia: quem varia mais precisa de mais voltas.
 * Conta usual de tamanho de amostra: 80% de chance de achar a perda, com o corte dividido por umas 14 curvas.
 * @param limpas voltas limpas nesta sessão
 * @param variacoes desvio (ms) em cada curva; vazio quando ainda não dá para medir, e aí vale o de um piloto comum
 * @param comparar há voltas de outro dia ou de outro piloto nesta pista
 */
export function voltasBastam(limpas, variacoes, comparar) {
  const varia = variacoes.length ? mediana(variacoes) : 100;
  const alvo = limitar(Math.ceil(2 * ((3.53 * varia) / PERDA_ALVO) ** 2), MIN_VOLTAS, ANTES_MAXIMO), faltam = Math.max(0, alvo - limpas);
  const quantas = (n) => `${n} ${n === 1 ? 'volta limpa' : 'voltas limpas'}`;
  const texto = faltam ? `Você tem ${limpas ? quantas(limpas) : 'nenhuma volta limpa'} nesta sessão. Dê mais ${faltam}, chegando a ${alvo}: pelo quanto o seu tempo varia, é o que o app precisa para separar erro de acaso.${comparar ? '' : ' Também falta com quem comparar: outra sessão sua nesta pista ou adversários.'}`
    : comparar ? null : 'As voltas bastam, mas falta com quem comparar: faça outra sessão nesta pista, em outro dia, ou corra com adversários.';
  return { suficiente: !texto, limpas, alvo, faltam, texto };
}
