# Documento de design — Interface de voz do Jarvis

Data: 2026-11-13 · Status: aprovado pelo usuário (arquitetura e decisões) ·
Base permanente da futura interface 3D (olho de partículas), não protótipo descartável.

## Intenção e porquê

Dar ao Jarvis uma interface por voz, de ponta a ponta, no Windows: o usuário
pressiona um botão, fala em português brasileiro, a fala é transcrita
localmente, a solicitação chega ao Jarvis existente (mesmo agente, mesmo GLM
gratuito, mesma memória, mesmas ferramentas e subagentes) e a resposta volta
falada por uma voz masculina local, elegante e tecnológica. A voz é uma nova
interface para o mesmo assistente — não um assistente novo.

Meta de conclusão da primeira fase: **uma conversa real por voz de ponta a
ponta usando o Jarvis existente.**

## Metas, não-metas e antigoais

**Metas**
- App local no Windows: página servida em `localhost` + backend Python.
- STT local (sem cobrança por minuto), PT-BR, por botão pressionar-para-falar.
- TTS local PT-BR masculino, natural, com troca de voz configurável no futuro.
- Integração centralizada e segura com o servidor do OpenCode.
- Estados da interface preparados para o futuro olho de partículas:
  `aguardando`, `ouvindo`, `pensando`, `falando`, `texto` (exibição escrita),
  `erro`.
- Transcrição exibida para o usuário conferir erros.

**Não-metas (desta fase)**
- Olho 3D e partículas (interface definitiva futura; esta base serve a ela).
- Escuta permanente do microfone (wake word).
- Automação de teclado ou leitura da tela do terminal como ponte com o Jarvis.
- App desktop empacotado (possibilidade futura, não agora).

**Antigoais (falharia mesmo tecnicamente funcionando)**
- Criar um segundo assistente/stack paralelo ao Jarvis.
- Enviar áudio para nuvem por cobrança ou usar TTS/STT remoto pago.
- Expor credenciais no navegador ou em logs; gravações persistentes sem
  autorização; alterar config global ou faturamento.

## Restrições (decisões do usuário, obrigatórias)

1. Execução local no Windows; conversão em app desktop é futura, não agora.
2. Backend Python integra interface ↔ OpenCode, STT e TTS.
3. O navegador **não** recebe credenciais e **não** fala direto com endpoints
   administrativos do OpenCode; toda conexão passa pelo backend, protegida.
4. Preservar: agente Jarvis, `opencode/glm-5.3-flash-free`, sessões,
   permissões e subagentes existentes.
5. Reconhecimento por botão; sem escuta permanente nesta fase.
6. Comparar `whisper.cpp` e `faster-whisper` considerando o hardware real
   (Core i3-2120 2c/4t sem AVX2, 16 GB RAM, GTX 1050 Ti 4 GB). **Não assumir
   que CUDA funciona antes de testar compatibilidade.**
7. TTS local PT-BR masculino, natural, tecnológico, com voz trocável depois.
8. Estados da interface prontos para o olho de partículas (lista acima).
9. Nenhuma instalação de dependência nem download de modelo sem apresentar
   detalhes (custo, licença, espaço em disco) e obter aprovação.
10. Nenhuma chamada real a modelos sem autorização; sem alteração global.

## Abordagens consideradas

| Abordagem | Resumo | Trocas | Veredicto |
|---|---|---|---|
| **A. Página local no navegador + backend Python** (escolhida) | Backend Python concentra áudio/STT/TTS/OpenCode; UI é página servida em `localhost` | Um processo a mais; evolução natural para a interface 3D com three.js sem descartar o protótipo | **Escolhida** — o usuário definiu: base permanente da interface 3D |
| B. App desktop Python puro (PySide) | Tudo nativo em um processo | UI provisória seria descartada na etapa 3D; empacotamento mais simples | Descartada pela decisão do usuário |
| C. Electron/Node | Stack web completa | Pesada demais para o i3-2120; duplicaria o backend já natural em Python | Descartada (peso e redundância) |

## Arquitetura escolhida

