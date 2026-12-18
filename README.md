# Jarvis: assistente pessoal com múltiplos agentes

Arquitetura definida somente neste projeto (configuração global intocada):

- **Jarvis principal** — agente primário em `opencode/glm-5.3-flash-free` (gratuito).
  Conversas, planejamento, organização e tarefas cotidianas em português brasileiro.
  Definido em `.opencode/agent/jarvis.md`; é o agente padrão do projeto
  (`default_agent` em `opencode.json`). Memória persistente local: pasta
  `memoria/`, usada apenas quando existir registro gravado — sem inventar lembranças.
- **Programador** — subagente `openai/gpt-6.1-sol` na variante `high`
  (`.opencode/agent/programador.md`). Acionado por tarefa, apenas quando a
  programação exigir capacidade adicional; devolve o resultado ao Jarvis e não
  persiste nas conversas seguintes. Permissões: edição permitida, shell sob
  aprovação do usuário.
- **Controle de consumo** — prioridade a modelos gratuitos; nenhum fluxo contrata
  serviços, adiciona créditos ou altera faturamento; indisponibilidade do modelo
  especializado é informada com alternativa gratuita.

O agente primário continua podendo ser selecionado manualmente na sessão
(`--model`), sem alterar a configuração global.

## Fase 1 — memória, roteamento, honestidade e continuidade

Incorporação de **conceitos** de Dodaios e Oh My OpenAgent (pesquisa de
2026-11-13) sem instalar nenhum dos dois e sem substituir a arquitetura.
Nenhuma chamada a modelos externos foi feita nesta etapa e nenhum serviço foi
contratado. Os três agentes atuais permanecem intocados.

- **Memória persistente** (`memoria/README.md`) — um arquivo por tema
  (`AAAA-MM-DD-tema.md`) com data, origem e status; gravação somente por pedido
  explícito; correção preserva o valor antigo em `## Histórico` (modelo do
  vault do Dodaios); esquecer remove e confirma; **senhas, chaves e tokens
  nunca são gravados**.
- **Roteamento** (`.opencode/agent/jarvis.md`) — heurística inspirada na
  disciplina de roteador do Dodaios: smalltalk e perguntas curtas nunca são
  delegados; mídia → `visual`; programação pesada → `programador`, com checagem
  prévia se o próprio Jarvis resolve. O Jarvis monta a descrição técnica a
  partir do pedido informal.
- **Honestidade** (`.opencode/agent/jarvis.md`) — três situações sempre
  distintas: "não encontrei", "fonte indisponível/erro" (com etapa e código
  seguro) e "pendente de verificação". Contrato de honestidade do
  `search-web` do Dodaios aplicado ao Jarvis. Nunca inventar resultados.
- **Continuidade** (`sessoes/README.md`) — `sessoes/ultima-sessao.md` guarda um
  único resumo de até ~15 linhas, **sempre sobrescrito** (sem acúmulo de
  históricos); lido no começo de sessões com sinais de continuidade. Ideia de
  handoff do OmO, sem os custos por turno do Kibitzer.
- **Preparação para voz (futura)** (`.opencode/agent/jarvis.md`) — diretrizes
  para que o mesmo prompt funcione sobre uma camada de voz futura (frases
  curtas, prosa quando pedido para ouvir, ações sempre pelo roteamento).
  **Nenhuma implementação de voz nesta etapa.**

Não copiado deliberadamente: o Kibitzer do OmO (segundo modelo assistindo a
cada turno) e a máquina de ~50 hooks — ambos cobram tokens em toda conversa.
O sistema de categorias/cadeias do OmO não se aplica: nossas cadeias de
assinatura pagas não existem e o roteamento atual já cumpre a economia.

### Estado da verificação desta fase

- Testes locais existentes do conjunto visual (44 testes) e `typecheck`
  reexecutados após as mudanças: **intactos** — nenhum arquivo TypeScript
  foi alterado.
- `opencode.json` permanece inalterado (sem alteração global).
- A política de memória e a de continuidade são contratos em prompt/arquivos;
  não há automação executável para testar "lembra corretamente" nesta fase —
  a verificação real acontece em sessões futuras com uso autorizado.

## Ferramentas visuais

Duas famílias de análise visual convivem no projeto, sempre sob demanda do usuário:

