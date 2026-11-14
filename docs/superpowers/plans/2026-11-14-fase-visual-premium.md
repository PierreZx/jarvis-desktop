# Fase Visual Premium do Jarvis Desktop — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transformar a casca Tauri em experiência cinematográfica: onda de partículas WebGL atravessando o monitor de ponta a ponta (janela irmã clique-através), olho holográfico 2.5D em WebGL com abertura animada, painel de chat premium em vidro escuro e transformação real de partículas olho ↔ chat.

**Architecture:** Duas janelas Tauri coordenadas: `onda` (fullscreen do monitor principal, transparente, alwaysOnTop, sem foco, clique-através permanente) e `principal` (olho/chat — comportamento atual preservado). Ambos os canvases em WebGL 1 com blending aditivo e níveis de qualidade. Estados do backend chegam às duas janelas via broadcast `jarvis:estado`.

**Tech Stack:** Tauri 2 (Rust std + Win32 FFI manual, sem deps novas), WebGL 1, JS vanilla, CSS. Sem framework, sem bibliotecas externas.

**Spec:** `docs/superpowers/specs/2026-11-14-fase-visual-premium-design.md` (o plano argumenta a partir dela; executor lê ambos).

## Global Constraints

- **Sem dependências novas**: nenhum `npm install`/`cargo add` sem autorização do usuário.
- **Backend Python e agentes intocados** (`voz/` não é modificado).
- **Usabilidade preservada**: arraste pela alça, presets 300/520/800, posições (centro/cantos/laterais), persistência em `%APPDATA%\br.jarvis.desktop\jarvis-window.json`, bandeja, Ctrl+Alt+J, modo passivo, retorno automático em 20 s — comportamento atual intacto.
- **Sem git**: o projeto não é repositório. Rollback = cópia de arquivos em `desktop/_backup-visual-1411/` (Feito antes da Entrega 1; restaurar = copiar de volta).
- **Janela da onda NUNCA rouba foco nem recebe cliques**: `focusable: false`, `set_ignore_cursor_events(true)` no startup, nunca redefinido.
- **Rollout seguro**: "Sair" na bandeja encerra as duas janelas; item novo "Onda" oculta/exibe a onda; botão "Ocultar" oculta as duas.
- **Comandos**: compilar com `cargo check`/`cargo test` (PASTA `desktop/src-tauri`); bundle com `npm.cmd run build` na pasta `desktop` (PATH local de Cargo pode ser necessário: `$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"`). Testes JS: `node --check arquivo.js`.
- **Paleta (da spec)**: fundo `#00101C→#002B5B`; partículas `#00AFFF–#00E5FF`, núcleos quase brancos; íris `#07121F/#0A2032` → `#123B58/#1C5B7C/#326F91` → `#25BDEB/#65D9F5`; destaques `#087BFF/#26A8FF`; erro mantém vermelho atual.
- **Níveis de qualidade (base)**: ALTO = 12000 partículas onda / 4000 olho / DPR máx 2; MEDIO = 6000/2000/DPR 1.5; BAIXO = 3000/1000/DPR 1. Início sempre MEDIO; sintonia automática na Entrega 4.
- **Eventos Tauri** (prefixo `jarvis:*`, padrão existente): `jarvis:estado` (já existe, broadcast), `jarvis:abertura` `{cx, cy}` (físicos, origem = monitor primário), `jarvis:onda` `{visivel}`.

## Review Focus

1. **Clique-através da onda**: depois de ocultar/exibir a onda pela bandeja, a janela deve continuar 100% clique-através (WS_EX_TRANSPARENT ativo) — teste Win32 `GetWindowLong` na janela `onda` após o ciclo de ocultar/exibir.
2. **Presets x painel de chat**: no preset compacto 300×300 com chat aberto, o painel + moldura de partículas devem caber sem cortar a entrada de texto — teste visual com simulador no tamanho Compacto.
3. **Onda sobre apps em tela cheia**: com um app maximizado/tela cheia em foco, a onda deve se ocultar em ≤2 s e restaurar ao voltar — teste com um app maximizado.
4. **Persistência com duas janelas**: mover/redimensionar a janela principal e reiniciar o app deve restaurar posição/tamanho da principal E reabrir a onda na mesma geometria do monitor — repetir o teste de ontem (reinício com geometria salva).
5. **Morf interrompido**: abrir e fechar o chat rapidamente (spam de cliques em <1 s) não deve travar nem congelar partículas em posição intermediária — o morph converge sempre ao alvo mais recente; teste de spam no simulador.

---

### Entrega 1 — Onda full-width + Olho premium + Abertura

#### Task 1: Backup da versão atual

