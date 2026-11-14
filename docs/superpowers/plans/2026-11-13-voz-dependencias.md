# Aprovação de dependências — voz do Jarvis (fase STT/TTS)

Nada foi instalado. Nada será instalado antes da sua aprovação específica.
Valores de espaço são **aproximados**; licenças conforme fontes oficiais.

## 1. Python 3.12 de 64 bits (fundações)

- **Por quê:** o único Python do computador é o 3.15.2 da Windows Store; as
  bibliotecas de STT/TTS ainda não têm builds para ele. O backend base já
  funciona com o 3.15 (só biblioteca padrão), mas o venv de voz precisa de
  3.12.
- **Origem oficial:** python.org (`python-3.12.10-amd64.exe`) ou
  `winget install -e --id Python.Python.3.12`.
- **Licença:** PSF (gratuita, permissiva).
- **Espaço:** ~110 MB instalados (~27 MB de download).
- **Alterações globais:** nenhuma obrigatória — instalação por usuário, sem
  mexer no PATH, sem virar padrão. O backend continua no 3.15 da Store;
  apenas o venv `voz\venv312` usa o 3.12.
- **Comandos exatos (opção winget):** `winget install -e --id Python.Python.3.12`
  e depois `py -3.12 -m venv voz\venv312` + `voz\venv312\Scripts\pip install ...`.

## 2. Reconhecimento de voz (STT) — dois candidatos, benchmark decide

Comparação real no seu hardware (i3-2120 sem AVX2, GTX 1050 Ti) com o mesmo
áudio de teste em PT-BR: latência + qualidade. **A compatibilidade de CUDA
com os drivers atuais será testada antes de qualquer download pesado;
sem garantia prévia.**

### Candidato A — faster-whisper
- **Licença:** MIT (faster-whisper e CTranslate2).
- **Custo:** gratuito; nenhum serviço.
- **Espaço:** ~350 MB de pacotes pip + modelo `small` ~460 MB (ou int8 ~250 MB)
  + `base` ~145 MB como piso.
- **Riscos honestos:** executáveis do CTranslate2 podem exigir instruções de
  CPU que o i3-2120 não tem (sem AVX2) — **precisa ser testado**; caminho
  CUDA exige cuDNN/cuBLAS (~1,5–2 GB) e drivers compatíveis com a 1050 Ti —
  ** drivers atuais serão conferidos antes, sem atualização (sua decisão 4).

### Candidato B — whisper.cpp
- **Licença:** MIT.
- **Custo:** gratuito; nenhum serviço.
- **Espaço:** executável ~10–30 MB + modelo ggml `small` quantizado ~60–100 MB
  (ou `base` ~140 MB).
- **Vantagens:** build/binário compatível com AVX1, sem dependência de Python;
  quantização reduz muito o espaço.
- **Riscos honestos:** em 2 núcleos de CPU, `small` pode ficar lento para
  frases longas; benchmark define o modelo mínimo aceitável.

**Procedimento:** instalar os dois (com sua aprovação), rodar o benchmark
com áudio real seu, escolher, desinstalar o perdedor.

## 3. Síntese de voz (TTS) — Piper

- **Licença:** MIT (Piper) e vozes CC-BY/dominadas por seus autores.
- **Custo:** gratuito; síntese 100% local.
- **Espaço:** executável ~20–30 MB + voz `pt_BR-faber-medium` ~65 MB
  (masculina, natural, PT-BR). Alternativa mais leve: `pt_BR-edresson-low`
  (~20 MB, masculina, qualidade menor).
- **Voz personalizada futura:** Piper permite treinar voz própria (material
  de voz a definir — etapa futura, com sua autorização).
- **Configuração:** `voz/voz.json` (modelo, velocidade, volume) editável
  sem tocar no código.

## 4. Orçamento total estimado

| Cenário | Espaço aproximado |
|---|---|
| Python 3.12 + venv + whisper.cpp (CPU) + Piper + voz | ~350–450 MB |
| Com faster-whisper também (benchmark) | +~700–900 MB temporários |
| Caminho CUDA (só se drivers forem compatíveis) | +~1,5–2 GB |

## 5. O que NÃO acontece

- Nenhuma cobrança, assinatura ou chave de API.
- Nenhum áudio sai do computador (STT/TTS locais).
- Nenhum driver atualizado (decisão 4 sua).
- Nenhum modelo de voz baixado antes desta aprovação.
