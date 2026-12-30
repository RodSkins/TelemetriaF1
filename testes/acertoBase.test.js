import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMPOS, acertoBase, acertoParaAuxilios } from '../src/analise/acerto.js';
import { ACERTOS_BASE } from '../src/analise/acertosBase.js';
import { PISTAS } from '../src/constantes.js';
import { montar } from './apoio.js';

test('todo ponto de partida cabe nas faixas do jogo', () => {
  for (const carro of [2025, 2026]) for (const [pista, clima] of Object.entries(ACERTOS_BASE[carro])) {
    assert.ok(PISTAS[pista], `pista ${pista}`);
    for (const i of clima.keys()) for (const [campo, x] of Object.entries(acertoBase(pista, i === 1, carro === 2026))) {
      const [, min, max] = CAMPOS[campo];
      assert.ok(x >= min && x <= max, `${carro}/${pista}/${campo} = ${x}`);
    }
  }
  assert.equal(acertoBase(42, false), null, 'Madri só existe com os carros de 2026');
  assert.ok(acertoBase(42, false, true));
  assert.equal(acertoBase(3, true, true), null, 'sem dados de chuva não inventa');
});

test('o ponto de partida muda com controle, teclado e volante', () => {
  const base = acertoBase(0, false), aux = { tracao: 0, abs: 0 };
  const com = (c, a = aux) => acertoParaAuxilios(base, a, c).valores;
  assert.deepEqual(com('volante'), com(null));
  assert.equal(com('controle').difAcelerando, 50);
  assert.equal(com('controle').asaTraseira, base.asaTraseira + 2);
  assert.ok(com('teclado').difAcelerando < com('controle').difAcelerando && com('teclado').asaTraseira > com('controle').asaTraseira);
  assert.equal(com('teclado').pressaoFreio, 90);
  assert.equal(com('controle', { tracao: 2, abs: 1 }).difAcelerando, base.difAcelerando, 'a tração total já segura as rodas');
  assert.equal(base.asaTraseira, acertoBase(0, false).asaTraseira, 'a tabela não é alterada');
  assert.equal(acertoParaAuxilios({ ...base, asaTraseira: 50 }, aux, 'teclado').valores.asaTraseira, 50);
  assert.equal(acertoParaAuxilios(null, aux, 'controle').valores, null);
});

test('como a pessoa joga fica salvo sem apagar as outras preferências', () => {
  const { arm, servico } = montar();
  arm.salvarPreferencias({ dificuldade: 80 });
  servico.informarControle('teclado');
  assert.deepEqual(arm.lerPreferencias(), { dificuldade: 80, controle: 'teclado' });
  assert.throws(() => servico.informarControle('toString'), /Escolha/);
});
