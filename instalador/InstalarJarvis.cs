// InstalarJarvis.cs - janela grafica do instalador do Jarvis Desktop.
// Compilada para INSTALAR-JARVIS.exe (requer administrador via manifest).
// Roda instalador\instalar.ps1 -Gui e le as linhas "##PROGRESSO n total texto"
// e "##FIM ok|erro texto". Se o .ps1 nao estiver junto ao exe, usa a copia
// embutida no proprio exe (recurso "instalar.ps1").
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class Program
{
    [STAThread]
    static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Janela());
    }
}

class Janela : Form
{
    Label estado;
    ProgressBar barra;
    TextBox log;
    Button botao;
    Button abrirLog;
    Process proc;
    int total = 11;
    string raizProjeto = "";
    string caminhoLog = "";

    public Janela()
    {
        Text = "Instalar Jarvis";
        ClientSize = new Size(780, 540);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(22, 24, 29);
        ForeColor = Color.White;
        Font = new Font("Segoe UI", 10f);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;

        var titulo = new Label
        {
            Text = "JARVIS",
            Font = new Font("Segoe UI", 24, FontStyle.Bold),
            ForeColor = Color.FromArgb(120, 200, 255),
            AutoSize = true,
            Location = new Point(24, 14)
        };
        var sub = new Label
        {
            Text = "Instalador automatico - instala o que falta e compila o app desktop.",
            ForeColor = Color.FromArgb(170, 175, 185),
            AutoSize = true,
            Location = new Point(28, 64)
        };
        estado = new Label
        {
            Text = "Pronto para instalar.",
            ForeColor = Color.White,
            AutoSize = false,
            Location = new Point(28, 100),
            Size = new Size(724, 24)
        };
        barra = new ProgressBar
        {
            Location = new Point(28, 132),
            Size = new Size(724, 14),
            Maximum = 11,
            Style = ProgressBarStyle.Continuous
        };
        log = new TextBox
        {
            Multiline = true,
            ReadOnly = true,
            ScrollBars = ScrollBars.Vertical,
            BackColor = Color.FromArgb(14, 16, 20),
            ForeColor = Color.FromArgb(205, 210, 220),
            BorderStyle = BorderStyle.FixedSingle,
            Font = new Font("Consolas", 9f),
            Location = new Point(28, 160),
            Size = new Size(724, 305),
            WordWrap = false
        };
        botao = new Button
        {
            Text = "Instalar",
            Location = new Point(28, 482),
            Size = new Size(170, 36),
            FlatStyle = FlatStyle.Flat,
            BackColor = Color.FromArgb(36, 106, 176),
            ForeColor = Color.White
        };
        botao.FlatAppearance.BorderSize = 0;
        botao.Click += BotaoClick;
        abrirLog = new Button
        {
            Text = "Abrir instalar.log",
            Location = new Point(212, 482),
            Size = new Size(170, 36),
            FlatStyle = FlatStyle.Flat,
            BackColor = Color.FromArgb(45, 48, 56),
            ForeColor = Color.White,
            Enabled = false
        };
        abrirLog.FlatAppearance.BorderSize = 0;
        abrirLog.Click += (s, e) =>
        {
            try
            {
                if (File.Exists(caminhoLog)) Process.Start("notepad.exe", "\"" + caminhoLog + "\"");
            }
            catch { }
        };

        Controls.Add(titulo);
        Controls.Add(sub);
        Controls.Add(estado);
        Controls.Add(barra);
        Controls.Add(log);
        Controls.Add(botao);
        Controls.Add(abrirLog);
        FormClosing += (s, e) =>
        {
            if (proc != null && !proc.HasExited)
            {
                var r = MessageBox.Show(this, "A instalacao ainda esta em andamento. Fechar mesmo assim?",
                    "Instalar Jarvis", MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
                if (r != DialogResult.Yes) e.Cancel = true;
            }
        };
    }

    void BotaoClick(object sender, EventArgs e)
    {
        if (proc != null && !proc.HasExited) return;
        if (proc != null && proc.HasExited)
        {
            Close();
            return;
        }
        Iniciar();
    }

    string AcharScript()
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string[] candidatos = new[]
        {
            Path.Combine(baseDir, "instalador", "instalar.ps1"),
            Path.Combine(baseDir, "instalar.ps1"),
            Path.Combine(Path.GetDirectoryName(baseDir.TrimEnd('\\')), "instalador", "instalar.ps1")
        };
        foreach (var c in candidatos)
        {
            if (File.Exists(c)) { raizProjeto = Path.GetDirectoryName(Path.GetDirectoryName(c)); return c; }
        }
        // Sem o projeto junto: extrai a copia embutida e deixa o ps1 baixar o repositorio.
        string destino = Path.Combine(Path.GetTempPath(), "jarvis-instalar", "instalar.ps1");
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(destino));
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("instalar.ps1"))
            {
                if (stream == null) return null;
                using (var fs = File.Create(destino)) stream.CopyTo(fs);
            }
            raizProjeto = Path.GetDirectoryName(destino);
            return destino;
        }
        catch { return null; }
    }

    void Iniciar()
    {
        string script = AcharScript();
        if (script == null)
        {
            estado.Text = "Nao encontrei o script do instalador.";
            log.AppendText("Erro: instalar.ps1 nao encontrado nem embutido no exe.\r\n");
            botao.Text = "Fechar";
            return;
        }
        log.Clear();
        barra.Value = 0;
        total = 11;
        estado.Text = "Iniciando...";
        botao.Enabled = false;
        log.AppendText("Script: " + script + "\r\n");

        var psi = new ProcessStartInfo
        {
            FileName = "powershell.exe",
            Arguments = "-NoProfile -ExecutionPolicy Bypass -File \"" + script + "\" -Gui -Elevado",
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8,
            WorkingDirectory = Directory.Exists(raizProjeto) ? raizProjeto : Path.GetTempPath()
        };
        proc = new Process { StartInfo = psi };
        proc.OutputDataReceived += (s, e) => { if (e.Data != null) this.BeginInvoke((Action)(() => Linha(e.Data))); };
        proc.ErrorDataReceived += (s, e) => { if (e.Data != null) this.BeginInvoke((Action)(() => Linha("ERR: " + e.Data))); };
        proc.EnableRaisingEvents = true;
        proc.Exited += (s, e) => this.BeginInvoke((Action)Fim);
        try
        {
            proc.Start();
            proc.BeginOutputReadLine();
            proc.BeginErrorReadLine();
        }
        catch (Exception ex)
        {
            estado.Text = "Falha ao iniciar o PowerShell.";
            log.AppendText(ex.Message + "\r\n");
            botao.Enabled = true;
        }
    }

    void Linha(string texto)
    {
        if (texto.StartsWith("##PROGRESSO "))
        {
            string[] p = texto.Split(new[] { ' ' }, 4);
            int n;
            int tot;
            if (p.Length >= 3 && int.TryParse(p[1], out n) && int.TryParse(p[2], out tot))
            {
                total = Math.Max(tot, 1);
                barra.Maximum = total;
                barra.Value = Math.Min(Math.Max(n, 0), total);
                estado.Text = "[" + n + "/" + tot + "] " + (p.Length >= 4 ? p[3] : "");
            }
            return;
        }
        if (texto.StartsWith("##FIM "))
        {
            string resto = texto.Substring(6);
            bool ok = resto.StartsWith("ok");
            string msg = resto.Length > 3 ? resto.Substring(2).Trim() : "";
            if (ok) { estado.Text = msg.Length > 0 ? msg : "Instalacao concluida."; }
            else { estado.Text = msg.Length > 0 ? "ERRO: " + msg : "Instalacao falhou."; }
            log.AppendText("\r\n" + estado.Text + "\r\n");
            return;
        }
        log.AppendText(texto + "\r\n");
        log.SelectionStart = log.TextLength;
        log.ScrollToCaret();
    }

    void Fim()
    {
        barra.Value = barra.Maximum;
        botao.Enabled = true;
        botao.Text = "Fechar";
        if (!estado.Text.StartsWith("Instalacao") && !estado.Text.StartsWith("ERRO"))
            estado.Text = "Processo terminou.";
        abrirLog.Enabled = true;
        if (Directory.Exists(raizProjeto))
            caminhoLog = Path.Combine(raizProjeto, "instalar.log");
        if (File.Exists(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Jarvis", "instalar.log")))
            caminhoLog = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Jarvis", "instalar.log");
    }
}
