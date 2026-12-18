# Design — Conversa por voz no olho (wake word) + visuais reativos + latência

Data: 2026-11-16 · Status: aprovado pelo Hugo na conversa
Fase anterior: `2026-11-16-voz-stt-tts-design.md` (STT/TTS reais — concluída e testada)

## Intenção e porquê

Hugo quer conversar com o Jarvis **sem segurar botão**: a conversa por voz
acontece na área do olho/onda; ao abrir o chat, volta ao modo digitação.
O Jarvis deve "acordar" quando ouvir "Jarvis" e responder falando, com
olho e ondas pulsando **no tom real da fala** (nível de áudio, não fake).
Respostas estão demorando demais — otimizar.

## Fluxo aprovado (palavras do Hugo, estruturado)

1. Microfone sempre aberto (quando o chat está fechado). Cada fala detectada
   é transcrita localmente (Whisper).
2. Transcrição contém "jarvis"?
   - **Com comando junto** ("Jarvis, que horas são?") → o resto da frase é o
     comando; sem confirmação.
   - **Só o nome** → Jarvis fala: "Oi, senhor. É comigo?" e espera até ~10 s.
     - Afirmativo (sim/claro/pode/beleza…) → fala "Estou escutando, senhor."
       e a próxima fala é o comando.
     - Negativo (não/depois/cancela/para) → fala "Certo." e volta ao silêncio.
     - Silêncio → volta ao silêncio sem falar.
3. Comando → `/api/mensagem` → resposta **falada** (e mostrada como legenda
   discreta na área do olho; registrada no histórico do chat sem abri-lo).
4. **Chat aberto**: escuta contínua pausada; digitação como hoje, respostas
   só em texto (sem TTS em turnos digitados).
5. Durante a fala do Jarvis, o microfone pausa (não se auto-ouvir);
   `echoCancellation: true` na captura.

## Bugs descobertos no teste real (corrigir nesta fase)

- **Transcrição duplicada**: o mesmo texto entra 2× (resposta do
  `POST /api/audio` + broadcast SSE `estado texto {transcricao}`). O app
  desktop não tem a trava `ultimaFalaUsuario` no caminho do áudio. Corrigir
  no desktop e espelhar em `voz/interface`.
- **TTS mudo no desktop**: `falar()` em `desktop/ui/app.js` chama
  `/api/falar` e descarta a `url` devolvida; não existe elemento de áudio.
  Corrigir: tocar o data URI e voltar ao estado `aguardando` no fim.
- **Agente nega ter voz**: `.opencode/agent/jarvis.md` ainda diz que voz é
  "futura". Atualizar a seção: o Jarvis TEM voz; mensagens de voz chegam
  marcadas; respostas a turnos de voz em prosa curta falável (1–3 frases),
  sem listas/markdown.

## Decisões técnicas (minhas, aprovadas implicitamente)

- **Wake word via STT local** (transcreve e procura "jarvis"): sem
  dependência nova, 100% local, reaproveita o pipeline. Descartados:
  openWakeWord/Porcupine (dependência/modelo/chave).
- **Lógica de conversa no cliente desktop** (JS), rotas do backend intactas:
  menor risco; estados existentes reutilizados (ouvindo/pensando/falando).
- **VAD no WebView**: Web Audio API (`AnalyserNode`, RMS com histerese) +
  `MediaRecorder` para capturar a fala; silêncio ~1,2 s encerra a fala.
- **Visuais reativos**: `MediaElementSource` + `AnalyserNode` do áudio TTS →
  nível 0..1 (~20 Hz, throttle 50 ms) via evento Tauri `jarvis:fala`
  para a janela `onda` e uso local na pupila; olho e onda escalam
  amplitude/glow com o nível e decaem suave (lerp). Fallback: pulso
  senoidal no estado `falando` se o Web Audio falhar.
- **Latência**: STT `base` + `beam_size=1` + `condition_on_previous_text=False`
  + `vad_filter=True` (alvo: fala de 5 s transcrita em <3 s na CPU;
  `small` continua disponível no config). Mensagens de voz prefixadas
  p/ o agente responder curto. TTS segue como está (~1–2 s).

## Não-objetivos

- Wake word dedicado, streaming de TTS, identificação de interlocutor,
  resposta falada em turnos digitados.

## Restrições

- Tudo gratuito; TTS é o único passo que usa internet.
- Rust (`main.rs`) não deve precisar mudar: `post_bytes`/`get_api`/eventos
  `jarvis:*` já cobrem. Se precisar, mudar o mínimo e justificar.
- Backend roda no venv `voz\.venv` (Python 3.13); porta 8787.
