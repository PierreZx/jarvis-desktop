"""Cliente HTTP do servidor OpenCode local (urllib, biblioteca padrão).

Credenciais vivem aqui e nunca saem deste módulo: erros não as incluem.
Modelo e agente são forçados por requisição, sem alterar opencode.json.
"""

import base64
import json
import urllib.error
import urllib.request

MODELO_PADRAO = {"providerID": "opencode", "modelID": "glm-5.3-flash-free"}
AGENTE_PADRAO = "jarvis"


class ErroOpenCode(Exception):
    """Falha de comunicação com o OpenCode, no contrato de honestidade do projeto."""

    def __init__(self, etapa, status=None, detalhe=""):
        self.etapa = etapa
        self.status = status
        partes = [f"[etapa: {etapa}"]
        if status:
            partes.append(f", HTTP {status}")
        partes.append("]")
        if detalhe:
            partes.append(f" {detalhe}")
        self.mensagem = "".join(partes)
        super().__init__(self.mensagem)


class ClienteOpenCode:
    def __init__(self, base_url, usuario=None, senha=None,
                 modelo=None, agente=None,
                 timeout_curto=10, timeout_mensagem=300):
        self.base_url = base_url.rstrip("/")
        self.usuario = usuario or "opencode"
        self.senha = senha or ""
        self.modelo = modelo or MODELO_PADRAO
        self.agente = agente or AGENTE_PADRAO
        self.timeout_curto = timeout_curto
        self.timeout_mensagem = timeout_mensagem

    # infraestrutura --------------------------------------------------------
    def _cabecalhos(self):
        cab = {"Content-Type": "application/json"}
        if self.senha:
            credencial = base64.b64encode(
                f"{self.usuario}:{self.senha}".encode("utf-8")).decode("ascii")
            cab["Authorization"] = "Basic " + credencial
        return cab

    def _chamar(self, metodo, rota, corpo=None, timeout=None):
        url = f"{self.base_url}{rota}"
        dados = json.dumps(corpo, ensure_ascii=False).encode("utf-8") if corpo is not None else None
        requisicao = urllib.request.Request(url, data=dados, method=metodo,
                                            headers=self._cabecalhos())
        try:
            with urllib.request.urlopen(requisicao, timeout=timeout or self.timeout_curto) as resposta:
                bruto = resposta.read().decode("utf-8")
                return json.loads(bruto) if bruto else {}
        except urllib.error.HTTPError as erro:
            if erro.code in (401, 403):
                raise ErroOpenCode("autenticação", erro.code) from None
            etapa = self._etapa_da_rota(metodo, rota)
            raise ErroOpenCode(etapa, erro.code) from None
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError):
            raise ErroOpenCode("conexão") from None

    @staticmethod
    def _etapa_da_rota(metodo, rota):
        if "permissions" in rota:
            return "permissão"
        if rota.endswith("/abort"):
            return "interrupção"
        if rota == "/session" and metodo == "POST":
            return "sessão"
        if rota == "/global/health":
            return "saúde"
        if "/message" in rota:
            return "geração"
        return "requisição"

    # API --------------------------------------------------------------------
    def saude(self):
        return self._chamar("GET", "/global/health")

    def criar_sessao(self):
        resposta = self._chamar("POST", "/session", {"title": "voz"})
        return resposta.get("id", "")

    def enviar_mensagem(self, sessao_id, texto):
        corpo = {
            "parts": [{"type": "text", "text": texto}],
            "model": self.modelo,
            "agent": self.agente,
        }
        resposta = self._chamar("POST", f"/session/{sessao_id}/message",
                                corpo, timeout=self.timeout_mensagem)
        for parte in resposta.get("parts", []):
            if parte.get("type") == "text":
                return parte.get("text", "")
        return ""

    def abortar(self, sessao_id):
        self._chamar("POST", f"/session/{sessao_id}/abort")
        return True

    def responder_permissao(self, sessao_id, permissao_id, resposta):
        self._chamar("POST",
                     f"/session/{sessao_id}/permissions/{permissao_id}",
                     {"response": resposta})
        return True
