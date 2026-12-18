/* Jarvis — cliente da casca desktop.
 * Toda comunicação passa pelos comandos locais da ponte Rust (get_api,
 * post_api, post_bytes). O WebView não fala direto com a rede.
 */
"use strict";

const $ = (id) => document.getElementById(id);
const chat = $("chat");
const painelChat = $("painel-chat");
const painelErro = $("painel-erro");
const erroTexto = $("erro-texto");
const painelPermissao = $("painel-permissao");
const permissaoTitulo = $("permissao-titulo");
const entrada = $("texto");
const dica = $("dica");
const botaoMic = $("btn-mic");
const seletorTamanho = $("tamanho-janela");
const seletorPosicao = $("posicao-janela");
const tamanhosJanela = [seletorTamanho, $("tamanho-janela-chat")];
const posicoesJanela = [seletorPosicao, $("posicao-janela-chat")];

const tauri = window.__TAURI__;
let permissaoId = null;
let modoPassivo = true;
let chatAberto = false;
let ultimoEstado = "aguardando";
let ultimaFalaUsuario = null;
let temporizadorInatividade = null;
let backendIndisponivel = false, atalhoDisponivel = true;

function atualizarDica() {
  dica.textContent = modoPassivo
    ? "[" + ultimoEstado + "] Ctrl+Alt+J interage · Ctrl+Alt+Shift+J emergência"
    : "[" + ultimoEstado + "] [interativo] clique no olho para abrir o chat; Ctrl+Alt+J volta ao passivo";
  if (!atalhoDisponivel) dica.textContent += " · atalho indisponível; use Alternar modo na bandeja";
  if (backendIndisponivel) dica.textContent += " · backend indisponível";
  $("estado-chat").title = backendIndisponivel ? "Backend indisponível" : "Estado do Jarvis";
}

function falhaDeConexao(erro) {
  return /10061|conex[aã]o(?: falhou)?[: ]|connection refused|os error 111|failed to connect/i.test(String(erro));
}

function avisarBackend() { backendIndisponivel = true; atualizarDica(); }

