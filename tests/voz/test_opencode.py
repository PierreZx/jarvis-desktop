"""Testes de opencode.py — Task 2. Servidor OpenCode simulado; nenhuma chamada real."""
import unittest
import base64
import json
import socket
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "voz"))

from backend.opencode import ClienteOpenCode, ErroOpenCode


def porta_livre():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


RESPOSTA_PADRAO = {
    "info": {"id": "msg1", "role": "assistant"},
    "parts": [
        {"type": "text", "text": "Bom dia. Como posso ajudar?"},
    ],
}


class ServidorFalsoOpencode:
    """Registra requisições e responde por rota. rota -> (codigo, objeto)."""

    def __init__(self, rotas=None, exigir_auth=False):
        self.porta = porta_livre()
        self.requisicoes = []
        self.rotas = rotas or {}
        self.exigir_auth = exigir_auth
        self._server = ThreadingHTTPServer(
            ("127.0.0.1", self.porta), self._fabricar_handler())
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()

    def _fabricar_handler(self):
        externo = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *a):
                pass

            def _responder(self):
                corpo = None
                comprimento = int(self.headers.get("Content-Length") or 0)
                if comprimento:
                    corpo = self.rfile.read(comprimento)
                externo.requisicoes.append({
                    "metodo": self.command,
                    "rota": self.path,
                    "corpo": corpo,
                    "auth": self.headers.get("Authorization"),
                })
                if externo.exigir_auth and self.headers.get("Authorization") is None:
                    self._enviar(401, {"erro": "unauthorized"})
                    return
                chave = (self.command, self.path.split("?")[0])
                codigo, objeto = externo.rotas.get(chave, (200, {}))
                self._enviar(codigo, objeto)

            def _enviar(self, codigo, objeto):
                dados = json.dumps(objeto).encode("utf-8")
                self.send_response(codigo)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(dados)))
                self.end_headers()
                self.wfile.write(dados)

            do_GET = _responder
            do_POST = _responder
            do_DELETE = _responder

        return Handler

    def parar(self):
        self._server.shutdown()
        self._server.server_close()

    def url(self):
        return f"http://127.0.0.1:{self.porta}"


ROTA_SESSAO = ("POST", "/session")


def rotas_basicas():
    return {
        ("GET", "/global/health"): (200, {"healthy": True, "version": "1.19.5"}),
        ROTA_SESSAO: (200, {"id": "sess-1", "title": "voz"}),
        ("POST", "/session/sess-1/message"): (200, RESPOSTA_PADRAO),
        ("POST", "/session/sess-1/abort"): (200, True),
        ("POST", "/session/sess-1/permissions/perm-9"): (200, True),
    }


class ClienteBase(unittest.TestCase):
    def setUp(self):
        self.falso = ServidorFalsoOpencode(rotas_basicas())
        self.cliente = ClienteOpenCode(self.falso.url())

    def tearDown(self):
        self.falso.parar()


class TestSaude(ClienteBase):
    def test_saude(self):
        self.assertEqual(self.cliente.saude()["healthy"], True)
        req = [r for r in self.falso.requisicoes if r["rota"] == "/global/health"]
        self.assertEqual(req[0]["metodo"], "GET")


class TestSessao(ClienteBase):
    def test_criar_sessao_devolve_id(self):
        self.assertEqual(self.cliente.criar_sessao(), "sess-1")
        req = [r for r in self.falso.requisicoes if r["rota"] == "/session"][0]
        self.assertEqual(req["metodo"], "POST")


class TestMensagem(ClienteBase):
    def test_enviar_mensagem_forca_modelo_agente_e_extrai_texto(self):
        texto = self.cliente.enviar_mensagem("sess-1", "Que horas são?")
        self.assertEqual(texto, "Bom dia. Como posso ajudar?")
        req = [r for r in self.falso.requisicoes
               if r["rota"] == "/session/sess-1/message"][0]
        corpo = json.loads(req["corpo"].decode("utf-8"))
        self.assertEqual(corpo["parts"][0]["type"], "text")
        self.assertEqual(corpo["parts"][0]["text"], "Que horas são?")
        self.assertEqual(corpo["model"]["providerID"], "opencode")
        self.assertEqual(corpo["model"]["modelID"], "glm-5.3-flash-free")
        self.assertEqual(corpo["agent"], "jarvis")

    def test_resposta_sem_parte_texto_vazia(self):
        falso = ServidorFalsoOpencode(rotas={
            ("POST", "/session/sess-1/message"): (200, {"info": {}, "parts": []}),
        })
        try:
            cliente = ClienteOpenCode(falso.url())
            self.assertEqual(cliente.enviar_mensagem("sess-1", "oi"), "")
        finally:
            falso.parar()


class TestAbortEPermissao(ClienteBase):
    def test_abortar(self):
        self.assertTrue(self.cliente.abortar("sess-1"))
        req = [r for r in self.falso.requisicoes
               if r["rota"] == "/session/sess-1/abort"][0]
        self.assertEqual(req["metodo"], "POST")

    def test_responder_permissao_repassa_verbatim(self):
        self.assertTrue(self.cliente.responder_permissao("sess-1", "perm-9", "once"))
        req = [r for r in self.falso.requisicoes
               if r["rota"] == "/session/sess-1/permissions/perm-9"][0]
        corpo = json.loads(req["corpo"].decode("utf-8"))
        self.assertEqual(corpo["response"], "once")


class TestAuthEErros(unittest.TestCase):
    def test_senha_gera_basic_auth(self):
        falso = ServidorFalsoOpencode(rotas=rotas_basicas(), exigir_auth=True)
        try:
            cliente = ClienteOpenCode(falso.url(), senha="segredo-do-teste")
            self.assertEqual(cliente.criar_sessao(), "sess-1")
            req = [r for r in falso.requisicoes if r["rota"] == "/session"][0]
            esperado = "Basic " + base64.b64encode(b"opencode:segredo-do-teste").decode()
            self.assertEqual(req["auth"], esperado)
        finally:
            falso.parar()

    def test_401_vira_erro_legivel_sem_vazar_senha(self):
        falso = ServidorFalsoOpencode(exigir_auth=True)
        try:
            cliente = ClienteOpenCode(falso.url())  # sem senha
            with self.assertRaises(ErroOpenCode) as contexto:
                cliente.criar_sessao()
            self.assertEqual(contexto.exception.etapa, "autenticação")
            self.assertEqual(contexto.exception.status, 401)
            self.assertNotIn("segredo", str(contexto.exception))
        finally:
            falso.parar()

    def test_conexao_recusada(self):
        cliente = ClienteOpenCode(f"http://127.0.0.1:{porta_livre()}")
        with self.assertRaises(ErroOpenCode) as contexto:
            cliente.saude()
        self.assertEqual(contexto.exception.etapa, "conexão")

    def test_erro_http_informa_etapa_e_status(self):
        falso = ServidorFalsoOpencode(rotas={ROTA_SESSAO: (500, {"erro": "boom"})})
        try:
            cliente = ClienteOpenCode(falso.url())
            with self.assertRaises(ErroOpenCode) as contexto:
                cliente.criar_sessao()
            self.assertEqual(contexto.exception.etapa, "sessão")
            self.assertEqual(contexto.exception.status, 500)
        finally:
            falso.parar()


if __name__ == "__main__":
    unittest.main()
