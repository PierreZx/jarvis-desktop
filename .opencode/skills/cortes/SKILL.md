---
name: cortes
description: Corta vídeos longos (YouTube, Twitch, Kick ou arquivo local) em clipes verticais 9:16 com legenda karaokê e áudio normalizado, usando o pipeline local em cortes/. Use quando o usuário pedir para cortar vídeo, achar os melhores trechos, gerar Shorts/Reels/TikTok, automatizar cortes de lives/podcasts, ou perguntar como funciona o pipeline de cortes da casa.
---

# Cortes verticais 9:16

Pipeline próprio, já instalado e testado nesta máquina. Tudo roda local: nada de
chave de API, nada de upload para nuvem.

## Onde está

| Item | Caminho |
| --- | --- |
| Pipeline | `C:\Users\Hugo Pierre\Jarvis\cortes\scripts\clip.py` |
| Python (venv) | `C:\Users\Hugo Pierre\Jarvis\cortes\.venv\Scripts\python.exe` |
| Trabalho (intermediários) | `cortes\trabalho\` |
| Saída final | `cortes\saida\` |
| Subagente especialista | `.opencode\agent\cortes.md` |
| Benchmarks | `cortes\BENCHMARK.md` |

## Primeiro passo sempre

```powershell
& "C:\Users\Hugo Pierre\Jarvis\cortes\.venv\Scripts\python.exe" "C:\Users\Hugo Pierre\Jarvis\cortes\scripts\clip.py" doctor
```

Se o resultado não for `PRONTO`, resolva antes de qualquer outra coisa.

## Comando único

```powershell
& "C:\Users\Hugo Pierre\Jarvis\cortes\.venv\Scripts\python.exe" "C:\Users\Hugo Pierre\Jarvis\cortes\scripts\clip.py" auto "<url ou arquivo>" --num 3 --out "cortes\saida" --work "cortes\trabalho"
```

Etapas internas: fetch → transcribe → candidates → clips → cut → qc.
Cada etapa também roda isolada (útil para corrigir só uma parte):

```powershell
clip.py fetch "URL" --dir cortes\trabalho --max-res 720
clip.py transcribe cortes\trabalho\source.mp4 --out cortes\trabalho\transcript.json --model base --lang pt
clip.py candidates --transcript cortes\trabalho\transcript.json --top 12
clip.py cut --video cortes\trabalho\source.mp4 --clips cortes\trabalho\clips.json --transcript cortes\trabalho\transcript.json --out cortes\saida --reframe face
clip.py qc cortes\saida --out cortes\saida\qc.json
```

## Escolha dos trechos (a etapa que exige julgamento)

O `candidates.json` traz janelas já alinhadas a frases inteiras, com score
heurístico 0–100 e detalhamento (`hook`, `density`, `emotion`, `pace`, `arc`,
`clean`, `length`). O score é um ponto de partida, **não a decisão**.

Ao selecionar, aplique:

1. **Autocontido** — quem nunca viu o vídeo entende. Se a janela começa com
   "isso", "ele", "aí", o referente tem que estar dentro do corte.
2. **Gancho nos 3 primeiros segundos** — a primeira frase é a promessa.
3. **Payoff dentro** — a ideia fecha antes do fim; nunca cortar no meio.
4. **Sem lixo** — aquecimento, pedido de like, patrocínio, tangente, repetição.
5. **Diversidade** — nada de dois cortes do mesmo assunto.
6. **Duração** 25–55 s como alvo; 15–70 s como limite duro.

Escreva a seleção em `clips.json`:

```json
{"clips":[{"id":1,"start":132.4,"end":171.0,"titulo":"o erro que custou 50 mil"}]}
```

## Template visual opcional (`edit`)

O `clips.json` antigo continua válido. Para edição visual, use o mesmo JSON em
`cut --clips` ou `auto --clips`, adicionando `edit` por clipe:

```json
{"clips":[{"id":1,"start":132.4,"end":171,"titulo":"gancho curto","edit":{"caption_style":"gaming","callouts":[{"text":"DESTAQUE","start":1,"end":3,"style":"impact","x":0.5,"y":0.42}],"images":[{"path":"../referencias/assets/apoio.png","start":6,"end":10,"x":0.5,"y":0.2,"width":0.3}]}}]}
```

1. Escolha editorialmente o preset: `classic` (padrão branco/amarelo), `gaming`
   (amarelo/laranja), `clean` (branco/ciano), `humor` (amarelo/rosa, impact maior).
   Não há inferência automática de humor/assunto. Tamanho/margem de legenda ainda
   são controlados por `--caption-size`/`--caption-margin`.
2. Callouts exigem texto não vazio, `start/end` e `style` (`impact` grande ou
   `label` com fundo); `x/y` opcionais, padrão `0.5/0.42`. Funcionam sem transcript;
   `--captions none` desliga apenas a legenda da transcrição, não esses textos.
3. Use só PNG estático local fornecido/autorizado (não APNG/vídeo/áudio).
   Caminhos são absolutos ou **relativos à pasta de clips.json**. Exemplo para
   JSON em `cortes/trabalho`: `../referencias/assets/apoio.png`. Imagens exigem
   `path/start/end/x/y/width`, com `opacity` opcional (padrão `1`).
4. Tempos são relativos ao clipe, finitos, `0 <= start < end <= duração`.
   `x/y` são pontos centrais normalizados em `[0,1]`, `width` em `(0,1]` da
   largura final e `opacity` em `[0,1]`. Preserve proporção e revise clipping nas
   bordas. Ordem: reframe, logo, imagens, legendas/callouts.
5. Logo é opcional. Adicione a `edit` somente se houver asset real fornecido:
   `"logo":{"path":"../referencias/assets/logo.png"}`; defaults
   `x=0.88,y=0.08,width=0.12,opacity=0.85`, pelo clipe inteiro. Sem logo em
   `cortes/referencias/assets`, omita o campo e registre **sem logo fornecido**.
   Nunca invente marca nem use placeholder. Campos/paths inválidos param o lote
   antes do FFmpeg; corrija a receita. Não envie tags ASS, apenas texto literal.
6. Áudio de inputs visuais é desativado; somente áudio-fonte (`0:a?` com overlays)
   passa pelo loudnorm e QC existentes. Nenhuma faixa é inventada se não houver.
7. Rode `qc` e revise visualmente contexto, nomes/números, legibilidade, safe
   zones, rostos e timing. QC técnico não substitui assistir ao vídeo. Registre
   escolhas/ausência de logo/limitações na entrega; a receita normalizada também
   fica no manifest quando `edit` foi informado. Schema e comandos de testes
   unitários/render sintético sem downloads: `cortes/README.md`.

## O que o pipeline garante

- Corte com bordas em frase inteira e handles (não corta no meio da sílaba).
- 1080x1920, SAR 1:1, H.264, faststart.
- Legendas karaokê em grupos de 3 palavras, margem padrão de 260 px; sem `edit`,
  branco com palavra ativa em amarelo (com `edit`, cores do preset escolhido).
- Áudio normalizado a −14 LUFS / −1.5 dBTP.
- QC automático: resolução, duração, presença de áudio e loudness.

## Falhas conhecidas e o que fazer

| Sintoma | Causa | Saída |
| --- | --- | --- |
| `403 Forbidden` no download | URL de formato HLS/M3U8 + seções | baixar inteiro com `--max-res 480` |
| `Requested format is not available` | seletor rígido | usar `-S res:<altura>` (o script já faz) |
| vídeo privado / membros / idade | trava da plataforma | informar; não há contorno |
| `nenhum rosto detectado` | Haar cascade não achou face frontal | enquadramento central, avisar |
| transcrição vazia ou repetitiva | fala esparsa, música, gameplay sem comentário | avisar que o método é frágil |
| `faster_whisper` quebrado | PyAV mudou assinatura | o script já decodifica via ffmpeg; não regredir |

## Custos e limites reais

- Sem custo de API. Custo = tempo de CPU.
- Transcrição em CPU int8 com `base`: ~3,7× tempo real medido nesta máquina
  (90 min → ~24 min). `small` é ~4× mais lento. Números em `cortes\BENCHMARK.md`.
- Primeiro `transcribe` baixa o modelo (`base` ~145 MB; `small` ~500 MB) no cache do
  Hugging Face.
- Não há publicação automática: os arquivos saem prontos, o upload é manual.

## Regra de ouro

Nunca afirmar sucesso sem `qc`. Reportar caminho, duração, resolução e o que
merece revisão humana.
