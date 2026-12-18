# Cérebro do Jarvis — como funciona

Este diretório guarda a política de continuidade do "cérebro" (o modelo de IA
principal) do Jarvis.

## Regra permanente

- O Jarvis roda **sempre em modelo gratuito** (`opencode/*-free`).
- Se o modelo em uso bater no limite (429 / quota / rate limit / provedor
  sobrecarregado), o cérebro **não morre**: ele troca automaticamente para o
  próximo modelo gratuito da lista, na **mesma sessão** (todo o histórico
  continua), e avisa no topo da tela.
- Ao abrir uma sessão nova, o Jarvis já começa no modelo preferido.
- Se um subagente pago (`programador`, `visual`) ficar sem cota, o Jarvis
  reenvia a tarefa de código ao subagente `programador-livre` (gratuito,
  `deepseek-v4.1-flash-free`); se ele também falhar, continua sozinho ou usa o
  `general` (gratuito).

## Lista de modelos

A ordem de troca fica em `modelos.json` e também embutida em
`.opencode/plugin/cerebro-fallback.js`. Para mudar a prioridade, edite os dois.

Ver os modelos gratuitos disponíveis a qualquer momento:

    opencode models opencode

## O que está implementado

- `opencode.json` -> modelo padrão e modelo pequeno em `deepseek-v4.1-flash-free`.
- `.opencode/agent/jarvis.md` -> cérebro principal no modelo gratuito.
- `.opencode/plugin/cerebro-fallback.js` -> troca automática em caso de limite.
- `.opencode/agent/programador-livre.md` -> programador de reserva gratuito para
  quando o `programador` pago (Sol) estiver sem cota.

## Limite honesto

A troca automática depende do evento de erro do opencode (`session.error` com
código/quota). O plugin é defensivo: se algo não cooperar, ele não quebra o
opencode — no pior caso, mostra um aviso para trocar o modelo manualmente (Tab).
O histórico da sessão fica salvo em disco, então nenhum contexto se perde mesmo
que a troca automática não dispare.