if (!tauri) {
  dica.textContent = "Abra pela casca desktop (Tauri), não pelo navegador.";
} else {
  const inv = tauri.core.invoke;
  const escutar = tauri.event.listen;
  const emitir = tauri.event.emit; // IPC Tauri: não faz fetch nem altera o CSP.
  const audioTTS = new Audio();
  let audioTocando = false, fimFala = Promise.resolve(), resolverFimFala = null;
  let versaoFala = 0, turnoPorVoz = false, turnoEmCurso = false;
  let transcricaoEmCurso = false, ultimaTranscricaoLocal = null;
  let modoVoz = "dormindo", versaoVoz = 0, temporizadorVoz = null;
  const TEMPO_CONFIRMACAO_MS = 10000, TEMPO_ESCUTA_MS = 15000;
  let contextoFala = null, fonteFala = null, analisadorFala = null, frequenciasFala = null;
  let analiseFalaTentada = false, falaPublicada = false, nivelFala = 0;
  audioTTS.onended = terminarFala;
  audioTTS.onerror = terminarFala;
  let versaoChat = 0, temporizadorPainel = null;
  let filaModo = Promise.resolve(), modoSolicitado = null;
  let filaJanela = Promise.resolve(), temporizadorGeometria = null;
  const janela = tauri.window.getCurrentWindow();
  const movimentoReduzido = window.matchMedia("(prefers-reduced-motion: reduce)");
  let geometriaPrincipal = null;
  let janelaExpandida = false;
  function atualizarBotaoJanela() {
    const botao = $("btn-maximizar-chat");
    botao.textContent = janelaExpandida ? "❐" : "□";
    botao.title = janelaExpandida ? "Restaurar" : "Maximizar";
    botao.setAttribute("aria-label", botao.title);
    document.body.dataset.expandida = String(janelaExpandida);
  }
  atualizarBotaoJanela();
  painelChat.style.transition = "opacity 220ms ease";

  async function publicarGeometria(chatNaMedicao = janelaExpandida || chatAberto) {
    try {
      // Getters físicos autorizados por core:default. innerPosition é a origem
      // do DOM; outerPosition não é usado como aproximação do cliente Win32.
      const [p, t, escala] = await Promise.all([
        janela.innerPosition(), janela.innerSize(), janela.scaleFactor()
      ]);
      if (![p.x, p.y, t.width, t.height, escala].every(Number.isFinite)
          || t.width <= 0 || t.height <= 0 || escala <= 0) return;
      geometriaPrincipal = { x: p.x, y: p.y, w: t.width, h: t.height, scaleFactor: escala };
      await emitir("jarvis:geometria", { ...geometriaPrincipal, chat: chatNaMedicao });
      atualizarGeometriaChat();
    } catch (erro) { console.warn("Janela: geometria física indisponível", erro); }
  }

  function agendarGeometria() {
    if (temporizadorGeometria !== null) return;
    temporizadorGeometria = setTimeout(() => {
      temporizadorGeometria = null;
      publicarGeometria();
    }, 100);
  }

  for (const evento of ["tauri://moved", "tauri://resized", "tauri://scale-change"]) {
    janela.listen(evento, agendarGeometria).catch((erro) => console.warn("Janela: listener", erro));
  }
  // Handshake elimina a corrida entre os dois WebViews no startup/restauro GPU.
  escutar("jarvis:onda-pronta", () => {
    publicarGeometria();
    tauri.event.emitTo("onda", "jarvis:estado", { estado: ultimoEstado }).catch(() => {});
  }).catch(() => {});
  publicarGeometria();

  function atualizarGeometriaChat() {
    if (!chatAberto || painelChat.hidden || !geometriaPrincipal) return;
    try {
      const medir = (elemento) => {
        const g = elemento.getBoundingClientRect();
        return { x: g.x, y: g.y, w: g.width, h: g.height };
      };
      const elementos = {};
      for (const id of ["barra-conversas", "cabecalho-chat", "rodape-composer", "texto",
        "btn-enviar", "btn-mic", "btn-interromper", "btn-nova-sessao", "btn-fechar-chat",
        "btn-minimizar-chat", "btn-maximizar-chat", "btn-encerrar-chat"]) {
        elementos[id] = medir($(id));
      }
      emitir("jarvis:chat", { aberto: true, geometria: {
        principal: geometriaPrincipal, painel: medir(painelChat), elementos
      } }).catch((erro) => console.warn("Chat: evento de morph", erro));
    } catch (erro) {
      console.warn("Chat: geometria do morph", erro);
    }
  }

  async function sincronizarChat(aberto) {
    if (aberto === chatAberto) {
      if (aberto) atualizarGeometriaChat();
      return;
    }
    // Captura compacta concluída antes de qualquer resize fullscreen, mesmo
    // quando uma permissão do backend abre o chat já nos primeiros instantes.
    chatAberto = aberto;
    versaoVoz++; // Uma captura/transcrição antiga não atravessa abrir/fechar o chat.
    if (aberto) {
      definirModoVoz("dormindo");
      cancelarUtterance();
      if (audioTocando) {
        versaoFala++;
        audioTTS.pause();
        terminarFala();
      }
      mostrarLegenda("");
    }
    const versao = ++versaoChat;
    clearTimeout(temporizadorPainel);
    painelChat.inert = !aberto;
    painelChat.style.pointerEvents = aberto ? "" : "none";
    document.body.dataset.chat = aberto ? "aberto" : "fechado";
    if (aberto) {
      // Serialização impede fullscreen atrasado após fechar/reabrir rapidamente.
      filaJanela = filaJanela.catch(() => {}).then(async () => {
        if (versao !== versaoChat) return;
        if (!janelaExpandida) await publicarGeometria(false);
        if (versao !== versaoChat) return;
        janelaExpandida = true; // Antes do comando: eventos de resize já são de chat.
        try { await inv("definir_chat_tela_cheia", { aberto: true }); }
        catch (erro) {
          janelaExpandida = false;
          console.warn("Chat: fullscreen indisponível; DOM preservado", erro);
        }
        atualizarBotaoJanela();
      });
      await filaJanela;
      if (versao !== versaoChat) return;
      painelChat.style.opacity = "0";
      painelChat.hidden = false;
      emitir("jarvis:chat", { aberto: true }).catch(() => {});
      await publicarGeometria();
      if (versao !== versaoChat) return;
      atualizarGeometriaChat();
      // 450 ms de dispersão/viagem + 220 ms de fade = assentamento (~700 ms).
      temporizadorPainel = setTimeout(() => {
        if (versao !== versaoChat || !chatAberto) return;
        painelChat.style.opacity = "1";
      }, movimentoReduzido.matches ? 0 : 450);
    } else {
      emitir("jarvis:chat", { aberto: false }).catch(() => {});
      painelChat.style.opacity = "0";
      temporizadorPainel = setTimeout(() => {
        if (versao === versaoChat && !chatAberto) painelChat.hidden = true;
      }, movimentoReduzido.matches ? 0 : 220);
      filaJanela = filaJanela.catch(() => {}).then(async () => {
        // A principal só encolhe depois da viagem inversa, sem cortar o DOM.
        await new Promise((resolver) => setTimeout(resolver, movimentoReduzido.matches ? 0 : 700));
        if (versao !== versaoChat) return;
        await restaurarJanela();
      });
      await filaJanela;
    }
  }

  async function restaurarJanela() {
    // Uma falha transitória não deixa um WebView transparente cobrindo o monitor.
    try {
      for (let tentativa = 0; tentativa < 2; tentativa++) {
        try {
          await inv("definir_chat_tela_cheia", { aberto: false });
          janelaExpandida = false;
          break;
        } catch (erro) { console.warn("Chat: restauração da janela", tentativa + 1, erro); }
      }
    } finally {
      atualizarBotaoJanela();
      await publicarGeometria(); // Nunca publicar monitor como compacto após falha.
    }
  }

  function alternarMaximizacao() {
    const versao = versaoChat;
    filaJanela = filaJanela.catch(() => {}).then(async () => {
      if (!chatAberto || versao !== versaoChat) return;
      if (janelaExpandida) await restaurarJanela();
      else {
        await publicarGeometria(false);
        janelaExpandida = true;
        try { await inv("definir_chat_tela_cheia", { aberto: true }); }
        catch (erro) { janelaExpandida = false; console.warn("Chat: maximização", erro); }
        finally { atualizarBotaoJanela(); await publicarGeometria(); }
      }
    });
    return filaJanela;
  }

  async function minimizarChat() {
    clearTimeout(temporizadorInatividade);
    await sincronizarChat(false); // Sem alterar modo: o olho continua clicável.
  }

  function solicitarModo(passivo) {
    const versao = versaoChat;
    modoSolicitado = passivo;
    // Evita que respostas/eventos de um clique antigo fechem o chat reaberto.
    filaModo = filaModo.catch(() => {}).then(async () => {
      if (versao !== versaoChat) return;
      try {
        await inv("definir_modo_passivo", { passivo });
      } catch { /* a transição visual não depende da ponte */ }
      finally { if (versao === versaoChat) modoSolicitado = null; }
    });
    return filaModo;
  }

  // Histórico, entrada compacta e presets podem alterar o retângulo após abrir.
  const observarChat = new ResizeObserver(() => atualizarGeometriaChat());
  observarChat.observe(painelChat);
  observarChat.observe($("chat-entrada"));
  observarChat.observe($("barra-conversas"));
  window.addEventListener("resize", agendarGeometria);

  function aplicarPreferenciasJanela(preferencias) {
    if (preferencias && preferencias.tamanho) {
      for (const seletor of tamanhosJanela) seletor.value = preferencias.tamanho;
    }
    if (preferencias && preferencias.posicao) {
      for (const seletor of posicoesJanela) seletor.value = preferencias.posicao;
    }
  }

  async function chamar(rota, corpo = {}) {
    try {
      const resposta = await inv("post_api", { caminho: rota, corpo: JSON.stringify(corpo) });
      return resposta ? JSON.parse(resposta) : {};
    } catch (erro) {
      if (rota === "/api/estado" && falhaDeConexao(erro)) avisarBackend();
      throw erro;
    }
  }

  /* ---------- estados vindos da ponte Rust (SSE do backend) ---------- */
  escutar("jarvis:estado", (e) => aplicarEstado(e.payload));
  escutar("jarvis:modo", (e) => aplicarModo(e.payload));
  escutar("jarvis:janela", (e) => aplicarPreferenciasJanela(e.payload));
  escutar("jarvis:fechar-chat", () => sincronizarChat(false)).catch(() => {});
  escutar("jarvis:atalho", (e) => { atalhoDisponivel = !!e.payload; atualizarDica(); }).catch(() => {});

  function aplicarEstado(dados) {
    dados = dados && typeof dados === "object" ? dados : {};
    const estado = (dados && dados.estado) || "aguardando";
    // /api/audio publica ANTES de responder ao POST. Só o dono da captura
    // decide se o texto é ambiente, wake word ou uma mensagem de verdade.
    if (estado === "texto" && Object.hasOwn(dados, "transcricao")
        && (transcricaoEmCurso || dados.transcricao === ultimaTranscricaoLocal)) return;
    // Erros de transporte de tarefas de fundo não são erros da resposta.
    if (estado === "erro" && falhaDeConexao(dados.mensagem || dados.erro || "")
        && /estado|health|audio|áudio|enviar-audio/i.test(dados.etapa || "")) {
      avisarBackend();
      return;
    }
    backendIndisponivel = false;
    document.body.dataset.estado = estado;
    ultimoEstado = estado;
    $("estado-chat").textContent = estado;
    atualizarDica();

    if (estado === "erro") {
      turnoEmCurso = turnoPorVoz = false;
      erroTexto.textContent = dados.mensagem
        || "na etapa: " + (dados.etapa || "desconhecida")
        + (dados.status ? " (HTTP " + dados.status + ")" : "");
      painelErro.hidden = false;
    } else {
      painelErro.hidden = true;
    }

    if (estado === "permissao") {
      permissaoId = dados.id || null;
      permissaoTitulo.textContent = dados.titulo || "ferramenta";
      painelPermissao.hidden = false;
      abrirChat();
    } else {
      painelPermissao.hidden = true;
    }

    if (dados.transcricao && estado === "texto") {
      if (ultimaFalaUsuario !== dados.transcricao) {
        adicionarMensagem("usuario", dados.transcricao);
        ultimaFalaUsuario = dados.transcricao;
      }
      entrada.value = "";
    }
    if (typeof dados.resposta === "string" && estado === "texto") {
      const porVoz = turnoPorVoz;
      turnoPorVoz = turnoEmCurso = false;
      adicionarMensagem("jarvis", dados.resposta);
      ultimaFalaUsuario = null;
      if (porVoz) {
        definirModoVoz("dormindo");
        if (!chatAberto && dados.resposta) dizer(dados.resposta);
        else voltarEspera();
      } else {
        abrirChat();
        voltarEspera();
      }
    }

    // O broadcast SSE já chega à onda. O estado inicial de health é publicado
    // separadamente no startup; não reemitir aqui (evitaria recursão de eventos).
  }

  function aplicarModo(passivo) {
    if (modoSolicitado !== null && !!passivo !== modoSolicitado) return;
    modoPassivo = !!passivo;
    document.body.dataset.modo = passivo ? "passivo" : "interativo";
    atualizarDica();
    if (modoPassivo && chatAberto) {
      /* retorno seguro: ao ir ao modo passivo o chat fecha, sem nova chamada */
      sincronizarChat(false);
    }
  }

  /* ---------- chat ---------- */
  const CHAVE_CONVERSAS = "jarvis-conversas";
  let conversas = [], conversaAtual = null;
  try {
    const salvas = JSON.parse(localStorage.getItem(CHAVE_CONVERSAS) || "[]");
    if (Array.isArray(salvas)) conversas = salvas.filter((s) => s && typeof s.id === "string"
      && typeof s.resumo === "string" && typeof s.data === "string" && Array.isArray(s.mensagens))
      .slice(0, 100).map((s) => ({ ...s, mensagens: s.mensagens.filter((m) => m
        && ["usuario", "jarvis"].includes(m.autor) && typeof m.texto === "string").slice(-200) }));
  } catch (erro) { console.warn("Conversas: armazenamento local indisponível", erro); }

  function salvarConversas() {
    try { localStorage.setItem(CHAVE_CONVERSAS, JSON.stringify(conversas)); }
    catch (erro) {
      $("aviso-historico").textContent = "Histórico só na memória: armazenamento local indisponível ou cheio. As conversas podem não sobreviver ao fechar o app.";
      console.warn("Conversas: não foi possível salvar neste computador", erro);
    }
  }

  function listarConversas() {
    const lista = $("lista-conversas");
    lista.textContent = "";
    for (const sessao of conversas) {
      const botao = document.createElement("button");
      botao.className = "conversa-local";
      botao.setAttribute("aria-current", String(conversaAtual === sessao));
      const resumo = document.createElement("span"), data = document.createElement("small");
      resumo.textContent = sessao.resumo;
      const instante = new Date(sessao.data);
      data.textContent = Number.isFinite(instante.getTime()) ? instante.toLocaleDateString("pt-BR") : "Histórico local";
      botao.append(resumo, data);
      botao.addEventListener("click", () => {
        conversaAtual = sessao;
        chat.textContent = "";
        for (const mensagem of sessao.mensagens) renderizarMensagem(mensagem.autor, mensagem.texto);
        $("titulo-conversa").textContent = sessao.resumo;
        $("aviso-historico").textContent = "Visualização local. O contexto desta conversa não foi restaurado no servidor; use Nova sessão para começar sem contexto anterior.";
        listarConversas();
      });
      lista.appendChild(botao);
    }
  }

  function criarConversa() {
    conversaAtual = { id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8),
      resumo: "Nova conversa", data: new Date().toISOString(), mensagens: [] };
    conversas.unshift(conversaAtual);
    conversas = conversas.slice(0, 100);
    chat.textContent = "";
    $("titulo-conversa").textContent = "Nova conversa";
    salvarConversas();
    listarConversas();
  }

  function renderizarMensagem(autor, texto) {
    const div = document.createElement("div");
    div.className = "msg " + autor;
    div.textContent = texto; // Histórico não é HTML, inclusive quando vem do disco.
    chat.appendChild(div);
    chat.scrollTop = chat.scrollHeight;
  }

  listarConversas();

  function adicionarMensagem(autor, texto) {
    if (!texto) return;
    if (!conversaAtual) criarConversa();
    conversaAtual.mensagens.push({ autor, texto });
    conversaAtual.mensagens = conversaAtual.mensagens.slice(-200);
    if (conversaAtual.resumo === "Nova conversa") {
      conversaAtual.resumo = texto.trim().split(/\s+/).slice(0, 7).join(" ").slice(0, 80);
      $("titulo-conversa").textContent = conversaAtual.resumo;
    }
    renderizarMensagem(autor, texto);
    salvarConversas();
    listarConversas();
  }

  async function abrirChat() {
    const abertura = sincronizarChat(true);
    const versao = versaoChat;
    await solicitarModo(false);
    await abertura;
    if (versao === versaoChat && chatAberto) {
      entrada.focus();
      rearmarInatividade();
    }
  }

  async function fecharChat() {
    clearTimeout(temporizadorInatividade);
    const fechamento = sincronizarChat(false);
    await solicitarModo(true);
    await fechamento;
  }

  /* no modo interativo, clicar no olho abre o chat */
  $("alvo-olho").addEventListener("pointerdown", () => {
    if (!modoPassivo && !chatAberto) abrirChat();
  });

  /* retorna ao modo passivo após inatividade no modo interativo */
  function rearmarInatividade() {
    clearTimeout(temporizadorInatividade);
    if (chatAberto) {
      temporizadorInatividade = setTimeout(async () => {
        try { await inv("definir_modo_passivo", { passivo: true }); } catch {}
      }, 20000);
    }
  }
  ["pointerdown", "pointermove", "keydown"].forEach((evt) =>
    window.addEventListener(evt, rearmarInatividade, { passive: true })
  );

  async function enviarTexto() {
    const texto = entrada.value.trim();
    if (!texto || turnoEmCurso) return;
    turnoPorVoz = false;
    turnoEmCurso = true;
    adicionarMensagem("usuario", texto);
    entrada.value = "";
    try {
      await chamar("/api/mensagem", { texto });
    } catch { turnoEmCurso = false; /* o estado "erro" chega pelo fluxo de eventos */ }
  }

  /* ---------- TTS (quando instalado; silencioso antes disso) ---------- */
  async function falar(texto) {
    if (!texto || chatAberto || audioTocando) return false;
    const versao = ++versaoFala;
    audioTocando = true; // Inclui síntese: não capturar durante o pedido de TTS.
    cancelarUtterance();
    fimFala = new Promise((resolver) => { resolverFimFala = resolver; });
    try {
      const dados = await chamar("/api/falar", { texto });
      if (versao !== versaoFala || chatAberto) { await voltarEspera(); return false; }
      if (!dados.url) { await terminarFala(); return false; }
      audioTTS.src = dados.url;
      await audioTTS.play();
      await prepararAnaliseFala();
      return true;
    } catch (erro) {
      console.warn("TTS: síntese indisponível ou reprodução bloqueada", erro);
      if (versao === versaoFala) await terminarFala();
      return false;
    }
  }

  async function voltarEspera() {
    try { await chamar("/api/estado", { estado: "aguardando" }); } catch {}
  }

  async function terminarFala() {
    const resolver = resolverFimFala;
    resolverFimFala = null;
    publicarNivelFala(0);
    await voltarEspera();
    audioTocando = false;
    if (resolver) resolver();
  }

  async function prepararAnaliseFala() {
    if (!analiseFalaTentada) {
      analiseFalaTentada = true;
      try {
        contextoFala = new window.AudioContext();
        analisadorFala = contextoFala.createAnalyser();
        analisadorFala.fftSize = 256;
        frequenciasFala = new Uint8Array(analisadorFala.frequencyBinCount);
        fonteFala = contextoFala.createMediaElementSource(audioTTS);
        fonteFala.connect(analisadorFala);
        analisadorFala.connect(contextoFala.destination);
      } catch (erro) {
        analisadorFala = null;
        if (fonteFala) fonteFala.connect(contextoFala.destination);
        console.warn("Voz: medição indisponível; pulso de reserva", erro);
      }
    }
    if (contextoFala && contextoFala.state === "suspended") {
      try { await contextoFala.resume(); } catch (erro) { console.warn("Voz: contexto de áudio suspenso", erro); }
    }
  }

  function publicarNivelFala(nivel) {
    nivelFala = Math.max(0, Math.min(1, nivel));
    falaPublicada = nivelFala > 0;
    tauri.event.emitTo("onda", "jarvis:fala", { nivel: nivelFala }).catch(() => {});
  }

  function medirFala() {
    if (audioTTS.paused && ultimoEstado !== "falando") {
      if (falaPublicada) publicarNivelFala(0);
      return;
    }
    let nivel;
    if (analisadorFala && !audioTTS.paused && contextoFala.state === "running") {
      analisadorFala.getByteFrequencyData(frequenciasFala);
      nivel = Math.sqrt(frequenciasFala.reduce((s, v) => s + (v / 255) ** 2, 0)
        / frequenciasFala.length) / 0.35;
    } else {
      nivel = 0.5 + 0.5 * Math.sin(performance.now() / 1000 * Math.PI * 2 * 1.2);
    }
    publicarNivelFala(nivel);
  }
  setInterval(medirFala, 50);

  /* ---------- microfone (pressionar para falar) ---------- */
  let gravador = null;
  let pedacos = [];
  let fluxo = null;

  botaoMic.addEventListener("pointerdown", async () => {
    if (gravador) return;
    try {
      await iniciarMicrofone();
      if (!fluxoVoz) throw new Error("microfone não autorizado");
      fluxo = fluxoVoz;
      cancelarUtterance();
      fluxo.getAudioTracks().forEach((t) => { t.enabled = true; });
    } catch {
      erroTexto.textContent =
        "Microfone indisponível, senhor. Confira a permissão de acesso no Windows.";
      painelErro.hidden = false;
      abrirChat();
      return;
    }
    pedacos = [];
    gravador = new MediaRecorder(fluxo);
    gravador.ondataavailable = (e) => pedacos.push(e.data);
    gravador.onstop = async () => {
      const blob = new Blob(pedacos, { type: gravador.mimeType || "audio/webm" });
      gravador = null;
      await enviarAudio(blob);
    };
    gravador.start();
    try { await chamar("/api/estado", { estado: "ouvindo" }); } catch {}
  });

  window.addEventListener("pointerup", async () => {
    if (!gravador || gravador.state !== "recording") return;
    gravador.stop();
    try { await chamar("/api/estado", { estado: "aguardando" }); } catch {}
  });

  async function enviarAudio(blob, continua = false, versao = versaoVoz) {
    if (transcricaoEmCurso || (continua && !podeEscutarVoz())) return;
    transcricaoEmCurso = true;
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const resposta = await inv("post_bytes", {
        caminho: "/api/audio",
        bytes: Array.from(bytes),
        tipo: blob.type || "audio/webm",
      });
      const dados = resposta ? JSON.parse(resposta) : {};
      ultimaTranscricaoLocal = dados.transcricao || "";
      transcricaoEmCurso = false;
      if (continua) {
        await voltarEspera(); // /api/audio deixa o backend em "texto", não escutável.
        if (versao !== versaoVoz || chatAberto) return;
        if (window.VozNucleo.normalizar(dados.transcricao)) await tratarFala(dados.transcricao);
      } else if (dados.transcricao) {
        ultimaFalaUsuario = dados.transcricao;
        entrada.value = dados.transcricao;
        await enviarTexto();
      } else {
        erroTexto.textContent = dados.erro || "falha ao transcrever";
        painelErro.hidden = false;
        abrirChat();
      }
    } catch (e) {
      if (falhaDeConexao(e)) { avisarBackend(); return; }
      if (continua) { console.warn("Voz: transcrição indisponível", e); return; }
      erroTexto.textContent = "falha ao enviar a gravação: " + e;
      painelErro.hidden = false;
      abrirChat();
    } finally { transcricaoEmCurso = false; }
  }

  /* ---------- voz mãos-livres ---------- */
  let fluxoVoz = null, contextoVoz = null, analisadorVoz = null, amostrasVoz = null;
  let capturaVoz = null, quadrosAltos = 0, inicioSilencio = null, inicioUtterance = 0;
  let proximaTentativaVoz = 0, iniciandoMicrofone = null;

  function mostrarLegenda(texto) {
    const legenda = $("legenda-voz");
    legenda.textContent = texto ? "Jarvis: " + texto : "";
    legenda.hidden = !texto;
    legenda.style.opacity = texto ? "1" : "0";
  }

  function mostrarIndicador(visivel) {
    const indicador = $("indicador-voz");
    indicador.hidden = !visivel;
    indicador.style.opacity = visivel ? "1" : "0";
  }

  function definirModoVoz(modo) {
    clearTimeout(temporizadorVoz);
    modoVoz = modo;
    if (modo === "dormindo") return;
    temporizadorVoz = setTimeout(() => {
      modoVoz = "dormindo";
      mostrarLegenda("");
    }, modo === "confirmando" ? TEMPO_CONFIRMACAO_MS : TEMPO_ESCUTA_MS);
  }

  async function dizer(texto) {
    if (chatAberto) return;
    mostrarLegenda(texto);
    if (await falar(texto)) await fimFala;
  }

  async function tratarFala(texto) {
    const intencao = window.VozNucleo.classificarIntencao(texto);
    const versao = versaoVoz;
    if (modoVoz === "dormindo") {
      if (intencao.tipo === "wake") {
        await dizer("Oi, senhor. É comigo?");
        if (versao === versaoVoz && !chatAberto) definirModoVoz("confirmando");
        return;
      }
      if (intencao.tipo !== "wake-comando") return;
    } else if (modoVoz === "confirmando") {
      if (intencao.tipo === "afirmativo" || intencao.tipo === "negativo") {
        const sim = intencao.tipo === "afirmativo";
        definirModoVoz("dormindo");
        await dizer(sim ? "Estou escutando, senhor." : "Certo.");
        if (sim && versao === versaoVoz && !chatAberto) definirModoVoz("escutando");
        return;
      }
    }
    const comando = intencao.tipo === "wake-comando" ? intencao.comando : texto.trim();
    if (!comando || turnoEmCurso) return;
    definirModoVoz("dormindo");
    ultimaFalaUsuario = comando;
    adicionarMensagem("usuario", comando);
    turnoPorVoz = turnoEmCurso = true;
    try { await chamar("/api/mensagem", { texto: comando, origem: "voz" }); }
    catch (erro) {
      turnoPorVoz = turnoEmCurso = false;
      if (falhaDeConexao(erro)) avisarBackend();
    }
  }

  function podeEscutarVoz() {
    return !chatAberto && !audioTocando && !turnoEmCurso && !transcricaoEmCurso
      && !gravador && ["aguardando", "ouvindo"].includes(ultimoEstado);
  }

  function cancelarUtterance() {
    quadrosAltos = 0;
    inicioSilencio = null;
    mostrarIndicador(false);
    if (!capturaVoz) return;
    const captura = capturaVoz;
    capturaVoz = null;
    captura.descartar = true;
    if (captura.gravador.state === "recording") captura.gravador.stop();
  }

  function amostrarVoz(agora) {
    const pode = podeEscutarVoz();
    // Pausa física do track, não só do envio: evita autoescuta durante TTS/chat.
    if (fluxoVoz) fluxoVoz.getAudioTracks().forEach((t) => { t.enabled = !!gravador || pode; });
    if (!pode || Date.now() < proximaTentativaVoz) { cancelarUtterance(); return; }
    analisadorVoz.getFloatTimeDomainData(amostrasVoz);
    const rms = Math.sqrt(amostrasVoz.reduce((s, v) => s + v * v, 0) / amostrasVoz.length);
    quadrosAltos = rms > 0.012 ? quadrosAltos + 1 : 0;
    if (!capturaVoz && quadrosAltos >= 2) {
      mostrarIndicador(true);
      const captura = { gravador: new MediaRecorder(fluxoVoz), pedacos: [], descartar: false, versao: versaoVoz };
      capturaVoz = captura;
      inicioUtterance = agora;
      captura.gravador.ondataavailable = (e) => { if (e.data.size) captura.pedacos.push(e.data); };
      captura.gravador.onstop = async () => {
        if (captura.descartar || captura.versao !== versaoVoz || !podeEscutarVoz()) return;
        const blob = new Blob(captura.pedacos, { type: captura.gravador.mimeType || "audio/webm" });
        if (blob.size) await enviarAudio(blob, true, captura.versao);
        // Sem reconexão frenética: só outra fala, após um respiro, tenta de novo.
        if (backendIndisponivel) proximaTentativaVoz = Date.now() + 5000;
      };
      captura.gravador.start();
    }
    if (!capturaVoz) return;
    if (rms < 0.008) inicioSilencio ??= agora;
    else inicioSilencio = null;
    // Teto de segurança evita gravação ilimitada em ruído contínuo.
    if ((inicioSilencio !== null && agora - inicioSilencio >= 1200) || agora - inicioUtterance >= 30000) {
      const captura = capturaVoz;
      capturaVoz = null;
      quadrosAltos = 0;
      inicioSilencio = null;
      mostrarIndicador(false);
      captura.gravador.stop();
    }
  }

  async function iniciarMicrofone() {
    if (!navigator.mediaDevices || !window.AudioContext || !window.MediaRecorder) return;
    if (iniciandoMicrofone) return iniciandoMicrofone;
    iniciandoMicrofone = (async () => {
      try {
        fluxoVoz = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        contextoVoz = new window.AudioContext();
        analisadorVoz = contextoVoz.createAnalyser();
        analisadorVoz.fftSize = 512;
        contextoVoz.createMediaStreamSource(fluxoVoz).connect(analisadorVoz);
        amostrasVoz = new Float32Array(analisadorVoz.fftSize);
        await contextoVoz.resume();
        setInterval(() => amostrarVoz(performance.now()), 30);
      } catch (erro) { console.warn("Voz: microfone indisponível, senhor", erro); }
    })();
    return iniciandoMicrofone;
  }

  // Um gesto também libera AudioContext em instalações com autoplay restrito.
  // Se o microfone não começou (permissão sem gesto), o gesto tenta de novo.
  window.addEventListener("pointerdown", () => {
    if (contextoVoz && contextoVoz.state === "suspended") contextoVoz.resume().catch(() => {});
    if (contextoFala && contextoFala.state === "suspended") contextoFala.resume().catch(() => {});
    if (!fluxoVoz) iniciarMicrofone().catch(() => {});
  });

  /* ---------- controles ---------- */
  $("btn-enviar").addEventListener("click", enviarTexto);
  entrada.addEventListener("keydown", (e) => { if (e.key === "Enter") enviarTexto(); });

  $("btn-interromper").addEventListener("click", async () => {
    try {
      await chamar("/api/interromper");
      turnoPorVoz = turnoEmCurso = false;
      definirModoVoz("dormindo");
    } catch {}
  });

  $("btn-nova-sessao").addEventListener("click", async () => {
    try {
      await chamar("/api/nova-sessao");
      $("aviso-historico").textContent = "Histórico local. Abrir uma conversa não restaura o contexto do servidor.";
    } catch {
      $("aviso-historico").textContent = "Sessão criada só neste computador: não foi possível reiniciar o contexto do servidor.";
    }
    ultimaFalaUsuario = null;
    turnoPorVoz = turnoEmCurso = false;
    definirModoVoz("dormindo");
    criarConversa();
  });

  $("btn-fechar-chat").addEventListener("click", minimizarChat);
  $("btn-minimizar-chat").addEventListener("click", minimizarChat);
  $("btn-maximizar-chat").addEventListener("click", alternarMaximizacao);
  $("btn-encerrar-chat").addEventListener("click", fecharChat);

  $("btn-arrastar").addEventListener("pointerdown", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (modoPassivo) return;
    try { await inv("arrastar_janela"); } catch {}
  });

  function vincularPresets(seletores, campo, comando) {
    for (const seletor of seletores) seletor.addEventListener("change", async () => {
      const valor = seletor.value;
      if (valor === "personalizada") return;
      aplicarPreferenciasJanela({ [campo]: valor });
      filaJanela = filaJanela.catch(() => {}).then(async () => {
        try { await inv(comando, { [campo]: valor }); }
        catch (erro) { console.warn("Janela: preset", erro); }
        finally { await publicarGeometria(); }
      });
      await filaJanela;
    });
  }
  vincularPresets(tamanhosJanela, "tamanho", "definir_tamanho_janela");
  vincularPresets(posicoesJanela, "posicao", "definir_posicao_janela");

  $("btn-ocultar").addEventListener("click", async () => {
    try { await inv("ocultar_janela_cmd"); } catch {}
  });
  $("btn-ocultar-chat").addEventListener("click", async () => {
    try { await inv("ocultar_janela_cmd"); } catch {}
  });

  $("btn-permitir").addEventListener("click", async () => {
    if (permissaoId) {
      try { await chamar("/api/permissao/" + permissaoId, { resposta: "once" }); } catch {}
    }
  });

  $("btn-negar").addEventListener("click", async () => {
    if (permissaoId) {
      try { await chamar("/api/permissao/" + permissaoId, { resposta: "reject" }); } catch {}
    }
  });

  /* ---------- estado inicial ---------- */
  inv("modo_atual").then(aplicarModo).catch(() => {});
  inv("atalho_atual").then((valor) => { atalhoDisponivel = valor !== false; atualizarDica(); }).catch(() => {});
  inv("preferencias_janela").then(aplicarPreferenciasJanela).catch(() => {});

  /* Batimento: prova de vida para a vigilância nativa (Rust). Se o WebView
   * congelar, o batimento para e o Rust devolve o desktop sem esperar a UI.
   * Não depende de chat, shaders, WebGL ou backend. */
  setInterval(() => { inv("batimento").catch(() => {}); }, 3000);

  inv("get_api", { caminho: "/api/health" })
    .then((r) => {
      if (!r) return;
      const dados = JSON.parse(r);
      aplicarEstado(dados);
      tauri.event.emitTo("onda", "jarvis:estado", { estado: ultimoEstado }).catch(() => {});
    })
    .catch((erro) => { if (falhaDeConexao(erro)) avisarBackend(); });
  iniciarMicrofone();
}

/* Teste manual (Hugo): sem chat, diga "Jarvis?", espere "É comigo?", diga
 * "Sim", espere "Estou escutando, senhor." e pergunte "que horas são?".
 * A resposta deve ser falada/legendada, sem abrir o chat nem se auto-ouvir.
 * Confira olho/onda pulsando; "Jarvis, que horas são?" pula a confirmação.
 * "Não" ou 10 s de silêncio cancelam; após "Sim", silêncio de 15 s cancela.
 * Abra chat e digite: só texto, escuta pausada. Feche: voz volta.
 * Sem backend: UI livre e aviso discreto. Autoplay negado: legenda, sem erro
 * visível e sem prender a escuta. Ruído/fala sem nome não entram no histórico.
 */
