import test from 'node:test';
import assert from 'node:assert/strict';
import { ordenarVozes, textoFalado, textoPiper } from '../public/fala.js';

test('unidades e siglas são faladas por extenso', () => {
  assert.equal(textoFalado('Freou 30 m cedo demais'), 'Freou 30 metros cedo demais');
  assert.equal(textoFalado('23 km/h mais lento no meio da curva'), '23 quilômetros por hora mais lento no meio da curva');
  assert.equal(textoFalado('VSC: parar agora custa cerca de 12 s em vez de 22 s.'), 'safety car virtual: parar agora custa cerca de 12 segundos em vez de 22 segundos.');
  assert.equal(textoFalado('Perdeu 1 s e 0,5 s'), 'Perdeu 1 segundo e meio segundo');
});
test('voz local: termos em inglês escritos como se fala', () => {
  assert.equal(textoPiper('VSC: 12 s. Safety car na pista'), 'sêifti car virtual: 12 segundos. sêifti car na pista');
});
test('diferenças de tempo, voltas e paradas como se fala no rádio', () => {
  assert.equal(textoFalado('SILVA à frente a 0,3 segundos, você tirou 0,1. ROSSI atrás a 1,5 segundos, ele tirou 1,0.'), 'SILVA, à frente, a 3 décimos, você tirou 1 décimo. ROSSI, atrás, a 1,5 segundos, ele tirou 1 segundo.');
  assert.equal(textoFalado('NOVAK à frente a 0,0 segundos.'), 'NOVAK, à frente, colado.');
  assert.equal(textoFalado('Médio com 1 voltas, 2 paradas, 12 voltas e 21 voltas. Volta 2 de 12. Falta para 0,4 volta.'), 'Médio com uma volta, duas paradas, 12 voltas e vinte e uma voltas. Volta 2 de 12. Falta para 0,4 volta.');
  assert.equal(textoFalado('Economize 0,12 quilos. Total: 10,5 segundos.'), 'Economize 0,12 quilos. Total: 10,5 segundos.');
});
test('voz local: nomes de pilotos trocados só como palavra inteira', () => {
  assert.equal(textoPiper('HAMILTON, P2. Ele pode tentar o undercut.'), 'Rêmilton, P2. Ele pode tentar o ândercâte.');
  assert.equal(textoPiper('NORRISON'), 'NORRISON');
  assert.equal(textoPiper('RUSSELL à frente a 1,2 segundos.'), 'Rásseu, à frente, a 1,2 segundos.');
  // Conferido nos fonemas da voz: sem isso saem "Piastrí", "Nórrris" e "Bortoléto".
  assert.equal(textoPiper('PIASTRI atrás a 1,2 segundos. NORRIS, à sua frente, entrou no box.'), 'Piástri, atrás, a 1,2 segundos. Nóris, à sua frente, entrou no box.');
  assert.equal(textoPiper('Ataque BORTOLETO. Defenda-se de STROLL.'), 'Ataque Bortolêto. Defenda-se de Stról.');
});
test('palavras que começam com m ou s não são confundidas com unidades', () => {
  const frase = 'Volta 1,9 segundos acima. Comece com 10 metros mais tarde, 3 marchas e 3 saídas.';
  assert.equal(textoFalado(frase), frase);
});
test('prefere a voz mais natural em português do Brasil', () => {
  const vozes = [
    { name: 'Microsoft Zira Desktop', lang: 'en-US' }, { name: 'Microsoft Maria Desktop', lang: 'pt-BR' },
    { name: 'Google português do Brasil', lang: 'pt-BR' }, { name: 'Microsoft Daniel', lang: 'pt-BR' }, { name: 'Google português', lang: 'pt-PT' },
  ];
  assert.deepEqual(ordenarVozes(vozes).map((v) => v.name), ['Google português do Brasil', 'Google português', 'Microsoft Daniel', 'Microsoft Maria Desktop']);
  assert.deepEqual(ordenarVozes([vozes[0]]), []);
});
