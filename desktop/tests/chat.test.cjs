/* Integração DOM/IPC simulada: nenhum comando alcança o Rust ou o backend. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

async function estabilizar() {
  for (let i = 0; i < 5; i++) await new Promise(setImmediate);
}

function criarAplicativo(armazenamento = new Map()) {
  const elementos = new Map(), listeners = new Map(), eventos = [], comandos = [], temporizadores = new Map();
  const falhas = new Map(), avisos = [];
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
  const contexto = { console: { ...console, warn: (...v) => avisos.push(v) }, ResizeObserver: class { observe() {} },
    setTimeout(callback, ms) { const id = ++identificador; temporizadores.set(id, { quando: agora + ms, callback }); return id; },
    clearTimeout(id) { temporizadores.delete(id); },
    setInterval(callback, ms) { const id = ++identificador; temporizadores.set(id, { quando: agora + ms, callback, intervalo: ms }); return id; },
    clearInterval(id) { temporizadores.delete(id); },
    document: { getElementById: elemento, createElement: () => new Elemento(), body: elemento("body") },
    window: { __TAURI__: tauri, matchMedia: () => ({ matches: false }), addEventListener() {} },
    localStorage: { getItem: (k) => armazenamento.get(k) || null, setItem: (k, v) => armazenamento.set(k, v) } };
  const fonte = readFileSync(join(__dirname, "../ui/app.js"), "utf8");
  const marcador = "  /* ---------- estado inicial ---------- */";
  assert.ok(fonte.includes(marcador));
  vm.runInNewContext(fonte.replace(marcador, `
    globalThis.aplicativo = { abrirChat, fecharChat, adicionarMensagem, enviarAudio, chamar,
      estado() { return { chatAberto, janelaExpandida, geometriaPrincipal, permissaoId }; } };
    ${marcador}`), contexto, { filename: "app.js" });
  return { aplicativo: contexto.aplicativo, elementos, eventos, comandos, emitir, armazenamento, falhas, avisos,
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
