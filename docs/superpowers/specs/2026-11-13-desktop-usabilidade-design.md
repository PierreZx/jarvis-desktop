# Design: usabilidade da janela Jarvis Desktop

## Intenção
Permitir posicionar, dimensionar, ocultar e restaurar a janela transparente sem
perder o olho clicável nem instalar dependências. Preservar a escolha localmente
e garantir recuperação pelo atalho global Ctrl+Alt+J.

## Abordagens consideradas
- **Tauri nativo + JSON local (escolhida):** comandos Rust para tamanho,
  posição, ocultar/restaurar e persistência em app-config-dir; alça dedicada de
  arraste e controles discretos na UI e bandeja. Reutiliza Tauri e serde já
  instalados, sem plugin novo.
- **Estado todo no frontend:** simplifica alguns controles, mas delega limites de
  monitor e persistência ao WebView; não oferece restauração confiável quando a
  janela está oculta.
- **Plugin de window-state:** poderia persistir geometria, mas exigiria nova
  dependência e não cobre os presets nem os controles solicitados; descartada.

## Escopo e comportamento
- Arraste somente por uma alça visível no modo interativo, fora da área do olho;
  clicar no olho continua abrindo o chat.
- Presets: Compacto 300x300, Normal 520x520, Grande 800x800.
- Posições: centro, inferior esquerdo/direito, lateral esquerda/direita; arrastar
  seleciona posição personalizada.
- UI e menu de bandeja oferecem tamanho, posição, ocultar e restaurar.
- Salvar preset, posição e dimensão em JSON dentro do diretório de configuração
  local do aplicativo. Limitar geometria à área de trabalho do monitor para que
  a janela continue recuperável.
- Ctrl+Alt+J mostra a janela se oculta e ativa interação; quando visível,
  mantém a alternância existente entre passivo e interativo.

## Não objetivos
Sem olho 3D, fallback automático, alteração do backend Python, dependências,
instalações, chamadas a modelos ou mudanças no sistema de agentes. Sem criar
instalador de release nesta etapa.

## Verificação
Testes unitários para dimensões de presets e clamp/posicionamento; `cargo test`,
`cargo check` e `npm.cmd run build`/execução local conforme disponibilidade.
Verificar ainda a lógica da UI e a persistência/recuperação pelo caminho local;
testes visuais interativos dependem de executar a janela no Windows.
