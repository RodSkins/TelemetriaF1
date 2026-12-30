// Monta em dist/ o instalador (.exe): node empacotar/empacotar.mjs
// Precisa do Inno Setup 6 (gratuito, jrsoftware.org). Com --portatil, gera também a versão portátil (.zip).
// Usa o Node que está rodando este arquivo, baixa o Python embutido e copia o Piper de voz/venv.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url)), RAIZ = path.join(AQUI, '..');
const VOZ = 'pt_BR-cadu-medium';
const PYTHON = '3.13.17'; // mesma versão (3.13) do voz/venv: as bibliotecas compiladas dependem disso
const PYTHON_SHA256 = '9e35319bffedab8b36ad44d8f377cb4f1733bcec257a0b6d04d94f01486ddb38';
const SISTEMA = path.join(process.env.SystemRoot, 'System32');
const dist = path.join(RAIZ, 'dist'), montagem = path.join(dist, 'montagem'), saida = path.join(montagem, 'Telemetria F1'), app = path.join(saida, 'app'), python = path.join(app, 'voz', 'python');

async function baixar(url, destino) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  fs.writeFileSync(destino, Buffer.from(await r.arrayBuffer()));
}
const copiar = (de, para, filter) => fs.cpSync(de, para, { recursive: true, filter });

const iscc = [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'), process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
  .filter(Boolean).map((p) => path.join(p, 'Inno Setup 6', 'ISCC.exe')).find((p) => fs.existsSync(p));
if (!iscc) throw new Error('Instale o Inno Setup 6 para gerar o instalador.');

// Quem abriu o programa aqui dentro pode ter sessões gravadas nele.
if (fs.existsSync(path.join(saida, 'dados'))) throw new Error(`Há sessões gravadas em ${path.join(saida, 'dados')}. Mova essa pasta antes de montar de novo.`);
fs.rmSync(saida, { recursive: true, force: true });
fs.mkdirSync(python, { recursive: true });

console.log('Aplicativo e Node');
for (const p of ['src', 'public']) copiar(path.join(RAIZ, p), path.join(app, p));
fs.copyFileSync(path.join(RAIZ, 'package.json'), path.join(app, 'package.json'));
fs.copyFileSync(process.execPath, path.join(app, 'node.exe'));
await baixar(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`, path.join(app, 'LICENSE-node.txt'));

console.log('Python e voz');
const zipPython = path.join(dist, `python-${PYTHON}.zip`);
if (!fs.existsSync(zipPython)) await baixar(`https://www.python.org/ftp/python/${PYTHON}/python-${PYTHON}-embed-amd64.zip`, zipPython);
const soma = crypto.createHash('sha256').update(fs.readFileSync(zipPython)).digest('hex');
if (soma !== PYTHON_SHA256) { fs.rmSync(zipPython); throw new Error(`O Python baixado não confere: ${soma}`); }
const tar = path.join(SISTEMA, 'tar.exe'); // o do Windows lê e cria .zip; o do Git não
execFileSync(tar, ['-xf', zipPython, '-C', python]);
fs.writeFileSync(path.join(python, 'python313._pth'), 'python313.zip\n.\nLib\\site-packages\n');
// Sem o que a voz em português não usa: instalador, treino e outros idiomas.
const fora = /[\\/](pip|pip-[^\\/]*|__pycache__|piper_tts[\\/](train|hebrew|lithuanian)|onnxruntime[\\/](transformers|quantization|tools))$/;
copiar(path.join(RAIZ, 'voz', 'venv', 'Lib', 'site-packages'), path.join(python, 'Lib', 'site-packages'), (de) => !fora.test(de));
// O ONNX Runtime pede estas bibliotecas da Microsoft, que faltam em PCs sem o "Visual C++ Redistributable".
for (const dll of ['msvcp140.dll', 'msvcp140_1.dll']) fs.copyFileSync(path.join(SISTEMA, dll), path.join(python, dll));
for (const ext of ['.onnx', '.onnx.json']) fs.copyFileSync(path.join(RAIZ, 'voz', VOZ + ext), path.join(app, 'voz', VOZ + ext));

console.log('Executável');
const csc = path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
execFileSync(csc, ['/nologo', '/target:winexe', '/platform:x64', '/optimize', '/codepage:65001', '/r:System.Windows.Forms.dll', `/win32icon:${path.join(AQUI, 'icone.ico')}`, `/out:${path.join(saida, 'Telemetria F1.exe')}`, path.join(AQUI, 'Lancador.cs')], { stdio: 'inherit' });
fs.writeFileSync(path.join(saida, 'Demonstracao.bat'), '@echo off\r\nstart "" "%~dp0Telemetria F1.exe" demo\r\n');
// Com BOM e CRLF: qualquer Bloco de Notas mostra os acentos certos.
fs.writeFileSync(path.join(saida, 'LEIA-ME.txt'), `\ufeff${fs.readFileSync(path.join(AQUI, 'LEIA-ME.txt'), 'utf8').replace(/\r?\n/g, '\r\n')}`);

if (process.argv.includes('--portatil')) {
  console.log('Zip');
  const zip = path.join(dist, 'Telemetria-F1-portatil.zip');
  fs.rmSync(zip, { force: true });
  execFileSync(tar, ['-a', '-cf', zip, '-C', montagem, 'Telemetria F1']);
  console.log(`${zip}: ${Math.round(fs.statSync(zip).size / 1e6)} MB`);
}

console.log('Instalador');
const { version } = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
execFileSync(iscc, ['/Qp', `/DVersao=${version}`, path.join(AQUI, 'instalador.iss')], { stdio: 'inherit' });
console.log(`Instalador: ${Math.round(fs.statSync(path.join(dist, 'Telemetria-F1-instalador.exe')).size / 1e6)} MB`);
fs.rmSync(montagem, { recursive: true, force: true });
