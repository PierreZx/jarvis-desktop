"""Servidor HTTP local do backend de voz (apenas biblioteca padrão).

Escuta somente em 127.0.0.1. Serve a página em voz/interface/ e expõe a API
usada pela página. Nenhuma credencial chega à página.
"""

import base64
import json
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from . import estados
from .bus import Bus
from .opencode import ErroOpenCode
from .pipeline import NaoInstalado, converter_webm_wav, stt_transcrever, tts_sintetizar

LIMITE_UPLOAD_PADRAO = 26_214_400  # 25 MB

PASTA_INTERFACE = Path(__file__).resolve().parents[1] / "interface"

TIPOS_MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
}


class ServidorVoz(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, endereco, bus=None, cliente=None):
        super().__init__(endereco, Manipulador)
        self.bus = bus or Bus()
        self.cliente = cliente
        self.sessao_id = None
        self.limite_upload = LIMITE_UPLOAD_PADRAO
        self.ouvinte = None
        self._lock = threading.Lock()
        self._estado = estados.PADRAO

    def estado_atual(self):
        with self._lock:
            return self._estado

    def iniciar_ouvinte(self):
        base_url = getattr(self.cliente, "base_url", None)
        if not base_url or not self.sessao_id:
            return
        from .ouvinte import OuvinteEventos
        if self.ouvinte is not None:
            self.ouvinte.parar()
        self.ouvinte = OuvinteEventos(
            base_url, self.sessao_id, self.bus,
            usuario=getattr(self.cliente, "usuario", None),
            senha=getattr(self.cliente, "senha", None),
        )
        self.ouvinte.iniciar()

    def encerrar(self):
        if self.ouvinte is not None:
            self.ouvinte.parar()
            self.ouvinte = None
        self.shutdown()
        self.server_close()

    def definir_estado(self, novo, dados=None):
        with self._lock:
            self._estado = novo
        self.bus.publicar_estado(novo, dados)


