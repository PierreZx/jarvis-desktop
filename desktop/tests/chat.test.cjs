/* Integração DOM/IPC simulada: nenhum comando alcança o Rust ou o backend. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

test("CSP permite o data URI de áudio sem liberar rede no WebView", () => {
  const config = JSON.parse(readFileSync(join(__dirname, "../src-tauri/tauri.conf.json"), "utf8"));
  const diretivas = new Map(config.app.security.csp.split(";").map((p) => {
    const [nome, ...valores] = p.trim().split(/\s+/);
    return [nome, valores];
  }));
  assert.deepEqual(diretivas.get("media-src"), ["'self'", "data:"]);
  assert.deepEqual(diretivas.get("connect-src"), ["'self'", "ipc:", "http://ipc.localhost"]);
});

async function estabilizar() {
  for (let i = 0; i < 5; i++) await new Promise(setImmediate);
}

function criarAplicativo(armazenamento = new Map()) {
  const elementos = new Map(), listeners = new Map(), eventos = [], comandos = [], temporizadores = new Map();
  const falhas = new Map(), avisos = [], respostas = new Map();
  let audio = null;
  class AudioFalso {
    constructor() { audio = this; this.paused = true; }
    async play() { if (falhas.get("play")) throw new Error("autoplay bloqueado"); this.paused = false; }
    pause() { this.paused = true; }
  }
  let agora = 0, identificador = 0, salva = null;
  let geometria = { x: 250, y: 125, w: 650, h: 650, scaleFactor: 1.25 };
  class Elemento {
    constructor(id) {
      this.id = id; this.style = {}; this.children = []; this.hidden = id && id.startsWith("painel-");
      this.value = ""; this.dataset = {}; this.atributos = {}; this.ouvintes = new Map();
    }
    set textContent(texto) { this.texto = texto; this.children = []; }
    get textContent() { return this.texto || ""; }
    appendChild(filho) { this.children.push(filho); }
    append(...filhos) { this.children.push(...filhos); }
    setAttribute(nome, valor) { this.atributos[nome] = valor; }
    addEventListener(nome, callback) { this.ouvintes.set(nome, callback); }
    focus() {}
    getBoundingClientRect() {
      const w = geometria.w / geometria.scaleFactor, h = geometria.h / geometria.scaleFactor;
      return { x: 0, y: 0, width: w, height: h };
    }
  }
  function elemento(id) {
    if (!elementos.has(id)) elementos.set(id, new Elemento(id));
    return elementos.get(id);
  }
  async function emitir(nome, payload) {
    eventos.push({ nome, payload });
    for (const callback of listeners.get(nome) || []) callback({ payload });
  }
  function escutar(nome, callback) {
    if (!listeners.has(nome)) listeners.set(nome, []);
    listeners.get(nome).push(callback);
    return Promise.resolve(() => {});
  }
  const janela = {
    innerPosition: async () => ({ x: geometria.x, y: geometria.y }),
    innerSize: async () => ({ width: geometria.w, height: geometria.h }),
    scaleFactor: async () => geometria.scaleFactor,
    listen: escutar
  };
  const tauri = { window: { getCurrentWindow: () => janela },
    event: { listen: escutar, emit: emitir,
      emitTo: async (alvo, nome, payload) => eventos.push({ alvo, nome, payload }) },
    core: { invoke: async (nome, argumentos) => {
      comandos.push({ nome, argumentos });
      const chave = nome + (nome === "definir_chat_tela_cheia" ? ":" + argumentos.aberto : "");
      if (falhas.get(chave) > 0) {
        falhas.set(chave, falhas.get(chave) - 1);
        throw new Error("conexão falhou: os error 10061");
      }
      if (nome === "modo_atual") return true;
      if (nome === "preferencias_janela") return {};
      if (nome === "get_api") return "";
      if (nome === "post_bytes") {
        const dados = respostas.get("/api/audio") || { transcricao: "" };
        await emitir("jarvis:estado", { estado: "texto", transcricao: dados.transcricao });
        return JSON.stringify(dados);
      }
      if (nome === "post_api") {
        const corpo = JSON.parse(argumentos.corpo);
        if (argumentos.caminho === "/api/estado") await emitir("jarvis:estado", corpo);
        if (argumentos.caminho === "/api/falar") {
          await emitir("jarvis:estado", { estado: "falando" });
          return JSON.stringify({ url: "data:audio/mpeg;base64,bXAz" });
        }
        return JSON.stringify(respostas.get(argumentos.caminho) || {});
      }
      if (nome === "definir_modo_passivo") await emitir("jarvis:modo", argumentos.passivo);
      if (nome === "definir_chat_tela_cheia") {
        if (argumentos.aberto) {
          salva ||= geometria;
          geometria = { x: 0, y: 0, w: 1920, h: 1080, scaleFactor: 1.25 };
        } else if (salva) {
          geometria = salva;
          salva = null;
        }
        await emitir("tauri://resized", {});
      }
      return "{}";
    } } };
  const contexto = { Audio: AudioFalso, Blob, navigator: {}, performance: { now: () => agora },
    console: { ...console, warn: (...v) => avisos.push(v) }, ResizeObserver: class { observe() {} },
    setTimeout(callback, ms) { const id = ++identificador; temporizadores.set(id, { quando: agora + ms, callback }); return id; },
    clearTimeout(id) { temporizadores.delete(id); },
    setInterval(callback, ms) { const id = ++identificador; temporizadores.set(id, { quando: agora + ms, callback, intervalo: ms }); return id; },
    clearInterval(id) { temporizadores.delete(id); },
    document: { getElementById: elemento, createElement: () => new Elemento(), body: elemento("body") },
    window: { __TAURI__: tauri, matchMedia: () => ({ matches: false }), addEventListener() {} },
    localStorage: { getItem: (k) => armazenamento.get(k) || null, setItem: (k, v) => armazenamento.set(k, v) } };
  vm.runInNewContext(readFileSync(join(__dirname, "../ui/voz-nucleo.js"), "utf8"), contexto);
  const fonte = readFileSync(join(__dirname, "../ui/app.js"), "utf8");
  const marcador = "  /* ---------- estado inicial ---------- */";
  assert.ok(fonte.includes(marcador));
  vm.runInNewContext(fonte.replace(marcador, `
    globalThis.aplicativo = { abrirChat, fecharChat, adicionarMensagem, enviarAudio, chamar, podeEscutarVoz, medirFala,
      iniciarMicrofone, amostrarVoz,
      estado() { return { chatAberto, janelaExpandida, geometriaPrincipal, permissaoId, modoVoz, audioTocando }; } };
    ${marcador}`), contexto, { filename: "app.js" });
  return { aplicativo: contexto.aplicativo, elementos, eventos, comandos, emitir, armazenamento, falhas, avisos, respostas,
    definirContextoAudio(Contexto) { contexto.window.AudioContext = Contexto; },
    async ativarMicrofone() {
      const mic = { pedidos: 0, rms: 0, gravadores: [], track: { enabled: true, stop() { this.parado = true; } } };
      contexto.navigator.mediaDevices = { async getUserMedia() {
        mic.pedidos++;
        return { getAudioTracks: () => [mic.track], getTracks: () => [mic.track] };
      } };
      contexto.window.AudioContext = class {
        constructor() { this.state = "running"; }
        async resume() {}
        createAnalyser() { return { getFloatTimeDomainData(dados) { dados.fill(mic.rms); } }; }
        createMediaStreamSource() { return { connect() {} }; }
      };
      contexto.MediaRecorder = contexto.window.MediaRecorder = class {
        constructor() { this.state = "inactive"; this.mimeType = "audio/webm"; mic.gravadores.push(this); }
        start() { this.state = "recording"; }
        stop() {
          this.state = "inactive";
          this.ondataavailable({ data: new Blob(["audio"], { type: this.mimeType }) });
          this.onstop();
        }
      };
      await contexto.aplicativo.iniciarMicrofone();
      return mic;
    },
    async terminarFala() { audio.paused = true; audio.onended(); await estabilizar(); },
    async avancar(ms) {
      agora += ms;
      for (const [id, t] of [...temporizadores]) {
        if (t.quando <= agora) {
          temporizadores.delete(id);
          if (t.intervalo) temporizadores.set(id, { quando: t.quando + t.intervalo, callback: t.callback, intervalo: t.intervalo });
          t.callback();
        }
      }
      await estabilizar();
    } };
}

