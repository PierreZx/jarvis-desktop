# Checklist de verificação da página — interface de voz do Jarvis

Conferência visual manual (não substitui os testes automatizados).

## Simulador (sem OpenCode, sem microfone)

1. `cd voz` → `py -m backend.simulador`
2. Abrir `http://127.0.0.1:8788` no navegador.
3. Conferir pill "aguardando".
4. Digitar texto e clicar **Enviar**: pill deve passar por `pensando` e
   voltar como `texto`, com resposta `[simulação] ...` no chat.
5. Percorrer estados manualmente: `http://127.0.0.1:8788/sim/estado/ouvindo`
   (trocar o nome: `aguardando`, `pensando`, `falando`, `erro`, `permissao`).
   Em `permissao`, conferir os botões Permitir/Negar.
6. Fechar com Ctrl+C.

## Backend real (OpenCode de verdade, sem chamadas de modelo)

1. `voz\executar_voz.cmd`
2. Abrir `http://127.0.0.1:8787`.
3. O console deve mostrar o OpenCode em `127.0.0.1:4097` (iniciado ou
   reaproveitado).
4. **Com autorização explícita do usuário**: enviar uma mensagem de teste
   pelo campo de texto e conferir a resposta real do GLM no chat.

## Microfone real (requer STT instalado)

1. Abrir a página do backend real.
2. Segurar o botão do microfone, falar, soltar.
3. Estado `ouvindo` durante a gravação; transcrição deve aparecer e a
   mensagem partir automaticamente.
4. Conferir erros de transcrição na mensagem exibida.
