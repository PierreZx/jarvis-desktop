"""Servidor OpenCode falso para testes de processo — Task 3.

Aceita tanto `script N` quanto o formato do opencode real:
`script serve --hostname 127.0.0.1 --port N`. Nada real é chamado.
"""
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

porta = None
if "--port" in sys.argv:
    porta = int(sys.argv[sys.argv.index("--port") + 1])
else:
    for argumento in sys.argv[1:]:
        if argumento.isdigit():
            porta = int(argumento)
            break
if porta is None:
    raise SystemExit("porta não informada")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path.split("?")[0] == "/global/health":
            dados = json.dumps({"healthy": True, "version": "falso"}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(dados)))
            self.end_headers()
            self.wfile.write(dados)
        else:
            self.send_error(404)


ThreadingHTTPServer(("127.0.0.1", porta), Handler).serve_forever()
