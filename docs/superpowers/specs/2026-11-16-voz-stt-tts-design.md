# Design — Voz do Jarvis: STT + TTS reais (fase 2)

Data: 2026-11-16 · Status: aprovado pelo Hugo na conversa

## Intenção e porquê

Completar o pipeline de voz do Jarvis: o backend (`voz/`) já tem servidor,
página com microfone push-to-talk, ponte com o OpenCode e estados em tempo
real — mas o STT e o TTS são esqueletos vazios (`NaoInstalado`). O Hugo quer
falar com o assistente e ouvir respostas, com "clima Jarvis" (voz calma,
grave, pausada — sem clonar o ator do filme).

## Decisões

- **TTS: Edge-TTS** (gratuito, sem chave, precisa de internet) — voz
  `pt-BR-AntonioNeural`, taxa levemente reduzida (`-5%`) para o tom calmo.
  Escolhido na conversa: qualidade neural >> Piper offline. Ressalva aceita:
  endpoint não-oficial da Microsoft; se um dia sair do ar, a troca é
  isolada em `pipeline.tts_sintetizar`.
- **STT: faster-whisper** (local, gratuito, modelo baixado na 1ª execução) —
  modelo `small`, `int8` em CPU, idioma fixo `pt`. Trocável em
  `pipeline.stt_transcrever`.
- **Entrega do áudio**: a rota `/api/falar` passa a devolver
  `{"ok": true, "url": "data:audio/mpeg;base64,..."}` — a página já toca
  `dados.url` (contrato existente). Sem arquivos temporários expostos.
- **Assinatura do STT**: passa a receber os bytes do WAV (o servidor chamava
  com um caminho fixo fictício `"em_memoria.wav"` — corrigido junto).
- **Fim da fala**: a página volta ao estado `aguardando` quando o áudio
  termina (`audioTTS.onended`).
- **Configuração**: `voz/config.json` ganha `tts_voz`, `tts_taxa`, `stt_modelo`.

## Não-objetivos (desta fase)

- Wake word ("Jarvis!" sem apertar nada) — futura, openWakeWord/Porcupine.
- Integração profunda olho/onda reagindo ao áudio — o desktop já consome os
  estados via 8787; reação fino ao som fica para depois.
- Voz em inglês britânico — as vozes PT-BR são o que entrega idioma + estilo.

## O que fica de fora para depois

Testes de UI no app desktop (cliques, hotkeys, bandeja) — pendência da
sessão 14/11, validação pelo Hugo em paralelo.
