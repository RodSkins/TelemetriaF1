// Abre o painel como janela de aplicativo (sem abas nem barra de endereço), usando o navegador já instalado como motor.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

function localizarMotor(env = process.env) {
  if (env.TELEMETRIA_NAVEGADOR) return env.TELEMETRIA_NAVEGADOR;
  const pastas = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
  const programas = ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe', 'BraveSoftware/Brave-Browser/Application/brave.exe'];
  return programas.flatMap((p) => pastas.map((b) => path.join(b, p))).find((p) => fs.existsSync(p)) ?? null;
}

export function argumentosJanela(url, perfil) {
  return [
    `--app=${url}`, `--user-data-dir=${perfil}`, '--window-size=1440,900', '--no-first-run', '--no-default-browser-check',
    // O engenheiro responde ao botão do volante mesmo sem ninguém ter clicado na janela.
    '--autoplay-policy=no-user-gesture-required',
    // O jogo cobre a janela: sem isto o navegador a congela, e o rádio por voz para de falar.
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  ];
}

/** Devolve true se abriu como aplicativo; false se só foi possível abrir no navegador padrão. */
export function abrirJanela(url, demo) {
  const motor = localizarMotor();
  const iniciar = (exe, args) => new Promise((ok) => {
    const p = spawn(exe, args, { stdio: 'ignore', detached: true });
    p.on('error', () => ok(false));
    p.on('spawn', () => { p.unref(); ok(true); });
  });
  // Perfil próprio: não mistura com as abas, extensões e contas do navegador do usuário.
  const perfil = path.join(process.env.LOCALAPPDATA ?? '.', 'TelemetriaF1', demo ? 'janela-demo' : 'janela');
  return (motor ? iniciar(motor, argumentosJanela(url, perfil)) : Promise.resolve(false)).then(async (abriu) => {
    if (!abriu) await iniciar('cmd', ['/c', 'start', '', url]);
    return abriu;
  });
}
