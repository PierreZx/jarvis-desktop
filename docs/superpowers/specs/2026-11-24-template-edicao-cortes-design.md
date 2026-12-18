# Template de edição configurável para Cortes

## Intenção

Evoluir `cortes/scripts/clip.py` para produzir clipes com uma identidade visual configurável inspirada na referência de YouTube Shorts: cortes verticais, legendas expressivas, textos de ênfase e logo. O template deve funcionar com assuntos diferentes (gameplay, podcast e outros nichos) sem copiar conteúdo ou assets da referência. O usuário pediu quatro demonstrações: dois momentos de gameplay do Piuzinho em GTA 6 e dois momentos do podcast do Dilera/Dileira.

## Por quê

O pipeline atual executa corte, reframe, legenda karaoke de três palavras, normalização e QC, mas não compõe logo, cartelas de texto ou arte de apoio, e não tem presets visuais por tom/assunto. O novo formato permite que o agente escolha momentos e estilo, mantendo o render local no FFmpeg.

## Objetivos

- Permitir configuração por clipe de logo, textos temporizados e imagens de apoio, com posições e dimensões normalizadas para saída 1080x1920.
- Permitir presets de legenda com cores/tipografia/contorno e escolha explícita por clipe; presets distintos podem representar gameplay/dinâmico, podcast/limpo e humor/expressivo.
- Manter o modo atual sem configuração visual como comportamento compatível.
- Produzir quatro demonstrações QC-passed a partir de fontes públicas acessíveis, se os vídeos e limites de armazenamento permitirem; guardar metadados do vídeo-fonte e timestamps escolhidos.
- Documentar quais escolhas visuais ainda são julgamento editorial e não prometer automação infalível.

## Não objetivos

- Clonar quadro a quadro o Short de referência ou reutilizar sua marca, logotipo, assets ou texto.
- Publicar automaticamente em plataformas.
- Gerar animações complexas, motion graphics completos ou localizar automaticamente B-roll perfeito.
- Remover marcas d'água de terceiros, contornar paywall, restrição de acesso ou DRM.

## Abordagens consideradas

1. **Receita de edição JSON + FFmpeg (escolhida):** logo e imagens temporizadas como overlays, textos curtos temporizados e presets de legenda; local, versionável, compatível com o pipeline atual e reutilizável por nicho. Trade-off: animações e efeitos avançados ficam limitados ao que FFmpeg/ASS suportam.
2. **Projeto em editor/timeline externo:** maior liberdade visual e keyframes, mas requer aplicativo e renderização manual ou automação frágil, destoando do fluxo local automatizado já existente.
3. **Apenas adicionar logo e recolorir legendas:** menor risco, porém não cobre cartelas, imagens de apoio e formatos como a referência; insuficiente para o objetivo.

## Arquitetura proposta

- Manter `clip.py` como CLI e compatibilidade dos comandos existentes.
- Adicionar um módulo pequeno `cortes/scripts/editing.py` para validar receitas visuais e gerar filtros ASS/FFmpeg sem acoplar regras de layout à seleção de cortes.
- Ampliar o `clips.json` opcionalmente com `caption_style` e `overlays`, ou aceitar um JSON de edição externo. Um overlay deve indicar caminho de asset, início/fim relativo ao clipe e geometria em coordenadas normalizadas; texto e logo devem ser opcionais.
- Estilos de legenda são nomes fechados de presets com valores configuráveis (cor ativa, cor base, contorno, tamanho e posição). A seleção automática do preset é uma decisão editorial do agente após examinar a fala/imagem; o renderizador não deduz humor ou paleta por conta própria.
- Usar imagens locais fornecidas em `cortes/referencias/assets`; não inventar logo quando nenhum asset tiver sido fornecido.
- Fontes públicas encontradas via busca YouTube: gameplay no canal Piuzinho, `sdRQyza1VYg` ("Desculpa ! .. mas eu vou Trair A lucia NO GTA 6 !!!!", 3h37); podcast `h1mc82Xe1jY` ("DILERA - Podpah #113", 2h13). São candidatos escolhidos pelo implementador, sujeitos a confirmar acesso, conteúdo e espaço antes do download.
- Obter primeiro metadados/transcrição, escolher intervalos com revisão editorial e só então baixar vídeo em resolução moderada. Se seção HLS falhar, baixar integralmente apenas se houver espaço; limpar intermediários após render/QC.
- Gravar os quatro renders e relatórios em `cortes/demonstracao_ref/`, fora das pastas de saída normais, preservando os resultados existentes.

## Restrições e segurança

- Windows e Python 3.13, sem nova dependência Python se FFmpeg/ASS resolverem.
- Saída 1080x1920 H.264/AAC, áudio normalizado para −14 LUFS, preservando QC existente.
- Operar apenas em vídeos públicos acessíveis, sem cookies pessoais, sem contorno de restrições; não publicar.
- Verificar disco antes de baixar fontes longas; manter somente quatro cortes e arquivos necessários ao relatório quando possível.
- Não sobrescrever mudanças preexistentes fora de `cortes/`, docs do trabalho e o resumo da sessão.

## Critérios de sucesso

1. Testes unitários cobrem validação de receita, presets conhecidos, coordenadas/intervalos inválidos e escaping de texto.
2. Render sintético reproduz corte legado sem receita e corte com logo/texto/imagem/preset, QC em 1080x1920 e loudness aceitável.
3. Quatro clipes de demonstração (dois por fonte) são exportados com `manifest.json` e `qc.json`, ou a fonte indisponível/falha é relatada com etapa e os resultados parciais preservados.
4. A seleção de momentos, o texto sobreposto e o estilo escolhido ficam documentados por clipe; transcrição Whisper não é tratada como verdade em nomes, números ou piadas.

## Chamadas deixadas ao implementador

- Definir o formato JSON mais simples que comporte logo, callouts textuais e imagem de apoio temporizada.
- Tratar receitas inválidas com erro claro antes de iniciar FFmpeg.
- Escolher momentos editoriais com base em transcrição/quadro amostrado, e marcar incertezas para revisão humana.
- Se o usuário não deixou o logo em `cortes/referencias/assets`, renderizar sem marca e registrar isso; não usar placeholder como marca final.
- A fonte Piuzinho deve fornecer dois cortes de gameplay com fala útil; o episódio Dilera deve fornecer dois momentos distintos de podcast com piada/contexto compreensível. Se pesquisa/transcrição mostrar conteúdo inadequado ou inacessível, preservar o erro e escolher outro resultado público do mesmo canal/tema sem contornar restrições.
