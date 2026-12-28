import test from 'node:test';
import assert from 'node:assert/strict';
import { ID, codificar, decodificar, tamanhoPacote } from '../src/protocolo.js';

// Tamanhos publicados pela EA: se um único campo estiver errado, a soma não fecha.
const OFICIAIS = {
  2026: { 0: 1325, 1: 926, 2: 1399, 4: 1470, 5: 1233, 6: 1448, 7: 1445, 8: 1134, 10: 1133, 11: 1460, 12: 231, 13: 273, 16: 269 },
  2025: { 0: 1349, 1: 753, 2: 1285, 4: 1284, 5: 1133, 6: 1352, 7: 1239, 8: 1042, 10: 1041, 11: 1460, 12: 231, 13: 273 },
};
for (const [formato, tamanhos] of Object.entries(OFICIAIS)) {
  test(`tamanhos dos pacotes ${formato} batem com a especificação`, () => {
    for (const [id, bytes] of Object.entries(tamanhos)) assert.equal(tamanhoPacote(formato, id), bytes, `pacote ${id}`);
  });
  test(`ida e volta de telemetria ${formato}`, () => {
    const cab = { formato: Number(formato), id: ID.telemetria, sessaoUID: 123n, jogador: 3, quadroGeral: 9 };
    const carros = [];
    carros[3] = { velocidade: 312, acelerador: 1, marcha: -1, tempMotor: 110, pressaoPneus: [21, 21, 23, 23.5] };
    const { cab: c, dados } = decodificar(codificar(cab, { carros, marchaSugerida: 7 }));
    assert.equal(c.sessaoUID, 123n);
    assert.equal(dados.carros[3].velocidade, 312);
    assert.equal(dados.carros[3].marcha, -1);
    assert.equal(dados.carros[3].tempMotor, 110);
    assert.deepEqual(dados.carros[3].pressaoPneus, [21, 21, 23, 23.5]);
    assert.equal(dados.marchaSugerida, 7);
  });
}

test('lixo na porta UDP não derruba o decodificador', () => {
  assert.ok(decodificar(Buffer.from('oi')).erro);
  assert.ok(decodificar(Buffer.alloc(1400, 0xff)).erro);
  const cortado = codificar({ formato: 2025, id: ID.volta, sessaoUID: 1n, jogador: 0 }, { carros: [] }).subarray(0, 500);
  assert.match(decodificar(cortado).erro, /esperado 1285/);
  assert.match(decodificar(codificar({ formato: 2025, id: ID.volta, sessaoUID: 1n, jogador: 22 }, { carros: [] })).erro, /jogador/);
});
