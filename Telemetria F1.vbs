' Abre a Telemetria F1 25 como aplicativo, sem janela de terminal. Com o argumento "demo", roda a corrida simulada.
Option Explicit
Dim shell, fso, pasta, opcoes, registro, codigo, texto, leitor
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
pasta = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = pasta
opcoes = "--abrir"
registro = "telemetria.log"
If WScript.Arguments.Count > 0 Then
  If WScript.Arguments(0) = "demo" Then
    opcoes = "--demo --abrir"
    registro = "telemetria-demo.log"
  End If
End If

' Com o app aberto, o registro dele esta em uso: a segunda abertura escreve em outro arquivo.
On Error Resume Next
fso.OpenTextFile(registro, 8, True).Close
If Err.Number <> 0 Then registro = "segunda-abertura.log"
On Error GoTo 0

codigo = shell.Run("cmd /c node src\index.js " & opcoes & " > " & registro & " 2>&1", 0, True)

If codigo = 9009 Or codigo = 1 Then
  texto = ""
  On Error Resume Next
  Set leitor = CreateObject("ADODB.Stream")
  leitor.Charset = "utf-8"
  leitor.Open
  leitor.LoadFromFile pasta & "\" & registro
  texto = Trim(Right(leitor.ReadText, 600))
  leitor.Close
  On Error GoTo 0
  If codigo = 9009 Then texto = "O Node.js n" & ChrW(227) & "o foi encontrado. Instale em https://nodejs.org e tente de novo."
  If texto = "" Then texto = "O aplicativo j" & ChrW(225) & " est" & ChrW(225) & " aberto ou n" & ChrW(227) & "o p" & ChrW(244) & "de iniciar."
  MsgBox texto, vbExclamation, "Telemetria F1 25"
End If
