"""Gerencia o processo `opencode serve` local para a interface de voz.

Reaproveita um servidor saudável já na porta; só encerra processos que ele
mesmo iniciou. A senha (OPENCODE_SERVER_PASSWORD) vem do ambiente e nunca é
gravada em disco ou log.
"""

import os
import shutil
import subprocess
import time

from .opencode import ClienteOpenCode, ErroOpenCode

CREATE_NO_WINDOW = 0x08000000
SERVIDOR_OPENCODE_REQUERIDO = 0


class GerenciadorOpenCode:
    def __init__(self, diretorio_projeto, porta=4097, comando=None, senha=None):
        self.diretorio = str(diretorio_projeto)
        self.porta = porta
        self._comando = comando or self._comando_padrao()
        self.senha = senha  # se None, usa o ambiente ao iniciar cliente
        self.processo = None

    @staticmethod
    def _comando_padrao():
        encontrado = shutil.which("opencode.cmd") or shutil.which("opencode")
        if not encontrado:
            candidato = os.path.join(os.environ.get("APPDATA", ""), "npm", "opencode.cmd")
            if os.path.isfile(candidato):
                candidato = os.path.join(os.environ.get("APPDATA", ""), "npm", "opencode.cmd")
                return [candidato]
            raise ErroOpenCode("conexão", detalhe="opencode não encontrado no PATH")
        return [encontrado]

    def _url(self):
        return f"http://127.0.0.1:{self.porta}"

    def _novo_cliente(self):
        senha = self.senha if self.senha is not None else os.environ.get("OPENCODE_SERVER_PASSWORD")
        return ClienteOpenCode(self._url(), senha=senha or None)

    def conectar(self, espera=60):
        """Reaproveita o servidor existente na porta ou inicia um novo."""
        cliente = self._novo_cliente()
        try:
            if cliente.saude().get("healthy"):
                return cliente  # reaproveitado; não é nosso para encerrar
        except ErroOpenCode:
            pass

        ambiente = os.environ.copy()
        if self.senha:
            ambiente["OPENCODE_SERVER_PASSWORD"] = self.senha
        self.processo = subprocess.Popen(
            self._comando + ["serve", "--hostname", "127.0.0.1",
                             "--port", str(self.porta)],
            cwd=self.diretorio,
            env=ambiente,
            creationflags=CREATE_NO_WINDOW,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        limite = time.monotonic() + espera
        while time.monotonic() < limite:
            if self.processo.poll() is not None:
                break
            try:
                if cliente.saude().get("healthy"):
                    return cliente
            except ErroOpenCode:
                time.sleep(1)
        self.encerrar()
        raise ErroOpenCode("conexão",
                           detalhe=f"opencode serve não respondeu na porta {self.porta}")

    def encerrar(self):
        """Encerra apenas o processo que este gerenciador iniciou."""
        if self.processo is not None:
            self.processo.terminate()
            try:
                self.processo.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.processo.kill()
            self.processo = None
