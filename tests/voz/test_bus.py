"""Testes de bus.py — Task 1."""
import unittest
import queue
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "voz"))

from backend.bus import Bus


class TestBus(unittest.TestCase):
    def test_publicar_entrega_para_cada_inscrito(self):
        bus = Bus()
        q1 = bus.inscrever()
        q2 = bus.inscrever()
        bus.publicar("estado", {"estado": "ouvindo"})
        e1 = q1.get(timeout=2)
        e2 = q2.get(timeout=2)
        self.assertEqual(e1["tipo"], "estado")
        self.assertEqual(e1["dados"], {"estado": "ouvindo"})
        self.assertEqual(e2["tipo"], "estado")

    def test_cancelar_para_de_entregar(self):
        bus = Bus()
        q = bus.inscrever()
        bus.cancelar(q)
        bus.publicar("estado", {"estado": "erro"})
        with self.assertRaises(queue.Empty):
            q.get(timeout=0.3)

    def test_evento_tem_timestamp(self):
        bus = Bus()
        q = bus.inscrever()
        bus.publicar("ping")
        evento = q.get(timeout=2)
        self.assertIn("ts", evento)


if __name__ == "__main__":
    unittest.main()
