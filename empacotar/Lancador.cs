// "Telemetria F1.exe": abre o aplicativo com o Node que vem na pasta app, sem janela de terminal.
// Faz o mesmo papel do "Telemetria F1.vbs". Compilado por empacotar.mjs com o compilador que já vem no Windows (C# 5).
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

[assembly: AssemblyTitle("Telemetria F1 25")]
[assembly: AssemblyProduct("Telemetria F1 25")]

static class Lancador
{
    [STAThread]
    static int Main(string[] args)
    {
        string pasta = AppDomain.CurrentDomain.BaseDirectory;
        string app = Path.Combine(pasta, "app");
        string node = Path.Combine(app, "node.exe");
        if (!File.Exists(node))
            return Avisar("A pasta \"app\" não está ao lado do programa.\n\nExtraia o arquivo .zip inteiro para uma pasta e abra o programa de lá.");

        bool demo = args.Length > 0 && args[0] == "demo";
        // Com o app aberto, o registro dele está em uso: a segunda abertura escreve em outro arquivo.
        string registro = Path.Combine(pasta, demo ? "telemetria-demo.log" : "telemetria.log");
        try { new FileStream(registro, FileMode.Append, FileAccess.Write, FileShare.Read).Dispose(); }
        catch (UnauthorizedAccessException) { return Avisar("O Windows não deixa gravar nesta pasta. Mova a pasta do programa para outro lugar, como Documentos."); }
        catch (IOException) { registro = Path.Combine(pasta, "segunda-abertura.log"); }

        string comando = string.Format("/d /s /c \"\"{0}\" \"{1}\" {2} > \"{3}\" 2>&1\"", node, Path.Combine(app, "src", "index.js"), demo ? "--demo --abrir" : "--abrir", registro);
        var inicio = new ProcessStartInfo("cmd.exe", comando) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = pasta };
        inicio.EnvironmentVariables["TELEMETRIA_PASTA"] = pasta; // sessões e configuração ficam fora de "app", que é trocada nas atualizações
        int codigo;
        using (Process p = Process.Start(inicio)) { p.WaitForExit(); codigo = p.ExitCode; }
        if (codigo != 1) return codigo;

        string texto = "";
        try { texto = File.ReadAllText(registro, Encoding.UTF8).Trim(); } catch (IOException) { }
        if (texto.Length > 600) texto = texto.Substring(texto.Length - 600);
        return Avisar(texto == "" ? "O aplicativo já está aberto ou não pôde iniciar." : texto);
    }

    static int Avisar(string texto)
    {
        MessageBox.Show(texto, "Telemetria F1 25", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        return 1;
    }
}
