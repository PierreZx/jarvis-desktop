/* Núcleo puro da conversa por voz; sem DOM, rede ou dependências. */
"use strict";
(function () {
  function limpar(texto) {
    return String(texto || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  }

  function normalizar(texto) {
    return limpar(String(texto || "").normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
  }

  function classificarIntencao(texto) {
    const palavras = limpar(texto).split(" ");
    const normalizado = normalizar(texto);
    const nome = normalizado.split(" ").findIndex((p) => p === "jarvis" || p === "jarbas");
    if (nome >= 0) {
      // Preserva acentos do comando; Whisper não fornece pontuação confiável.
      const comando = palavras.slice(nome + 1).join(" ");
      return { tipo: comando ? "wake-comando" : "wake", comando };
    }
    const negativos = /^(nao|agora nao|ainda nao|depois|cancela|cancelar|para|parar|negativo)(?: |$)/;
    const afirmativos = /^(sim|claro|pode|beleza|isso|comigo|uhum|aham|ok)(?: |$)/;
    return { tipo: negativos.test(normalizado) ? "negativo"
      : afirmativos.test(normalizado) ? "afirmativo" : "outro", comando: "" };
  }

  const nucleo = { normalizar, classificarIntencao };
  if (typeof window === "undefined") globalThis.VozNucleo = nucleo;
  else window.VozNucleo = nucleo;
})();
