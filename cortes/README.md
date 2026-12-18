# Cortes — fábrica local de clipes verticais

Transforma vídeo longo (YouTube, Twitch, Kick ou arquivo local) em clipes
**1080x1920** com legenda karaokê queimada e áudio normalizado. Roda 100% na
máquina: sem chave de API, sem upload, sem mensalidade.

## Status

Testado de ponta a ponta nesta máquina: download do YouTube, transcrição,
seleção de trechos, corte, reenquadramento, legenda, normalização e QC.
Verificações reais estão registradas em `BENCHMARK.md` e `final_saida/qc.json`.

## Uso

```powershell
$py = "C:\Users\Hugo Pierre\Jarvis\cortes\.venv\Scripts\python.exe"
$clip = "C:\Users\Hugo Pierre\Jarvis\cortes\scripts\clip.py"

& $py $clip doctor
& $py $clip auto "https://youtu.be/VIDEO" --num 3
```

Resultado em `saida\`: MP4s, `manifest.json` (metadados de cada corte) e `qc.json`.

### Etapas isoladas

```powershell
& $py $clip fetch "URL" --dir trabalho --max-res 720
& $py $clip transcribe trabalho\source.mp4 --out trabalho\transcript.json --model base --lang pt
& $py $clip candidates --transcript trabalho\transcript.json --top 12
& $py $clip cut --video trabalho\source.mp4 --clips trabalho\clips.json --transcript trabalho\transcript.json --out saida
& $py $clip qc saida --out saida\qc.json
```

`clips.json` é o ponto onde entra julgamento (humano ou agente):

```json
{"clips":[{"id":1,"start":132.4,"end":171.0,"titulo":"gancho curto"}]}
```

### Receita visual opcional por clipe

O formato acima continua válido: sem `edit`, mantém o visual branco/amarelo,
os parâmetros de legenda da CLI e o caminho FFmpeg legado (`-vf`, sem overlays).
`cut --clips` e `auto --clips` aceitam o mesmo objeto opcional `edit`:

```json
{
  "clips": [{
    "id": 1, "start": 132.4, "end": 171.0, "titulo": "gancho curto",
    "edit": {
      "caption_style": "gaming",
      "logo": {"path": "assets/logo.png", "x": 0.88, "y": 0.08, "width": 0.12, "opacity": 0.85},
      "callouts": [
        {"text": "DESTAQUE", "start": 1.0, "end": 3.0, "style": "impact", "x": 0.5, "y": 0.42},
        {"text": "Contexto", "start": 4.0, "end": 6.0, "style": "label"}
      ],
      "images": [
        {"path": "assets/apoio.png", "start": 6.0, "end": 10.0, "x": 0.5, "y": 0.2, "width": 0.3}
      ]
    }
  }]
}
```

**Logo não é obrigatório.** Remova `logo` (ou use `null`) se não houver um
asset real fornecido pelo usuário; nunca invente marca nem use a fixture de
teste como marca final. Não há busca automática por logo. Prefira guardar assets
fornecidos em `cortes/referencias/assets`. O exemplo pressupõe uma pasta `assets`
ao lado de `clips.json`; para um JSON em `cortes/trabalho`, um caminho como
`../referencias/assets/logo.png` aponta para essa pasta recomendada.

| Preset explícito | Aparência |
| --- | --- |
| `classic` (padrão) | Branco, palavra ativa amarela, contorno legado |
| `gaming` | Amarelo, palavra ativa laranja, contorno forte |
| `clean` | Branco, palavra ativa ciano, contorno/sombra discretos |
| `humor` | Amarelo, palavra ativa rosa, contorno forte e callout `impact` maior |

Regras da receita:

- Caminhos são locais, absolutos ou **relativos à pasta de `clips.json`**, nunca
  ao diretório atual nem ao `_tmp` de renderização. PNG estático apenas (inclui
  transparência); não aceita vídeo, áudio ou APNG. Arquivo, estrutura e CRC do PNG
  são validados antes do FFmpeg; a decodificação final ainda pertence ao FFmpeg.
- Tempos são segundos **relativos ao começo do clipe**, finitos, com
  `0 <= start < end <= duração`. Imagens aparecem em `[start, end)`; logo dura
  o clipe todo. Textos são eventos ASS na mesma linha do tempo.
- `x` e `y` são o **centro** do elemento em `[0,1]` na tela final 1080×1920;
  `width` é uma fração da largura da tela em `(0,1]`, mantendo a proporção do PNG
  (arredondada para pixels pares). Opacidade fica em `[0,1]`.
- Logo exige `path`; defaults: `x=0.88`, `y=0.08`, `width=0.12`, `opacity=0.85`.
- Cada imagem exige `path/start/end/x/y/width`; `opacity` é opcional (padrão `1`).
- Cada callout exige `text/start/end/style`. Texto não vazio; estilo `impact`
  (ênfase grande) ou `label` (etiqueta com fundo). Defaults: `x=0.5`, `y=0.42`.
- `caption_style` é opcional (padrão `classic`); listas omitidas ficam vazias.
  Campos desconhecidos, tipos errados, números não finitos ou intervalos/posições
  inválidos falham com o nome do campo antes de renderizar qualquer clipe do lote.
- Texto não é código ASS: chaves e barras literais recebem equivalentes Unicode
  seguros; quebras reais viram quebras de linha ASS. Não envie tags de formatação.
- Composição: vídeo reenquadrado → logo → imagens na ordem da lista → legendas e
  callouts. `--captions none` desliga a transcrição queimada, **não os callouts**;
  callouts funcionam mesmo sem transcript. `--caption-size`/`--caption-margin`
  continuam controlando tamanho/margem das legendas em todos os presets.
- Inputs de imagem não fornecem áudio. Com overlays, o mapeamento é `[vout]`
  e `0:a?`, mantendo apenas o áudio-fonte e o loudnorm/QC existentes. Fonte sem
  áudio não recebe faixa inventada; o QC continuará apontando ausência de áudio.
- Quando há `edit`, o `manifest.json` registra a receita normalizada, incluindo
  caminhos absolutos e a ausência de logo (`null`).

**Revisão humana obrigatória:** a escolha de preset, texto e imagem é editorial;
o renderizador não detecta humor, contexto ou paleta automaticamente. Assista ao
resultado e confira legibilidade, safe zones da plataforma, sobreposição de rosto/
legenda, pontas cortadas (centros nas bordas podem deixar parte do asset fora da
tela), timing, nomes/números da transcrição e contexto da fala. Rode `qc` para
resolução/duração/áudio/loudness, mas não o trate como avaliação estética. Se não
houver logo fornecido, registre explicitamente “sem logo fornecido” na entrega.

### Testes locais (sem instalar dependências)

Na raiz do repositório, usando Windows/Python 3.13 e o FFmpeg com libass existente:

```powershell
& $py -m unittest discover -s cortes\tests -v
& $py -m py_compile cortes\scripts\clip.py cortes\scripts\editing.py
& $py $clip doctor
# Opt-in: fonte/quadrados PNG sintéticos, sem rede, com limpeza automática.
$env:CORTES_FFMPEG_TEST = "1"
& $py -m unittest discover -s cortes\tests -v
Remove-Item Env:CORTES_FFMPEG_TEST
```

O teste sintético renderiza o legado e os quatro presets em pasta temporária,
verifica pixels antes/durante/depois da imagem, 1080×1920 H.264/AAC, áudio-fonte
de 440 Hz e QC/loudness. Também verifica uma fonte sem áudio: nenhuma faixa é
inventada, e QC sinaliza a ausência. Não baixa fontes nem substitui a revisão
visual humana.

## Arquitetura

```
URL/arquivo
   │
   ├─ fetch      yt-dlp (res<=720, mp4)          → trabalho/source.mp4
   ├─ transcribe faster-whisper CPU int8         → trabalho/transcript.json
   ├─ candidates frases inteiras + score 0–100   → trabalho/candidates.json
   ├─ (seleção)  agente lê candidatos            → trabalho/clips.json
   ├─ cut        ffmpeg: crop 9:16, ASS, loudnorm → saida/*.mp4
   └─ qc         ffprobe + loudnorm              → saida/qc.json
```

Decisões de projeto que existem por motivo:

- **O modelo não devolve milissegundos.** As janelas são montadas por frases e o
  corte é resolvido no limite real da frase — elimina o erro clássico de clipe
  começando no meio de uma ideia.
- **Legenda gerada a partir dos timestamps por palavra**, não de texto corrido.
- **Reframe por mediana de rosto** (Haar cascade), um deslocamento por clipe:
  evita a câmera "pulando" entre pessoas.
- **Decodificação de áudio via ffmpeg**, não via PyAV: o `faster-whisper` quebra
  com PyAV 19 (`metadata_errors`). Isso mantém o pipeline independente dessa
  mudança de biblioteca.

## Limites reais

- 403 em `--download-sections` para formatos HLS: baixe o vídeo inteiro.
- Vídeo privado, de membros ou com restrição de idade não baixa.
- Gameplay sem comentário / vídeo só com música: transcrição vazia, método frágil.
- Detecção de rosto não funciona em personagem de jogo.
- Sem upload automático para as plataformas.
- Tempo: transcrição ~3,7× tempo real com `base` (90 min → ~24 min).

## Dependências

`ffmpeg`/`ffprobe` no PATH, e no venv: `yt-dlp`, `faster-whisper`,
`opencv-python-headless`, `numpy`.

## Integração com o Jarvis

- Subagente: `.opencode\agent\cortes.md`
- Skill: `.opencode\skills\cortes\SKILL.md`

Ambos exigem reiniciar o opencode para serem carregados.