```
┌─────────────────────────┐        ┌──────────────────────────────┐
│ Página local (navegador) │  HTTP  │ Backend Python (127.0.0.1)    │
│ three.js futura, agora   │◄──────►│ · serve a página              │
│ simples: mic, texto,     │WebSocket│ · captura/gerencia áudio     │
│ estados                  │        │ · STT local (Whisper)         │
└─────────────────────────┘        │ · TTS local (Piper)           │
                                   │ · cliente do OpenCode com     │
                                   │   credenciais (só aqui)       │
                                   └───────┬──────────────────────┘
                                           │ HTTP (127.0.0.1)
                                   ┌───────▼──────────────────────┐
                                   │ opencode serve (headless)     │
                                   │ agente: jarvis                │
                                   │ modelo: opencode/glm-5.3-...  │
                                   │ memória, sessões, permissões, │
                                   │ ferramentas e subagentes      │
                                   └──────────────────────────────┘
```

### Fluxo de uma conversa por voz

1. Usuário segura/pressiona o botão do microfone → estado `ouvindo`.
2. Áudio gravado (no navegador ou no backend — ver "em aberto") é enviado ao
   backend; nada é gravado em disco permanente.
3. Backend transcreve localmente (Whisper) → estado `texto`, transcrição
   exibida para conferência.
4. Backend envia a transcrição ao servidor do OpenCode por
   `POST /session/:id/message` com `model: opencode/glm-5.3-flash-free` e o
   agente `jarvis` → estado `pensando`. A resposta é coletada da mesma
   resposta HTTP (a rota espera a conclusão) ou, preferencialmente, via
   `GET /event` (SSE) para streaming progressivo.
5. Texto da resposta (prosa curta, diretriz já presente no prompt do Jarvis
   para camada de voz) é sintetizado pelo TTS local → estado `falando`.
6. Reprodução com controles de interromper e volume. Volta a `aguardando`.
   Erros em qualquer etapa → estado `erro` com mensagem clara e etapa/código
   seguro (contrato de honestidade do projeto).

### Integração com o OpenCode (verificada na versão instalada 1.19.5)

- Servidor: `opencode serve --hostname 127.0.0.1 --port <fixa>` (headless).
  O backend inicia o processo próprio do servidor, no diretório do projeto,
  para não depender do TUI do usuário (que pode rodar em porta aleatória).
- Autenticação: `OPENCODE_SERVER_PASSWORD` via ambiente do processo do
  backend; credencial vive **apenas** no backend, nunca na página.
- Sessão: o backend cria/reutiliza uma sessão dedicada à voz (`POST
  /session`), preservando o histórico da conversa em andamento. Sessões do
  terminal continuam independentes.
- Modelo e agente: forçados por requisição (`model`/`agent` no corpo), sem
  alterar `opencode.json` nem config global.
- Permissões de ferramentas: se o agente pedir permissão, o backend recebe o
  evento (SSE) e encaminha à página como estado próprio; o usuário responde
  pela voz-interface (`POST /session/:id/permissions/:permissionID`).
- Segurança: servidor do OpenCode escuta só em 127.0.0.1, com senha; backend
  idem; página não recebe token nenhum; CORS não é aberto.

### STT — comparação obrigatória antes da escolha (Etapa 2)

Hardware real: Core i3-2120 (2c/4t, AVX1, **sem AVX2**), 16 GB RAM,
GTX 1050 Ti 4 GB, microfone USB presente.

- **faster-whisper** (CTranslate2): mais rápido em CPU na média; executáveis
  CTranslate2 precisam de verificação de compatibilidade de instrução no CPU
  antigo; CUDA via cuDNN/cuBLAS externos — **compatibilidade com a 1050 Ti
  deve ser testada, não assumida**.
- **whisper.cpp**: build local configurável (AVX1 ok), CUDA opcional na
  compilação; controle fino de contexto; binário leve.
- Procedimento: instalar nada antes da aprovação; ao aprovar, medir com o
  mesmo áudio de teste (PT-BR real do usuário) latência e qualidade de
  `small` (e `base` como piso) nos dois, com e sem CUDA quando compatível;
  escolher pela melhor relação latência/qualidade no hardware. Critério:
  transcrição confiável em PT-BR com latência percebida aceitável (< ~3 s
  pós-fala para frases curtas).
- Botão pressionar-para-falar; gravação em memória; descartada após
  transcrição; nada persistido sem autorização.

### TTS — Piper como favorito a avaliar (Etapa 3)

- **Piper** (MIT, executável local, rodado por subprocesso): vozes PT-BR
  masculinas existentes, ex. `pt_BR-faber-medium` (naturalidade boa, latência
  baixa em CPU); alternativa `pt_BR-edresson-low` (mais leve, menos natural).