### Subagente visual (OpenAI via conexão ChatGPT)

- **`visual`** (`.opencode/agent/visual.md`) — subagente `openai/gpt-6-luna`
  autenticado pela conexão ChatGPT existente (OAuth em `~\.local\share\opencode\auth.json`,
  sem chave de API paga). Acionado pelo Jarvis somente quando o usuário pedir
  análise de mídia; devolve o relato e não persiste nas conversas.
- Imagens (PNG, JPEG, WebP): o subagente usa a ferramenta `read` do OpenCode,
  que anexa o arquivo ao contexto do modelo visual. A leitura é local, mas a
  **inferência não é**: as imagens e os quadros lidos são transmitidos ao
  provedor OpenAI. A transmissão exige autorização explícita do usuário.
- Vídeos (MP4, MOV, WEBM, até 2 GB): ferramentas locais `extrair_quadros` e
  `limpar_quadros` (`.opencode/tools/`) extraem **até 10 quadros** distribuídos
  pela duração com timestamps, via **FFmpeg 9.0.2** (`C:\ffmpeg\bin`), e removem
  a pasta temporária ao final, inclusive em caso de erro. A análise por quadros
  pode deixar passar movimentos e acontecimentos intermediários — limitação
  reportada no resultado. **Transcrição de áudio não está implementada** (o
  pipeline preserva a possibilidade futura, sem prometer modelo disponível).
- Permissões mínimas: o `visual` só lê arquivos e usa as duas ferramentas de
  quadros; edição, shell e web estão negadas. Caminhos fora da pasta do projeto
  exigem aprovação do usuário. Não há envio automático de mídia ao Gemini nem a
  outros provedores; as ferramentas Gemini continuam alternativas manuais.
- O consumo concorre com os limites da assinatura ChatGPT Plus (janelas de uso,
  não ilimitado). **GPT-6.1 Sol não é usado para análise de mídia.**

### Ferramentas Gemini (alternativa manual, preservadas)

As ferramentas locais consultam `gemini-3.8-flash` pela Gemini Developer API
oficial e devolvem a análise em texto ao agente:

- `analisar_imagem(caminho, pergunta)`
- `analisar_video(caminho, pergunta)` — pede timestamps quando pertinentes.

Não há fallback automático entre as famílias: o Jarvis usa o Gemini somente
quando o usuário pedir explicitamente.

Os provedores, as integrações e as skills globais não são editados. As ferramentas
e o adaptador em `.opencode/` são preservados.

### Estado da verificação

- Verificação local do conjunto visual+quadros: **44/44 testes aprovados**
  (32 do adaptador Gemini + 12 novos, com FFprobe/FFmpeg simulados) e
  `typecheck` sem erros. Os testes não enviam mídia nem chamam serviços.
- **Pendente de teste real (requer autorização):** confirmar que `gpt-6-luna`
  responde pela conexão ChatGPT OAuth nesta instalação — o catálogo o lista com
  entrada de imagem, mas só `gpt-6.1-sol` tem uso comprovado nessa conexão.
  Se o Luna for recusado, o `visual` pode ser apontado para `gpt-6.1-terra`
  (mesma modalidade, custo maior). Também pendente: um teste real de extração
  de quadros com FFmpeg e do fluxo completo `visual` → read → limpar_quadros
  dentro de uma sessão do OpenCode.

## Credencial e cota

O adaptador lê **somente `GEMINI_API_KEY` do ambiente do processo**. Não usa `.env`,
arquivos de autenticação, `GOOGLE_API_KEY` ou argumentos de linha de comando como
alternativa. A chave não é gravada nem incluída nos erros retornados.

O catálogo e a documentação confirmaram o modelo e a existência de Free Tier,
mas **a cota gratuita deste projeto ainda precisa ser conferida no Google AI Studio**.
O código não determina o tier de faturamento nem garante gratuidade. Uma chamada
real pode ter custo se o projeto já estiver num plano pago. Nada aqui ativa ou
altera faturamento. Erros de cota são retornados sem mudar automaticamente de
modelo ou plano.

## Abrir na mesma sessão que possui a chave

Na janela do PowerShell em que `GEMINI_API_KEY` já está disponível, verifique
apenas a presença, sem imprimir seu valor:

