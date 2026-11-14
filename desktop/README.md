# Jarvis Desktop — casca Tauri (olho transparente)

Casca desktop para o Jarvis: janela **transparente, sem bordas, sempre no topo**
sobre a área de trabalho do Windows, com o olho de partículas (Canvas 2D).
O backend Python em `voz/` permanece intocado — esta pasta só consome a API
dele pela ponte HTTP local em Rust.

## Papel de cada parte

| Caminho | Papel |
|---|---|
| `ui/index.html`, `ui/olho.js`, `ui/app.js`, `ui/estilos.css` | Interface: olho de partículas, painel de chat, estados |
| `src-tauri/src/main.rs` | Ponte HTTP local (Rust puro) para o backend + SSE + modo passivo/interativo + bandeja + atalho global |
| `src-tauri/tauri.conf.json` | Janela transparente, sem borda, sempre no topo, CSP restrito |
| `src-tauri/capabilities/default.json` | Permissões mínimas (só `core:default`) |

A comunicação do WebView com o backend é **toda via IPC com a ponte Rust**
(`get_api`, `post_api`, `post_bytes`) — o WebView não tem acesso à rede, e o
backend não precisou receber cabeçalhos CORS.

## Requisitos (verificados em 2026-11-13)

| Requisito | Estado |
|---|---|
| Node.js ≥ 18 | Instalado (v26.13.0) |
| WebView2 Runtime | Instalado (157.0.4341.46) |
| Rust (rustup + stable-msvc) | Instalado (rustc/cargo 1.100.0) |
| MSVC Build Tools + Windows SDK | Instalado (MSVC 14.44; SDK 10.0.26100) |
| Tauri CLI | Instalado localmente (2.12.4, via npm em `desktop/`) |

## Instalação (uma vez, quando autorizado)

1. **Rustup** — https://win.rustup.rs (gratuito, MIT/Apache-2.0, ~1,5 GB):
   instalar e selecionar `stable-msvc` (padrão).
2. **Visual Studio 2022 Build Tools** — https://visualstudio.microsoft.com/pt-br/downloads/
   (gratuito, licença da Microsoft): workload
   "Desenvolvimento de desktop com C++" + Windows 11 SDK (~6–8 GB).
3. **Tauri CLI** — já padronizada **localmente nesta pasta** via npm
   (`package.json` → `@tauri-apps/cli`); instalar com `npm.cmd install`
   dentro de `desktop/`. Não usar `cargo tauri` (não há CLI Rust instalada).

## Executar

Todos os comandos da casca partem de `desktop/`, sempre com a CLI npm local.

Backend simulado (sem OpenCode, sem chamadas a modelos — ideal para o
primeiro teste visual), em uma janela do PowerShell na pasta `voz`:

```powershell
py -m backend.simulador
```

Estados de teste: `http://127.0.0.1:8788/sim/<estado>` (aguardando, ouvindo,
pensando, texto, falando, erro, permissao).

Backend real, na pasta `voz` (usa o OpenCode local na porta 4097):

```powershell
py -m backend.servidor
```

Casca, em outra janela, na pasta `desktop`:

```powershell
npm.cmd run dev
```

Para apontar a casca ao simulador (porta 8788), antes do `npm.cmd run dev`:

```powershell
$env:JARVIS_BACKEND_PORTA = "8788"
```

Build de release (binário final): `npm.cmd run build`.

## Controles da janela

- Pressione `Ctrl+Alt+J` para alternar entre modo passivo e interativo; se a
  janela estiver oculta, o atalho a restaura já em modo interativo.
- No modo interativo, use a barra discreta no topo: alça `⠿` para arrastar,
  seletores de tamanho/posição e `×` para ocultar.
- Na bandeja do Windows também há opções de alternar/restaurar/ocultar, os três
  tamanhos e as cinco posições. `Sair` encerra o aplicativo.
- Preferências ficam em `jarvis-window.json`, dentro do diretório de
  configuração local do aplicativo. Posições fora da área útil são ajustadas
  para manter a janela acessível.

## Checklist do primeiro teste

1. Papel de parede visível atrás do olho (transparência real).
2. Clique na área do olho passa para o desktop (modo passivo inicial).
3. `Ctrl+Alt+J` ou ícone na bandeja alterna para interativo; chat aparece.
4. `Nova sessão`/mensagem no simulador: resposta simulada chega e o olho
   reage (pensando → texto).
5. Ao ficar 20 s sem interação, a janela volta ao modo passivo sozinha.
6. Bandeja → Sair encerra.
