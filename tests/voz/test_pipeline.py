"""Testes de pipeline.py e das rotas de áudio — Task 4."""
import unittest
import io
import wave
from types import SimpleNamespace
import json
import socket
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "voz"))

from backend import pipeline
from backend.pipeline import NaoInstalado, converter_webm_wav
from backend.servidor import criar_servidor


def porta_livre():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


class TestAdaptadoresNaoInstalados(unittest.TestCase):
    def test_stt_transcrever_nao_instalado(self):
        with mock.patch.object(pipeline, "_modelo_whisper", side_effect=RuntimeError("motor falhou")), \
             self.assertRaises(NaoInstalado) as contexto:
            pipeline.stt_transcrever(b"wav")
        self.assertEqual(contexto.exception.mecanismo, "STT")
        self.assertTrue(str(contexto.exception).startswith("STT indisponível"))

    def test_tts_sintetizar_nao_instalado(self):
        with mock.patch.dict(sys.modules, {"edge_tts": SimpleNamespace(
                Communicate=mock.Mock(side_effect=RuntimeError("motor falhou")))}), \
             self.assertRaises(NaoInstalado) as contexto:
            pipeline.tts_sintetizar("olá")
        self.assertEqual(contexto.exception.mecanismo, "TTS")
        self.assertTrue(str(contexto.exception).startswith("TTS indisponível"))

    def test_stt_decodifica_wav_e_usa_opcoes_rapidas(self):
        arquivo = io.BytesIO()
        with wave.open(arquivo, "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(16000)
            wav.writeframes(b"\x00\x00\x00\x40")
        modelo = mock.Mock()
        modelo.transcribe.return_value = (iter([SimpleNamespace(text=" Olá, senhor. ")]), None)
        with mock.patch.object(pipeline, "_modelo_whisper", return_value=modelo), \
             mock.patch.object(pipeline, "_config", return_value={"stt_idioma": "pt"}):
            self.assertEqual(pipeline.stt_transcrever(arquivo.getvalue()), "Olá, senhor.")
        args, kwargs = modelo.transcribe.call_args
        self.assertEqual(list(args[0]), [0.0, 0.5])
        self.assertEqual(kwargs, {"language": "pt", "beam_size": 1,
                                 "condition_on_previous_text": False, "vad_filter": True})


class TestConverter(unittest.TestCase):
    def test_converte_com_argumentos_ffmpeg_e_apaga_temporarios(self):
        chamadas = []

        def ffmpeg_falso(comando, **kwargs):
            chamadas.append(comando)
            saida = Path(comando[-1])
            saida.write_bytes(b"RIFFfalso")
            return mock.Mock(returncode=0)

        with mock.patch.object(pipeline.subprocess, "run", ffmpeg_falso), \
             mock.patch.object(pipeline.tempfile, "TemporaryDirectory") as pasta_falsa:
            pasta_falsa.return_value.__enter__.return_value = str(Path(pipeline.tempfile.gettempdir()) / "voz-fake")
            Path(pipeline.tempfile.gettempdir(), "voz-fake").mkdir(exist_ok=True)
            resultado = converter_webm_wav(b"dadoswebm", ffmpeg="ffake")

        self.assertEqual(resultado, b"RIFFfalso")
        comando = chamadas[0]
        self.assertEqual(comando[0], "ffake")
        self.assertIn("-i", comando)
        self.assertEqual(comando[comando.index("-ar") + 1], "16000")
        self.assertEqual(comando[comando.index("-ac") + 1], "1")
        self.assertTrue(comando[-1].endswith(".wav"))
        self.assertTrue(comando[comando.index("-i") + 1].endswith(".webm"))

    def test_erro_ffmpeg_vira_excecao(self):
        with mock.patch.object(pipeline.subprocess, "run") as run_falso:
            run_falso.side_effect = pipeline.subprocess.CalledProcessError(1, "ffmpeg")
            with self.assertRaises(pipeline.subprocess.CalledProcessError):
                converter_webm_wav(b"dados", ffmpeg="ffake")


class RotasBase(unittest.TestCase):
    def setUp(self):
        self.porta = porta_livre()
        self.servidor = criar_servidor(porta=self.porta, cliente=None)
        self.thread = threading.Thread(target=self.servidor.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.porta}"
        time.sleep(0.2)

    def tearDown(self):
        self.servidor.shutdown()
        self.servidor.server_close()

    def _post_bruto(self, rota, dados: bytes, tipo="audio/webm"):
        requisicao = urllib.request.Request(
            f"{self.base}{rota}", data=dados, method="POST",
            headers={"Content-Type": tipo})
        try:
            with urllib.request.urlopen(requisicao, timeout=15) as resposta:
                return resposta.status, json.loads(resposta.read().decode("utf-8"))
        except urllib.error.HTTPError as erro:
            return erro.code, json.loads(erro.read().decode("utf-8"))

    def _post_json(self, rota, objeto):
        return self._post_bruto(rota, json.dumps(objeto).encode("utf-8"),
                                tipo="application/json")


class TestRotaAudio(RotasBase):
    def test_stt_nao_instalado_vira_503(self):
        with mock.patch("backend.servidor.converter_webm_wav",
                        return_value=b"RIFFfalso"), \
             mock.patch("backend.servidor.stt_transcrever", side_effect=NaoInstalado("STT", "motor falhou")):
            status, dados = self._post_bruto("/api/audio", b"audiofalso")
        self.assertEqual(status, 503)
        self.assertIn("STT", dados["erro"])
        self.assertTrue(dados["erro"].startswith("STT indisponível"))

    def test_transcricao_publicada_e_devolvida(self):
        fila = self.servidor.bus.inscrever()
        with mock.patch("backend.servidor.converter_webm_wav", return_value=b"wav"), \
             mock.patch("backend.servidor.stt_transcrever", return_value="Jarvis"):
            status, dados = self._post_bruto("/api/audio", b"audio")
        self.assertEqual((status, dados), (200, {"transcricao": "Jarvis"}))
        self.assertEqual(fila.get(timeout=1)["dados"], {"estado": "texto", "transcricao": "Jarvis"})

    def test_upload_grande_rejeitado_antes_do_disco(self):
        self.servidor.limite_upload = 10
        status, dados = self._post_bruto("/api/audio", b"x" * 11)
        self.assertEqual(status, 413)

    def test_tipo_nao_audio_rejeitado(self):
        status, dados = self._post_bruto("/api/audio", b"texto", tipo="text/plain")
        self.assertEqual(status, 400)


class TestRotaFalar(RotasBase):
    def test_tts_nao_instalado_vira_503(self):
        with mock.patch("backend.servidor.tts_sintetizar", side_effect=NaoInstalado("TTS", "motor falhou")):
            status, dados = self._post_json("/api/falar", {"texto": "olá"})
        self.assertEqual(status, 503)
        self.assertTrue(dados["erro"].startswith("TTS indisponível"))

    def test_tts_devolve_data_uri_e_estado_falando(self):
        with mock.patch("backend.servidor.tts_sintetizar", return_value=b"mp3"):
            status, dados = self._post_json("/api/falar", {"texto": "Olá, senhor."})
        self.assertEqual(status, 200)
        self.assertEqual(dados["url"], "data:audio/mpeg;base64,bXAz")
        self.assertEqual(self.servidor.estado_atual(), "falando")


if __name__ == "__main__":
    unittest.main()