test("fullscreen precede DOM/morph; restauração tardia nunca publica monitor como olho compacto", async () => {
  const app = criarAplicativo();
  await estabilizar();
  await app.aplicativo.abrirChat();
  await app.avancar(450);
  assert.equal(app.elementos.get("painel-chat").hidden, false);
  assert.equal(app.elementos.get("painel-chat").style.opacity, "1");
  const abertura = app.comandos.filter((c) => c.nome === "definir_chat_tela_cheia");
  assert.deepEqual(abertura.map((c) => c.argumentos.aberto), [true]);
  const fechamento = app.aplicativo.fecharChat();
  await estabilizar();
  await app.emitir("tauri://resized", {});
  await app.avancar(100);
  assert.equal(app.aplicativo.estado().janelaExpandida, true);
  assert.ok(app.eventos.filter((e) => e.nome === "jarvis:geometria" && !e.payload.chat).every((e) => e.payload.w === 650));
  await app.avancar(600);
  await fechamento;
  assert.equal(app.aplicativo.estado().janelaExpandida, false);
  assert.equal(app.aplicativo.estado().geometriaPrincipal.w, 650);
  assert.equal(app.elementos.get("painel-chat").hidden, true);
});

test("minimizar e voltar ao olho mantêm modo interativo; maximizar restaura sem fechar chat", async () => {
  const app = criarAplicativo();
  await estabilizar();
  await app.aplicativo.abrirChat();
  const maximizar = app.elementos.get("btn-maximizar-chat");
  assert.ok(maximizar?.ouvintes.has("click"));
  await maximizar.ouvintes.get("click")();
  assert.equal(app.aplicativo.estado().chatAberto, true);
  assert.equal(app.aplicativo.estado().janelaExpandida, false);
  assert.equal(app.aplicativo.estado().geometriaPrincipal.w, 650);
  assert.equal(maximizar.atributos["aria-label"], "Maximizar");
  await maximizar.ouvintes.get("click")();
  assert.equal(app.aplicativo.estado().janelaExpandida, true);
  assert.equal(maximizar.atributos["aria-label"], "Restaurar");
  for (const id of ["btn-minimizar-chat", "btn-fechar-chat"]) {
    const fechamento = app.elementos.get(id).ouvintes.get("click")();
    await estabilizar();
    await app.avancar(700);
    await fechamento;
    assert.equal(app.aplicativo.estado().chatAberto, false);
    assert.equal(app.aplicativo.estado().geometriaPrincipal.w, 650);
    assert.ok(!app.comandos.some((c) => c.nome === "definir_modo_passivo" && c.argumentos.passivo));
    await app.aplicativo.abrirChat();
  }
});

