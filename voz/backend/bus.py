"""Barramento de eventos para o stream SSE da página."""

import json
import queue
import threading
import time


class Bus:
    """Distribui eventos para assinantes (um por conexão SSE)."""

    def __init__(self):
        self._lock = threading.Lock()
        self._inscritos = []

    def inscrever(self):
        fila = queue.Queue(maxsize=100)
        with self._lock:
            self._inscritos.append(fila)
        return fila

    def cancelar(self, fila):
        with self._lock:
            if fila in self._inscritos:
                self._inscritos.remove(fila)

    def publicar(self, tipo, dados=None):
        evento = {"tipo": tipo, "dados": dados if dados is not None else {}, "ts": time.time()}
        with self._lock:
            alvos = list(self._inscritos)
        for fila in alvos:
            try:
                fila.put_nowait(evento)
            except queue.Full:
                pass  # assinante lento é descartado; página pode reconectar
        return evento

    def publicar_estado(self, estado, dados=None):
        dados = dict(dados or {})
        dados["estado"] = estado
        return self.publicar("estado", dados)

    @staticmethod
    def serializar(evento):
        return "data: " + json.dumps(evento, ensure_ascii=False) + "\n\n"
