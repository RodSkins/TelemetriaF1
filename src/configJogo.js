// Lê (sem alterar) a configuração de UDP do F1 25 neste PC, para avisar quando a telemetria está desligada.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function pastaDocumentos() {
  if (process.platform !== 'win32') return Promise.resolve(null);
  const cmd = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath('MyDocuments')";
  return new Promise((ok) => {
    execFile('powershell.exe', ['-NoProfile', '-Command', cmd], { encoding: 'utf8', windowsHide: true, timeout: 15000 }, (e, saida) => ok(e ? null : saida.trim()));
  });
}

let documentos;
export async function lerConfigJogo() {
  documentos ??= await pastaDocumentos();
  if (!documentos) return null;
  const pasta = path.join(documentos, 'My Games', 'F1 25', 'hardwaresettings');
  let arquivos;
  try {
    // O jogo mantém um arquivo por placa de vídeo; o alterado por último é o que está em uso.
    arquivos = fs.readdirSync(pasta).filter((a) => /^hardware_settings_config.*\.xml$/.test(a))
      .map((a) => path.join(pasta, a)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  } catch {
    return null; // jogo não instalado neste PC (console, por exemplo)
  }
  for (const arquivo of arquivos) {
    const udp = fs.readFileSync(arquivo, 'utf8').match(/<udp\s[^>]*>/)?.[0];
    if (!udp) continue;
    const attr = (n) => udp.match(new RegExp(`\\b${n}="([^"]*)"`))?.[1];
    return { ligado: attr('enabled') === 'true', ip: attr('ip'), porta: Number(attr('port')), taxa: Number(attr('sendRate')), formato: Number(attr('format')), difusao: attr('broadcast') === 'true' };
  }
  return null;
}
