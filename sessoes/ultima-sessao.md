# Última sessão — resumo

Data: 2026-12-17 (sessão 3) — Curta 3D "Como era o mundo quando o Vasco ganhou seu último título" (estilo Zack D. Films).

- Projeto: `Estúdio de vídeo com IA/projetos/vasco-carioca-2016/` — engine da skill `zach-d-films` (three.js,
  canvas 720x1280), `src/shots.js` (12 shots), `src/props2.js` (troféu, bola, celular, calendário, argolas,
  globo, ovo, vitrine, tufo), outfit `fan` em `src/human.js` (camisa branca + cruz de malta).
- Entrega: `Estúdio de vídeo com IA/exportação/vasco-carioca-2016/vasco-carioca-2016.mp4`
  (1080x1920, 30 fps, 36,0 s, 30,2 MB, -15,0 LUFS, TP -1,5 dB); textos em `...-publicacao.txt`;
  roteiro/fatos em `roteiros/vasco-carioca-2016.md`.
- Narração: voz fixa do estúdio (Gemini TTS `pt-br-storyteller-10`) via `gerar_narracao.py` → 28,8 s;
  encaixada na linha do tempo pelos trechos de fala (`audio/vo-final.wav`, 36 s). A provisória foi
  edge-tts `pt-BR-AntonioNeural` (35,1 s) — só para derivar palavras/tempos (`nar.py`, `captions_gen.py`).
- Chave `GEMINI_API_KEY` agora fixada na variável de ambiente do usuário (pedido do usuário; nunca em arquivo).
- Render: `$env:GL=swiftshader; node render.mjs video silent.mp4 30` (~42 min, ~2,2 s/frame; log só no fim) →
  mux ffmpeg scale 1080:1920, crf17, loudnorm I=-14, aac 192k, `-shortest`.
- Lições: `Select-Object -Last` no comando em background esconde o progresso (log só aparece no fim);
  FADES = dip [a,b,c,d], fade final precisa de c=d=duração; ikArm não alcança alvo acima de ~0,5 m do ombro;
  câmera `fov 34` a 3 m mostra ~1,8 m de altura — deixa ~0,5 m livre para a legenda.
- Pendente: usuário assistir; próximo tema a definir.
