/* Regressões locais sem abrir WebView, GPU, backend ou rede.
 * O VM expõe só ao teste as funções internas da cena; produção não ganha API.
 * O GL abaixo confere buffers/comandos, NÃO compila nem valida visualmente GLSL.
 */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

function criarGL() {
  let identificador = 0, buffer = null, programa = null;
  const dados = new Map(), desenhos = [], valores = new Map();
  const gl = {
    ARRAY_BUFFER: 1, STATIC_DRAW: 2, FLOAT: 3, POINTS: 4, TRIANGLE_STRIP: 5,
    VERTEX_SHADER: 6, FRAGMENT_SHADER: 7, COMPILE_STATUS: 8, LINK_STATUS: 9,
    ALIASED_POINT_SIZE_RANGE: 10, DEPTH_TEST: 11, BLEND: 12, SRC_ALPHA: 13,
    ONE: 14, ONE_MINUS_SRC_ALPHA: 15, COLOR_BUFFER_BIT: 16,
    createProgram() { return ++identificador; }, createShader() { return ++identificador; },
    createBuffer() { return ++identificador; },
    getShaderParameter() { return true; }, getProgramParameter() { return true; },
    getParameter() { return [1, 128]; },
    getUniformLocation(p, nome) { return p + ":" + nome; },
    getAttribLocation(p, nome) { return ["a_particula", "a_onda", "a_chat"].includes(nome)
      ? ["a_particula", "a_onda", "a_chat"].indexOf(nome) : 0; },
    bindBuffer(tipo, b) { buffer = b; },
    bufferData(tipo, d) { dados.set(buffer, new Float32Array(d)); },
    useProgram(p) { programa = p; },
    drawArrays(tipo, inicio, total) { desenhos.push({ programa, tipo, inicio, total }); },
    uniform1f(nome, ...v) { valores.set(nome, v); },
    uniform2f(nome, ...v) { valores.set(nome, v); },
    uniform4f(nome, ...v) { valores.set(nome, v); },
    dados, desenhos, valores
  };
  for (const nome of ["shaderSource", "compileShader", "deleteShader", "deleteProgram", "attachShader",
    "linkProgram", "disable", "enable", "blendFuncSeparate", "clearColor", "viewport", "clear",
    "enableVertexAttribArray", "vertexAttribPointer", "disableVertexAttribArray"]) gl[nome] = () => {};
  return gl;
}

function criarCena() {
  const contexto = { console, requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    window: { innerWidth: 1536, innerHeight: 864, devicePixelRatio: 1.25,
      matchMedia: () => ({ matches: false }), addEventListener() {} },
    document: { hidden: false, addEventListener() {}, getElementById: () => ({ addEventListener() {} }) } };
  const fonte = readFileSync(join(__dirname, "../ui/onda.js"), "utf8");
  assert.ok(fonte.includes('  gl = tela.getContext("webgl",'));
  const instrumentada = fonte.replace('  gl = tela.getContext("webgl",', `
    globalThis.cena = {
      converterRetangulo, palpebras: PALPEBRAS,
      configurar(c) {
        if (c.origem) origemOnda = c.origem;
        if (c.escala) escalaJanela = c.escala;
        if (c.olho) olhoCompacto = c.olho;
        if (c.principal) olhoPrincipal = c.principal;
        if (c.geometria) geometriaRecebida = c.geometria;
        if (c.nivel !== undefined) nivel = c.nivel;
        if (c.aberto !== undefined) chatAberto = c.aberto;
        if (c.morph !== undefined) morph = c.morph;
        if (c.abertura !== undefined) abertura = c.abertura;
        if (c.estado) { definirEstado(c.estado); Object.assign(atual, alvo); }
        if (c.energia !== undefined) { energiaAlvo = energia = c.energia; }
      },
      preparar(g) { gl = g; prepararGPU(); },
      criarParticulas, atualizarAlvosChat, desenhar, quadro,
      estado() { return { morph, olhoCompacto, painel, gpu, totalIris }; }
    };
    return;
    gl = tela.getContext("webgl",`);
  vm.runInNewContext(instrumentada, contexto, { filename: "onda.js" });
  return contexto.cena;
}