test("selects da sidebar espelham barra e usam os mesmos comandos", async () => {
  const app = criarAplicativo();
  await estabilizar();
  await app.emitir("jarvis:janela", { tamanho: "grande", posicao: "lateral_direita" });
  assert.equal(app.elementos.get("tamanho-janela-chat")?.value, "grande");
  assert.equal(app.elementos.get("posicao-janela-chat")?.value, "lateral_direita");
  const tamanho = app.elementos.get("tamanho-janela-chat");
  tamanho.value = "compacto";
  await tamanho.ouvintes.get("change")();
  assert.equal(app.elementos.get("tamanho-janela").value, "compacto");
  assert.equal(app.comandos.at(-1).nome, "definir_tamanho_janela");
  const posicao = app.elementos.get("posicao-janela");
  posicao.value = "inferior_esquerdo";
  await posicao.ouvintes.get("change")();
  assert.equal(app.elementos.get("posicao-janela-chat").value, "inferior_esquerdo");
  assert.equal(app.comandos.at(-1).nome, "definir_posicao_janela");
});

test("X restaura mesmo após falha transitória e termina no passivo com olho compacto", async () => {
  const app = criarAplicativo();
  await estabilizar();
  await app.aplicativo.abrirChat();
  app.falhas.set("definir_chat_tela_cheia:false", 1);
  const fechamento = app.elementos.get("btn-encerrar-chat").ouvintes.get("click")();
  await estabilizar();
  await app.avancar(700);
  await fechamento;
  assert.equal(app.aplicativo.estado().chatAberto, false);
  assert.equal(app.aplicativo.estado().janelaExpandida, false);
  assert.equal(app.aplicativo.estado().geometriaPrincipal.w, 650);
  assert.equal(app.elementos.get("body").dataset.modo, "passivo");
  assert.equal(app.avisos.length, 1);
  assert.equal(app.elementos.get("painel-chat").inert, true);
  assert.equal(app.elementos.get("painel-chat").hidden, true);
});

