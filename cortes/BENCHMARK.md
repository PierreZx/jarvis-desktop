# Benchmark real — transcrição local

Medido nesta máquina, com áudio de fala sintetizada pt-BR de **323,4 s**,
`faster-whisper`, CPU `int8`, sem GPU.

| Modelo | beam | timestamps por palavra | Tempo | Velocidade | Palavras |
| --- | --- | --- | --- | --- | --- |
| `small` | 5 | sim | 351,9 s | 0,92× tempo real | 624 |
| `small` | 1 | não | 259,2 s | 1,25× | — |
| `base` | 1 | sim | 87,7 s | **3,69×** | 624 |
| `base` | 1 | não | 76,7 s | 4,22× | — |

## Conclusões

1. **`small` com beam 5 é inviável para vídeo longo** (90 min → ~1h40).
2. **`base` é ~4× mais rápido que `small` nesta CPU**, e o custo de manter os
   timestamps por palavra é pequeno (87,7 s vs 76,7 s).
3. Padrão do pipeline: `--model base --beam 1` com timestamps por palavra.
4. `--model small` fica para quando a qualidade do texto importa mais que o tempo
   (diferenças observadas: `base` escreveu "escodando"/"validi"; `small` acertou
   "valide antes de construir").

## Projeções com `base` (3,69× tempo real)

| Duração da fonte | Transcrição (aprox.) |
| --- | --- |
| 10 min | ~3 min |
| 60 min | ~16 min |
| 90 min | ~24 min |
| 4 h (live) | ~65 min |

Somam-se a isso: download (depende da rede), corte/encode (ffmpeg muito rápido,
~1–3 s por corte de 30 s) e QC (~2 s por corte).

## Máquina

- CPU: `base`/`small` em int8
- GPU: NVIDIA GTX 1050 Ti 4 GB (não usada; CUDA não configurado de propósito,
  para o pipeline ser reprodutível)
- ffmpeg 9.0.2, `libass` disponível

## Cenário sem fala

Vídeo só com música/SFX (Big Buck Bunny, 634 s) → 9 s de transcrição e **zero
palavras**: o VAD descarta tudo. Nesse caso o método por transcrição não serve;
usar detecção por picos de áudio/chat.
