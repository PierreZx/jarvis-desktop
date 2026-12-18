"""Narracao padrao do estudio (narrador principal fixo).

Voz aprovada em 2026-12-16: pt-br-storyteller-10 (masculina, narrador de
documentario) no Gemini 3.8 Flash TTS, v1beta, WAV 24 kHz mono.

Uso:
  python gerar_narracao.py "texto..." --out exportacao/narracao.wav
  python gerar_narracao.py --arquivo roteiros/roteiro.txt --out saida.wav

Chave: variavel de ambiente GEMINI_API_KEY (nunca gravada em arquivo).
"""
import argparse
import os
import sys

from google import genai

MODELO = "gemini-3.8-flash-tts"
VOZ = "pt-br-storyteller-10"
ESTILO = "narrador masculino entusiasmado, ritmo rapido e firme, energia de video viral"


def gerar(texto: str, out: str, estilo: str = ESTILO, voz: str = VOZ, modelo: str = MODELO) -> str:
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        raise SystemExit("GEMINI_API_KEY ausente no ambiente.")
    client = genai.Client(http_options={"api_version": "v1beta"}, api_key=key)
    resp = client.models.generate_content(
        model=modelo,
        contents=[{"role": "user", "parts": [{"text": texto, "speech_metadata": {"style": estilo}}]}],
        config={"response_modalities": ["AUDIO"],
                "speech_config": {"voice_config": {"voice": voz}}},
    )
    data = None
    for p in resp.candidates[0].content.parts:
        if getattr(p, "inline_data", None) and p.inline_data.data:
            data = p.inline_data.data
            break
    if not data:
        raise SystemExit("A API respondeu sem audio.")
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, "wb") as f:
        f.write(data)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description="Gera narracao com o narrador principal do estudio.")
    ap.add_argument("texto", nargs="?", help="texto da narracao")
    ap.add_argument("--arquivo", help="arquivo .txt com o texto")
    ap.add_argument("--out", required=True, help="WAV de saida")
    ap.add_argument("--estilo", default=ESTILO)
    ap.add_argument("--voz", default=VOZ)
    ap.add_argument("--modelo", default=MODELO)
    args = ap.parse_args()
    texto = args.texto
    if args.arquivo:
        with open(args.arquivo, encoding="utf-8") as f:
            texto = f.read().strip()
    if not texto:
        ap.error("informe o texto ou --arquivo")
    out = gerar(texto, args.out, args.estilo, args.voz, args.modelo)
    print("OK:", out, os.path.getsize(out), "bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
