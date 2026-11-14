# Design — Fase Visual Premium do Jarvis Desktop

Data: 2026-11-14 · Aprovado em conversa (opção A confirmada pelo usuário)
Escopo: apenas a casca visual (`desktop/`) — backend Python e agentes intocados.

## Intenção e porquê

Transformar a interface atual (protótipo funcional) em uma experiência
cinematográfica e premium: uma onda de partículas azuladas atravessando o
monitor de ponta a ponta, um olho holográfico 2.5D muito mais sofisticado, e
uma transição orgânica olho → chat em que as partículas se recompõem no painel.
Prioridade: bonito → fluido → elegante. Nada pode travar o PC do usuário
(i3-2120 2C/4T, GTX 1050 Ti, 16 GB — CPU fraca, GPU razoável).

## Metas, não-metas e anti-metas

- **Metas**: onda full-width; olho premium (filamentos orgânicos, pupilas
  escuras, camadas, bloom); animação de abertura (partículas convergem e
  formam o olho); transição olho→chat e inversa; painel de chat em vidro
  escuro/HUD translúcido; estados visuais distintos; DPR correto; níveis de
  qualidade com auto-redução; pausa de componentes invisíveis.
- **Não-metas**: backend, voz, agentes, STT/TTS; trocar Tauri ou framework;
  instalar dependências novas (WebGL é nativo do navegador).
- **Anti-metas**: janela da onda bloqueando cliques ou atrapalhando apps em
  tela cheia; troca seca olho↔painel; visual bonito que travando o i3-2120.

## Decisões de abordagem (escolhidas com o usuário)

1. **Arquitetura da onda — Opção A**: segunda janela Tauri dedicada, cobrindo
   o monitor principal (borderless, transparente, sempre no topo,
   skipTaskbar, `focusable: false`, clique-através permanente via
   `set_ignore_cursor_events(true)`). A janela principal (olho/chat) fica por
   cima, intacta — arraste, presets 300/520/800, posições, persistência,
   bandeja e Ctrl+Alt+J preservados como estão.
2. **Renderização — WebGL** (não Canvas 2D): o gargalo do usuário é CPU;
   milhares de partículas em gl.POINTS com blending aditivo rodam na GTX 1050
   Ti, liberando o i3-2120. Ambos os canvases (onda e olho) em WebGL 1.
3. **Sem dependências novas**; rollback por cópia dos arquivos atuais para
   `desktop/ui/_backup-visual-1411/` antes de qualquer alteração.

## Especificação visual (extraída das referências em `referencias/`)

**Onda (`referencias/onda.png`)**: faixa de partículas ocupando a metade
inferior, com dunas/cristas sinuosas (não linha reta); paleta `#00101C`
(topo) → `#002B5B` (base) com partículas `#00AFFF`–`#00E5FF` e núcleos quase
brancos; profundidade por tamanho/nitidez (pequenas ao fundo, maiores e
desfocadas em primeiro plano); bloom macio nas cristas; pontos esparsos
suspensos acima da superfície; grande área negativa escura no topo.

**Olho (`referencias/iris.png`)**: pupila preta grande e bem delimitada; ao
redor, anel escuro denso; filamentos radiais ondulados que se ramificam (sem
espirais regulares), alternando cristas claras e sulcos escuros; borda externa
irregular/frisada; paleta do centro para fora: `#07121F/#0A2032` →
`#123B58/#1C5B7C/#326F91` → `#25BDEB/#65D9F5` com pontos `#087BFF/#26A8FF`;
profundidade por contraste crista/sulco e escurecimento junto à pupila;
brilho localizado, bloom moderado; assimetria orgânica entre setores.

**Painel de chat**: vidro escuro translúcido (`backdrop-filter: blur` com
fallback para fundo translúcido sólido), bordas finas em ciano translúcido,
tipografia refinada, botões elegantes, cantos em estilo HUD, integração com o
olho e a onda. Eliminar a "caixa azul" atual.

## Arquitetura

- `tauri.conf.json`: nova janela `"onda"` (monitor principal, largura/altura
  completos, transparente, alwaysOnTop, sem foco, clique-através). Janela
  `"principal"` inalterada.
