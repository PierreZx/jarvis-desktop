# Plano de implementação — Interface de voz do Jarvis (fase 1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Backend Python + página local que conversam com o Jarvis existente via `opencode serve`, com estados prontos para voz (STT/TTS chegam depois, atrás de adaptadores).

**Architecture:** Página servida por backend `stdlib` Python em `127.0.0.1:8787`; eventos por SSE; backend é o único cliente do `opencode serve` (127.0.0.1:4097, agente `jarvis`, modelo `opencode/glm-5.3-flash-free` forçados por requisição). Nenhuma dependência externa nesta fase.

**Tech Stack:** Python 3.15.2 (Windows Store, só stdlib: `http.server`, `urllib`, `subprocess`, `threading`), FFmpeg já instalado (conversão webm→wav), HTML/JS/CSS puro.

**Spec:** `docs/superpowers/specs/2026-11-13-voz-jarvis-design.md`

## Global Constraints

- Tudo em 127.0.0.1; nada exposto à rede.
- Nenhuma instalação de dependência nem download nesta fase; nenhum `pip`.
- Nenhuma chamada real a modelos nos testes (servidor HTTP falso nos testes).
- Credenciais só via ambiente do processo backend; nunca na página, nunca em logs, nunca em `config.json`.
- Modelo e agente forçados por requisição: `model: {providerID: "opencode", modelID: "glm-5.3-flash-free"}`, `agent: "jarvis"`; `opencode.json` intocado.
- Estados da interface: `aguardando`, `ouvindo`, `pensando`, `texto`, `falando`, `erro`, `permissao`.
- Permissões de ferramenta: sempre botões na página; nunca auto-aprovar.
- Upload de áudio limitado a 25 MB; gravações não persistidas (arquivo temporário apagado após uso).

## Review Focus

1. `opencode serve` já rodando na porta escolhida → backend reaproveita o servidor existente se saudável; se ocupado por outro processo, estado `erro` claro. Teste: task 3, `test_reaproveita_servidor_existente`.
2. Resposta pede permissão de ferramenta → página mostra `permissao` com botões; negar/permitir repassa ao OpenCode; nunca automático. Teste: task 2, `test_responder_permissao`.
3. Senha definida no servidor → cliente envia basic auth; 401 vira `erro` legível sem vazar credencial. Teste: task 2, `test_401_vira_erro_legivel`.
4. OpenCode fora do ar ao enviar mensagem → estado `erro` na página com etapa (`conexão`), sem travar o backend. Teste: task 2, `test_servidor_indisponivel`.
5. Upload maior que 25 MB ou não-audio → rejeitado com 413/400 antes de tocar no disco. Teste: task 4, `test_upload_rejeitado`.

---

### Task 1: Esqueleto do backend — estados, barramento de eventos e servidor HTTP com SSE

**Files:**
- Create: `voz/backend/estados.py`, `voz/backend/bus.py`, `voz/backend/servidor.py`, `voz/config.json`
- Test: `tests/voz/test_estados.py`, `tests/voz/test_bus.py`, `tests/voz/test_servidor.py`

**Interfaces:**
- Produces: `estados.VALORES` (conjunto), `bus.Bus` com `publicar(tipo, dados=None)`, `inscrever() -> Queue` e `cancelar(q)`; `servidor.criar_servidor(cliente=None, porta=8787) -> ThreadingHTTPServer` (cliente injetável p/ testes).

- [ ] **Step 1: Escrever testes falhos** — `test_estados.py` afirma que `aguardando/ouvindo/pensando/texto/falando/erro/permissao` estão em `VALORES`; `test_bus.py` afirma que `publicar` entrega o evento a cada inscrito e que `cancelar` para de entregar; `test_servidor.py` sobe o servidor numa porta livre, `GET /api/health` retorna `{"ok": true, "estado": "aguardando"}` e `GET /api/eventos` entrega o evento publicado como SSE `data: {...}\n\n`.
- [ ] **Step 2: Rodar e ver falhar** — `py tests/voz/test_estados.py` etc. → `ModuleNotFoundError`/falha de import.
- [ ] **Step 3: Implementar os módulos** — `estados.py` só constantes; `bus.py` fila por inscrito em `threading.Lock`; `servidor.py` `ThreadingHTTPServer` + `BaseHTTPRequestHandler` com rotas `/`, `/app.js`, `/estilo.css`, `/api/health`, `/api/eventos` (SSE: cabeçalho `text/event-stream`, envio por fila, encerra na desconexão).
- [ ] **Step 4: Rodar e ver passar** — os três módulos de teste PASS.
- [ ] **Step 5: Rodar toda a suíte** — `py -m unittest discover -s tests/voz` → PASS.

