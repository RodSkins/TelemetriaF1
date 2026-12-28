import test from 'node:test';
import assert from 'node:assert/strict';
import { argumentosJanela } from '../src/janela.js';

test('a janela abre como aplicativo, com perfil próprio e sem congelar atrás do jogo', () => {
  const args = argumentosJanela('http://localhost:3025', 'C:\\Users\\Usuário\\AppData\\Local\\TelemetriaF1\\janela');
  assert.equal(args[0], '--app=http://localhost:3025');
  assert.ok(args.includes('--user-data-dir=C:\\Users\\Usuário\\AppData\\Local\\TelemetriaF1\\janela'));
  assert.ok(args.includes('--disable-backgrounding-occluded-windows'));
});