```powershell
if ([string]::IsNullOrWhiteSpace($env:GEMINI_API_KEY)) { 'ausente' } else { 'presente' }
```

Nessa **mesma janela**, abra o projeto e selecione o coordenador apenas para a
sessão, sem alterar a configuração global:

```powershell
Set-Location -LiteralPath "C:\Users\Hugo Pierre\Jarvis"
opencode.cmd --model openai/gpt-6.1-sol --hostname 127.0.0.1 --port 4096
```

O processo filho herda a chave existente. Uma janela antiga do OpenCode não recebe
automaticamente variáveis adicionadas depois de sua inicialização: saia e abra
novamente a partir da janela correta. Use os lançadores `.cmd`; não é necessário
alterar a política de execução do Windows.

### Confirmar que as duas ferramentas foram carregadas, sem executá-las

Com o OpenCode acima aberto, execute em uma segunda janela do PowerShell:

```powershell
$diretorio = [Uri]::EscapeDataString('C:\Users\Hugo Pierre\Jarvis')
$ferramentas = Invoke-RestMethod -Uri "http://127.0.0.1:4096/experimental/tool/ids?directory=$diretorio"
$ferramentas | Where-Object { $_ -in @('analisar_imagem', 'analisar_video') }
```

O resultado esperado contém os dois nomes. Essa consulta é ao servidor **local**
do OpenCode, não chama o Gemini, não envia mídia e não precisa da chave do Google
nessa segunda janela. A rota foi conferida no SDK do OpenCode 1.19.5 instalado.
Se você usar outra porta ou autenticação já configurada no servidor local, use a
porta e as credenciais locais correspondentes; não envie a chave do Google.

Os arquivos `.opencode/tools/*.ts` usam `export default tool(...)`, de
`@opencode-ai/plugin`, com os nomes derivados dos arquivos. Reinicie o OpenCode
após adicionar ou alterar essas definições. O teste local de importação valida as
definições, mas não substitui essa verificação dentro da sessão do OpenCode.

## Validação e ciclo de vida

| Tipo | Formatos aceitos | Limite local por arquivo |
| --- | --- | --- |
| Imagem | `.png`, `.jpg`, `.jpeg`, `.webp` | 20.000.000 bytes (20 MB) |
| Vídeo | `.mp4`, `.mov`, `.webm` | 2.000.000.000 bytes (2 GB) |

São aceitos arquivos regulares locais, inclusive caminhos absolutos fora do
projeto. Caminhos relativos usam o diretório da sessão, não o diretório do
processo. URLs, arquivos vazios, formatos incompatíveis e cabeçalhos que não
correspondem à extensão são rejeitados antes do upload. A checagem de cabeçalho
exige uma marca de contêiner de vídeo reconhecida em arquivos MP4/MOV e
não decodifica a mídia inteira; o Google ainda pode rejeitar um arquivo corrompido
ou um codec não suportado. Não há conversão automática de formatos.

1. Valida o arquivo e a pergunta; lê a chave do ambiente.
2. Reserva um nome remoto exclusivo e faz upload pela Files API usando o SDK oficial.
3. Consulta o estado a cada 5 segundos até `ACTIVE`; `FAILED` encerra a análise.
4. Envia a referência remota e a pergunta ao `gemini-3.8-flash`, com até 8.192 tokens de saída.
5. Em `finally`, tenta excluir o arquivo remoto, inclusive após erro, timeout ou cancelamento.

Há um prazo total de **15 minutos**, um limite de **60 segundos por requisição
HTTP** para upload, consulta de estado e limpeza, **300 segundos para a chamada
de geração da análise** (prazo também comunicado ao servidor pelo cabeçalho
`X-Server-Timeout`) e um orçamento separado de **15 segundos para limpeza**, com
no máximo duas tentativas. O cancelamento do OpenCode é propagado ao transporte
HTTP; a limpeza usa um sinal independente. Chamadas de análise não têm repetição
automática.

Falhas são reportadas ao coordenador com um código seguro, a etapa e o status
HTTP quando disponíveis, no formato `[código: CONNECTION, etapa: geração,
HTTP 504]`.