### Task 2: Cliente do OpenCode (urllib) — sessão, mensagem, abort, permissões, auth

**Files:**
- Create: `voz/backend/opencode.py`
- Test: `tests/voz/test_opencode.py`

**Interfaces:**
- Consumes: nada (módulo próprio).
- Produces: `ErroOpenCode(etapa, status=None)`; `ClienteOpenCode(base_url, usuario=None, senha=None)` com `saude() -> dict`, `criar_sessao() -> str`, `enviar_mensagem(sessao_id, texto) -> str` (força modelo/agente, retorna texto da resposta), `abortar(sessao_id) -> bool`, `responder_permissao(sessao_id, permissao_id, resposta) -> bool`, `nova_permissao_pendente(sessao_id, permissao_id) -> bool` (consulta status). Servidor falso nos testes: `http.server` em thread com handlers por rota — **nenhuma chamada real**.
- Integração com `servidor.py`: rota `POST /api/mensagem {texto}` usa `ClienteOpenCode` injetado; emite `pensando` antes e `texto` com a resposta depois; `POST /api/interromper` chama `abortar` e publica `aguardando`; `POST /api/permissao/{id} {resposta}` repassa; `POST /api/nova-sessao` recria sessão. Falhas → evento `erro` com `{"etapa": ..., "status": ...}` (contrato de honestidade).

- [ ] **Step 1: Escrever testes falhos** — com servidor falso: `criar_sessao` faz `POST /session` e devolve `id`; `enviar_mensagem` faz `POST /session/{id}/message` com corpo contendo `parts[0].text == texto`, `model.providerID == "opencode"`, `model.modelID == "glm-5.3-flash-free"`, `agent == "jarvis"`, e extrai o texto de `parts` tipo `text`; `abortar` chama `POST /session/{id}/abort`; `responder_permissao` faz `POST /session/{id}/permissions/{pid}` com `{"response": resposta}`; com senha configurada, cabeçalho `Authorization` basic presente; `HTTPError 401` → `ErroOpenCode("autenticação", 401)`; conexão recusada → `ErroOpenCode("conexão")`.
- [ ] **Step 2: Rodar e ver falhar** — import falha.
- [ ] **Step 3: Implementar** — `urllib.request` com `Request`; extração do texto: primeira part com `type == "text"`; timeout 300 s em `enviar_mensagem`, 10 s nas demais; `ErroOpenCode` carrega etapa e status, mensagem nunca contém senha/cabeçalhos.
- [ ] **Step 4: Rodar e ver passar** — suíte completa PASS.

### Task 3: Gerenciador do `opencode serve` + integração real sem chamadas de modelo

**Files:**
- Create: `voz/backend/gerenciador.py`, `voz/executar_voz.cmd`
- Modify: `voz/backend/servidor.py` (usa gerenciador quando cliente não injetado)
- Test: `tests/voz/test_gerenciador.py`

**Interfaces:**
- Produces: `GerenciadorOpenCode(diretorio_projeto, porta=4097)` com `conectar() -> ClienteOpenCode`: se `/global/health` na porta responde saudável, reaproveita; senão inicia `opencode.cmd serve --hostname 127.0.0.1 --port 4097` no diretório (senha do ambiente `OPENCODE_SERVER_PASSWORD` herdada; nunca gravada/logada), espera `/global/health` até 60 s. `encerrar()` mata só o processo que ele mesmo iniciou.
- Teste de integração real (sem modelo): iniciar `opencode serve` na porta 4097, `conectar()`, `saude()` ok, `criar_sessao()` retorna id — criar sessão **não** chama modelo; encerrar processo iniciado. Se a porta estiver ocupada por TUI saudável, reaproveita (teste marca p/ verificação manual se colidir com uso do usuário).

- [ ] **Step 1: Teste falho** — `conectar()` em servidor falso reaproveita; `encerrar()` encerra processo iniciado (servidor real marcado como teste de integração, rodado à parte).
- [ ] **Step 2: Rodar e ver falhar** — import falha.
- [ ] **Step 3: Implementar** — `subprocess.Popen` com `creationflags=CREATE_NO_WINDOW`, guarda `Popen` só de processos próprios; polling de `saude()` a cada 1 s; `executar_voz.cmd`: `@echo off`, define `cd /d "%~dp0"`, roda `py -3 voz\backend\servidor.py` (sem alterar política de execução).
- [ ] **Step 4: Verificar** — suíte PASS; teste de integração com `opencode serve` real: saúde ok e sessão criada, sem nenhuma chamada de modelo.

### Task 4: Pipeline de voz — adaptadores STT/TTS com estado "não instalado" + conversão de áudio

**Files:**
- Create: `voz/backend/pipeline.py`
- Modify: `voz/backend/servidor.py` (rotas `POST /api/audio`, `POST /api/falar`)
- Test: `tests/voz/test_pipeline.py`

