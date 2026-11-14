"""Testes do ouvinte de eventos do OpenCode (permissões) — Task 5.

Servidor SSE falso; nenhuma chamada real.
"""
import unittest
import json
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "voz"))

from backend.bus import Bus
from backend.ouvinte import OuvinteEventos


def porta_livre():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


class ServidorFalsoSSE:
    def __init__(self, eventos, exigir_auth=False):
        self.porta = porta_livre()
        self.eventos = eventos
        self.conexoes = []
        self.exigir_auth = exigir_auth
        self._server = ThreadingHTTPServer(("127.0.0.1", self.porta), self._handler())
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()

    def _handler(self):
        externo = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *a):
                pass

            def do_GET(self):
                if self.path != "/event":
                    self.send_error(404)
                    return
                if externo.exigir_auth and "Authorization" not in self.headers:
                    dados = b"unauthorized"
                    self.send_response(401)
                    self.send_header("Content-Length", str(len(dados)))
                    self.end_headers()
                    self.wfile.write(dados)
                    return
                externo.conexoes.append(self)
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                for evento in externo.eventos:
                    self.wfile.write(("data: " + json.dumps(evento) + "\n\n").encode())
                    self.wfile.flush()
                    time.sleep(0.05)
                # fica aberto; o teste encerra

        return Handler

    def parar(self):
        for conexao in list(self.conexoes):
            try:
                conexao.connection.close()
            except OSError:
                pass
        self._server.shutdown()
        self._server.server_close()

    def url(self):
        return f"http://127.0.0.1:{self.porta}"


class TestOuvinte(unittest.TestCase):
    def test_filtra_permissao_da_nossa_sessao(self):
        eventos = [
            {"type": "message.updated",
             "properties": {"sessionID": "sess-1", "id": "msg-1"}},
            {"type": "permission.updated",
             "properties": {"sessionID": "sess-1", "id": "perm-1", "title": "bash"}},
            {"type": "permission.updated",
             "properties": {"sessionID": "outra-sessao", "id": "perm-2", "title": "edit"}},
        ]
        falso = ServidorFalsoSSE(eventos)
        bus = Bus()
        fila = bus.inscrever()
        ouvinte = OuvinteEventos(falso.url(), "sess-1", bus)
        try:
            ouvinte.iniciar()
            recebidos = []
            for _ in range(3):
                try:
                    recebidos.append(fila.get(timeout=2))
                except Exception:
                    break
            permissao = [e for e in recebidos
                         if e["tipo"] == "estado" and e["dados"].get("estado") == "permissao"]
            self.assertEqual(len(permissao), 1)
            self.assertEqual(permissao[0]["dados"]["id"], "perm-1")
            self.assertEqual(permissao[0]["dados"]["titulo"], "bash")
        finally:
            ouvinte.parar()
            falso.parar()

    def test_permissao_chega_com_senha_configurada(self):
        eventos = [{"type": "permission.updated",
                    "properties": {"sessionID": "sess-1", "id": "perm-3",
                                   "title": "shell"}}]
        falso = ServidorFalsoSSE(eventos, exigir_auth=True)
        bus = Bus()
        fila = bus.inscrever()
        ouvinte = OuvinteEventos(falso.url(), "sess-1", bus,
                                 usuario="opencode", senha="segredo-do-teste")
        try:
            ouvinte.iniciar()
            recebidos = []
            for _ in range(3):
                try:
                    recebidos.append(fila.get(timeout=2))
                except Exception:
                    break
            permissao = [e for e in recebidos
                         if e["tipo"] == "estado"
                         and e["dados"].get("estado") == "permissao"]
            self.assertEqual(len(permissao), 1)
            self.assertEqual(permissao[0]["dados"]["id"], "perm-3")
        finally:
            ouvinte.parar()
            falso.parar()

    def test_parar_interrompe_thread(self):
        falso = ServidorFalsoSSE([])
        bus = Bus()
        ouvinte = OuvinteEventos(falso.url(), "sess-1", bus)
        try:
            ouvinte.iniciar()
            time.sleep(0.3)
            self.assertTrue(ouvinte.viva())
            ouvinte.parar()
            time.sleep(0.3)
            self.assertFalse(ouvinte.viva())
        finally:
            falso.parar()


if __name__ == "__main__":
    unittest.main()