test("nível real amplia onda, brilho e olho; fora de falando não pulsa pela fala", () => {
  const cena = criarCena(), gl = criarGL();
  cena.configurar({ estado: "falando", energia: 0 });
  cena.preparar(gl);
  cena.desenhar();
  const { gpu } = cena.estado();
  const raio = gl.valores.get(gpu.uniforms.raio)[0];
  const brilho = gl.valores.get(gpu.uniforms.brilhoOlho)[0];
  cena.configurar({ energia: 1 });
  cena.desenhar();
  assert.ok(Math.abs(gl.valores.get(gpu.uniforms.raio)[0] / raio - 1.15) < 1e-10);
  assert.ok(gl.valores.get(gpu.uniforms.brilhoOlho)[0] > brilho);
  assert.equal(gl.valores.get(gpu.uniforms.pulso)[0], 1);
  cena.configurar({ estado: "aguardando" });
  cena.desenhar();
  assert.equal(gl.valores.get(gpu.uniforms.pulso)[0], 0);
});

test("coordenadas a 125% preservam origem negativa e não usam DPR da qualidade", () => {
  const cena = criarCena();
  cena.configurar({ origem: { x: -1920, y: -50 }, escala: 1.25 });
  const g = cena.converterRetangulo({ x: 20, y: 40, w: 100, h: 32 },
    { x: -1670, y: 75, w: 650, h: 650, scaleFactor: 1.25 });
  assert.deepEqual({ ...g }, { x: 220, y: 140, w: 100, h: 32 });
  // Ponto DOM (20,40) -> físico (-1645,125) -> onda (220,140).
  cena.configurar({ escala: 1.5 });
  const outroDPI = cena.converterRetangulo({ x: 20, y: 40, w: 100, h: 32 },
    { x: -1670, y: 75, w: 650, h: 650, scaleFactor: 1.25 });
  assert.equal(outroDPI.x, 275 / 1.5);
  assert.equal(outroDPI.w, 125 / 1.5);
  assert.equal(cena.converterRetangulo({ x: NaN, y: 0, w: 1, h: 1 }, {}), null);
});

test("curva compartilhada fecha cantos e mantém abertura amendoada contínua", () => {
  const cena = criarCena();
  const funcao = cena.palpebras.replace(/float /g, "").replace("alturaPalpebra(", "function alturaPalpebra(")
    .replace("q2 =", "const q2 =");
  const curva = vm.runInNewContext(funcao + "; alturaPalpebra", { sqrt: Math.sqrt, max: Math.max, min: Math.min });
  assert.equal(curva(0), 1);
  assert.equal(curva(-1), 0);
  assert.equal(curva(1), 0);
  for (let i = 0; i < 100; i++) {
    const q = i / 100;
    assert.equal(curva(q), curva(-q));
    assert.ok(curva(q) >= curva(q + 0.01));
  }
  assert.ok(curva(1 - 1e-8) < 0.001);
  assert.equal(curva(1 + 1e-8), 0);
});

for (const tamanho of [300, 520, 800]) {
  test("abertura cabe no preset " + tamanho + " e mantém 1.6:1 físico", () => {
    const cena = criarCena(), gl = criarGL();
    cena.configurar({ origem: { x: 0, y: 0 }, escala: 1.25,
      olho: { x: 100, y: 100, w: tamanho * 1.25, h: tamanho * 1.25, scaleFactor: 1.25 } });
    cena.preparar(gl);
    cena.desenhar();
    const { gpu } = cena.estado(), olho = gl.valores.get(gpu.uniforms.olho);
    assert.ok(olho[2] * 2 <= tamanho * 0.95);
    assert.ok(olho[3] * 2 <= tamanho * 0.95);
    assert.ok(Math.abs(olho[2] / olho[3] - 1.6) < 1e-10);
  });
}

test("fullscreen usa altura plena de referência sem perder captura compacta", () => {
  const cena = criarCena(), gl = criarGL();
  cena.configurar({ origem: { x: 0, y: 0 }, escala: 1.25, morph: 1, aberto: true,
    olho: { x: 250, y: 125, w: 375, h: 375, scaleFactor: 1.25 },
    principal: { x: 0, y: 0, w: 1920, h: 1080, scaleFactor: 1.25, chat: true } });
  cena.preparar(gl);
  cena.desenhar();
  const { gpu } = cena.estado();
  assert.ok(Math.abs(gl.valores.get(gpu.uniforms.raio)[0] - 864 * 0.075 * (1 + 0.12 * 0.5 * 0.025)) < 1e-10);
  assert.deepEqual(gl.valores.get(gpu.uniforms.centro), [768, 432]);
  assert.equal(cena.estado().olhoCompacto.w, 375);
});

