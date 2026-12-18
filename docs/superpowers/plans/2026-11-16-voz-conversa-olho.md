# Conversa por Voz no Olho (wake word) + Visuais Reativos — Plano de Implementação

> **Para executores agentizados:** implementar tarefa por tarefa, na ordem. Passos com checkbox (`- [ ]`).

**Goal:** Conversa por voz mãos-livres na área do olho ("Jarvis" acorda, resposta falada com olho/onda pulsando no tom real do áudio), chat fica modo digitação, duplicação some e a latência cai.

**Architecture:** A máquina de estados da conversa (dormindo → confirmando → escutando) vive no cliente desktop (`app.js`), reutilizando as rotas existentes do backend (`/api/audio`, `/api/mensagem`, `/api/falar`, `/api/estado`). Wake word por STT local (Whisper). Nível de áudio do TTS vai do WebView principal para a onda via evento Tauri `jarvis:fala`.

**Tech Stack:** JS puro no WebView2 (Web Audio API, MediaRecorder), Python stdlib + faster-whisper/edge-tts no venv `voz\.venv`, eventos Tauri `jarvis:*`.

**Spec:** `docs/superpowers/specs/2026-11-16-voz-conversa-olho-design.md`

## Global Constraints

- Tudo gratuito; TTS (edge-tts) é o único passo com internet; STT 100% local.
- NÃO fazer commit — mudanças ficam na árvore de trabalho; o Hugo decide quando publicar.
- Rust (`main.rs`) intocado a menos que algo o exija — justificar se mudar.
- Eventos Tauri com prefixo `jarvis:`; estados reutilizados (`ouvindo`, `pensando`, `falando`, `aguardando`, `erro`, `permissao`).
- PT-BR em todas as falas/textos; estilo "senhor" no copy do Jarvis.
- Backend roda com `voz\.venv\Scripts\python.exe` (Python 3.13); porta 8787; ffmpeg em `C:\ffmpeg\bin\ffmpeg.exe`.
- Nenhum `.psd` ou arte do usuário é tocado.

## Review Focus

1. **Eco do próprio TTS**: enquanto o Jarvis fala, nenhuma utterance deve ser enviada ao STT — microfone pausado durante áudio tocando + `echoCancellation: true`. Teste: Task 3 passo do gate de pausa.
2. **"Jarvis" em fala ambiente** (TV, outra pessoa): acordar sem confirmação só se houver comando explícito junto; caso só-nome exige afirmativo. Teste: `classificarIntencao` (Task 3).
3. **Backend fora**: o loop de voz falha em silêncio (mesmo caminho de `avisarBackend()` de hoje), nunca trava a UI nem reenloudecce em loop de reconexão. Teste: Task 6 manual com backend parado.
4. **Transcrição vazia/ruído**: utterance sem texto reconhecido é ignorada (sem mensagem no chat, sem acordar). Teste: Task 3 (guard de texto vazio).
5. **Autoplay do WebView2**: `play()` pode ser bloqueado sem gesto do usuário — falha silenciosa com `console.warn`, sem exception visível; teste manual (Task 6). Fallback de visual usa o estado `falando` mesmo sem som (Task 4).

---

### Task 1: Corrigir duplicação de transcrição e TTS mudo no desktop

**Files:**
- Modify: `desktop/ui/app.js` (função `enviarAudio` ~linha 490, `falar` ~linha 449)
- Modify: `voz/interface/app.js` (mesma trava de duplicação, `enviarAudio` ~linha 111)

**Interfaces:**
- Produces: `falar(texto)` retorna `Promise<boolean>` (true se iniciou a tocar); variável de módulo `audioTTS` (instância `Audio`); guard `ultimaFalaUsuario` também no caminho de áudio.

- [ ] **Step 1: Em `desktop/ui/app.js`, no sucesso de `enviarAudio`, definir a trava ANTES de adicionar a mensagem**: dentro do `if (dados.transcricao)`, primeira linha: `ultimaFalaUsuario = dados.transcricao;` (impede o SSE `estado texto {transcricao}` de adicionar a 2ª via de `aplicarEstado`).
- [ ] **Step 2: Criar o elemento de áudio no escopo do módulo** (junto das consts do topo do bloco `tauri`): `const audioTTS = new Audio();` com handler `audioTTS.onended = () => { chamar("/api/estado", { estado: "aguardando" }).catch(() => {}); };`
- [ ] **Step 3: `falar(texto)` passa a tocar**: chamar `/api/falar`; se a resposta tem `dados.url`, setar `audioTTS.src = dados.url; audioTTS.play().catch((erro) => console.warn("TTS: reprodução bloqueada", erro));` e retornar `true`; 503/erro → retornar `false` (silencioso, como hoje).
- [ ] **Step 4: Em `voz/interface/app.js`, aplicar a mesma trava do Step 1** no `enviarAudio` de lá (mesma causa de duplicação).
- [ ] **Step 5: Verificação**: `node --check desktop/ui/app.js` e `node --check voz/interface/app.js` — sem erros de sintaxe.