class Manipulador(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, formato, *args):  # não polui console com dados da conversa
        pass

    # helpers -------------------------------------------------------------
    def _json(self, codigo, objeto):
        corpo = json.dumps(objeto, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(corpo)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(corpo)

    def _arquivo(self, caminho):
        if not caminho.is_file():
            self.send_error(404)
            return
        corpo = caminho.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", TIPOS_MIME.get(caminho.suffix, "application/octet-stream"))
        self.send_header("Content-Length", str(len(corpo)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(corpo)

    # GET ------------------------------------------------------------------
    def do_GET(self):
        servidor = self.server
        rota = self.path.split("?", 1)[0]
        if rota == "/api/health":
            self._json(200, {"ok": True, "estado": servidor.estado_atual()})
            return
        if rota == "/api/eventos":
            self._stream_sse()
            return
        if rota == "/":
            self._arquivo(PASTA_INTERFACE / "index.html")
            return
        if rota in ("/app.js", "/estilo.css"):
            self._arquivo(PASTA_INTERFACE / rota.lstrip("/"))
            return
        if rota.startswith("/sim/"):
            # só existe no simulador (servidor.simulador = True); conferência visual
            nome = rota.rsplit("/", 1)[1]
            if getattr(self.server, "simulador", False) and nome in estados.VALORES:
                self.server.definir_estado(nome)
                self._json(200, {"ok": True})
                return
        self.send_error(404)

    def _stream_sse(self):
        fila = self.server.bus.inscrever()
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        try:
            while True:
                try:
                    evento = fila.get(timeout=10)
                except Exception:
                    self.wfile.write(": keep-alive\n\n".encode("utf-8"))
                    self.wfile.flush()
                    continue
                self.wfile.write(Bus.serializar(evento).encode("utf-8"))
                self.wfile.flush()
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            pass
        finally:
            self.server.bus.cancelar(fila)


    # POST -----------------------------------------------------------------
    def do_POST(self):
        servidor = self.server
        rota = self.path.split("?", 1)[0]

        if rota == "/api/audio":
            self._rota_audio()
            return

        try:
            corpo = self._ler_corpo_json()
        except ValueError:
            self._json(400, {"erro": "corpo inválido"})
            return

        if rota == "/api/mensagem":
            self._rota_mensagem(corpo)
        elif rota == "/api/audio":
            self._rota_audio()
        elif rota == "/api/falar":
            self._rota_falar(corpo)
        elif rota == "/api/estado":
            self._rota_estado(corpo)
        elif rota == "/api/interromper":
            self._rota_interromper()
        elif rota.startswith("/api/permissao/"):
            self._rota_permissao(rota.rsplit("/", 1)[1], corpo)
        elif rota == "/api/nova-sessao":
            self._rota_nova_sessao()
        else:
            self.send_error(404)

    def _ler_corpo_json(self):
        try:
            comprimento = int(self.headers.get("Content-Length") or 0)
            if comprimento <= 0 or comprimento > self.server.limite_upload:
                raise ValueError
            return json.loads(self.rfile.read(comprimento).decode("utf-8"))
        except (ValueError, json.JSONDecodeError) as erro:
            raise ValueError from erro

    def _rota_audio(self):
        servidor = self.server
        try:
            comprimento = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            self._json(400, {"erro": "Content-Length malformado"})
            return
        if comprimento > servidor.limite_upload:
            self._json(413, {"erro": "gravação maior que o limite"})
            return
        tipo = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if not (tipo.startswith("audio/") or tipo == "application/octet-stream"):
            self._json(400, {"erro": f"tipo de conteúdo não suportado: {tipo}"})
            return
        conteudo = self.rfile.read(comprimento) if comprimento else b""
        try:
            wav = converter_webm_wav(conteudo)
            texto = stt_transcrever(wav)
        except NaoInstalado as instalacao:
            servidor.definir_estado("erro", {"etapa": instalacao.mecanismo.lower()})
            self._json(503, {"erro": str(instalacao)})
            return
        except FileNotFoundError:
            self._erro_estado("FFmpeg não encontrado para converter a gravação",
                              "áudio", None, 502)
            return
        except subprocess.CalledProcessError:
            self._erro_estado("Falha ao converter a gravação", "áudio", None, 502)
            return
        servidor.definir_estado("texto", {"transcricao": texto})
        self._json(200, {"transcricao": texto})

    def _rota_falar(self, corpo):
        texto = corpo.get("texto", "")
        if not texto.strip():
            self._json(400, {"erro": "texto vazio"})
            return
        try:
            mp3 = tts_sintetizar(texto)
        except NaoInstalado as instalacao:
            # silencioso: a interface não vira "erro" só porque o TTS ainda
            # não está disponível (ex.: sem internet); a resposta escrita segue válida
            self._json(503, {"erro": str(instalacao)})
            return
        url = "data:audio/mpeg;base64," + base64.b64encode(mp3).decode("ascii")
        self.server.definir_estado("falando")
        self._json(200, {"ok": True, "url": url})

    def _rota_mensagem(self, corpo):
        servidor = self.server
        cliente = servidor.cliente
        if cliente is None:
            self._erro_estado("OpenCode não conectado", "conexão", None, 503)
            return
        texto = corpo.get("texto", "")
        if not texto.strip():
            self._json(400, {"erro": "texto vazio"})
            return
        servidor.definir_estado("pensando")
        try:
            if not servidor.sessao_id:
                servidor.sessao_id = cliente.criar_sessao()
                servidor.iniciar_ouvinte()
            texto_enviado = texto
            if corpo.get("origem") == "voz":
                texto_enviado = (
                    "[Mensagem dita por voz — responda em 1 a 3 frases de prosa falável, "
                    "sem listas nem markdown] " + texto
                )
            resposta = cliente.enviar_mensagem(servidor.sessao_id, texto_enviado)
        except ErroOpenCode as erro:
            self._erro_estado(erro.mensagem, erro.etapa, erro.status, 502)
            return
        servidor.definir_estado("texto", {"resposta": resposta})
        self._json(200, {"resposta": resposta})

    def _sessao_garantida(self, cliente):
        if not self.server.sessao_id:
            self.server.sessao_id = cliente.criar_sessao()
            self.server.iniciar_ouvinte()
        return self.server.sessao_id

    def _rota_estado(self, corpo):
        novo = corpo.get("estado", "")
        if novo not in ("aguardando", "ouvindo"):
            self._json(400, {"erro": "estado não permitido via página"})
            return
        self.server.definir_estado(novo)
        self._json(200, {"ok": True})

    def _rota_interromper(self):
        servidor = self.server
        cliente = servidor.cliente
        if cliente is not None:
            try:
                cliente.abortar(self._sessao_garantida(cliente))
            except ErroOpenCode as erro:
                self._erro_estado(erro.mensagem, erro.etapa, erro.status, 502)
                return
        servidor.definir_estado("aguardando")
        self._json(200, {"ok": True})

    def _rota_permissao(self, permissao_id, corpo):
        servidor = self.server
        cliente = servidor.cliente
        resposta = corpo.get("resposta", "")
        if cliente is None:
            self._erro_estado("OpenCode não conectado", "conexão", None, 503)
            return
        try:
            cliente.responder_permissao(self._sessao_garantida(cliente),
                                        permissao_id, resposta)
        except ErroOpenCode as erro:
            self._erro_estado(erro.mensagem, erro.etapa, erro.status, 502)
            return
        servidor.definir_estado("aguardando")
        self._json(200, {"ok": True})

    def _rota_nova_sessao(self):
        servidor = self.server
        cliente = servidor.cliente
        if cliente is None:
            self._erro_estado("OpenCode não conectado", "conexão", None, 503)
            return
        try:
            servidor.sessao_id = cliente.criar_sessao()
            servidor.iniciar_ouvinte()
        except ErroOpenCode as erro:
            self._erro_estado(erro.mensagem, erro.etapa, erro.status, 502)
            return
        servidor.definir_estado("aguardando")
        self._json(200, {"sessao": servidor.sessao_id})
    def _erro_estado(self, mensagem, etapa, status, codigo_http):
        self.server.definir_estado("erro",
                                   {"etapa": etapa, "status": status,
                                    "mensagem": mensagem})
        self._json(codigo_http, {"erro": mensagem, "etapa": etapa, "status": status})


def criar_servidor(porta=8787, host="127.0.0.1", cliente=None):
    return ServidorVoz((host, porta), cliente=cliente)


def main():
    from .gerenciador import GerenciadorOpenCode

    pasta_voz = Path(__file__).resolve().parents[1]
    config = json.loads((pasta_voz / "config.json").read_text(encoding="utf-8"))
    projeto = pasta_voz.parent

    gerenciador = GerenciadorOpenCode(projeto, porta=config["porta_opencode"])
    cliente = gerenciador.conectar()

    servidor = criar_servidor(porta=config["porta_backend"],
                              host=config.get("host", "127.0.0.1"),
                              cliente=cliente)
    try:
        servidor.sessao_id = cliente.criar_sessao()
        servidor.iniciar_ouvinte()
    except ErroOpenCode:
        servidor.sessao_id = None  # a página mostra erro ao enviar a 1ª mensagem
    endereco = f"http://{config.get('host', '127.0.0.1')}:{config['porta_backend']}"
    print(f"Jarvis (voz): pagina em {endereco}")
    print(f"OpenCode: 127.0.0.1:{config['porta_opencode']} "
          f"({'reaproveitado' if gerenciador.processo is None else 'iniciado'})")
    print("Ctrl+C para encerrar.")
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        servidor.encerrar()
        gerenciador.encerrar()


if __name__ == "__main__":
    # Import relativo exige execução como módulo: py -m backend.servidor
    main()
