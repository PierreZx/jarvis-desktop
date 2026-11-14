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
    if (dados.resposta && estado === "texto") {
      adicionarMensagem("jarvis", dados.resposta);
      ultimaFalaUsuario = null;
      abrirChat();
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
    if (!texto) return;
    adicionarMensagem("usuario", texto);
    entrada.value = "";
    try {
      await chamar("/api/mensagem", { texto });
    } catch { /* o estado "erro" chega pelo fluxo de eventos */ }
  }

  /* ---------- TTS (quando instalado; silencioso antes disso) ---------- */
  async function falar(texto) {
    if (!texto) return;
    try {
      await chamar("/api/falar", { texto });
    } catch { /* 503 = TTS ainda não instalado, ignorado */ }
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
      erroTexto.textContent =
        "microfone indisponível nesta casca (pendente de verificação no WebView2)";
      painelErro.hidden = false;
      abrirChat();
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
    try { await chamar("/api/estado", { estado: "ouvindo" }); } catch {}
  });

  window.addEventListener("pointerup", async () => {
    if (gravador && gravador.state === "recording") gravador.stop();
    try { await chamar("/api/estado", { estado: "aguardando" }); } catch {}
  });

  async function enviarAudio(blob) {
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const resposta = await inv("post_bytes", {
        caminho: "/api/audio",
        bytes: Array.from(bytes),
        tipo: blob.type || "audio/webm",
      });
      const dados = resposta ? JSON.parse(resposta) : {};
      if (dados.transcricao) {
        entrada.value = dados.transcricao;
        await enviarTexto();
      } else {
        erroTexto.textContent = dados.erro || "falha ao transcrever";
        painelErro.hidden = false;
        abrirChat();
      }
    } catch (e) {
      if (falhaDeConexao(e)) { avisarBackend(); return; }
      erroTexto.textContent = "falha ao enviar a gravação: " + e;
      painelErro.hidden = false;
      abrirChat();
    }
  }

  /* ---------- controles ---------- */
  $("btn-enviar").addEventListener("click", enviarTexto);
  entrada.addEventListener("keydown", (e) => { if (e.key === "Enter") enviarTexto(); });

  $("btn-interromper").addEventListener("click", async () => {
    try { await chamar("/api/interromper"); } catch {}
  });

  $("btn-nova-sessao").addEventListener("click", async () => {
    try {
      await chamar("/api/nova-sessao");
      $("aviso-historico").textContent = "Histórico local. Abrir uma conversa não restaura o contexto do servidor.";
    } catch {
      $("aviso-historico").textContent = "Sessão criada só neste computador: não foi possível reiniciar o contexto do servidor.";
    }
    ultimaFalaUsuario = null;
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
}
