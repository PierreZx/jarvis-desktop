"""Testes de estados.py — Task 1."""
import unittest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "voz"))

from backend import estados


class TestEstados(unittest.TestCase):
    def test_valores_esperados(self):
        esperados = {
            "aguardando", "ouvindo", "pensando",
            "texto", "falando", "erro", "permissao",
        }
        self.assertEqual(estados.VALORES, esperados)

    def test_padrao(self):
        self.assertEqual(estados.PADRAO, "aguardando")


if __name__ == "__main__":
    unittest.main()
