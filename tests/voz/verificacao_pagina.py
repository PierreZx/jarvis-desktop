"""Verificação local da página servida pelo backend real (sem modelo, sem OpenCode)."""
import json
import sys
import threading
import time
import urllib.request
import urllib.error
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "voz"))

from backend.servidor import criar_servidor

servidor = criar_servidor(porta=0)  # porta aleatória livre
porta = servidor.server_address[1]
thread = threading.Thread(target=servidor.serve_forever, daemon=True)
thread.start()
time.sleep(0.3)
base = f"http://127.0.0.1:{porta}"

with urllib.request.urlopen(f"{base}/", timeout=5) as r:
    html = r.read().decode("utf-8")
    assert r.status == 200 and "Jarvis" in html and "btn-mic" in html
print("PAGINA_OK")

for recurso in ("/app.js", "/estilo.css"):
    with urllib.request.urlopen(f"{base}{recurso}", timeout=5) as r:
        assert r.status == 200
print("RECURSOS_OK")

with urllib.request.urlopen(f"{base}/api/health", timeout=5) as r:
    dados = json.loads(r.read().decode())
    assert dados["ok"] and dados["estado"] == "aguardando"
print("HEALTH_OK")

try:
    urllib.request.urlopen(f"{base}/sim/estado/ouvindo", timeout=5)
    raise SystemExit("FALHA: /sim deveria existir só no simulador")
except urllib.error.HTTPError as erro:
    assert erro.code == 404
print("GUARDA_SIM_OK")

servidor.encerrar()
print("VERIFICACAO_PAGINA_OK")
