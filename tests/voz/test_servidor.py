"""Testes de servidor.py — Task 1."""
import unittest
import json
import socket
import sys
import threading
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "voz"))

from backend.bus import Bus
from backend.servidor import criar_servidor


def porta_livre():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


class ServidorBase(unittest.TestCase):
    def setUp(self):
        self.porta = porta_livre()
        self.servidor = criar_servidor(porta=self.porta)
        self.thread = threading.Thread(target=self.servidor.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.porta}"
        time.sleep(0.2)

    def tearDown(self):
        self.servidor.shutdown()
        self.servidor.server_close()


class TestHealth(ServidorBase):
    def test_health_ok_estado_padrao(self):
        with urllib.request.urlopen(f"{self.base}/api/health", timeout=5) as r:
            dados = json.loads(r.read().decode("utf-8"))
        self.assertTrue(dados["ok"])
        self.assertEqual(dados["estado"], "aguardando")

    def test_definir_estado_muda_health(self):
        self.servidor.definir_estado("pensando")
        with urllib.request.urlopen(f"{self.base}/api/health", timeout=5) as r:
            dados = json.loads(r.read().decode("utf-8"))
        self.assertEqual(dados["estado"], "pensando")


class TestEventos(ServidorBase):
    def test_sse_entrega_evento_publicado(self):
        resposta = urllib.request.urlopen(f"{self.base}/api/eventos", timeout=5)
        try:
            self.servidor.bus.publicar("estado", {"estado": "ouvindo"})
            linha = resposta.readline().decode("utf-8")
            self.assertTrue(linha.startswith("data: "))
            evento = json.loads(linha[len("data: "):].strip())
            self.assertEqual(evento["tipo"], "estado")
            self.assertEqual(evento["dados"]["estado"], "ouvindo")
        finally:
            resposta.close()


if __name__ == "__main__":
    unittest.main()
