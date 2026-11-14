# Continuidade entre sessões

Política definida neste projeto para retomar trabalho sem carregar históricos
grandes nem gastar tokens além do necessário.

## O arquivo

`sessoes/ultima-sessao.md` — **um único resumo, sempre sobrescrito**. Não há
acúmulo de resumos: o arquivo mais recente substitui o anterior por completo.

## Formato

```markdown
# Estado da última sessão

Atualizado em: AAAA-MM-DD

## O que foi feito
- (máximo ~5 itens, uma linha cada)

## Decisões e contexto relevante
- (o que a próxima sessão precisa saber para não refazer trabalho)

## Pendências e próximos passos
- (o que ficou em aberto)
```

Limite prático: **15 linhas de conteúdo**. Se não couber em 15 linhas, é sinal
de que há pendências demais — listar as essenciais e apontar para os arquivos
do projeto que contêm o detalhe (em vez de copiá-los).

## Regras operacionais

1. **Escrever** — ao fim de uma sessão com trabalho substancial (multi-etapas,
   decisão arquitetural, implementação), o Jarvis propõe ou atualiza o resumo;
   o usuário pode pedir a atualização a qualquer momento.
2. **Ler** — no início de uma sessão em que houver chance de continuidade
   ("continua", "retomando", referência a trabalho anterior), o Jarvis lê este
   único arquivo. Sessões novas de assunto próprio não precisam lê-lo.
3. **Nunca é fonte de memória pessoal** — preferências e fatos do usuário moram
   em `memoria/` (ver o README dessa pasta). Este arquivo é apenas contexto de
   trabalho, dispensável.