Se a exclusão falhar, o texto/erro informa que a remoção não foi confirmada e
identifica o arquivo para uma tentativa manual. Queda do processo, falta de rede
ou conclusão do upload no servidor após uma desconexão impedem garantia absoluta
de remoção imediata. Um DELETE 404 após um upload cuja resposta final se perdeu
é tratado como inconclusivo: a limpeza tenta novamente e avisa se não conseguir
confirmar a exclusão. A Files API documenta expiração automática em 48 horas;
isso não substitui a limpeza explícita.

## Dependências e testes locais

Node >=22 é necessário. As dependências estão em `.opencode/node_modules/` e as
versões resolvidas em `.opencode/package-lock.json`. Para reinstalar dentro do
projeto, na pasta Jarvis:

```powershell
npm.cmd ci --prefix .opencode --cache .cache/npm --no-audit --no-fund
npm.cmd --prefix .opencode test
npm.cmd --prefix .opencode run typecheck
```

Os testes substituem o transporte HTTP do **SDK real** por um serviço em memória
e a credencial por um marcador fictício. Arquivos de teste ficam em `.cache/` e
são removidos ao terminar. As verificações incluem sucesso, referências remotas,
timestamps, validação, `FAILED`, timeouts, cancelamento durante upload/análise,
erros HTTP/rede, respostas vazias e falhas/novas tentativas de limpeza.

## Diagnóstico de falhas e estado da limpeza

Falhas informam a **etapa** (`validação`, `autenticação`, `upload`, `processamento`
ou `geração`) e o **status HTTP** quando existir (ex.: `[etapa: geração, HTTP 503]`).
Erros de rede local (sem resposta HTTP), indisponibilidade do serviço (HTTP 5xx)
e falhas internas do SDK (sem status) são classificados separadamente. A mensagem
nunca inclui a chave, cabeçalhos, URLs de upload com parâmetros nem respostas brutas.

O estado da limpeza é explícito: **nenhum upload foi iniciado** (nenhum byte chegou
ao servidor; não há exclusão a fazer), **exclusão confirmada** (resposta do DELETE
ou `404` conclusivo) ou **remoção não confirmada** (aviso com o nome do arquivo
para tentativa manual). Sucesso e falha reportam o estado alcançado.

Verificação local desta implementação: **44/44 testes aprovados** (32 do adaptador
Gemini + 12 do fluxo de quadros) e checagem
TypeScript (`typecheck`) sem erros. A revisão final incluiu regressões para
DELETE 404 durante finalização de upload e HEIF renomeado como vídeo.

**Nenhum teste envia arquivos ou faz inferência no Google.** Continuam pendentes
a conferência da cota/tier, o carregamento na sessão interativa e um teste real
autorizado de upload, análise e exclusão, após conferir a cota.

## Referências oficiais

- [Gemini 3.8 Flash](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash)
- [Preços](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.8-flash)
- [Cotas por projeto](https://aistudio.google.com/rate-limit)
- [Files API](https://ai.google.dev/gemini-api/docs/files)
- [Ferramentas locais no OpenCode V1](https://opencode.ai/docs/custom-tools/)

## Instalar em um PC novo (automatico)

- `INSTALAR-JARVIS.exe` (janela grafica) ou `INSTALAR-JARVIS.cmd` (console): rodar uma vez. O script `instalador\instalar.ps1` instala pelo winget o que faltar (Git, Python, Node.js, Rust, Build Tools C++, WebView2, FFmpeg, GitHub CLI), instala o OpenCode CLI, cria `voz\.venv` com `voz\requirements.txt`, roda `npm ci` em `.opencode` e `npm install` + `cargo build --release` em `desktop`, aponta o FFmpeg em `voz\config.json` e cria atalhos (Area de Trabalho + Iniciar com o Windows). Nao faz perguntas.
- O `.exe` pede UAC uma vez e mostra o progresso (11 etapas, barra + log). Ele leva o `instalar.ps1` embutido: se o projeto nao estiver junto, baixa o repositorio (privado - antes, `gh auth login`).
- Unico passo manual: entrar no OpenCode (`opencode auth login`) se `auth.json` nao existir. Log em `instalar.log` na raiz.
- Midia pesada do Estudio de video (`video bruto`, exportacoes, `.mp4`/`.wav`/`.mp3`) fica so local (fora do git).

