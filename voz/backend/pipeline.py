"""Pipeline de voz — adaptadores STT/TTS e conversão de áudio.

Nesta fase os adaptadores indicam claramente que o mecanismo ainda não foi
instalado/aprovado. A troca dos corpos (faster-whisper/whisper.cpp e Piper)
acontece na fase seguinte, sem tocar nas rotas do servidor.
"""

import shutil
import subprocess
import tempfile
from pathlib import Path

PASTA_VOZ = Path(__file__).resolve().parents[1]


class NaoInstalado(Exception):
    def __init__(self, mecanismo):
        self.mecanismo = mecanismo
        super().__init__(f"{mecanismo} não instalado — aguardando aprovação")


def caminho_ffmpeg():
    try:
        config = (PASTA_VOZ / "config.json").read_text(encoding="utf-8")
        import json
        caminho = json.loads(config).get("ffmpeg", "")
        if caminho and Path(caminho).is_file():
            return caminho
    except (OSError, ValueError):
        pass
    return shutil.which("ffmpeg") or "ffmpeg"


def stt_transcrever(caminho_wav):
    """Transcreve um WAV 16 kHz mono localmente. Aguardando escolha/aprovação do STT."""
    raise NaoInstalado("STT")


def tts_sintetizar(texto):
    """Sintetiza fala localmente e devolve bytes de áudio. Aguardando aprovação do TTS."""
    raise NaoInstalado("TTS")


def converter_webm_wav(conteudo_webm, ffmpeg=None):
    """Converte gravação do navegador (webm/opus) para WAV 16 kHz mono via FFmpeg."""
    ffmpeg = ffmpeg or caminho_ffmpeg()
    with tempfile.TemporaryDirectory(prefix="voz-jarvis-") as pasta:
        entrada = Path(pasta) / "entrada.webm"
        entrada.write_bytes(conteudo_webm)
        saida = Path(pasta) / "saida.wav"
        subprocess.run(
            [ffmpeg, "-y", "-i", str(entrada),
             "-ar", "16000", "-ac", "1", str(saida)],
            capture_output=True, timeout=120, check=True,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        return saida.read_bytes()
