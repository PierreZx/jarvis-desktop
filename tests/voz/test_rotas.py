"""Testes das rotas de conversa do servidor — Task 2 (cliente falso injetado)."""
import unittest
import json
import socket
import sys
import threading
import time
import urllib.request
import urllib.error
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "voz"))

from backend.opencode import ErroOpenCode
from backend.servidor import criar_servidor


def porta_livre():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


class ClienteFalso:
    def __init__(self, erro_geracao=False):
        self.chamadas = []
        self.erro_geracao = erro_geracao

    def criar_sessao(self):
        self.chamadas.append(("criar_sessao",))
        return "sess-falsa"

    def enviar_mensagem(self, sessao_id, texto):
        self.chamadas.append(("enviar", sessao_id, texto))
        if self.erro_geracao:
            raise ErroOpenCode("geração", 500)
        return "resposta fictícia"

    def abortar(self, sessao_id):
        self.chamadas.append(("abortar", sessao_id))
        return True

    def responder_permissao(self, sessao_id, permissao_id, resposta):
        self.chamadas.append(("permissao", sessao_id, permissao_id, resposta))
        return True


class RotasBase(unittest.TestCase):
    def setUp(self):
        self.cliente = ClienteFalso()
        self.porta = porta_livre()
        self.servidor = criar_servidor(porta=self.porta, cliente=self.cliente)
        self.thread = threading.Thread(target=self.servidor.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.porta}"
        time.sleep(0.2)

    def tearDown(self):
        self.servidor.shutdown()
        self.servidor.server_close()

    def _post(self, rota, objeto=None):
        dados = json.dumps(objeto or {}).encode("utf-8")
        requisicao = urllib.request.Request(
            f"{self.base}{rota}", data=dados, method="POST",
            headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(requisicao, timeout=10) as resposta:
                return resposta.status, json.loads(resposta.read().decode("utf-8"))
        except urllib.error.HTTPError as erro:
            return erro.code, json.loads(erro.read().decode("utf-8"))

    def _estados_publicados(self):
        fila = self.servidor.bus.inscrever()
        vistos = []

        def coletar():
            try:
                while True:
                    vistos.append(fila.get(timeout=0.5))
            except Exception:
                pass
        thread = threading.Thread(target=coletar, daemon=True)
        thread.start()
        return vistos, thread


class TestMensagem(RotasBase):
    def test_mensagem_de_voz_recebe_prefixo_falavel(self):
        status, _ = self._post("/api/mensagem", {"texto": "que horas são?", "origem": "voz"})
        self.assertEqual(status, 200)
        enviado = [c[2] for c in self.cliente.chamadas if c[0] == "enviar"][0]
        self.assertEqual(enviado, "[Mensagem dita por voz — responda em 1 a 3 frases de prosa falável, sem listas nem markdown] que horas são?")

    def test_ciclo_completo_publica_estados(self):
        eventos, _ = self._estados_publicados()
        status, dados = self._post("/api/mensagem", {"texto": "Bom dia"})
        self.assertEqual(status, 200)
        self.assertEqual(dados["resposta"], "resposta fictícia")
        self.assertIn(("enviar", "sess-falsa", "Bom dia"), self.cliente.chamadas)
        self.assertIn(("criar_sessao",), self.cliente.chamadas)
        estados_publicados = [e["dados"]["estado"] for e in eventos if e["tipo"] == "estado"]
        self.assertIn("pensando", estados_publicados)
        self.assertIn("texto", estados_publicados)

    def test_erro_de_geracao_vira_estado_erro(self):
        self.cliente.erro_geracao = True
        eventos, _ = self._estados_publicados()
        status, dados = self._post("/api/mensagem", {"texto": "oi"})
        self.assertEqual(status, 502)
        self.assertEqual(dados["etapa"], "geração")
        self.assertEqual(dados["status"], 500)
        estados_publicados = [e["dados"]["estado"] for e in eventos if e["tipo"] == "estado"]
        self.assertIn("erro", estados_publicados)

    def test_sem_cliente_vira_erro_conexao(self):
        servidor = criar_servidor(porta=porta_livre(), cliente=None)
        thread = threading.Thread(target=servidor.serve_forever, daemon=True)
        thread.start()
        try:
            time.sleep(0.2)
            requisicao = urllib.request.Request(
                f"http://127.0.0.1:{servidor.server_address[1]}/api/mensagem",
                data=b'{"texto": "oi"}', method="POST",
                headers={"Content-Type": "application/json"})
            try:
                urllib.request.urlopen(requisicao, timeout=5)
                self.fail("deveria ter falhado")
            except urllib.error.HTTPError as erro:
                self.assertEqual(erro.code, 503)
        finally:
            servidor.shutdown()
            servidor.server_close()


class TestInterromperEPermissao(RotasBase):
    def test_interromper_chama_abort(self):
        status, _ = self._post("/api/interromper")
        self.assertEqual(status, 200)
        self.assertIn(("abortar", "sess-falsa"), self.cliente.chamadas)

    def test_permissao_repassada(self):
        status, _ = self._post("/api/permissao/perm-7", {"resposta": "once"})
        self.assertEqual(status, 200)
        self.assertIn(("permissao", "sess-falsa", "perm-7", "once"),
                      self.cliente.chamadas)

    def test_nova_sessao(self):
        status, dados = self._post("/api/nova-sessao")
        self.assertEqual(status, 200)
        self.assertEqual(dados["sessao"], "sess-falsa")
        self.assertIn(("criar_sessao",), self.cliente.chamadas)


if __name__ == "__main__":
    unittest.main()
