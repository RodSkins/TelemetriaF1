// Dano que muda o comportamento do carro: a volta feita com ele não mede a pilotagem.

// % a partir do qual a peça pesa no tempo (estimativa; na asa dianteira, uns 0,2 s por volta).
const PESA = { asaD: [10, 'asa dianteira'], asaT: [10, 'asa traseira'], assoalho: [15, 'assoalho'], difusor: [15, 'difusor'], lateral: [30, 'lateral'] };

/** A peça mais danificada entre as que pesam: { peca, nome, pct }; null com o carro inteiro. */
export function danoQuePesa(danos) {
  const piores = Object.entries(PESA).filter(([p, [limite]]) => (danos?.[p] ?? 0) >= limite).sort(([a, [la]], [b, [lb]]) => danos[b] / lb - danos[a] / la);
  return piores.length ? { peca: piores[0][0], nome: piores[0][1][1], pct: Math.round(danos[piores[0][0]]) } : null;
}

/** Só as voltas com o carro inteiro; se sobrarem menos que `minimo`, todas. */
export function carroInteiro(voltas, minimo = 1) {
  const boas = voltas.filter((v) => !danoQuePesa(v.danos));
  return boas.length >= minimo ? boas : voltas;
}
