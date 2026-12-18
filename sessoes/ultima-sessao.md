# Última sessão — resumo

Data: 2026-12-17 (sessão 3) — Curta 3D do Vasco entregue + auto-commit no GitHub + instalador automático.

- Vasco 2016: `Estúdio de vídeo com IA/exportação/vasco-carioca-2016/vasco-carioca-2016.mp4`
  (36,0 s, 1080x1920, 30 fps, 30,2 MB, -15,0 LUFS, voz fixa Gemini `pt-br-storyteller-10`). GUARDAR:
  o usuário vai pedir ajustes mais pra frente. Projeto em `projetos/vasco-carioca-2016/`,
  roteiro em `roteiros/vasco-carioca-2016.md`, textos em `...-publicacao.txt`.
- GitHub `PierreZx/jarvis-desktop`: commit `1f839c9` (tudo: skills, cerebro, voz, cortes, estúdio,
  programas) e `b2327df` (instalador). Mídia pesada do estúdio ficou fora do git
  (`Estúdio de vídeo com IA/**/*.{mp4,wav,mp3,mov,webm}` e `.hyperframes/` no .gitignore; 89,5 MB no repo).
  Lição: GitHub rejeita arquivo >100 MB (vídeo bruto do Lexus, 137 MB) — push só depois de tirar.
- Instalador novo: `instalador/instalar.ps1` (11 etapas, sem perguntas, winget silencioso; eleva UAC;
  sai com marcadores `##PROGRESSO n total texto` / `##FIM ok|erro`; UTF-8 com BOM — PS 5.1 exige),
  `INSTALAR-JARVIS.cmd` (wrapper), `INSTALAR-JARVIS.exe` (WinForms, csc .NET Framework 4,
  manifest requireAdministrator, script embutido como recurso `instalar.ps1`). Testado com stub via UIA.
- Outros: `voz/requirements.txt` criado (pip freeze); `.opencode/package.json`, `package-lock.json` e
  `lib/*.ts` voltaram a ser versionados (instalador roda `npm ci`); `.opencode/.gitignore` só `node_modules`.
- Pendente: usuário assistir o Vasco; ajustes do vídeo depois; testar o instalador num PC limpo.
