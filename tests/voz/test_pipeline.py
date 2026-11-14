"""Testes de pipeline.py e das rotas de áudio — Task 4."""
import unittest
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
        with self.assertRaises(NaoInstalado) as contexto:
            pipeline.stt_transcrever("qualquer.wav")
        self.assertEqual(contexto.exception.mecanismo, "STT")
        self.assertIn("aguardando aprovação", str(contexto.exception))

    def test_tts_sintetizar_nao_instalado(self):
        with self.assertRaises(NaoInstalado) as contexto:
            pipeline.tts_sintetizar("olá")
        self.assertEqual(contexto.exception.mecanismo, "TTS")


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
                        return_value=b"RIFFfalso"):
            status, dados = self._post_bruto("/api/audio", b"audiofalso")
        self.assertEqual(status, 503)
        self.assertIn("STT", dados["erro"])
        self.assertIn("aguardando aprovação", dados["erro"])

    def test_upload_grande_rejeitado_antes_do_disco(self):
        self.servidor.limite_upload = 10
        status, dados = self._post_bruto("/api/audio", b"x" * 11)
        self.assertEqual(status, 413)

    def test_tipo_nao_audio_rejeitado(self):
        status, dados = self._post_bruto("/api/audio", b"texto", tipo="text/plain")
        self.assertEqual(status, 400)


class TestRotaFalar(RotasBase):
    def test_tts_nao_instalado_vira_503(self):
        status, dados = self._post_json("/api/falar", {"texto": "olá"})
        self.assertEqual(status, 503)
        self.assertIn("TTS", dados["erro"])


if __name__ == "__main__":
    unittest.main()