- Voz original/personalizada: Piper permite treinar voz própria; a
  personalidade "sofisticada, calma, tecnológica" será buscada primeiro por
  (a) escolha/ajuste de voz disponível e (b) estilo de prosa do prompt do
  Jarvis (frases curtas, cadência calma). Treino de voz própria é etapa
  futura, só com autorização e material de voz definido.
- Configuração futura de voz: arquivo de configuração simples (modelo, fala,
  velocidade) editável sem tocar no código.
- Reprodução local com interrupção imediata e volume controlado pelo
  backend; a página comanda e reflete o estado.

### Estados da interface (contrato para o futuro olho 3D)

`aguardando` · `ouvindo` · `pensando` · `falando` · `texto` (transcrição e
resposta escritas visíveis) · `erro` — mais `permissao` (pedido de permissão
de ferramenta pendente). A página emite consome/produz esses estados via
WebSocket do backend; a camada 3D futura consome os mesmos estados, sem
mudar o backend.

## Segurança e economia (compromissos firmes)

- Tudo em 127.0.0.1; nenhuma interface exposta à rede.
- Credenciais só no processo do backend (ambiente); nunca na página, nunca
  em logs; a senha do servidor OpenCode é fornecida pelo usuário e pode ficar
  em variável de ambiente no lançador, não em código.
- Gravações de voz transitórias (memória/temp); apagadas após transcrição;
  persistência só com autorização explícita.
- STT/TTS locais e gratuitos; modelo principal GLM gratuito; nada contrata
  serviços nem altera faturamento; config global intocada.
- Nenhuma instalação/download/call de modelo sem aprovação prévia detalhada.

## Respostas do builder check (2026-11-13)

- **Diretriz de prosa para voz**: já existe em `.opencode/agent/jarvis.md`
  (seção "Preparação para voz (futura)"); nenhuma alteração no agente.
- **Credencial do GLM gratuito**: válida — é o modelo em uso na sessão atual
  do próprio projeto; sem etapa de reautenticação.
- **Latência de STT abaixo do critério no i3-2120** (proposta, sujeita a
  veto): decisão **caso a caso com os números do benchmark** apresentados ao
  usuário; compromisso inicial de qualidade (menos erros) sobre velocidade.
- **Limite de uso do GLM gratuito** (proposta, sujeita a veto): batendo cota,
  estado `erro` com mensagem clara e ação "nova sessão" na página; sem
  troca automática de modelo.

## Decisões finais do usuário (2026-11-13)

1. **Botão de voz**: botão de microfone na página nesta primeira versão;
   tecla global e ativação por palavra ficam para depois.
2. **Permissões**: aprovar/negar por **botões na interface**; nada de
   autorizar ações sensíveis só por voz.
3. **Python**: aprovado Python 3.12 64-bit em venv exclusivo do projeto,
   **após verificar se já existe versão compatível no computador**; se
   instalar, informar origem oficial, licença, espaço e comandos exatos,
   sem alterações globais desnecessárias.
4. **NVIDIA**: driver **não** será atualizado agora; testar compatibilidade
   CUDA com os drivers atuais; se inviável, priorizar solução leve de CPU
   e apresentar os resultados.

## Em aberto (decisões do construtor, marcadas aqui)

- Onde capturar o áudio: no navegador (`getUserMedia` + envio de WAV ao
  backend) ou captura no backend (ex.: sounddevice). Padrão do construtor:
  navegador captura e envia WAV 16 kHz mono — a página já pode desenhar a
  barrinha de nível e o backend fica simples; revisar se o STT escolhido
  pedirem outro formato.
- Porta fixa do `opencode serve` iniciado pelo backend (padrão sugerido:
  4097, deixando 4096 para o TUI manual do usuário).
- Biblioteca web do backend: `stdlib` primeiro (sem instalar nada na base);
  FastAPI/uvicorn só se aprovado na lista de dependências.
- Wrapper do Piper: executável direto via subprocesso (sem biblioteca pip).

## Entregáveis da primeira fase

1. Backend Python + página local funcionando com estados.
2. Integração comprovada com `opencode serve` (sessão, modelo GLM gratuito,
   agente jarvis, resposta retornada) — teste de mensagem real só com
   autorização do usuário.
3. STT escolhido por benchmark no hardware real e integrado ao botão.
4. TTS Piper integrado, com voz PT-BR masculina e controles de reprodução.
5. Conversa real por voz de ponta a ponta (meta de conclusão), com relatório
   honesto do que está validado e do que depende de microfone/áudio reais.