### Task 2: Backend — STT mais rápido + marcação de mensagens de voz + testes atualizados

**Files:**
- Modify: `voz/config.json` (`stt_modelo`: `"small"` → `"base"`)
- Modify: `voz/backend/pipeline.py` (chamada `modelo.transcribe` em `stt_transcrever`)
- Modify: `voz/backend/servidor.py` (`_rota_mensagem`)
- Modify: `tests/voz/test_pipeline.py` e `tests/voz/test_rotas.py` (testes atrelados ao esqueleto antigo — agora obsoletos)

**Interfaces:**
- Consumes: `stt_transcrever(wav_bytes)` existente.
- Produces: `/api/mensagem` aceita corpo `{"texto": string, "origem"?: "voz"}`; quando `origem === "voz"`, o texto enviado ao OpenCode é `"[Mensagem dita por voz — responda em 1 a 3 frases de prosa falável, sem listas nem markdown] " + texto`. `stt_transcrever` chama `transcribe(audio, language=..., beam_size=1, condition_on_previous_text=False, vad_filter=True)`.

- [ ] **Step 1: Atualizar `config.json`**: `stt_modelo` = `"base"` (mantém as demais chaves, incluindo `tts_*`).
- [ ] **Step 2: `pipeline.stt_transcrever`**: acrescentar as opções `beam_size=1`, `condition_on_previous_text=False`, `vad_filter=True` na chamada de `modelo.transcribe`.
- [ ] **Step 3: `servidor._rota_mensagem`**: aplicar o prefixo de voz quando `corpo.get("origem") === "voz"` e usar o texto prefixado em `cliente.enviar_mensagem`. O restante da rota intacto.
- [ ] **Step 4: Corrigir os testes obsoletos** (`tests/voz/`): os testes que esperavam `NaoInstalado` de `stt_transcrever`/`tts_sintetizar` por "aguardando aprovação" devem refletir o contrato atual — `NaoInstalado` só quando o motor falha, mensagem começa com `"STT indisponível"`/`"TTS indisponível"`; mocks de `modelo.transcribe` (se existirem) aceitam os novos kwargs; teste novo em `test_rotas.py`: POST `/api/mensagem` com `{"texto": "que horas são?", "origem": "voz"}` num cliente falso captura o texto prefixado contendo `"Mensagem dita por voz"`; sem `origem`, texto vai puro.
- [ ] **Step 5: Rodar a suíte**: `voz\.venv\Scripts\python.exe -m unittest discover -s tests\voz -v` (a partir da raiz do repo). Esperado: PASS (se faltar `pytest`/mocks, ajustar imports — a suíte é stdlib `unittest`).

### Task 3: Núcleo puro + loop de voz mãos-livres no desktop (wake word e máquina de conversa)

**Files:**
- Create: `desktop/ui/voz-nucleo.js` (funções puras, zero dependência — testável em Node)
- Create: `tests/voz-nucleo.test.mjs` (node:test, avalia `voz-nucleo.js` via `new Function` e lê `globalThis.VozNucleo`)
- Modify: `desktop/ui/app.js` (loop de escuta + máquina de estados de conversa)
- Modify: `desktop/ui/index.html` (legenda: `<div id="legenda-voz" hidden></div>` na área do olho + CSS mínimo embutido onde o arquivo já estiliza)

**Interfaces:**
- Consumes: `falar(texto)` (Task 1), `enviarAudio`→`/api/audio` via `inv("post_bytes", ...)` (existente), `/api/mensagem` com `origem: "voz"` (Task 2).
- Produces (`globalThis.VozNucleo`):
  - `normalizar(texto: string): string` — minúsculas, sem acentos, sem pontuação, espaços colapsados.
  - `classificarIntencao(texto: string): { tipo: "wake-comando"|"wake"|"afirmativo"|"negativo"|"outro", comando: string }` — reconhece `jarvis`/`jarbas` no normalizado; `wake-comando` carrega o texto posterior ao nome em `comando` (vazio se não houver); afirmativos: `sim, claro, pode, pode sim, beleza, isso, isso ai, comigo, uhum, aham, ok`; negativos: `nao, agora nao, ainda nao, depois, cancela, cancelar, para, parar, negativo`.