**Interfaces:**
- Produces: `NaoInstalado(mecanismo)`; `stt_transcrever(caminho_wav) -> str` (levanta `NaoInstalado("STT")` até aprovação); `tts_sintetizar(texto) -> bytes` (levanta `NaoInstalado("TTS")`); `converter_webm_wav(conteudo_webm: bytes, ffmpeg: str) -> bytes` via subprocesso ffmpeg (`-f wav -ar 16000 -ac 1`), arquivo temporário apagado no `finally`.
- Rotas: `POST /api/audio` (body webm, Content-Length > 25 MB → 413; tipo não reconhecido → 400) converte e chama `stt_transcrever`; `NaoInstalado` → resposta 503 JSON `{"erro": "STT não instalado — aguardando aprovação"}` + evento `erro`; `POST /api/falar {texto}` chama `tts_sintetizar` (mesma mensagem para TTS) e publica estado `falando` quando implementado.
- Testes: `converter_webm_wav` testado com subprocesso simulado (assert de argumentos); limites de upload; `NaoInstalado` vira 503 com mensagem correta; roda `ffmpeg -version` real apenas para confirmar presença (verificação, não teste).

- [ ] **Step 1: Testes falhos** — conforme acima.
- [ ] **Step 2: Rodar e ver falhar** — imports falham.
- [ ] **Step 3: Implementar** — adaptadores isolados (troca do corpo sem tocar rotas, na fase STT/TTS); config de caminho de ffmpeg em `voz/config.json` (default `C:\ffmpeg\bin\ffmpeg.exe`, com fallback `shutil.which`).
- [ ] **Step 4: Verificar** — suíte PASS; `ffmpeg -version` responde no caminho configurado.

### Task 5: Página local — botão de microfone, estados, texto, permissões, controles

**Files:**
- Create: `voz/interface/index.html`, `voz/interface/app.js`, `voz/interface/estilo.css`
- Test: verificação manual scriptada (`tests/voz/verificacao_pagina.md` com passos de conferência) — DOM testado via checklist; sem framework.

**Interfaces:**
- Consumes: SSE `/api/eventos`; `POST /api/mensagem`, `/api/audio`, `/api/falar`, `/api/interromper`, `/api/permissao/{id}`, `/api/nova-sessao`, `GET /api/health`.
- Produces: gravação `getUserMedia` + `MediaRecorder` (audio/webm), botão pressionar-e-soltar (`pointerdown`/`pointerup`), envio do blob a `/api/audio`; campo de texto + botão enviar (teste do ciclo sem STT); painel de transcrição e resposta; painel `permissao` com botões Permitir/Negar; botão interromper; volume (elemento `<audio>` local, quando TTS existir); pill de estado.

- [ ] **Step 1: Página com estados e botões** — pill de estado reflete SSE; botão mic grava e envia; campo de texto envia por `/api/mensagem`; painéis preenchem com resposta/transcrição; `erro` mostra etapa/mensagem; `permissao` mostra botões.
- [ ] **Step 2: Verificação local** — backend sobe com cliente simulado embutido (`voz/backend/simulador.py`, só para conferência da página, **marcado como simulador**), navegador abre `http://127.0.0.1:8787`, checklist da página confirma os 7 estados e o ciclo texto→resposta com o simulador.
- [ ] **Step 3: Registrar pendências reais** — com OpenCode real: página conecta, sessão criada, mensagem de teste só **com autorização do usuário**.

### Task 6: Relatório de dependências para aprovação (sem instalar)

**Files:**
- Create: `docs/superpowers/plans/2026-11-13-voz-dependencias.md` (lista STT/TTS/Python 3.12 com custo, licença, espaço, comandos exatos)
- Nenhuma instalação nesta task.

- [ ] **Step 1: Redigir a lista** — faster-whisper vs whisper.cpp (benchmark vem depois da instalação aprovada), Piper + voz `pt_BR-faber-medium`, Python 3.12 64-bit venv; origem, licença, espaço, comandos exatos; apresentar ao usuário para aprovação específica.

## Self-review (feito)

- Cobertura do spec: etapas 1, 2 (parcial — benchmark pós-aprovação), 3 (parcial), 4 e segurança cobertas; estados `aguardando/ouvindo/pensando/texto/falando/erro/permissao` em `estados.VALORES`.
- Tipos consistentes entre tasks (nomes de rotas e funções conferidos).
- Review Focus: 5 riscos → testes em tasks 2, 3, 4.
- Proporção ok: plan menor que a soma do código.
- Sem git no projeto (`git init` não autorizado nesta etapa) — steps de commit substituídos por verificação de suíte; sugerir repositório ao usuário no relatório final.
