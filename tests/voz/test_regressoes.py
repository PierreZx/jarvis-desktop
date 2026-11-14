"""Regressões da revisão final — I2, I3, I4 (backend)."""
import unittest
import json
import socket
import sys
import threading
import time
import urllib.request
import urllib.error
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "voz"))

from backend.opencode import ErroOpenCode
from backend.servidor import criar_servidor


def porta_livre():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


class ClienteFalsoComUrl:
    base_url = "http://127.0.0.1:9"  # porta provavelmente fechada; só desliga o guard
    usuario = "opencode"
    senha = ""

    def criar_sessao(self):
        return "sess-nova"

    def enviar_mensagem(self, sessao_id, texto):
        return "ok"

    def abortar(self, sessao_id):
        return True

    def responder_permissao(self, sessao_id, permissao_id, resposta):
        return True


class Base(unittest.TestCase):
    def setUp(self):
        self.cliente = ClienteFalsoComUrl()
        self.porta = porta_livre()
        self.servidor = criar_servidor(porta=self.porta, cliente=self.cliente)
        self.thread = threading.Thread(target=self.servidor.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.porta}"
        time.sleep(0.2)

    def tearDown(self):
        self.servidor.encerrar()

    def _post_json(self, rota, objeto):
        requisicao = urllib.request.Request(
            f"{self.base}{rota}", data=json.dumps(objeto).encode("utf-8"),
            method="POST", headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(requisicao, timeout=10) as resposta:
                return resposta.status, json.loads(resposta.read().decode("utf-8"))
        except urllib.error.HTTPError as erro:
            return erro.code, json.loads(erro.read().decode("utf-8"))


class TestI2OuvinteNaPrimeiraSessao(Base):
    def test_primeira_mensagem_inicia_ouvinte(self):
        status, _ = self._post_json("/api/mensagem", {"texto": "oi"})
        self.assertEqual(status, 200)
        self.assertIsNotNone(self.servidor.ouvinte)
        self.assertEqual(self.servidor.sessao_id, "sess-nova")


class TestI3FFmpegAusente(Base):
    def test_ffmpeg_ausente_vira_erro_legivel(self):
        with mock.patch("backend.servidor.converter_webm_wav") as converter:
            converter.side_effect = FileNotFoundError("ffmpeg")
            requisicao = urllib.request.Request(
                f"{self.base}/api/audio", data=b"audiofalso", method="POST",
                headers={"Content-Type": "audio/webm"})
            try:
                urllib.request.urlopen(requisicao, timeout=10)
                self.fail("deveria falhar")
            except urllib.error.HTTPError as erro:
                self.assertEqual(erro.code, 502)
                dados = json.loads(erro.read().decode("utf-8"))
                self.assertEqual(dados["etapa"], "áudio")

    def test_content_length_malformado_vira_400(self):
        conn = socket.create_connection(("127.0.0.1", self.porta), timeout=5)
        conn.sendall(b"POST /api/audio HTTP/1.1\r\n"
                     b"Host: 127.0.0.1\r\n"
                     b"Content-Type: audio/webm\r\n"
                     b"Content-Length: abc\r\n\r\n")
        resposta = conn.recv(4096).decode("utf-8", "replace")
        conn.close()
        self.assertTrue(resposta.startswith("HTTP/1.1 400"))


class TestI4ErroLegivelNaPagina(Base):
    def test_estado_erro_carrega_mensagem(self):
        eventos = []
        fila = self.servidor.bus.inscrever()

        def coletar():
            try:
                while True:
                    eventos.append(fila.get(timeout=0.5))
            except Exception:
                pass
        thread = threading.Thread(target=coletar, daemon=True)
        thread.start()
        with mock.patch.object(self.cliente, "responder_permissao",
                               side_effect=ErroOpenCode("permissão", 401)):
            self._post_json("/api/permissao/perm-x", {"resposta": "once"})
        erros = [e for e in eventos
                 if e["tipo"] == "estado" and e["dados"].get("estado") == "erro"]
        self.assertTrue(erros)
        self.assertTrue(erros[-1]["dados"].get("mensagem"))


if __name__ == "__main__":
    unittest.main()