for (const [nivel, total] of [[0, 3000], [1, 6000], [2, 12000]]) {
  test("pool único determinístico: " + total + " pontos, 30% íris", () => {
    const cena = criarCena(), gl = criarGL();
    cena.configurar({ nivel });
    cena.preparar(gl);
    const { gpu, totalIris } = cena.estado();
    const iris = gl.dados.get(gpu.particulas), onda = gl.dados.get(gpu.onda), chat = gl.dados.get(gpu.chat);
    assert.equal(totalIris, total * 0.30);
    for (const dados of [iris, onda, chat]) {
      assert.equal(dados.length, total * 4);
      assert.ok(dados.every(Number.isFinite));
    }
    assert.equal(Array.from({ length: total }, (_, i) => iris[i * 4]).filter((j) => j >= 0).length, totalIris);
    const setores = new Set(Array.from({ length: totalIris }, (_, i) => Math.floor(iris[i * 4])));
    assert.equal(setores.size, 96);
    for (let k = 0; k < totalIris; k++) {
      assert.equal(iris[k * 4 + 2], 0); // Sem anel sólido nem pétalas bifurcadas.
      assert.ok(iris[k * 4 + 1] >= 0 && iris[k * 4 + 1] <= 1);
    }
    cena.criarParticulas();
    assert.deepEqual(gl.dados.get(gpu.particulas), iris);
    assert.deepEqual(gl.dados.get(gpu.onda), onda);
  });
}

test("ordem de desenho e orçamento permanecem fundo/dunas/leito/filamentos/pupila", () => {
  const cena = criarCena(), gl = criarGL();
  cena.configurar({ origem: { x: -1920, y: 0 }, escala: 1.25, abertura: 4,
    olho: { x: -1670, y: 125, w: 650, h: 650, scaleFactor: 1.25 } });
  cena.preparar(gl);
  cena.desenhar();
  const { gpu } = cena.estado();
  assert.deepEqual(gl.desenhos.map((d) => d.programa), [gpu.fundo, gpu.programa, gpu.leito.programa, gpu.programa, gpu.pupila.programa]);
  assert.deepEqual(gl.desenhos.filter((d) => d.tipo === gl.POINTS).map((d) => [d.inicio, d.total]), [[1800, 4200], [0, 1800]]);
  const olho = gl.valores.get(gpu.uniforms.olho);
  assert.ok(Math.abs(olho[2] / olho[3] - 1.6) < 1e-10);
  assert.ok(olho[2] * 2 <= 520 * 0.95);
  assert.equal(gl.valores.get(gpu.uniforms.raio)[0], olho[3]);
  assert.equal(gl.valores.get(gpu.uniforms.pupila)[0], 0.4);
  assert.deepEqual(gl.valores.get(gpu.uniforms.centro), [460, 360]);
});

test("morph inverte sem reinício e conserva geometria/alvos para o retorno", () => {
  const cena = criarCena(), gl = criarGL();
  cena.configurar({ origem: { x: 0, y: 0 }, escala: 1.25,
    olho: { x: 250, y: 125, w: 650, h: 650, scaleFactor: 1.25 },
    geometria: { principal: { x: 0, y: 0, w: 1920, h: 1080, scaleFactor: 1.25 },
      painel: { x: 0, y: 0, w: 1536, h: 864 }, elementos: {} }, aberto: true });
  cena.preparar(gl);
  cena.quadro(0);
  cena.quadro(70);
  cena.quadro(140);
  assert.ok(Math.abs(cena.estado().morph - 0.2) < 1e-10);
  const dados = gl.dados.get(cena.estado().gpu.chat);
  cena.configurar({ aberto: false });
  cena.quadro(210);
  assert.ok(Math.abs(cena.estado().morph - 0.1) < 1e-10);
  cena.quadro(280);
  assert.ok(cena.estado().morph < 1e-10);
  assert.equal(cena.estado().olhoCompacto.w, 650);
  assert.deepEqual(gl.dados.get(cena.estado().gpu.chat), dados);
});
