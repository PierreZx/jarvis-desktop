"""Ouvinte do stream /event do OpenCode — encaminha pedidos de permissão à página.

A página decide (botões); nada é auto-aprovado. Reconecta sozinho se o
servidor cair. Só encaminha eventos da sessão dedicada da voz.
"""

import base64
import json
import threading
import urllib.error
import urllib.request


class OuvinteEventos:
    def __init__(self, base_url, sessao_id, bus, usuario=None, senha=None,
                 intervalo_reconexao=2):
        self.base_url = base_url.rstrip("/")
        self.sessao_id = sessao_id
        self.bus = bus
        self.usuario = usuario or "opencode"
        self.senha = senha or ""
        self.intervalo = intervalo_reconexao
        self._parar = threading.Event()
        self._thread = None

    def iniciar(self):
        self._parar.clear()
        self._thread = threading.Thread(target=self._rodar, daemon=True)
        self._thread.start()

    def viva(self):
        return bool(self._thread and self._thread.is_alive())

    def parar(self):
        self._parar.set()
        if self._thread:
            self._thread.join(timeout=5)
            self._thread = None

    def _cabecalhos(self):
        cab = {"Accept": "text/event-stream"}
        if self.senha:
            credencial = base64.b64encode(
                f"{self.usuario}:{self.senha}".encode("utf-8")).decode("ascii")
            cab["Authorization"] = "Basic " + credencial
        return cab

    def _rodar(self):
        while not self._parar.is_set():
            try:
                requisicao = urllib.request.Request(
                    f"{self.base_url}/event", headers=self._cabecalhos())
                with urllib.request.urlopen(requisicao, timeout=None) as resposta:
                    for linha_bruta in resposta:
                        if self._parar.is_set():
                            return
                        linha = linha_bruta.decode("utf-8").strip()
                        if linha.startswith("data: "):
                            try:
                                evento = json.loads(linha[len("data: "):])
                            except ValueError:
                                continue
                            self._processar(evento)
            except (urllib.error.URLError, ConnectionError, OSError, ValueError):
                pass
            if self._parar.wait(self.intervalo):
                return

    def _processar(self, evento):
        tipo = str(evento.get("type", ""))
        if "permission" not in tipo.lower():
            return
        propriedades = evento.get("properties", {}) or {}
        if propriedades.get("sessionID") != self.sessao_id:
            return
        dados = {
            "estado": "permissao",
            "id": str(propriedades.get("id", "")),
            "titulo": str(propriedades.get("title")
                          or propriedades.get("action") or "ferramenta"),
        }
        self.bus.publicar_estado("permissao", dados)