- Produces (app.js): máquina `modoVoz: "dormindo" | "confirmando" | "escutando"`; timers `TEMPO_CONFIRMACAO_MS = 10000`, `TEMPO_ESCUTA_MS = 15000`.

- [ ] **Step 1: Escrever o teste falho `tests/voz-nucleo.test.mjs`** (node:test): casos — `classificarIntencao("Jarvis, que horas são?")` → `{tipo: "wake-comando", comando: "que horas são"}` (comando SEM o nome); `classificarIntencao("jarvis")` → `{tipo: "wake"}`; `classificarIntencao("sim, pode falar")` → `afirmativo` (a palavra sim BASTA estando no início; se "jarvis" não está, não é wake); `classificarIntencao("não")` → `negativo`; `classificarIntencao("fala Jarvis beleza")` sem vírgula → `wake-comando` com comando `beleza` (transcrição real não tem pontuação confiável); `normalizar("Olá, SENHOR!")` → `"ola senhor"`; texto sem "jarvis" → `outro`. Rodar `node --test tests/voz-nucleo.test.mjs` e ver FALHAR (módulo não existe).
- [ ] **Step 2: Implementar `voz-nucleo.js`** (padrão: se `typeof window === "undefined"` → `globalThis.VozNucleo = {...}`; senão `window.VozNucleo = {...}`). Rodar o teste de novo — PASS.
- [ ] **Step 3: Legenda no `index.html`**: `#legenda-voz` na área do olho — texto branco com sombra suave, opacidade animada por transição CSS, posicionada abaixo do olho; só isso.
- [ ] **Step 4: Loop de escuta no `app.js`** (novo bloco "voz mãos-livres" ao final do bloco `tauri`):
  - `getUserMedia({audio: {echoCancellation: true, noiseSuppression: true}})` UMA vez, stream contínuo; `AudioContext` + `AnalyserNode` (fftSize 512) no stream para RMS.
  - VAD: abre utterance quando RMS > 0.015 por ≥ 2 frames; fecha após 1,2 s abaixo de 0.008; a captura usa `MediaRecorder` no mesmo stream (iniciar/parar por utterance).
  - Gate de envio: só envia se `!chatAberto && !audioTocando && estadoAtual ∈ {aguardando, ouvindo}`; caso contrário descarta o pedaço.
  - Ao fechar utterance: `post_bytes /api/audio` → transcricao; vazia → ignora (Review Focus 4). Normaliza via `VozNucleo.normalizar` e classifica:
    - `dormindo`: `wake-comando` → comando direto (Step 5); `wake` → `falar("Oi, senhor. É comigo?")` + legenda "Jarvis: Oi, senhor. É comigo?" → `confirmando` (timer 10 s → `dormindo`).
    - `confirmando`: `afirmativo` → `falar("Estou escutando, senhor.")` → `escutando` (timer 15 s → `dormindo`); `negativo` → `falar("Certo.")` → `dormindo`; `outro` OU `wake-comando` OU `wake` → trata como comando (decisão minha: mais útil que descartar — corrigível no review).
    - `escutando`: qualquer utterance com texto = comando (Step 5); `outro` sem wake também conta (ele já pediu escuta).
  - Comando: `chamar("/api/mensagem", {texto: comando, origem: "voz"})`; backend já anuncia `pensando`/`texto` via SSE; quando o SSE `texto` trouxer `dados.resposta` E a origem do turno foi voz → `falar(resposta)` + legenda com a resposta + registrar via `adicionarMensagem("jarvis", resposta)` SEM abrir o chat (hoje `aplicarEstado` chama `abrirChat()` na resposta — separar: abrir o chat só se `!turnoPorVoz`).
  - Não chamamos `/api/estado {"ouvindo"}` a cada utterance — o backend define estados; cliente só reflete.
- [ ] **Step 5: teste manual documentado no final do arquivo** (comentário com o roteiro de verificação do Hugo).
- [ ] **Step 6: Verificação**: `node --check desktop/ui/app.js`; `node --test tests/voz-nucleo.test.mjs` PASS.

### Task 4: Olho e onda pulsando no tom real da fala

