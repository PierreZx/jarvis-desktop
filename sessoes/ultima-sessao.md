# Última sessão — resumo

Data: 2026-11-14 · Jarvis Desktop — bugfix concluído + PUBLICAÇÃO NO GITHUB + instaladores

- PUBLICAÇÃO OK: repositório PRIVADO github.com/PierreZx/jarvis-desktop,
  branch main, commit ed0770b (83 arquivos). Auth via gh CLI (winget,
  navegador, conta PierreZx). .gitignore exclui node_modules, target,
  _backup-*, .cache, .env, .opencode/node_modules, __pycache__. Auditoria
  de segredos: limpa (voz/config.json só portas/ffmpeg).

- Bugfix anterior (concluído e validado no smoke real):
- Incidente: app congelou com janela transparente invisível interativa sobre o
  desktop. CAUSA RAIZ: chat fullscreen deixava a janela principal transparente,
  always-on-top e interativa; com o WebView2 congelado, o timer de inatividade
  em JS (20 s → passivo) morria junto e nada no Rust recuperava o desktop.
- Correções (main.rs): chat fullscreen NÃO é mais always-on-top (principal e
  onda descem de nível; voltam ao fechar via fechar_chat_interno, que também
  substituiu a restauração recursiva); definir_modo_passivo recusa interativo
  com janela oculta; ocultar_janela força passivo antes do hide; guardiã de
  tela cheia reafirma o clique-através da onda a cada 1 s; atualizar VisibilidadeOnda respeita Silencio (emergência).
- Emergência: Ctrl+Alt+Shift+J em Win32 puro (thread própria, RegisterHotKey +
  GetMessageW; 1 toque oculta tudo via ShowWindowAsync/EnumWindows; toque duplo
  ≤2 s encerra o processo; falha de ocultação → TerminateProcess). Bandeja:
  item "Emergência: Ocultar tudo", "Sair" com força-tarefa de 2 s; WM_CLOSE
  (Alt+F4/finalizar) agora OCULTA para a bandeja, não encerra.
- Vigia: JS envia "batimento" (app.js, 3 s); 2 verificações seguidas ~2 min
  sem batimento com janela interativa → Rust força passivo (+ fecha chat).
- Testes: cargo test 15/15 (inclui janela real Win32 criada/ocultada); node
  chat 10/10 e visual 11/11; build release OK; smoke test real: 2 janelas
  visíveis → WM_CLOSE → 0 visíveis, app vivo na bandeja; backend 8787
  indisponível tolerado.
- Docs: desktop/docs/RECUPERACAO-EMERGENCIA.md (uso, curl de permissão para
  OpenCode, diagnóstico). Backup: desktop/_backup-bugfix-1411 (pré-correção).
- Instaladores prontos e testados na raiz: INSTALAR-JARVIS.cmd (checa/instala
  Git, Python, Node, Rust, BuildTools, WebView2, FFmpeg, gh via winget com
  confirmacao, depois npm install + cargo build) e INICIAR-JARVIS.cmd (sobe
  backend 8787 sem duplicar, abre jarvis-desktop.exe sem duplicar). Batch+
  PowerShell num unico arquivo (polyglot <# : / #>), ASCII/CRLF, caminhos com
  espacos tratados. Validados na maquina real.
- PENDENTE validação pelo usuário no desktop real: cliques no Chrome após
  ocultar, Ctrl+Alt+J, toque duplo de emergência, bandeja > Sair, chat
  fullscreen visual. Instância final rodando como PID 8124.
- Desenvolvimento visual (olho/shaders) continua PAUSADO até validação.
