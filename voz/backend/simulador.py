"""Simulador do backend de voz — apenas para conferência visual da página.

NÃO conversa com o OpenCode. O cliente é falso e as respostas são fixas.
Para percorrer os estados manualmente, com o simulador no ar:
  http://127.0.0.1:8788/sim/estado/ouvindo   (troque o nome do estado)
Rotas /sim/* só funcionam aqui; no backend real retornam 404.

Executar pela pasta voz:  py -m backend.simulador
"""
import json
import time
from pathlib import Path

from .servidor import criar_servidor


class ClienteSimulado:
    def __init__(self):
        self.base_url = ""  # desliga o ouvinte de eventos
        self.usuario = "simulado"
        self.senha = ""

    def criar_sessao(self):
        return "sess-simulada"

    def enviar_mensagem(self, sessao_id, texto):
        time.sleep(0.8)  # simula tempo de geração
        return f"[simulação] Você disse: «{texto}». O backend real conversaria com o Jarvis agora."

    def abortar(self, sessao_id):
        return True

    def responder_permissao(self, sessao_id, permissao_id, resposta):
        return True


def main():
    servidor = criar_servidor(porta=8788, cliente=ClienteSimulado())
    servidor.simulador = True
    servidor.sessao_id = "sess-simulada"
    print("SIMULADOR: página em http://127.0.0.1:8788 (não conecta ao OpenCode)")
    print("Estados de conferência: /sim/estado/ouvindo, /sim/estado/pensando, ...")
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        servidor.encerrar()


if __name__ == "__main__":
    main()
