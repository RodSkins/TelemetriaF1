; Instalador do Telemetria F1 25 (Inno Setup 6). Chamado por empacotar.mjs, que passa a versão do package.json.
#ifndef Versao
  #error Rode "npm run empacotar"
#endif
#define Nome "Telemetria F1 25"
#define Exe "Telemetria F1.exe"

[Setup]
; Não mudar o AppId: é por ele que o Windows reconhece a instalação anterior ao atualizar.
AppId={{6B1E0C5A-3D0F-4E57-9C41-F1250C7A2D93}
AppName={#Nome}
AppVersion={#Versao}
AppVerName={#Nome} {#Versao}
VersionInfoVersion={#Versao}
; Só para o usuário atual: não pede senha de administrador.
PrivilegesRequired=lowest
DefaultDirName={autopf}\Telemetria F1
DisableProgramGroupPage=yes
DisableDirPage=auto
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
; Nome criado pelo Lancador.cs enquanto o app está aberto.
AppMutex=TelemetriaF1Instalado
CloseApplications=no
SetupIconFile=icone.ico
UninstallDisplayIcon={app}\{#Exe}
UninstallDisplayName={#Nome}
WizardStyle=modern
Compression=lzma2
SolidCompression=yes
OutputDir=..\dist
OutputBaseFilename=Telemetria-F1-instalador

[Languages]
Name: "ptbr"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "atalho"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[InstallDelete]
; Na atualização, tira o que a versão nova não tem mais. As sessões não ficam aqui.
Type: filesandordirs; Name: "{app}\app"

[Files]
Source: "..\dist\montagem\Telemetria F1\*"; DestDir: "{app}"; Excludes: "Demonstracao.bat"; Flags: recursesubdirs createallsubdirs ignoreversion
Source: "instalado.txt"; DestDir: "{app}\app"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\{#Nome}"; Filename: "{app}\{#Exe}"
Name: "{autoprograms}\{#Nome} (demonstração)"; Filename: "{app}\{#Exe}"; Parameters: "demo"
Name: "{autodesktop}\{#Nome}"; Filename: "{app}\{#Exe}"; Tasks: atalho

[Run]
Filename: "{app}\{#Exe}"; Description: "{cm:LaunchProgram,{#Nome}}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; O Python da voz cria arquivos próprios nesta pasta.
Type: filesandordirs; Name: "{app}\app"