test("ocultar e restaurar preserva chat/captura; X posterior volta à geometria compacta", async () => {
  const app = criarAplicativo();
  await estabilizar();
  await app.aplicativo.abrirChat();
  await app.elementos.get("btn-ocultar-chat").ouvintes.get("click")();
  assert.equal(app.comandos.at(-1).nome, "ocultar_janela_cmd");
  assert.equal(app.aplicativo.estado().janelaExpandida, true);
  assert.equal(app.aplicativo.estado().chatAberto, true);
  // A bandeja nativa restaura interativo sem recapturar a geometria fullscreen.
  await app.emitir("jarvis:modo", false);
  const fechamento = app.aplicativo.fecharChat();
  await estabilizar();
  await app.avancar(700);
  await fechamento;
  assert.equal(app.aplicativo.estado().geometriaPrincipal.w, 650);
  assert.equal(app.comandos.filter((c) => c.nome === "definir_chat_tela_cheia" && c.argumentos.aberto).length, 1);
});

test("falhas de transporte de fundo são discretas, erro de resposta continua no painel", async () => {
  const app = criarAplicativo();
  await estabilizar();
  app.falhas.set("post_api", 1);
  await assert.rejects(app.aplicativo.chamar("/api/estado", { estado: "aguardando" }));
  app.falhas.set("post_bytes", 1);
  await app.aplicativo.enviarAudio({ arrayBuffer: async () => new ArrayBuffer(1), type: "audio/webm" });
  assert.equal(app.elementos.get("painel-erro").hidden, true);
  assert.equal(app.aplicativo.estado().chatAberto, false);
  assert.match(app.elementos.get("dica").textContent, /backend indisponível/);
  await app.emitir("jarvis:estado", { estado: "erro", etapa: "/api/estado", mensagem: "os error 10061" });
  assert.equal(app.elementos.get("painel-erro").hidden, true);
  await app.emitir("jarvis:estado", { estado: "erro", etapa: "resposta", mensagem: "Resposta inválida" });
  assert.equal(app.elementos.get("painel-erro").hidden, false);
});

test("reabrir durante a volta cancela restauração obsoleta sem recapturar fullscreen", async () => {
  const app = criarAplicativo();
  await estabilizar();
  await app.aplicativo.abrirChat();
  const fechamento = app.aplicativo.fecharChat();
  await estabilizar();
  const reabertura = app.aplicativo.abrirChat();
  await estabilizar();
  await app.avancar(700);
  await Promise.all([fechamento, reabertura]);
  assert.equal(app.aplicativo.estado().chatAberto, true);
  assert.equal(app.aplicativo.estado().janelaExpandida, true);
  assert.ok(app.comandos.filter((c) => c.nome === "definir_chat_tela_cheia").every((c) => c.argumentos.aberto));
  assert.ok(app.eventos.filter((e) => e.nome === "jarvis:geometria" && !e.payload.chat).every((e) => e.payload.w === 650));
});

