import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Armazenamento } from '../src/armazenamento.js';
import { Gravador } from '../src/gravador.js';
import { Servico } from '../src/servico.js';

export function montar() {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'telemetria-'));
  const arm = new Armazenamento(pasta);
  const gravador = new Gravador(arm);
  return { pasta, arm, gravador, servico: new Servico(arm, gravador) };
}
