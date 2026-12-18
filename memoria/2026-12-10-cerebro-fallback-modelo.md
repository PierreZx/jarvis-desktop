---
data: 2026-12-10
origem: conversa com o usuário (sessão do OpenCode)
status: vigente
---

# Cérebro do Jarvis e fallback de modelo

O usuário exige que o Jarvis nunca fique sem "cérebro". Regras permanentes:

- O cérebro principal roda sempre em modelo gratuito.
- Se o modelo bater no limite, trocar automaticamente para o próximo modelo
  gratuito, na mesma sessão, preservando o contexto, e avisar o usuário.
- Se um subagente pago ficar sem cota, o Jarvis continua sozinho ou usa um
  subagente gratuito (`general`); nunca parar.
- Preferência por modelos gratuitos; nunca contratar serviços nem contornar
  limites.

Implementação: `.opencode/plugin/cerebro-fallback.js`, lista em
`cerebro/modelos.json`, seção equivalente no prompt `.opencode/agent/jarvis.md`.