test("handshake de onda não apaga id de permissão nem reenvia estado incompleto à principal", async () => {
  const app = criarAplicativo();
  await estabilizar();
  await app.emitir("jarvis:estado", { estado: "permissao", id: "pedido-1411", titulo: "Ação local" });
  await estabilizar();
  await app.emitir("jarvis:onda-pronta", {});
  await estabilizar();
  assert.equal(app.aplicativo.estado().permissaoId, "pedido-1411");
  assert.equal(app.elementos.get("permissao-titulo").textContent, "Ação local");
  const ressincronia = app.eventos.filter((e) => e.nome === "jarvis:estado" && e.alvo);
  assert.equal(ressincronia.at(-1).alvo, "onda");
});

test("histórico local salva/carrega texto literal sem alegar restaurar contexto remoto", async () => {
  const app = criarAplicativo();
  await estabilizar();
  app.aplicativo.adicionarMensagem("usuario", "<img src=x> teste de conversa local");
  app.aplicativo.adicionarMensagem("jarvis", "Resposta local de teste");
  const salvas = JSON.parse(app.armazenamento.get("jarvis-conversas"));
  assert.equal(salvas.length, 1);
  assert.equal(salvas[0].mensagens.length, 2);
  const recarregado = criarAplicativo(app.armazenamento);
  await estabilizar();
  const botao = recarregado.elementos.get("lista-conversas").children[0];
  botao.ouvintes.get("click")();
  assert.equal(recarregado.elementos.get("chat").children[0].textContent, "<img src=x> teste de conversa local");
  assert.match(recarregado.elementos.get("aviso-historico").textContent, /não foi restaurado/);
  assert.equal(recarregado.comandos.filter((c) => c.nome === "post_api").length, 0);
});

test("batimento periódico prova de vida para a vigilância nativa do Rust", async () => {
  const app = criarAplicativo();
  await estabilizar();
  assert.equal(app.comandos.filter((c) => c.nome === "batimento").length, 0);
  await app.avancar(3000);
  assert.ok(app.comandos.some((c) => c.nome === "batimento"), "primeiro batimento após 3 s");
  const total = app.comandos.filter((c) => c.nome === "batimento").length;
  await app.avancar(9000);
  const novo = app.comandos.filter((c) => c.nome === "batimento").length;
  assert.ok(novo > total, "batimento se repete enquanto a interface vive");
});

const gravacao = { arrayBuffer: async () => new ArrayBuffer(1), type: "audio/webm" };
const mensagensEnviadas = (app) => app.comandos.filter((c) => c.nome === "post_api"
  && c.argumentos.caminho === "/api/mensagem").map((c) => JSON.parse(c.argumentos.corpo));

test("SSE anterior ou posterior ao áudio não duplica a mensagem manual", async () => {
  const app = criarAplicativo();
  app.respostas.set("/api/audio", { transcricao: "bom dia" });
  await app.aplicativo.enviarAudio(gravacao);
  await app.emitir("jarvis:estado", { estado: "texto", transcricao: "bom dia" });
  assert.equal(app.elementos.get("chat").children.length, 1);
  assert.equal(mensagensEnviadas(app).length, 1);
});

test("ambiente e silêncio não acordam nem entram no histórico", async () => {
  const app = criarAplicativo();
  for (const transcricao of ["a televisão está ligada", "", "   "]) {
    app.respostas.set("/api/audio", { transcricao });
    await app.aplicativo.enviarAudio(gravacao, true);
  }
  assert.equal(app.aplicativo.estado().modoVoz, "dormindo");
  assert.equal(mensagensEnviadas(app).length, 0);
  assert.equal(app.elementos.get("chat").children.length, 0);
  assert.equal(app.aplicativo.podeEscutarVoz(), true);
});

