# Recuperação de emergência — Jarvis Desktop

Este documento existe porque, em 14/11/2026, o Jarvis congelou com uma janela
transparente invisível em primeiro plano, bloqueando o desktop inteiro. As
medidas abaixo garantem que isso tenha sempre saída — mesmo com a interface,
o chat, os shaders, o WebGL ou o backend mortos.

## O mecanismo de emergência (Ctrl+Alt+Shift+J)

Registrado em Win32 puro, numa thread própria com fila de mensagens
independente. Não depende do event loop do Tauri, do WebView2, do JavaScript,
do chat, dos shaders, do WebGL nem do backend.

- **1 toque em Ctrl+Alt+Shift+J** → oculta imediatamente TODAS as janelas do
  Jarvis (mesma via do Gerenciador de Tarefas: `ShowWindowAsync`). Se alguma
  janela travada ignorar o pedido, o próprio mecanismo encerra o processo.
- **2 toques em até 2 segundos** → encerra o Jarvis completamente
  (`TerminateProcess`). Use quando nem a ocultação resolver.
- A bandeja também tem **"Emergência: Ocultar tudo"** para o mesmo efeito.

Depois de ocultar, o computador volta a funcionar normalmente (Chrome, área
de trabalho, barra de tarefas). Para trazer o Jarvis de volta:

- **Bandeja > "Restaurar / Interagir"** — reexibe o olho em modo interativo.
- **Ctrl+Alt+J** — mesma coisa pelo atalho (funciona quando o app está vivo).

## Outras saídas da bandeja

- **Alternar modo (Ctrl+Alt+J)** — passivo/interativo.
- **Ocultar Jarvis / Onda** — visibilidade individual.
- **Sair** — salva a geometria, fecha as janelas e encerra. Se o event loop
  estiver travado, um cinto de segurança encerra o processo após 2 s.

## O que o Rust faz sozinho (vigia)

O JavaScript da janela principal envia um "batimento" a cada 3 s. Se a janela
estiver **interativa** (capturando cliques) e o batimento parar por duas
verificações seguidas (~2 min — evita falso positivo ao acordar do sono do
sistema), o Rust:

1. força o modo passivo (clique-através) na janela;
2. se o chat em tela cheia estava aberto, restaura a geometria compacta;
3. se algo falhar, **oculta** a janela — invisível é seguro; invisível e
   interativo nunca pode existir.

Além disso:

- A onda é clique-através **permanente**, reafirmado a cada segundo.
- O chat em tela cheia **não é always-on-top**: um travamento nele nunca fica
  sobre os outros aplicativos.
- Uma janela oculta jamais é reexibida em modo interativo por acidente
  (`definir_modo_passivo` recusa interatividade com janela oculta).

## Desenvolvimento sem ficar preso na interface

O OpenCode (ou você, pelo terminal) **não precisa** da interface desktop para
autorizar ou continuar uma tarefa. O backend de voz expõe HTTP local:

- Saúde: `curl http://127.0.0.1:8787/api/health`
- Estado: `curl -X POST http://127.0.0.1:8787/api/estado -d "{\"estado\":\"aguardando\"}"`
- **Autorizar pedido de permissão** (destrava o OpenCode se a UI congelou):
  `curl -X POST http://127.0.0.1:8787/api/permissao/<id> -d "{\"resposta\":\"once\"}"`
  (use `"reject"` para negar; o `<id>` aparece no log/evento `permissao`)
- Interromper tarefa: `curl -X POST http://127.0.0.1:8787/api/interromper`
- Nova sessão: `curl -X POST http://127.0.0.1:8787/api/nova-sessao`

O backend roda na porta 8787 (ou `JARVIS_BACKEND_PORTA`, ex. 8788 no
simulador). Com o Jarvis fechado, essas chamadas continuam funcionando.

## Diagnóstico rápido

- **Sem janela e sem reação?** Ctrl+Alt+Shift+J (1 toque). Se nada mudar,
  de novo (2 toques) para encerrar.
- **Console/terminal onde o Jarvis foi iniciado** registra tudo com o prefixo
  `[EMERGÊNCIA]` e `[VIGIA]` — procure essas linhas ao reportar um problema.
- Instância única: o Jarvis reseta a porta 127.0.0.1:8791; uma segunda cópia
  sai imediatamente.
