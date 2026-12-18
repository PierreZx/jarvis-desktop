"""Pipeline de voz — adaptadores STT/TTS e conversão de áudio.

STT: faster-whisper (local, gratuito; modelo baixado automaticamente na
primeira transcrição). TTS: edge-tts (voz neural da Microsoft, gratuita,
sem chave; precisa de internet). A conversão da gravação do navegador
(webm/opus) para WAV 16 kHz mono usa o FFmpeg configurado.

Trocar qualquer um dos motores no futuro afeta só este arquivo.
"""

import asyncio
import io
import json
import shutil
import subprocess
import tempfile
import threading
import wave
from pathlib import Path

PASTA_VOZ = Path(__file__).resolve().parents[1]

_travamento_stt = threading.Lock()
_modelo_stt = None


class NaoInstalado(Exception):
    def __init__(self, mecanismo, motivo=""):
        self.mecanismo = mecanismo
        detalhe = f": {motivo}" if motivo else ""
        super().__init__(f"{mecanismo} indisponível{detalhe}")


def _config():
    try:
        return json.loads((PASTA_VOZ / "config.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def caminho_ffmpeg():
    config = _config()
    caminho = config.get("ffmpeg", "")
    if caminho and Path(caminho).is_file():
        return caminho
    return shutil.which("ffmpeg") or "ffmpeg"


def _modelo_whisper():
    """Carrega o modelo Whisper local (preguiçosamente, uma única vez)."""
    global _modelo_stt
    with _travamento_stt:
        if _modelo_stt is None:
            from faster_whisper import WhisperModel

            modelo = _config().get("stt_modelo", "small")
            _modelo_stt = WhisperModel(modelo, device="cpu", compute_type="int8")
        return _modelo_stt


def _wav_para_numpy(wav_bytes):
    """Decodifica WAV PCM 16 bits mono (saída do nosso conversor FFmpeg) em float32.

    Evita depender do pacote `av` (sem wheel para o Python 3.13 aqui): o
    formato é controlado por nós — o módulo `wave` da biblioteca padrão basta.
    """
    import numpy as np

    with wave.open(io.BytesIO(wav_bytes), "rb") as wav:
        if wav.getsampwidth() != 2 or wav.getnchannels() != 1:
            raise ValueError(
                f"WAV inesperado: esperado PCM 16 bits mono "
                f"(recebi {wav.getsampwidth() * 8} bits, {wav.getnchannels()} canal(is))"
            )
        quadros = wav.readframes(wav.getnframes())
    return np.frombuffer(quadros, dtype=np.int16).astype(np.float32) / 32768.0


def stt_transcrever(wav_bytes):
    """Transcreve um WAV 16 kHz mono (em bytes) localmente, em português."""
    try:
        modelo = _modelo_whisper()
        audio = _wav_para_numpy(wav_bytes)
        idioma = _config().get("stt_idioma", "pt")
        segmentos, _info = modelo.transcribe(
            audio,
            language=idioma or None,
            beam_size=1,
            condition_on_previous_text=False,
            vad_filter=True,
        )
        texto = " ".join(s.text.strip() for s in segmentos).strip()
    except NaoInstalado:
        raise
    except ImportError as erro:
        raise NaoInstalado("STT", str(erro)) from erro
    except Exception as erro:
        raise NaoInstalado("STT", str(erro)) from erro
    return texto


def tts_sintetizar(texto):
    """Sintetiza fala com a voz neural configurada e devolve bytes de MP3."""
    import edge_tts

    voz = _config().get("tts_voz", "pt-BR-AntonioNeural")
    taxa = _config().get("tts_taxa", "-5%")  # mais devagar = clima "mordomo"

    async def _gerar():
        partes = []
        comunicar = edge_tts.Communicate(texto, voz, rate=taxa)
        async for trecho in comunicar.stream():
            if trecho["type"] == "audio":
                partes.append(trecho["data"])
        return b"".join(partes)

    try:
        mp3 = asyncio.run(_gerar())
    except Exception as erro:
        raise NaoInstalado("TTS", str(erro)) from erro
    if not mp3:
        raise NaoInstalado("TTS", "síntese vazia")
    return mp3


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
