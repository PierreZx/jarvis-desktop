"""Verificação de integração real, sem chamadas de modelo.

Inicia (ou reaproveita) o opencode serve na porta de teste, confirma saúde,
cria uma sessão real (não chama modelo) e encerra o processo que iniciou.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "voz"))

from backend.gerenciador import GerenciadorOpenCode

PROJETO = Path(__file__).resolve().parents[2]
g = GerenciadorOpenCode(PROJETO, porta=4097)
try:
    cliente = g.conectar(espera=60)
    saude = cliente.saude()
    print("SAUDE:", saude)
    sessao = cliente.criar_sessao()
    print("SESSAO_CRIADA:", bool(sessao), "(id oculto)")
    assert saude.get("healthy") is True
    assert bool(sessao)
    print("INTEGRACAO_OK")
finally:
    g.encerrar()