**Files:**
- Create: `desktop/_backup-visual-1411/` (cópias de `ui/*`, `src-tauri/src/main.rs`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`)

- [ ] **Step 1: Copiar arquivos atuais** (comando PowerShell `Copy-Item -Recurse`)
- [ ] **Step 2: Verificar** — `Get-ChildItem desktop\_backup-visual-1411 -Recurse` mostra os 5+ arquivos originais

#### Task 2: Janela "onda" — Rust + config

**Files:**
- Modify: `desktop/src-tauri/tauri.conf.json` (nova janela `onda` em `app.windows`), `desktop/src-tauri/capabilities/default.json` (adicionar `"onda"` à lista `windows` com `core:default` — precisa apenas escutar eventos)
- Modify: `desktop/src-tauri/src/main.rs`

**Interfaces:**
- Produces: no startup, janela `onda` posicionada na origem do monitor primário com `PhysicalSize` = tamanho TOTAL do monitor; `set_ignore_cursor_events(true)`; emite `jarvis:onda {visivel: true}`; loop guardião de tela cheia (thread, 1 s: `GetForegroundWindow` + `GetWindowRect` via FFI manual `extern "system"`, sem crate nova; se retângulo da janela em foco == monitor inteiro e HWND ∉ {janelas do app}, `hide()` na onda; restaura com `show()` quando cessa); itens de bandeja `"onda_ocultar"` (alterna visibilidade da onda, emite `jarvis:onda {visivel}`) e alteração do `"ocultar"` (agora oculta as DUAS janelas) e `"sair"` (encerra as duas); no startup emite `jarvis:abertura {cx, cy}` — centro físico da janela `principal` relativo à origem do monitor primário.

- [ ] **Step 1: Config da janela** em `tauri.conf.json`: label `"onda"`, url `"onda.html"`, `transparent: true`, `decorations: false`, `alwaysOnTop: true`, `skipTaskbar: true`, `shadow: false`, `resizable: false`, `focusable: false`, `center: false`, `visible: true`, width/height 100 (corrigido em runtime)
- [ ] **Step 2: Runtime setup em main.rs** (position/size reais do monitor primário + ignore cursor + eventos conforme Interfaces) — FFI Win32 manual em bloco `#[cfg(windows)]`
- [ ] **Step 3: Teste unitário novo** em `main.rs` `#[cfg(test)]`: `tela_cheia_eh_nossa_janela(hwnd_ours, hwnd_fg, rect_monitor, rect_fg) -> bool` — falsa quando rect_fg != monitor, verdadeira quando igual e HWND é de terceiro, falsa quando HWND é nosso. `cargo test` deve passar 7/7 (6 antigos + 1 novo)
- [ ] **Step 4: `cargo check` limpo + `cargo test` 7/7** na pasta `desktop/src-tauri`
- [ ] **Step 5: Teste manual no app real** (comando da seção 8 do RELATORIO): abrir com simulador na 8788, verificar no Gerenciador de Tarefas que `jarvis-desktop.exe` tem 2 janelas, e via script Win32 que a janela `onda` tem `WS_EX_TRANSPARENT` (0x20) e cobre o monitor; maximizar um app qualquer e confirmar que a onda se oculta em ≤2 s e volta ao desfocá-lo

#### Task 3: Renderizador da onda (`ui/onda.html` + `ui/onda.js`)

**Files:**
- Create: `desktop/ui/onda.html` (canvas `#onda` + script `onda.js`, fundo transparente)
- Create: `desktop/ui/onda.js`

**Interfaces:**
- Consumes: eventos `jarvis:estado` (broadcast — reagir), `jarvis:abertura {cx, cy}`, `jarvis:onda {visivel}`
- Produces: `window.Onda = { definirEstado(nome), definirEnergia(v), iniciar() }`; pausa rAF quando `document.hidden`; FPS monitorado (média móvel de 60 quadros) exposto em `Onda.fpsAtual()`; contagem de partículas por nível de qualidade conforme Global Constraints.

- [ ] **Step 1: `onda.html`** — canvas único, `estilos.css` compartilhado (fundo transparente)
- [ ] **Step 2: `onda.js`** — WebGL 1, contexto `{alpha: true, antialias: false, premultipliedAlpha: true}`; partículas em gl.POINTS: gride de fileiras na metade inferior (superfície de dunas), `y = linha + Σ sin(x·f_k + t·ω_k + fase)` (2–3 oitavas por fileira), profundidade por fileira (distante: pequenas/densas/vagamente azuis; próxima: maiores/espaçadas/brilhantes); cristas destacadas (brilho ↑ quando derivada da superfície perto de 0); sprites de brilho como textura pré-renderizada (mesma técnica do olho atual) OU brilho no fragment shader — decisão do implementador; blending aditivo (`SRC_ALPHA, ONE`); névoa de pontos esparsos acima da superfície; cor de fundo `clearColor` `#00101C` com alpha ~0 (transparência real é da JANELA — o interior emTom de azul fica nas partículas); gradient vertical sutil `#002B5B` desenhado como um quad de fundo com alpha baixa
- [ ] **Step 3: Reatividade** — mapa estado→parâmetros: `pensando` (agitacao 1.6, brilho 1.2), `falando` (pulso de energia com ritmo 2.4 Hz, brilho 1.3), `erro` (tom levemente avermelhado na crista ativa), `chat`/permissão (alpha 0.55), demais = ambiente; transição por aproximação suave (padrão do olho atual)
- [ ] **Step 4: Abertura** — `iniciar()`: partículas nascem fora da tela nas laterais → onda varre da esquerda (~2.5 s) → ao receber `jarvis:abertura`, fração (15%) migra convergindo ao ponto {cx, cy} (~1.2 s, easing easeOutCubic) e retorna à superfície; onda segue ambiente
- [ ] **Step 5: Qualidade** — nível MEDIO inicial; se FPS médio < 45 por 5 s, desce nível (partículas e DPR cap); se > 58 por 15 s, sobe (até ALTO)
- [ ] **Step 6: `node --check ui/onda.js`** sem erros
- [ ] **Step 7: Teste no app real** — onda atravessa o monitor ponta a ponta; clique-através confirmado (Task 2 Step 5); screenshots em `.cache/fase-premium-1-*.png`

#### Task 4: Olho premium WebGL (`ui/olho.js` reescrito)

**Files:**
- Modify: `desktop/ui/olho.js` (reescrita completa; API atual preservada e estendida)

**Interfaces:**
- Consumes: `jarvis:estado` (via app.js, como hoje), geometria da janela (viewport)
- Produces: `window.Olho = { definirEstado(nome), setChat(aberto), definirEnergia(v), abrirChat(geometria), fecharChat() }` — `setChat` mantém assinatura antiga (chamado interno); `geometria = {x, y, w, h}` em px lógicos do viewport (moldura do painel de chat); `definirEnergia(v)` (0..1) é o gancho TTS futuro (não implementado)

- [ ] **Step 1: WebGL 1** no canvas `#olho` existente (mesma técnica da Task 3: blending aditivo, sprites/brilho, DPR por nível de qualidade)
- [ ] **Step 2: Estrutura da íris (referência `iris.png`)** — ~28 filamentos radiais orgânicos: cada um é uma curva do bordo da pupila até a periferia com ondulação própria por setor (variação de espessura/densidade/curvatura, sem espirais); partículas em cadeias ao longo das curvas; anel interno denso e escuro junto à pupila `#07121F/#0A2032`; meio `#123B58/#1C5B7C/#326F91`; cristas externas `#25BDEB/#65D9F5` com destaques `#087BFF/#26A8FF`; sulcos escuros `#050B14` entre grupos de filamentos (relevo 2.5D); borda externa irregular/frisada (filamentos terminam em cristas, não em círculo liso)
- [ ] **Step 3: Pupila** — disco escuro bem delimitado com gradiente radial suave (quad central), borda definida; escurecimento ao redor reforça a cavidade
- [ ] **Step 4: Vida/estados** — rotação lenta da textura de filamentos, ondulação orgânica contínua, pulso de brilho; parâmetros por estado com aproximação suave (reaproveitar ALVOS do olho atual, recalibrados); `falando` pulsa com `definirEnergia` quando v != null
- [ ] **Step 5: Abertura** — partículas espalhadas nas bordas da janela → convergem para os alvos dos filamentos (~1.5 s, escalonado por ângulo) → pupila cresce (0→1 escala, easeOutBack sutil) → estabiliza em `aguardando`; disparada junto com a sequência da onda (atraso fixo ~2 s após `jarvis:abertura`)
- [ ] **Step 6: `node --check ui/olho.js` + cargo test intacto 7/7**
- [ ] **Step 7: Teste no app real** — olho premium visível nos 3 presets de tamanho, estados do simulador mudam o olho; screenshots `.cache/fase-premium-2-*.png`

### Entrega 2 — Painel de chat premium

#### Task 5: Redesign do painel (`ui/estilos.css` + `ui/index.html`)

**Files:**
- Modify: `desktop/ui/estilos.css` (seções chat, barra-controles, painéis de erro/permissão, dica)
- Modify: `desktop/ui/index.html` (classes/estrutura mínimas se necessário)

**Interfaces:**
- Consumes: ids/estrutura atuais (`#painel-chat`, `#chat`, `.msg`, `#texto`, botões, `#painel-erro`, `#painel-permissao`, `#barra-controles`, `#dica`)
- Produces: classes utilitárias estáveis para a moldura de partículas da Task 6 (`#painel-chat` mantém id e `getBoundingClientRect()` continua sendo a fonte da geometria)

- [ ] **Step 1: Vidro escuro** — painel: `background: rgba(4, 10, 26, 0.62)`, `backdrop-filter: blur(14px) saturate(150%)` com fallback `@supports not` para `rgba(4, 10, 26, 0.88)`; borda 1px `rgba(102, 220, 255, 0.28)`; raio 16px; sombra externa azulada sutil
- [ ] **Step 2: Detalhes HUD** — cantos com marcas finas em ciano (pseudo-elementos), hairline de gradiente no topo do painel, leve animação de respiração no contorno quando `pensando`
- [ ] **Step 3: Tipografia/botões** — labels com letter-spacing, tamanhos harmonizados (13–15 px), botões com gradiente translúcido, hover com glow ciano suave, foco visível na entrada; bolhas de chat reestilizadas (usuário ciano translúcido alinhado à direita, Jarvis azul-profundo à esquerda); barra de controles e painéis de erro/permissão no mesmo idioma visual; scrollbar fina estilizada
- [ ] **Step 4: Teste no app real** — painel legível sobre o desktop (transparência), nos 3 presets; screenshots `.cache/fase-premium-3-*.png`; `node --check` dos JS intactos

### Entrega 3 — Transformação real olho ↔ chat

#### Task 6: Morf de partículas (`ui/olho.js` + `ui/app.js`)

**Files:**
- Modify: `desktop/ui/olho.js` (sistema de morph), `desktop/ui/app.js` (integração)

**Interfaces:**
- Consumes: `Olho.abrirChat(geometria)/fecharChat()` (Task 4), geometria real de `#painel-chat` via `getBoundingClientRect()`
- Produces: transição única e reversível olho↔moldura; `app.js` passa a chamar `abrirChat/fecharChat` (não mais `setChat`)

- [ ] **Step 1: Alvos do chat** — lista de alvos por partícula: contorno da moldura do painel (perímetro amostrado), marcas de canto, linha da entrada e acentos dos botões (distribuição ponderada pela área); partículas excedentes viram "aura" orbital lenta ao redor do painel
- [ ] **Step 2: Morph** — fator 0..1 por partícula com atraso escalonado (por índice/ângulo), easing easeInOutCubic (~700 ms de cauda total); IDA: dispersão explosiva breve (0.25 s) → viagem → assentamento na moldura; o painel DOM entra com fade/scale sutil sincronizado ao assentamento (CSS, `transition` em `#painel-chat`); VOLTA: morph inverso exato; sempre converge ao alvo mais recente (spam-proof, ver Review Focus 5)
- [ ] **Step 3: Integração app.js** — abrirChat/fecharChat medem `#painel-chat` e chamam `Olho`; estados `texto`/`permissao` continuam abrindo o chat automaticamente (mesma rota)
- [ ] **Step 4: Teste no app real** — transformação visível e reversível ida e volta; spam de abrir/fechar não trava; screenshots `.cache/fase-premium-4-*.png`

### Entrega 4 — Estados, desempenho e polimento

#### Task 7: Assinaturas visuais + sintonia fina

**Files:**
- Modify: `desktop/ui/olho.js`, `desktop/ui/onda.js`, `desktop/ui/estilos.css`

**Interfaces:**
- Consumes: tudo das Tasks 3–6
- Produces: `Olho.definirEnergia(v)` e `Onda.definirEnergia(v)` documentados no código como gancho TTS futuro

- [ ] **Step 1: Assinaturas por estado** (olho + onda em conjunto): `aguardando` (calmo), `ouvindo` (atenção: ondas se aquietam, olho contrai levemente), `pensando` (agitado: cristas agitadas + respiração do contorno), `falando` (pulsante com ritmo perceptível), `chat` (foco no painel, ambiente dimmed); `erro` mantém vermelho; `texto` suave; `permissao` abre o chat
- [ ] **Step 2: Sintonia automática** — medição real no hardware do usuário (FPS + CPU/GPU pelo Gerenciador de Tarefas), ajuste dos limiares de troca de nível; pausa total da onda quando oculta (confirmado via `jarvis:onda`)
- [ ] **Step 3: Passagem final de testes** — `cargo test` 7/7, `node --check` nos 3 JS, ciclo completo com simulador: abertura → aguardando → ouvindo → pensando → texto (morf para chat) → resposta → fechar (morf inverso) → ocultar → Ctrl+Alt+J → reiniciar (persistência) → sair (encerra as duas janelas); screenshots finais `.cache/fase-premium-5-*.png`
- [ ] **Step 4: Build de release** — `npm.cmd run build` na pasta `desktop` (EXE/MSI/NSIS atualizados)

#### Task 8: Relatório e instruções (Jarvis principal, não delegado)

- [ ] Documentar no relatório final: o que funcionou, desempenho medido, modelos usados, comando de execução e limitações pendentes.