- `ui/onda.js`: renderizador WebGL da onda (partículas em gride ondulado,
  estado alvo para aparir/aparecer na sequência de abertura).
- `ui/olho.js`: reescrito em WebGL — filamentos como cadeias de partículas em
  trajetórias radiais onduladas + camadas + bloom + pupila; sistema de morf
  (olho ↔ painel de chat) com alvos por partícula e easing escalonado.
- `ui/app.js`/`estilos.css`: painel premium; eventos entre janelas via
  `Emitter`/`Listener` do Tauri (ex.: `jarvis:onda` para estado da onda).
- Segurança de uso: novos itens na bandeja — ocultar/exibir a onda e sair
  encerra **ambas** as janelas. Ctrl+Alt+J inalterado.
- Fullscreen de outros apps: loop leve no Rust (GetForegroundWindow +
  GetWindowRect, verificação a cada ~1 s) oculta a onda automaticamente
  quando um app em tela cheia ocupa o monitor; restaura ao voltar.

## Resoluções do builder check (decisões aplicadas)

1. **Reatividade da onda (ajuste aprovado pelo usuário)**: a onda tem
   movimento ambiente contínuo **e reage aos estados do Jarvis** —
   especialmente `pensando` e `falando` (agitamento/brilho maiores; agitação
   de cristas). `erro` leve vermelhidão na crista ativa. Com o chat aberto,
   atenua levemente (brilho/alpha) para dar foco ao chat. Gancho preparado
   para intensidade de áudio TTS real no futuro (parâmetro `energia`).
2. **Abertura — ilusão única atravessando as duas janelas**: conforme pedido
   do usuário ("parte das partículas converge para o centro; o olho começa a
   se formar"). A janela da onda recebe a posição do centro da janela do olho
   (evento com coordenadas de tela no início da sequência); uma fração das
   partículas da onda converge para esse ponto enquanto, com pequeno atraso,
   o olho começa a se formar na janela principal. Sincronia por tempos fixos
   da sequência, sem relógio compartilhado.
3. **Estado final do chat**: o olho se desfaz **por completo** — as partículas
   recompõem a moldura/aura do painel de chat (não sobra um olho pequeno
   acima dele). Na volta, morph inverso recompõe o olho. O painel se adapta
   ao preset compacto (300×300) com moldura proporcional.
4. **Estados**: assinaturas visuais distintas para aguardando, ouvindo,
   pensando, falando e chat. `erro` mantém tom vermelho; `texto` usa assinatura
   suave própria; `permissao` dispara a formação do chat (como hoje).

## Desempenho

- Monitor de FPS embutido (média móvel): degrade/upgrade automático de nível —
  contagem de partículas e teto de DPR por nível (ex.: baixo/médio/alto).
- DPR correto por janela (cap por nível de qualidade).
- Pausa total do rAF quando a janela está oculta (`visibilitychange`).
- Validação no hardware real: FPS medido + CPU/GPU pelo Gerenciador de Tarefas.

## Subetapas (entrega verificável, cada uma compilada e testada)

1. **Onda full-width + olho premium** (janela nova, WebGL, transparência real,
   sequência de abertura).
2. **Painel de chat premium** (CSS/vidro, tipografia, botões).
3. **Transição olho ↔ chat** (morf de partículas, ida e volta).
4. **Estados distintos + polimento** (aguardando/ouvindo/pensando/falando/
   chat com assinaturas visuais claras; gancho para TTS futuro).

## Riscos conhecidos

- Duas janelas transparentes com dois contextos WebGL empilhados: validar FPS
  no hardware real; fallback = onda com menos partículas ou Canvas 2D leve.
- `focusable: false` + transparente no Windows/WebView2: comportamento a
  verificar (não roubar foco é requisito).
- `backdrop-filter` custoso no i3: fallback para translúcido sem blur.
- Persistência de sobreposição: a onda cobre o monitor inteiro; se o usuário
  ocultar a janela principal e a onda continuar, fica estranho — o botão
  "Ocultar" oculta **as duas**.

## Deixado ao implementador

Detalhes de shaders, contagens exatas de partículas por nível, curvas de
easing do morf, organização interna dos módulos JS e nomes de eventos Tauri
(ceder à convenção existente: `jarvis:*`).
