# Memória persistente do Jarvis

Política definida neste projeto. A pasta `memoria/` guarda **somente
informações que o usuário pedir explicitamente para lembrar**. O Jarvis nunca
grava automaticamente, nunca infere preferências não declaradas e nunca inventa
lembranças: usa apenas o que está de fato gravado aqui.

## Formato dos registros

Um arquivo por tema, nomeado `AAAA-MM-DD-tema.md` (data do primeiro registro).
Cada arquivo tem um cabeçalho fixo e o conteúdo em linguagem natural:

```markdown
---
data: 2026-11-13
origem: conversa com o usuário (sessão do OpenCode)
status: vigente
---

# Tema

Informação registrada a pedido do usuário.
```

- **data** — dia do registro original.
- **origem** — de onde veio (conversa, documento, e-mail indicado, arquivo).
- **status** — `vigente` ou `substituído em AAAA-MM-DD`.

## Regras operacionais

1. **Registrar** — somente por pedido do usuário ("lembre que...", "guarde
   isso"). Ao registrar, confirmar em uma frase o que foi salvo.
2. **Corrigir** — atualiza o arquivo; a informação anterior **não é apagada**:
   vai para o fim do arquivo em uma seção `## Histórico` com a data da troca
   (modelo do Dodaios: o fato antigo é fechado com data, não sobrescrito
   silenciosamente) e o cabeçalho ganha `status: vigente` com a nova data.
3. **Esquecer** — remove o arquivo e confirma ao usuário o que foi removido.
4. **Consultar** — listar os arquivos e ler somente os relevantes à conversa;
   evitar carregar a pasta inteira em contextos longos (economia de tokens).

## Proteção de credenciais

**Nunca gravar** nesta pasta: senhas, chaves de API, tokens, números de
cartão, códigos de recuperação ou equivalentes. Se o usuário pedir, explicar a
regra e recusar; se for útil, registrar apenas uma **referência sem o valor**
(onde a credencial mora, ex.: "chave do Gemini fica no ambiente do processo").

## Arquivo modelo

Ao criar um registro, use o formato acima. Nenhum registro deve ser criado
sem pedido do usuário.
