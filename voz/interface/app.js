/* Jarvis — voz · cliente da página (sem credenciais: tudo passa pelo backend) */
"use strict";

const $ = (id) => document.getElementById(id);
const pill = $("pill");
const chat = $("chat");
const painelErro = $("painel-erro");
const erroTexto = $("erro-texto");
const painelPermissao = $("painel-permissao");
const permissaoTitulo = $("permissao-titulo");
const entrada = $("texto");
const botaoMic = $("btn-mic");
const audioTTS = $("tts");

/* quando a fala termina, volta ao estado de espera */
audioTTS.onended = () => { chamar("/api/estado", { estado: "aguardando" }); };
let permissaoId = null;
let ultimaFalaUsuario = null;
let transcricaoEmCurso = false;

/* ---------- estados (contrato com o futuro olho 3D) ---------- */
function aplicarEstado(dados) {
  const estado = dados.estado || "aguardando";
  document.body.dataset.estado = estado;
  pill.textContent = estado;

  if (estado === "erro") {
    erroTexto.textContent = dados.mensagem
      || `na etapa: ${dados.etapa || "desconhecida"}${dados.status ? ` (HTTP ${dados.status})` : ""}`;
    painelErro.hidden = false;
  } else {
    painelErro.hidden = true;
  }

  if (estado === "permissao") {
    permissaoId = dados.id || null;
    permissaoTitulo.textContent = dados.titulo || "ferramenta";
    painelPermissao.hidden = false;
  } else {
    painelPermissao.hidden = true;
  }

  if (dados.transcricao && estado === "texto" && !transcricaoEmCurso) {
    if (ultimaFalaUsuario !== dados.transcricao) {
      adicionarMensagem("usuario", dados.transcricao);
      ultimaFalaUsuario = dados.transcricao;
    }
    entrada.value = "";
  }
  if (dados.resposta && estado === "texto") {
    adicionarMensagem("jarvis", dados.resposta);
    ultimaFalaUsuario = null;
    falar(dados.resposta);
  }
}

const fonte = new EventSource("/api/eventos");
fonte.onmessage = (evento) => {
  try {
    const ev = JSON.parse(evento.data);
    if (ev.tipo === "estado") aplicarEstado(ev.dados);
  } catch { /* evento malformado é ignorado */ }
};

/* ---------- chat ---------- */
function adicionarMensagem(autor, texto) {
  if (!texto) return;
  const div = document.createElement("div");
  div.className = `msg ${autor}`;
  div.textContent = texto;
  chat.appendChild(div);
  chat.scrollTop = chat.scrollHeight;
}

async function enviarTexto() {
  const texto = entrada.value.trim();
  if (!texto) return;
  adicionarMensagem("usuario", texto);
  entrada.value = "";
  await chamar("/api/mensagem", { texto });
}

/* ---------- microfone (pressionar para falar) ---------- */
let gravador = null;
let pedacos = [];
let fluxo = null;

botaoMic.addEventListener("pointerdown", async () => {
  if (gravador) return;
  try {
    fluxo = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    erroTexto.textContent = "microfone não autorizado no navegador";
    painelErro.hidden = false;
    return;
  }
  pedacos = [];
  gravador = new MediaRecorder(fluxo);
  gravador.ondataavailable = (e) => pedacos.push(e.data);
  gravador.onstop = async () => {
    fluxo.getTracks().forEach((t) => t.stop());
    const blob = new Blob(pedacos, { type: gravador.mimeType || "audio/webm" });
    gravador = null;
    await enviarAudio(blob);
  };
  gravador.start();
  await chamar("/api/estado", { estado: "ouvindo" });
});

window.addEventListener("pointerup", async () => {
  if (gravador && gravador.state === "recording") gravador.stop();
  await chamar("/api/estado", { estado: "aguardando" });
});

async function enviarAudio(blob) {
  transcricaoEmCurso = true;
  try {
    const resposta = await fetch("/api/audio", {
      method: "POST",
      headers: { "Content-Type": blob.type || "audio/webm" },
      body: blob,
    });
    const dados = await resposta.json().catch(() => ({}));
    if (resposta.ok && dados.transcricao) {
      ultimaFalaUsuario = dados.transcricao;
      entrada.value = dados.transcricao;
      await enviarTexto();
    } else {
      erroTexto.textContent = dados.erro || "falha ao transcrever";
      painelErro.hidden = false;
    }
  } finally { transcricaoEmCurso = false; }
}

/* ---------- TTS (quando instalado; silencioso antes disso) ---------- */
async function falar(texto) {
  if (!texto) return;
  const resposta = await fetch("/api/falar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ texto }),
  });
  if (!resposta.ok) return; // 503 = TTS ainda não instalado, ignorado
  const dados = await resposta.json().catch(() => null);
  if (dados && dados.url) {
    audioTTS.src = dados.url;
    audioTTS.volume = $("vol").value / 100;
    audioTTS.play().catch(() => {});
  }
}

/* ---------- controles ---------- */
async function chamar(rota, corpo = {}) {
  const resposta = await fetch(rota, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  });
  const dados = await resposta.json().catch(() => ({}));
  return { resposta, dados };
}

$("btn-enviar").addEventListener("click", enviarTexto);
entrada.addEventListener("keydown", (e) => { if (e.key === "Enter") enviarTexto(); });

$("btn-interromper").addEventListener("click", async () => {
  await chamar("/api/interromper");
});

$("btn-nova-sessao").addEventListener("click", async () => {
  await chamar("/api/nova-sessao");
  chat.textContent = "";
});

$("btn-permitir").addEventListener("click", async () => {
  if (permissaoId) await chamar(`/api/permissao/${permissaoId}`, { resposta: "once" });
});

$("btn-negar").addEventListener("click", async () => {
  if (permissaoId) await chamar(`/api/permissao/${permissaoId}`, { resposta: "reject" });
});

$("vol").addEventListener("input", () => {
  audioTTS.volume = $("vol").value / 100;
});

/* estado inicial */
fetch("/api/health").then((r) => r.json()).then(aplicarEstado).catch(() => {});
