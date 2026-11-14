# Casca desktop do Jarvis — janela transparente com o olho de partículas

Data: 2026-11-13 · Status: aprovado pelo usuário (Tauri 2 confirmado)

## Intenção e porquê

O protótipo web/localhost provou a base funcional, mas o objetivo real é uma
**janela flutuante transparente sobre a área de trabalho do Windows**, com um
olho de partículas azul como único elemento visual em repouso — que reage ao
Jarvis (estados e fala) e se transforma no painel de chat quando necessário,
sem abrir navegador.

## Metas, não-metas e anti-metas

- **Meta v1**: shell mínimo funcional — transparência real, clique-através,
  olho Canvas 2D, contrato de estados existente, recuperação de interação
  garantida (atalho global + bandeja).
- **Não-meta (por enquanto)**: arte final 3D, WebGL, partículas por GPU,
  voz (STT/TTS continuam como estão no backend).
- **Anti-metas**: tocar no backend/agentes/memória/ferramentas; chamadas
  pagas; permissões amplas no WebView; comunicação fora de 127.0.0.1.

## Restrições impostas pelo usuário

1. Backend Python, integração OpenCode, memória e agentes preservados.
2. Nada instalado sem informação prévia (fonte, custo, licença, espaço).
3. Interface nova em pasta separada; protótipo web mantido como referência.
4. Sem chamadas reais a modelos na fase de teste; sem mudanças globais.

## Abordagens consideradas

| Opção | Transparência | Clique-através | Instalação | Veredito |
|---|---|---|---|---|
| **Tauri 2** (Rust + WebView2) | Nativa | Nativa (`set_ignore_cursor_events`) | Rust ~1,5 GB + Build Tools ~6–8 GB | **Escolhida** |
| pywebview | Parcial | Não suportado | pip, mínima | Descartada: sem clique-através |
| Electron | Boa | Boa | ~200–300 MB de deps | Descartada: pesada |

Decisão do usuário: **Tauri 2** (2026-11-13). WebView2 já presente
(157.0.4341.46); Node v26.13.0 presente; faltam Rust e MSVC Build Tools
(a instalar sob autorização).

## Arquitetura escolhida

- **Janela**: Tauri 2 — `transparent: true`, `decorations: false`,
  `alwaysOnTop: true`, `skipTaskbar: true`, 520×520, sem sombra.
- **Ponte HTTP em Rust puro** (`desktop/src-tauri/src/main.rs`): TcpStream da
  biblioteca padrão fala com 127.0.0.1:8787 (POST JSON, POST bytes e SSE
  streaming com reconexão automática). Motivo: o backend não envia CORS e
  **não foi alterado**; o WebView não tem acesso à rede (CSP restrito,
  capabilities só `core:default`).
- **Eventos**: thread Rust assina `/api/eventos` (SSE) e emite
  `jarvis:estado` para a janela; `jarvis:modo` espelha o modo atual.
- **Modos**: inicial **passivo** (clique-através, desktop clicável);
  interativo via `Ctrl+Alt+J` (atalho global), ícone na bandeja (alternar/sair)
  ou abertura do chat pela interface; retorno automático ao passivo após
  20 s de inatividade.
- **Olho (Canvas 2D)**: ~340 partículas (contorno de olho + íris + mar),
  sprites de brilho pré-renderizados, DPR limitado a 1,5, crossfade de tom.
  Estados mapeiam para giro/pulso/ondulação/tom:
  aguardando, ouvindo, pensando, texto, falando, permissao, erro (+ chat).
- **Ícones**: gerados localmente (System.Drawing), regeneráveis depois com
  `cargo tauri icon`.

## Reaproveitado sem alteração

`voz/backend/*` (servidor, bus, estados, pipeline, ouvinte, cliente OpenCode,
simulador), `voz/config.json`, testes Python e TS, protótipo web
(`voz/interface/`) mantido como alternativa de teste.

## Substituído

A página web como interface final — vira a interface nova em `desktop/ui/`,
consumindo os mesmos endpoints por meio da ponte Rust.

## Deixado para o implementador / pendências

- Instalação de Rust + Build Tools + Tauri CLI (aguarda autorização).
- `cargo tauri dev` e o checklist do primeiro teste (desktop/README.md).
- Microfone no WebView2: permissão pendente de verificação real (a UI trata
  a falha com aviso claro; digitação funciona independente).
- Reação fina ao áudio do TTS (AnalyserNode) fica para depois do primeiro
  teste, junto com a arte final.
