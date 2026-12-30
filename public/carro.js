// Carro visto de cima, frente para o alto, nas proporções de um F1 (54 unidades = 1 m). Só devolve o SVG.

/** Partes que o jogo informa: [chave, nome, forma]. As do lado esquerdo são espelhadas quando `par`. */
export const PARTES = [
  ['assoalho', 'Assoalho', 'M48 108C31 113 21 122 19 138L18 212C20 228 28 238 42 241L62 243V108Z', true],
  ['difusor', 'Difusor', 'M42 256H82L87 275H37Z'],
  ['asaDE', 'Asa dianteira esquerda', 'M59 15C46 14 31 18 10.5 27V33C30 27 45 25 58 26ZM57.5 28.5C44 28 29 31 10.5 37V41.5C29 36.5 44 34.5 57 35.5ZM7.5 21H10.5V48H7.5Z'],
  ['asaDD', 'Asa dianteira direita', 'M65 15C78 14 93 18 113.5 27V33C94 27 79 25 66 26ZM66.5 28.5C80 28 95 31 113.5 37V41.5C95 36.5 80 34.5 67 35.5ZM116.5 21H113.5V48H116.5Z'],
  ['lateral', 'Laterais', 'M47 121C35 121 27 126 26 137L27 170C30 196 40 216 50 236L53 236V121Z', true],
  ['cambio', 'Câmbio', 'M56 243H68L66.5 271H57.5Z'],
  ['motor', 'Motor', 'M62 146C54 149 51 158 51 172L54.5 234C55.5 245 58 249 62 249C66 249 68.5 245 69.5 234L73 172C73 158 70 149 62 146Z'],
  ['asaT', 'Asa traseira', 'M30 279Q62 273 94 279V289Q62 284 30 289ZM30 291.5Q62 286.5 94 291.5V298Q62 293 30 298ZM28 274H31V301H28ZM93 274H96V301H93Z'],
];
const ESPELHO = 'transform="translate(124 0) scale(-1 1)"';
const PNEUS = [[2, 8, 53, 18, 39], [3, 98, 53, 18, 39], [0, 6, 241, 23, 40], [1, 95, 241, 23, 40]]; // roda, x, y, largura, altura
const SUSPENSAO = 'M56 63L24 62M56 81L24 85M56 72L24 73M55 248L27 251M56 262L27 271M55 254L27 262';
const CORPO = 'M62 7C57.5 7 56.5 13 56 23L51.5 72L48 101L45 127C45 141 48 150 53 156H71C76 150 79 141 79 127L76 101L72.5 72L68 23C67.5 13 66.5 7 62 7Z';

/** @param classe (chave da parte, ou número da roda) => classe de cor; '' = inteira  @param valor chave => texto da dica */
export function desenhoCarro(classe, valor) {
  const parte = (k) => {
    const [, nome, forma, par] = PARTES.find((p) => p[0] === k);
    return `<g class="parte ${k} ${classe(k)}"><title>${[nome, valor(k)].filter(Boolean).join(': ')}</title><path d="${forma}"/>${par ? `<path d="${forma}" ${ESPELHO}/>` : ''}</g>`;
  };
  return `<svg viewBox="0 0 124 308" role="img" aria-label="Carro visto de cima, com as partes que pedem atenção em destaque">
    <path class="braco" d="${SUSPENSAO}"/><path class="braco" d="${SUSPENSAO}" ${ESPELHO}/>
    ${['assoalho', 'difusor', 'asaDE', 'asaDD', 'lateral', 'cambio'].map(parte).join('')}
    <path class="corpo" d="${CORPO}"/><path class="vinco" d="M59 24L57 96M65 24L67 96"/>
    ${parte('motor')}<path class="vinco" d="M62 158V240"/>
    <path class="cabine" d="M62 108C55.5 108 52.5 115 52.5 126C52.5 136 56 142 62 142C68 142 71.5 136 71.5 126C71.5 115 68.5 108 62 108Z"/><circle class="capacete" cx="62" cy="129" r="6"/>
    <path class="halo" d="M53 137C51.5 121 55 111.5 62 111.5C69 111.5 72.5 121 71 137M62 111.5V101"/>
    ${parte('asaT')}
    ${PNEUS.map(([i, x, y, l, a]) => `<g class="roda ${classe(i)}"><title>${valor(i)}</title><rect x="${x}" y="${y}" width="${l}" height="${a}" rx="5"/><path d="M${x + l / 3} ${y + 4}V${y + a - 4}M${x + (l * 2) / 3} ${y + 4}V${y + a - 4}"/></g>`).join('')}</svg>`;
}
