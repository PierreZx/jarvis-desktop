"""Testes de gerenciador.py — Task 3. Processo falso substitui o opencode serve real."""
import unittest
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "voz"))

from backend.gerenciador import GerenciadorOpenCode
from backend.opencode import ErroOpenCode

PASTA_TESTES = Path(__file__).resolve().parent


class GerenciadorBase(unittest.TestCase):
    def tearDown(self):
        self.g.encerrar() if hasattr(self, "g") else None


class TestReaproveitar(GerenciadorBase):
    def test_reaproveita_servidor_existente_sem_novo_processo(self):
        if __package__:
            from .test_opencode import ServidorFalsoOpencode, rotas_basicas
        else:  # unittest discover -s tests/voz carrega os módulos sem pacote
            from test_opencode import ServidorFalsoOpencode, rotas_basicas
        falso = ServidorFalsoOpencode(rotas=rotas_basicas())
        try:
            self.g = GerenciadorOpenCode(PASTA_TESTES, porta=falso.porta)
            cliente = self.g.conectar(espera=5)
            self.assertTrue(cliente.saude()["healthy"])
            self.assertIsNone(self.g.processo)  # nada foi iniciado
        finally:
            falso.parar()


class TestIniciarProcesso(GerenciadorBase):
    def test_inicia_processo_falso_e_encerra(self):
        comando = [sys.executable, str(PASTA_TESTES / "servidor_falso_processo.py")]
        # porta livre escolhida pelo SO:
        import socket
        s = socket.socket()
        s.bind(("127.0.0.1", 0))
        porta = s.getsockname()[1]
        s.close()
        self.g = GerenciadorOpenCode(PASTA_TESTES, porta=porta, comando=comando)
        cliente = self.g.conectar(espera=15)
        self.assertTrue(cliente.saude()["healthy"])
        self.assertIsNotNone(self.g.processo)
        self.g.encerrar()
        self.assertIsNone(self.g.processo)

    def test_falha_ao_iniciar_vira_erro_conexao(self):
        comando = ["cmd", "/c", "exit", "1"]
        import socket
        s = socket.socket()
        s.bind(("127.0.0.1", 0))
        porta = s.getsockname()[1]
        s.close()
        self.g = GerenciadorOpenCode(PASTA_TESTES, porta=porta, comando=comando)
        with self.assertRaises(ErroOpenCode) as contexto:
            self.g.conectar(espera=3)
        self.assertEqual(contexto.exception.etapa, "conexão")


if __name__ == "__main__":
    unittest.main()