test("wake, confirmação e comando: áudio pausa escuta e resposta não abre chat", async () => {
  const app = criarAplicativo();
  app.respostas.set("/api/audio", { transcricao: "Jarvis" });
  const acordar = app.aplicativo.enviarAudio(gravacao, true);
  await estabilizar();
  assert.equal(app.aplicativo.estado().audioTocando, true);
  assert.equal(app.aplicativo.podeEscutarVoz(), false);
  await app.terminarFala();
  await acordar;
  assert.equal(app.aplicativo.estado().modoVoz, "confirmando");
  app.respostas.set("/api/audio", { transcricao: "sim, pode falar" });
  const confirmar = app.aplicativo.enviarAudio(gravacao, true);
  await estabilizar();
  await app.terminarFala();
  await confirmar;
  assert.equal(app.aplicativo.estado().modoVoz, "escutando");
  app.respostas.set("/api/audio", { transcricao: "que horas são?" });
  await app.aplicativo.enviarAudio(gravacao, true);
  assert.deepEqual(mensagensEnviadas(app), [{ texto: "que horas são?", origem: "voz" }]);
  await app.emitir("jarvis:estado", { estado: "texto", resposta: "São dez horas, senhor." });
  await estabilizar();
  assert.equal(app.aplicativo.estado().chatAberto, false);
  assert.match(app.elementos.get("legenda-voz").textContent, /São dez horas/);
  assert.equal(app.elementos.get("chat").children.length, 2);
  await app.terminarFala();
  assert.equal(app.aplicativo.podeEscutarVoz(), true);
});

test("wake com comando dispensa confirmação; chat aberto bloqueia voz", async () => {
  const app = criarAplicativo();
  app.respostas.set("/api/audio", { transcricao: "Jarvis, que horas são?" });
  await app.aplicativo.enviarAudio(gravacao, true);
  assert.deepEqual(mensagensEnviadas(app), [{ texto: "que horas são", origem: "voz" }]);
  await app.emitir("jarvis:estado", { estado: "texto", resposta: "Dez horas, senhor." });
  await estabilizar();
  await app.terminarFala();
  await app.aplicativo.abrirChat();
  assert.equal(app.aplicativo.podeEscutarVoz(), false);
  await app.aplicativo.enviarAudio(gravacao, true);
  assert.equal(mensagensEnviadas(app).length, 1);
});

test("timeout começa depois do TTS; autoplay bloqueado não prende a escuta", async () => {
  const app = criarAplicativo();
  app.respostas.set("/api/audio", { transcricao: "Jarvis" });
  const acordar = app.aplicativo.enviarAudio(gravacao, true);
  await estabilizar();
  await app.avancar(12000);
  await app.terminarFala();
  await acordar;
  assert.equal(app.aplicativo.estado().modoVoz, "confirmando");
  await app.avancar(10000);
  assert.equal(app.aplicativo.estado().modoVoz, "dormindo");
  app.falhas.set("play", 1);
  await app.aplicativo.enviarAudio(gravacao, true);
  assert.equal(app.aplicativo.estado().audioTocando, false);
  assert.equal(app.aplicativo.podeEscutarVoz(), true);
});

