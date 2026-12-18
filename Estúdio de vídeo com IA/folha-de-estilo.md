# Folha de estilo — Estúdio de vídeo com IA

Identidade fixa dos vídeos. Seguir em todo vídeo, sem precisar repetir instrução.
Base: vídeo da Ferrari F40.

## Visual

- **Paleta:** preto, branco/off-white e **uma** cor de destaque forte (vermelho no
  tema carros; adaptar a cor ao tema, nunca mais de uma).
- **Cor decidida antes de editar** (quente, fria ou neutra) e consistente do
  primeiro ao último frame — cor consistente é identidade.
- **Tipografia:** gigante, condensada, em caixa alta. O **número é o herói** da
  tela: rótulo pequeno em cima, número enorme no meio, complemento curto embaixo.
  Um dado por tela, nunca dois competindo.
- **HUD fixo:**
  - topo esquerdo: `TEMA / TAKES REAIS`
  - topo direito: local + cronômetro do vídeo
  - rodapé: progresso (ex.: `03 / 10`) + barra fina
- **Posicionamento:** assunto centralizado quando é o foco; deslocado para o lado
  quando a cena conta história. Enquadramento é o esqueleto da cena.
- **Iluminação dos takes:** frontal para clareza, contraluz para drama/silhueta.
  Escolher takes pensando nisso, não pegar o primeiro que aparecer.
- **Legenda:** palavra a palavra, sincronizada com a narração, destacando a
  palavra falada na cor de destaque.

## Movimento

- Take real em vídeo é prioridade. Foto só com parallax/Ken Burns e elementos
  animados por cima — foto parada com zoom lento é proibida.
- Corte a cada 1,5–3 s; nenhum plano fica mais de 3 s sem algo se mexendo.
- Texto entra junto com a palavra narrada; número importante anima em count-up.
- Transições rápidas: corte seco no ritmo, whip pan, zoom through. Sem fade lento.
- Speed ramp em ação; slow motion curto (0,5 s) só no detalhe mais bonito.
- Pattern interrupt a cada ~7 s (dado, ângulo ou pergunta nova).

## Áudio

- Narração em voz pt-BR natural, ritmo de conversa, pausa curta antes de números.
- Música livre de direitos, baixa, com ducking automático sob a voz.
- SFX baixos nos cortes e na entrada dos números (whoosh, impacto, clique).
- Antes de renderizar: ouvir o áudio inteiro. Ruído, estouro ou palavra cortada
  = vídeo refeito.

## Narrador principal (fixo — aprovado em 2026-12-16)

- **Motor:** Gemini TTS — modelo `gemini-3.8-flash-tts`, API `v1beta`.
- **Voz:** `pt-br-storyteller-10` (masculina, narrador de documentário, 56 anos,
  biblioteca estendida pt-BR da Gemini). **Não trocar sem pedido do usuário.**
- **Estilo (speech_metadata):** "narrador masculino entusiasmado, ritmo rápido e
  firme, energia de vídeo viral".
- **Saída:** WAV PCM 16-bit, 24 kHz, mono.
- **Chave:** lida de `GEMINI_API_KEY` no ambiente (nunca gravada em arquivo).
- **Script:** `gerar_narracao.py` (nesta pasta):
  `python gerar_narracao.py "texto da narração" --out exportação/narracao.wav`
- **Amostra aprovada:** `referências/amostras-voz/gemini-masculino-f40.wav`
  (39,4 s; roteiro em `roteiros/f40-amostra-voz-masculina.md`).

## Formato

- 1080x1920, 9:16, 30 fps ou mais, 30–45 s (máximo 60).
- Legendas queimadas, respeitando margens de segurança (botões à direita e
  descrição embaixo).
- Só material licenciado ou do usuário; créditos na descrição quando a licença
  pedir (CC BY).
- Entrega: MP4 + arquivo de texto com título (até ~50 caracteres), descrição com
  créditos, 3–5 hashtags, texto do primeiro frame (capa) e comentário fixado.

## Estrutura de trabalho

```
Estúdio de vídeo com IA/
├── vídeo bruto/        ← gravação/áudio enviado pelo usuário
├── referências/        ← vídeos de estilo e takes licenciados
├── folha-de-estilo.md  ← este arquivo
├── roteiros/           ← roteiro de cada vídeo, antes de editar
└── exportação/         ← vídeo final + título, descrição e hashtags
```
