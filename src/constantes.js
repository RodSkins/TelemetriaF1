// [nome, número oficial de curvas]
export const PISTAS = {
  0: ['Melbourne', 14], 2: ['Xangai', 16], 3: ['Bahrein (Sakhir)', 15], 4: ['Barcelona-Catalunha', 14], 5: ['Mônaco', 19],
  6: ['Montreal', 14], 7: ['Silverstone', 18], 9: ['Hungaroring', 14], 10: ['Spa-Francorchamps', 19], 11: ['Monza', 11],
  12: ['Singapura', 19], 13: ['Suzuka', 18], 14: ['Abu Dhabi', 16], 15: ['Austin (COTA)', 20], 16: ['Interlagos', 15],
  17: ['Áustria (Red Bull Ring)', 10], 19: ['Cidade do México', 17], 20: ['Baku', 20], 26: ['Zandvoort', 14], 27: ['Ímola', 19],
  29: ['Jeddah', 27], 30: ['Miami', 19], 31: ['Las Vegas', 17], 32: ['Losail (Catar)', 16], 39: ['Silverstone (invertido)', 18],
  100: ['Pista de demonstração', null],
  40: ['Áustria (invertido)', 10], 41: ['Zandvoort (invertido)', 14], 42: ['Madri', 22],
};
export const nomePista = (id) => PISTAS[id]?.[0] ?? `Pista ${id}`;

export const SESSOES = {
  0: 'Desconhecida', 1: 'Treino livre 1', 2: 'Treino livre 2', 3: 'Treino livre 3', 4: 'Treino curto', 5: 'Classificação 1',
  6: 'Classificação 2', 7: 'Classificação 3', 8: 'Classificação curta', 9: 'Classificação volta única', 10: 'Sprint Shootout 1',
  11: 'Sprint Shootout 2', 12: 'Sprint Shootout 3', 13: 'Sprint Shootout curto', 14: 'Sprint Shootout volta única',
  15: 'Corrida', 16: 'Corrida 2', 17: 'Corrida 3', 18: 'Contra o relógio',
};
export const ehCorrida = (tipo) => tipo >= 15 && tipo <= 17;

export const CLIMAS = ['Céu limpo', 'Poucas nuvens', 'Nublado', 'Chuva fraca', 'Chuva forte', 'Tempestade'];

// Composto visual (o que aparece no jogo). F2 usa numeração própria.
export const COMPOSTOS = {
  16: 'Macio', 17: 'Médio', 18: 'Duro', 7: 'Intermediário', 8: 'Chuva', 9: 'Seco', 10: 'Chuva', 15: 'Chuva',
  19: 'Supermacio', 20: 'Macio', 21: 'Médio', 22: 'Duro',
};
export const nomeComposto = (id) => COMPOSTOS[id] ?? `Composto ${id}`;
export const ehPneuDeChuva = (id) => id === 7 || id === 8 || id === 10 || id === 15;

export const INFRACOES = {
  0: 'bloqueio por andar devagar', 1: 'bloqueio na contramão', 2: 'ré na largada', 3: 'colisão forte', 4: 'colisão leve',
  5: 'não devolveu a posição após colisão', 6: 'não devolveu posições após colisão', 7: 'cortou a pista e ganhou tempo',
  8: 'ultrapassou cortando a pista', 9: 'ultrapassou vários cortando a pista', 10: 'cruzou a linha de saída do box',
  11: 'ignorou bandeira azul', 12: 'ignorou bandeira amarela', 13: 'não cumpriu drive-through', 14: 'excesso de drive-throughs',
  17: 'excesso de velocidade no box', 18: 'parado por muito tempo', 19: 'descumpriu a regra de pneus', 20: 'excesso de punições',
  21: 'acúmulo de avisos', 22: 'perto da desclassificação', 25: 'volta anulada por cortar a pista', 26: 'volta anulada por sair da pista',
  27: 'saiu da pista e ganhou pouco tempo', 28: 'saiu da pista e ganhou tempo', 29: 'saiu da pista e ganhou muito tempo',
  30: 'volta anulada por encostar no muro', 31: 'volta anulada por uso de flashback', 32: 'volta anulada por voltar à pista',
  33: 'bloqueou o pit lane', 34: 'queimou a largada', 35: 'colisão sob safety car', 36: 'ultrapassagem sob safety car',
  37: 'rápido demais sob safety car', 38: 'rápido demais sob VSC', 45: 'stop-and-go não cumprido', 46: 'drive-through não cumprido',
  52: 'ganho de tempo ilegal', 53: 'não fez a parada obrigatória',
};
export const PUNICOES = {
  0: 'Drive-through', 1: 'Stop-and-go', 2: 'Perda de posições no grid', 3: 'Lembrete de punição', 4: 'Punição de tempo', 5: 'Aviso',
  6: 'Desclassificação', 10: 'Volta anulada', 11: 'Esta volta e a próxima anuladas', 12: 'Volta anulada',
  13: 'Esta volta e a próxima anuladas', 14: 'Esta volta e a anterior anuladas', 15: 'Esta volta e a anterior anuladas', 16: 'Abandono',
};
/** Online, quem não mostra o próprio nome chega com um nome genérico, igual ao dos outros: usa o número do carro. */
export function nomePiloto(part, i) {
  if (part?.nome && (part.ia || part.mostraNome !== 0)) return part.nome;
  return part?.numero ? `Carro ${part.numero}` : `Carro ${i}`;
}

export const RODAS = ['traseiro esquerdo', 'traseiro direito', 'dianteiro esquerdo', 'dianteiro direito'];

// Asfalto, zebra, concreto, metal e "ridged" contam como pista; o resto é fora.
const DENTRO = new Set([0, 1, 2, 9, 10, 11]);
export const superficieFora = (s) => !DENTRO.has(s);