test("TTS mede áudio a 20 Hz, reutiliza MediaElementSource e zera ao terminar", async () => {
  const app = criarAplicativo();
  let fontes = 0, valor = 0;
  app.definirContextoAudio(class {
    constructor() { this.state = "running"; this.destination = {}; }
    createAnalyser() { return { frequencyBinCount: 128, connect() {},
      getByteFrequencyData(dados) { dados.fill(valor); } }; }
    createMediaElementSource() { fontes++; return { connect() {} }; }
  });
  app.respostas.set("/api/audio", { transcricao: "Jarvis" });
  const acordar = app.aplicativo.enviarAudio(gravacao, true);
  await estabilizar();
  valor = 90;
  await app.avancar(50);
  const evento = () => app.eventos.filter((e) => e.nome === "jarvis:fala").at(-1);
  assert.equal(evento().alvo, "onda");
  assert.equal(evento().payload.nivel, 1);
  valor = 0;
  await app.avancar(50);
  assert.equal(evento().payload.nivel, 0);
  await app.terminarFala();
  await acordar;
  app.respostas.set("/api/audio", { transcricao: "sim" });
  const confirmar = app.aplicativo.enviarAudio(gravacao, true);
  await estabilizar();
  assert.equal(fontes, 1);
  await app.terminarFala();
  await confirmar;
  assert.equal(evento().payload.nivel, 0);
});

test("VAD exige dois quadros, fecha após 1,2 s e descarta captura ao abrir chat", async () => {
  const app = criarAplicativo(), mic = await app.ativarMicrofone();
  app.respostas.set("/api/audio", { transcricao: "fala ambiente" });
  mic.rms = 0.02;
  app.aplicativo.amostrarVoz(0);
  assert.equal(mic.gravadores.length, 0);
  app.aplicativo.amostrarVoz(30);
  assert.equal(mic.gravadores.length, 1);
  mic.rms = 0;
  app.aplicativo.amostrarVoz(60);
  app.aplicativo.amostrarVoz(1259);
  assert.equal(mic.gravadores[0].state, "recording");
  app.aplicativo.amostrarVoz(1260);
  await estabilizar();
  assert.equal(mic.gravadores[0].state, "inactive");
  assert.equal(app.comandos.filter((c) => c.nome === "post_bytes").length, 1);
  mic.rms = 0.02;
  app.aplicativo.amostrarVoz(1300);
  app.aplicativo.amostrarVoz(1330);
  await app.aplicativo.abrirChat();
  app.aplicativo.amostrarVoz(1360);
  await estabilizar();
  assert.equal(mic.track.enabled, false);
  assert.equal(app.comandos.filter((c) => c.nome === "post_bytes").length, 1);
});

test("microfone manual reutiliza o stream contínuo sem encerrá-lo", async () => {
  const app = criarAplicativo(), mic = await app.ativarMicrofone();
  await app.aplicativo.abrirChat();
  await app.elementos.get("btn-mic").ouvintes.get("pointerdown")();
  app.aplicativo.amostrarVoz(30);
  assert.equal(mic.track.enabled, true);
  assert.equal(mic.pedidos, 1);
  mic.gravadores.at(-1).stop();
  await estabilizar();
  assert.notEqual(mic.track.parado, true);
});

for (const controle of ["btn-interromper", "btn-nova-sessao"]) {
  test(`${controle} libera um turno pendente; resposta digitada não chama TTS`, async () => {
    const app = criarAplicativo();
    app.respostas.set("/api/audio", { transcricao: "Jarvis, diga a hora" });
    await app.aplicativo.enviarAudio(gravacao, true);
    await app.elementos.get(controle).ouvintes.get("click")();
    app.elementos.get("texto").value = "mensagem digitada";
    await app.elementos.get("btn-enviar").ouvintes.get("click")();
    assert.equal(mensagensEnviadas(app).length, 2);
    await app.emitir("jarvis:estado", { estado: "texto", resposta: "Resposta escrita." });
    await estabilizar();
    assert.equal(app.comandos.filter((c) => c.nome === "post_api" && c.argumentos.caminho === "/api/falar").length, 0);
  });
}

test("resposta vazia encerra turno e não deixa a escuta presa em texto", async () => {
  const app = criarAplicativo();
  app.respostas.set("/api/audio", { transcricao: "Jarvis, diga a hora" });
  await app.aplicativo.enviarAudio(gravacao, true);
  await app.emitir("jarvis:estado", { estado: "texto", resposta: "" });
  await estabilizar();
  assert.equal(app.aplicativo.podeEscutarVoz(), true);
});