**Files:**
- Modify: `desktop/ui/app.js` (analyser do `audioTTS` + emissão `jarvis:fala` + pulso local)
- Modify: `desktop/ui/onda.js` (reação ao `jarvis:fala`)
- Modify: elemento/rotina que desenha o olho no WebView principal (localizar em `app.js`/`index.html` — a pupila atual reage a `dataset.estado`)

**Interfaces:**
- Consumes: `audioTTS` (Task 1), `document.body.dataset.estado === "falando"`.
- Produces: evento Tauri `jarvis:fala` `{nivel: number 0..1}` a cada 50 ms enquanto o áudio toca; variável local `nivelFala` com decaimento `lerp` (fator ~0.85/frame).

- [ ] **Step 1: Medição no `app.js`**: no primeiro `play()` bem-sucedido, criar (uma vez) `AudioContext` + `createMediaElementSource(audioTTS)` + `AnalyserNode` (fftSize 256) ligado ao destino; em `setInterval(50ms)` enquanto `!audioTTS.paused`: RMS das frequências → `nivel 0..1` (normalizar por 0.35 e clamp); emitir `jarvis:fala` para a janela `onda` (`emitir`/`emitTo` conforme o padrão de `jarvis:estado`) e aplicar localmente; ao parar, emitir `{nivel: 0}` uma vez. Se `createMediaElementSource` lançar → fallback: `nivel = 0.5 + 0.5*sin(t*2π*1.2)` enquanto `falando` (Review Focus 5).
- [ ] **Step 2: Reação da onda (`onda.js`)**: listener `jarvis:fala` guardando `nivelFala`; no render, quando o estado corrente é `falando`, amplitude/glow da onda escalam por `1 + nivelFala * 1.5` com decaimento suave (lerp 0.85); fora de `falando`, nível tratado como 0.
- [ ] **Step 3: Reação do olho**: no desenho existente da pupila/olho (mesma janela principal), aplicar `escala = 1 + nivelFala * 0.15` e brilho proporcional quando `falando`, decaimento idêntico ao da onda.
- [ ] **Step 4: Verificação**: `node --check` nos três arquivos; suíte visual existente do desktop (se aplicável ao carregamento em Node) continua passando; conferir que `jarvis:fala` usa o padrão de eventos existente (nada de fetch/CSP novo).

### Task 5: O agente sabe que tem voz

**Files:**
- Modify: `.opencode/agent/jarvis.md` (seção `## Preparação para voz (futura)`)

**Interfaces:** nenhuma — prompt.

- [ ] **Step 1: Substituir a seção** por `## Voz (ativa)` com o contrato: mensagens prefixadas com `[Mensagem dita por voz — ...]` chegam de transcrição de fala; responda em **1 a 3 frases de prosa falável** (sem listas, sem markdown, sem emojis — será lido em voz alta); NUNCA diga que não tem voz ou que voz é futura — a voz existe e toca a resposta; em mensagens digitadas (sem o marcador), o estilo normal do agente vale.
- [ ] **Step 2: Verificação**: releitura do arquivo — nenhuma outra seção contradiz (ex.: "nada aqui implementa voz" em qualquer lugar deve sair).

### Task 6: Verificação ponta-a-ponta e reinício do backend

**Files:** nenhum novo — verificação.

- [ ] **Step 1: Suíte de voz**: `voz\.venv\Scripts\python.exe -m unittest discover -s tests\voz -v` — PASS.
- [ ] **Step 2: Round-trip real** (agora com modelo `base` — baixa ~140 MB na 1ª vez): `voz\.venv\Scripts\python.exe C:\Users\Hugo Pierre\AppData\Local\Temp\opencode\teste-voz-ida-volta.py` — RESULTADO: OK.
- [ ] **Step 3: Reiniciar o backend** (o que está na 8787 ainda roda o código antigo): matar o processo que escuta a 8787 (`Get-NetTCPConnection -LocalPort 8787`), subir de novo via `voz\.venv\Scripts\python.exe -m backend.servidor` (workdir `voz`, janela oculta), `/api/health` OK.
- [ ] **Step 4: Roteiro de teste do Hugo** (registrar no relatório final): app aberto, sem chat → dizer "Jarvis?" → esperar "Oi, senhor. É comigo?" → "Sim" → "Estou escutando, senhor." → comando ("que horas são?") → resposta falada com olho/onda pulsando; abrir o chat → digitar → resposta em texto, olho parado de escuta; fechar chat → voz volta.
- [ ] **Step 5: NÃO commitar** — reportar arquivos mudados ao coordenador; commit só com aprovação do Hugo.
