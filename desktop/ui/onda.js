/* Jarvis — campo contínuo WebGL 1: dunas, íris e arquitetura do chat.
 * Um pool: 70% dunas/pálpebras, 30% raios que nascem das dunas. Nenhum FBO.
 * Leito/pupila cobrem de verdade; pontos aditivos mantêm alpha de cobertura
 * no framebuffer premultiplicado. A camada DOM vive na janela principal.
 */
"use strict";

(function () {
  const tela = document.getElementById("onda");
  const NIVEIS = [
    { particulas: 3000, dpr: 1 },
    { particulas: 6000, dpr: 1.5 },
    { particulas: 12000, dpr: 2 }
  ];
  const JANELA_FPS = 60;
  const FPS_REDUZIR = 45, SEGUNDOS_PARA_REDUZIR = 5;
  const FPS_AUMENTAR = 58, SEGUNDOS_PARA_AUMENTAR = 15;
  const RITMO_FALA_HZ = 1.2;
  const FILAMENTOS = 96, FRACAO_IRIS = 0.30, DURACAO_MORPH = 0.7;
  const ALVOS = {
    aguardando: { agitacao: 1.00, velocidade: 1.00, brilho: 1.00, tom: 0, alpha: 1.00, pulso: 0, giro: 0.035, pulsoOlho: 0.12, ondul: 0.70, escala: 1.00, subir: 0.00, pupila: 0.36 },
    ouvindo:    { agitacao: 0.35, velocidade: 0.28, brilho: 1.15, tom: 0, alpha: 0.85, pulso: 0, giro: 0.012, pulsoOlho: 0.09, ondul: 0.25, escala: 0.92, subir: 0.00, pupila: 0.32 },
    pensando:   { agitacao: 2.20, velocidade: 2.40, brilho: 1.25, tom: 0, alpha: 1.00, pulso: 0, giro: 0.220, pulsoOlho: 0.40, ondul: 2.20, escala: 1.02, subir: 0.00, pupila: 0.37 },
    texto:      { agitacao: 0.70, velocidade: 0.65, brilho: 0.94, tom: 0, alpha: 0.80, pulso: 0, giro: 0.025, pulsoOlho: 0.12, ondul: 0.40, escala: 1.00, subir: 0.00, pupila: 0.36 },
    falando:    { agitacao: 1.05, velocidade: 1.00, brilho: 1.30, tom: 0, alpha: 1.00, pulso: 1, giro: 0.040, pulsoOlho: 0.80, ondul: 1.05, escala: 1.00, subir: 0.00, pupila: 0.36 },
    erro:       { agitacao: 1.00, velocidade: 1.00, brilho: 1.10, tom: 1, alpha: 1.00, pulso: 0, giro: 0.080, pulsoOlho: 0.45, ondul: 1.10, escala: 1.03, subir: 0.00, pupila: 0.35 },
    chat:       { agitacao: 0.55, velocidade: 0.55, brilho: 0.90, tom: 0, alpha: 0.55, pulso: 0, giro: 0.018, pulsoOlho: 0.08, ondul: 0.30, escala: 1.00, subir: 0.00, pupila: 0.36 },
    permissao:  { agitacao: 1.00, velocidade: 1.00, brilho: 1.05, tom: 0, alpha: 0.80, pulso: 0, giro: 0.030, pulsoOlho: 0.25, ondul: 0.50, escala: 0.88, subir: 0.11, pupila: 0.36 }
  };
  const atual = Object.assign({}, ALVOS.aguardando);
  const parametros = Object.keys(atual);
  // Raio relativo à íris; nenhum estado transforma a cavidade num disco enorme.
  for (const estado of Object.values(ALVOS)) estado.pupila = 0.4;
  atual.pupila = 0.4;
  let alvo = ALVOS.aguardando;
  let estadoBase = "aguardando", chatAberto = null;
  let energiaAlvo = null, energia = 0;
  let nivel = 1, largura = 1, altura = 1, dpr = 1;
  // Escala NATIVA, nunca o DPR limitado pelo nível de qualidade.
  let escalaJanela = window.devicePixelRatio || 1;
  let origemOnda = null, olhoCompacto = null, olhoPrincipal = null;
  let geometriaRecebida = null, painel = null, totalIris = 0;
  let morph = 0, rotacao = 0; // Relógio canônico reversível; nunca reinicia na troca.
  const movimentoReduzido = window.matchMedia("(prefers-reduced-motion: reduce)");
  let janela = null;
  let visivel = true, versaoVisibilidade = 0;
  let gl = null, gpu = null, contextoPerdido = false;
  let raf = null, ultimoQuadro = null;
  let tempo = 0, fase = 0, abertura = 0, convergencia = -1;
  let pontoAbertura = null;
  const intervalos = new Float64Array(JANELA_FPS);
  let indiceFPS = 0, amostrasFPS = 0, somaFPS = 0, fps = 0;
  let segundosLentos = 0, segundosRapidos = 0;

  function definirEstado(nome) {
    estadoBase = Object.prototype.hasOwnProperty.call(ALVOS, nome) ? nome : "aguardando";
    atualizarAlvo();
  }

  function atualizarAlvo() {
    const repousoChat = chatAberto === true && estadoBase === "aguardando";
    alvo = Object.assign({}, ALVOS[repousoChat ? "chat" : estadoBase]);
    // Estado visual do chat é independente dos broadcasts seguintes do backend.
    if (chatAberto === true) alvo.alpha = Math.min(alvo.alpha, 0.55);
  }

  function zerarFPS() {
    indiceFPS = amostrasFPS = somaFPS = fps = 0;
    segundosLentos = segundosRapidos = 0;
  }

  function iniciar() {
    abertura = 0;
    convergencia = -1;
    atualizarAnimacao();
  }

  window.Onda = {
    definirEstado,
    // Intensidade do áudio TTS real, recebida da janela principal.
    // 0..1; null restaura a pulsação sintética de falando.
    definirEnergia(v) {
      if (v === null) energiaAlvo = null;
      else if (typeof v === "number" && Number.isFinite(v)) {
        energiaAlvo = Math.max(0, Math.min(1, v));
      }
    },
    iniciar,
    fpsAtual() { return fps; }
  };

  /* Registrar cedo: o startup Rust pode emitir antes do WebView estar pronto.
   * Abertura perdida tem fallback após 2.5 s de varredura + 4 s de espera.
   * isVisible recupera também um ocultamento ocorrido antes dos listeners.
   */
  const tauri = window.__TAURI__;
  if (tauri) {
    const escutar = (nome, callback) => tauri.event.listen(nome, callback)
      .catch((erro) => console.warn("Onda: listener " + nome, erro));
    escutar("jarvis:estado", (e) => definirEstado(e.payload && e.payload.estado));
    escutar("jarvis:fala", (e) => window.Onda.definirEnergia(e.payload && e.payload.nivel));
    const prontoChat = escutar("jarvis:chat", (e) => {
      if (!e.payload || typeof e.payload.aberto !== "boolean") return;
      chatAberto = e.payload.aberto;
      if (e.payload.geometria) {
        geometriaRecebida = e.payload.geometria;
        atualizarAlvosChat();
      }
      atualizarAlvo(); // Mesma aproximação suave dos demais parâmetros no quadro.
    });
    const prontoGeometria = escutar("jarvis:geometria", (e) => {
      const g = e.payload;
      if (!geometriaValida(g) || !Number.isFinite(g.scaleFactor) || g.scaleFactor <= 0) return;
       olhoPrincipal = g;
       // Captura compacta preservada para a viagem inversa.
      if (!g.chat) olhoCompacto = g;
    });
    escutar("jarvis:abertura", (e) => {
      const p = e.payload;
      if (p && Number.isFinite(p.cx) && Number.isFinite(p.cy) && convergencia < 0) {
        pontoAbertura = { cx: p.cx, cy: p.cy };
      }
    });
    const pronto = escutar("jarvis:onda", (e) => {
      if (!e.payload || typeof e.payload.visivel !== "boolean") return;
      versaoVisibilidade++;
      visivel = e.payload.visivel;
      atualizarAnimacao();
    });
    janela = tauri.window.getCurrentWindow();
    for (const evento of ["tauri://moved", "tauri://resized", "tauri://scale-change"]) {
      janela.listen(evento, atualizarEscala).catch(() => {});
    }
    Promise.all([prontoChat, prontoGeometria])
      .then(() => tauri.event.emit("jarvis:onda-pronta", {})).catch(() => {});
    pronto.then(() => {
      const versao = versaoVisibilidade;
      janela.isVisible().then((valor) => {
        if (versao !== versaoVisibilidade) return;
        visivel = valor;
        atualizarAnimacao();
      }).catch((erro) => console.warn("Onda: visibilidade inicial", erro));
    });
  }

  /* ---------- shaders: superfície + abertura inteiramente na GPU ---------- */
  const PALPEBRAS = `
    // Mesma curva pura na pinça e no recorte do leito; q=+-1 une os cantos.
    float alturaPalpebra(float q) {
      float q2 = q * q;
      return sqrt(max(0.0, 1.0 - q2)) * (1.0 - 0.55 * min(q2, 1.0));
    }
  `;
  const DUNAS = `
    float easeOutCubic(float t) { return 1.0 - pow(1.0 - clamp(t, 0.0, 1.0), 3.0); }

    vec2 duna() {
      float x = a_onda.x;
      float d = a_onda.y;
      float s = a_onda.z;
      float nevoa = a_onda.w;
      float r = fract(s * 17.137);
      float a = x * 7.8 + d * 3.1 + u_fase * 0.27;
      float b = x * 15.3 - d * 4.7 - u_fase * 0.19;
      float c = x * 30.1 + d * 6.0 + u_fase * 0.34;
      float amplitude = (0.009 + d * 0.006) * (0.35 + u_agitacao * 0.65);
      amplitude *= 1.0 + u_pulso * 1.5;
      float onda = amplitude * (sin(a) + 0.45 * sin(b) + 0.20 * sin(c));
      float derivada = amplitude * (7.8 * cos(a) + 6.885 * cos(b) + 6.02 * cos(c));
      float crista = (1.0 - smoothstep(0.08, 0.65, abs(derivada)))
                    * smoothstep(-0.01, 0.045, -onda);
      // Faixa contínua: laterais 0.35..0.67; crista/vale centrais 0.19..0.77.
      float distanciaRelevo = (x - 0.49) / 0.21;
      float relevo = exp(-distanciaRelevo * distanciaRelevo);
      float y = 0.50 + (d - 0.5) * (0.32 + 0.27 * relevo) + onda;
      y += (r - 0.5) * 0.004 * (0.3 + d);
      // Oito por cento esparsos no chão em perspectiva, não névoa no céu limpo.
      y = mix(y, 0.78 + d * 0.25 + onda * 0.35, nevoa);
      x += nevoa * sin(u_tempo * 0.13 + s * 42.0) * 0.008;
      y += nevoa * sin(u_tempo * 0.24 + s * 31.0) * 0.012;
      vec2 posicao = vec2(x, y) * u_tela;

      float q = (posicao.x - u_olho.x) / max(u_olho.z, 1.0);
      float alcance = 1.0 - smoothstep(1.0, 1.75, abs(q));
      float formar = u_forma * u_temOlho;
      // Ao mover o olho, a faixa acompanha seu centro só na vizinhança da pinça.
      posicao.y += (u_olho.y - u_tela.y * 0.50) * alcance * formar;
      float dy = posicao.y - u_olho.y;
      float h = max(u_olho.w, 1.0);
      float pinca = (1.0 - smoothstep(h * 0.72, h * 3.2, abs(dy))) * alcance * formar;
      float lado = mix(-1.0, 1.0, step(0.0, dy));
      float borda = u_olho.y + lado * h * alturaPalpebra(q);
      float destinoY = borda + lado * abs(s - 0.5) * h * 0.045;
      posicao.y = mix(posicao.y, destinoY, pinca);
      posicao.x -= q * u_olho.z * 0.018 * pinca * (1.0 - smoothstep(0.85, 1.75, abs(q)));

      // Varredura esquerda -> direita, com entradas alternadas pelas laterais.
      float entrada = easeOutCubic((u_abertura - a_onda.x * 1.25) / 1.25);
      vec2 origem = vec2(mix(-0.12, 1.12, step(0.5, r)) * u_tela.x, posicao.y + (s - 0.5) * u_tela.y * 0.18);
      posicao = mix(origem, posicao, entrada);
      float revelar = smoothstep(0.0, 0.28, entrada);

      // Seleção estável de ~15%; ida de 1.2 s e volta de 1.6 s sem salto.
      float migrante = 1.0 - step(0.15, fract(s * 73.793));
      float viagem = 0.0;
      if (u_convergencia >= 0.0) {
        viagem = easeOutCubic(u_convergencia / 1.2)
                 * (1.0 - easeOutCubic((u_convergencia - 1.2) / 1.6));
      }
      vec2 destino = u_centro + vec2(cos(s * 91.0), sin(s * 91.0)) * (2.0 + r * 12.0);
      posicao = mix(posicao, destino, viagem * migrante);

      float brilho = u_brilho * (1.0 + u_pulso * 1.5);
      float distanciaAtiva = (x - (0.5 + 0.38 * sin(u_tempo * 0.24))) * 3.5;
      float ativa = exp(-distanciaAtiva * distanciaAtiva);
      vec3 azul = mix(vec3(0.0, 0.6863, 1.0), vec3(0.0, 0.8980, 1.0), d * 0.65 + crista * 0.35);
      v_cor = mix(azul, vec3(1.0, 0.34, 0.32), u_tom * crista * ativa * 0.42);
      v_alpha = (0.21 + 0.15 * d + 0.40 * crista) * brilho * u_alpha * revelar;
      v_alpha *= mix(1.0, 0.32, nevoa);
      // Horizonte dissolvido: nenhuma primeira fileira forma um corte luminoso.
      // Largura variável por semente evita outra borda uniforme no fim do fade.
      v_alpha *= mix(smoothstep(0.0, 0.28 + r * 0.08, d), 1.0, nevoa);
      // Evita um ponto saturado quando as partículas se juntam no olho.
      v_alpha *= 1.0 - viagem * migrante * 0.75;
      v_alpha *= 1.0 + pinca * 0.52;
      v_profundidade = d;
      float tamanho = (2.0 + 3.6 * d * d) * (0.65 + s * 0.70);
      tamanho *= (1.0 + crista * 0.5) * mix(1.0, 0.65, nevoa);
      tamanho *= 1.0 + u_pulso * 0.12;
      tamanho *= 1.0 + pinca * 0.18;
      gl_PointSize = clamp(tamanho * u_dpr, 1.0, u_tamanhoMax);
      return posicao;
    }
  `;
  const FRAGMENTO = `
    precision mediump float;
    varying mediump vec3 v_cor;
    varying mediump float v_alpha;
    varying mediump float v_profundidade;
    varying mediump float v_crista;
    varying mediump float v_iris;
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      float r2 = dot(p, p);
      if (r2 > 1.0) discard;
      // Pontos distantes nítidos; primeiro plano largo e suavemente desfocado.
      float nucleo = exp(-r2 * mix(mix(65.0, 19.0, v_profundidade), 22.0, v_iris));
      float halo = exp(-r2 * mix(5.0, 5.5, v_iris)) * (1.0 - smoothstep(0.50, 1.0, r2));
      float alpha = clamp((nucleo * 0.82 + halo * mix(0.26, 0.16, v_iris)) * v_alpha, 0.0, 0.90);
      vec3 cor = mix(v_cor, vec3(0.4471, 0.9098, 1.0), nucleo * mix(0.35, v_crista * 0.20, v_iris));
      gl_FragColor = vec4(cor, alpha);
    }
  `;
  const FUNDO_VERTICE = `
    attribute vec2 a_posicao;
    varying mediump float v_y;
    void main() {
      v_y = 0.5 - a_posicao.y * 0.5;
      gl_Position = vec4(a_posicao, 0.0, 1.0);
    }
  `;
  const FUNDO_FRAGMENTO = `
    precision mediump float;
    uniform float u_alpha;
    varying mediump float v_y;
    void main() {
      vec3 cor = mix(vec3(0.0, 0.06275, 0.1098), vec3(0.0, 0.1686, 0.3569), v_y);
      gl_FragColor = vec4(cor, pow(v_y, 3.0) * 0.18 * u_alpha);
    }
  `;

  /* Muitos raios finos, sem ramos/pétalas e sem anel concêntrico desenhado. */
  const CURVAS = `
    const float TAU = 6.28318530718;
    const float FIOS = 96.0;
    vec4 setor(float j) {
      return vec4(mod(j * 2.399963, TAU),
                  0.003 + 0.003 * (0.5 + 0.5 * sin(j * 4.17)),
                  0.90 + 0.085 * sin(j * 1.71),
                  0.035 * sin(j * 2.10));
    }
    float anguloSetor(float j) {
      return (j + 0.15 * sin(j * 2.399963)) * TAU / FIOS;
    }
    float curva(float t, vec4 s, float tempo, float ondul) {
      float envelope = sin(t * 3.14159265);
      return s.w * envelope
        + ondul * (0.018 * sin(t * 8.0 + s.x + tempo * 0.32) * envelope
                   + 0.007 * sin(t * 19.0 - s.x - tempo * 0.23) * t);
    }
    vec3 paleta(float t) {
      vec3 interna = vec3(0.024, 0.114, 0.192);
      vec3 meio = mix(vec3(0.078, 0.478, 0.659), vec3(0.086, 0.557, 0.733), t);
      return mix(interna, meio, smoothstep(0.12, 0.42, t));
    }
  `;

  const VERTICE = `
    precision highp float;
    attribute vec4 a_onda; // x, profundidade, semente, névoa: TODOS têm origem na duna
    attribute vec4 a_particula; // raio (-1=duna), t, reservado, semente
    attribute vec4 a_chat; // x, y, aura, fase orbital
    uniform vec2 u_tela;
    uniform vec2 u_centro;
    uniform float u_raio;
    uniform float u_dpr;
    uniform float u_tamanhoMax;
    uniform float u_densidade;
    uniform float u_tempo;
    uniform float u_fase;
    uniform float u_agitacao;
    uniform float u_rotacao;
    uniform float u_ondul;
    uniform float u_pupila;
    uniform float u_brilho;
    uniform float u_brilhoOlho;
    uniform float u_alpha;
    uniform float u_tom;
    uniform float u_pulso;
    uniform float u_abertura;
    uniform float u_convergencia;
    uniform float u_morph;
    uniform float u_reduzir;
    uniform float u_temOlho;
    uniform vec4 u_olho; // centro, meia-largura, meia-altura em pixels lógicos
    uniform float u_forma;
    uniform vec4 u_painel;
    varying mediump vec3 v_cor;
    varying mediump float v_alpha;
    varying mediump float v_profundidade;
    varying mediump float v_crista;
    varying mediump float v_iris;
    ${CURVAS}
    ${PALPEBRAS}
    ${DUNAS}
    void main() {
      vec2 posicao = duna();
      float tamanho = gl_PointSize / u_dpr;
      float semente = a_particula.w;
      float direcao = a_onda.z * TAU;
      float ordem = a_onda.z;
      v_crista = 0.0;
      v_iris = 0.0;
      if (a_particula.x >= 0.0) {
        float j = floor(a_particula.x);
        float t = a_particula.y;
        vec4 s = setor(j);
        float angulo = anguloSetor(j) + curva(t, s, u_tempo, u_ondul);
        angulo += (semente - 0.5) * s.y * (0.45 + 0.8 * t);
        float ponta = min(0.995, s.z + 0.007 * sin(semente * 31.0 + s.x));
        float raio = mix(u_pupila + 0.008, ponta, t);
        angulo += u_rotacao;
        vec2 destino = u_centro + vec2(cos(angulo), sin(angulo)) * raio * u_raio;
        // A própria posição da duna é a origem, não a borda da janela.
        // Condensação suave começa durante a varredura de 2.5 s.
        ordem = a_particula.x / FIOS;
        float entrada = easeOutCubic((u_abertura - 0.55 - ordem * 0.22) / 1.28) * u_temOlho;
        direcao = ordem * TAU + semente * 1.7;
        posicao = mix(posicao, destino, entrada);
        float luzSetor = 0.5 + 0.5 * cos(angulo - u_rotacao - 2.1);
        float crista = (0.48 + 0.52 * luzSetor) * (0.72 + 0.28 * sin(s.x * 2.0 + t * 12.0));
        vec3 neon = mix(vec3(0.2784, 0.8510, 1.0), vec3(0.4471, 0.9098, 1.0), semente);
        vec3 cor = mix(paleta(t), neon, crista);
        cor = mix(cor, vec3(1.0, 0.22, 0.16) * (0.35 + 0.65 * t), u_tom * 0.90);
        v_cor = mix(v_cor, cor, entrada);
        float alpha = (0.48 + 0.32 * crista) * u_brilhoOlho * u_alpha;
        alpha *= 1.0 - smoothstep(0.80 + semente * 0.15, 1.0, t) * 0.8;
        v_alpha = mix(v_alpha, alpha, entrada);
        v_crista = crista;
        v_iris = entrada;
        float tamanhoOlho = (1.5 + semente * 1.4 + crista * 0.6);
        tamanhoOlho *= clamp(u_raio / 64.0, 0.55, 1.75) * u_densidade;
        tamanho = mix(tamanho, tamanhoOlho, entrada);
      }
      // Uma só curva canônica para o pool INTEIRO; inverter o relógio refaz
      // a viagem. A vida da onda e as órbitas continuam integradas no tempo.
      float atraso = 0.17 * (0.65 * ordem + 0.35 * semente);
      float p = clamp((u_morph - atraso) / 0.83, 0.0, 1.0);
      float m = p < 0.5 ? 4.0 * p * p * p : 1.0 - pow(-2.0 * p + 2.0, 3.0) / 2.0;
      vec2 chat = a_chat.xy;
      if (a_chat.z > 0.5) {
        // Órbita retangular interior à tela: o fullscreen não tem margem externa.
        vec2 tamanhoOrbita = max(vec2(8.0), u_painel.zw - vec2(12.0 + 18.0 * semente));
        vec2 canto = u_painel.xy + (u_painel.zw - tamanhoOrbita) * 0.5;
        float q = fract(a_chat.w + u_tempo * 0.014) * 2.0 * (tamanhoOrbita.x + tamanhoOrbita.y);
        if (q < tamanhoOrbita.x) chat = canto + vec2(q, 0.0);
        else if (q < tamanhoOrbita.x + tamanhoOrbita.y) chat = canto + vec2(tamanhoOrbita.x, q - tamanhoOrbita.x);
        else if (q < 2.0 * tamanhoOrbita.x + tamanhoOrbita.y) chat = canto + vec2(2.0 * tamanhoOrbita.x + tamanhoOrbita.y - q, tamanhoOrbita.y);
        else chat = canto + vec2(0.0, 2.0 * (tamanhoOrbita.x + tamanhoOrbita.y) - q);
        chat = clamp(chat, vec2(3.0), u_tela - vec2(3.0));
      }
      float explosao = sin(min(p / 0.43, 1.0) * 3.14159265) * (1.0 - u_reduzir);
      posicao = mix(posicao, chat, m)
        + vec2(cos(direcao), sin(direcao)) * u_raio * 0.42 * explosao;
      vec3 corChat = mix(vec3(0.3961, 0.8510, 0.9608), vec3(0.6431, 0.9294, 1.0), semente);
      corChat = mix(corChat, vec3(1.0, 0.22, 0.16), u_tom * 0.90);
      v_cor = mix(v_cor, corChat, m * 0.85);
      v_alpha = mix(v_alpha, mix(0.34, 0.07, a_chat.z) * u_alpha * u_brilho, m);
      v_iris = mix(v_iris, 1.0, m);
      tamanho = mix(tamanho, (4.0 + semente * 2.0) * u_densidade, m);
      gl_PointSize = clamp(tamanho * u_dpr, 1.0, u_tamanhoMax);
      gl_Position = vec4(posicao.x / u_tela.x * 2.0 - 1.0,
                         1.0 - posicao.y / u_tela.y * 2.0, 0.0, 1.0);
    }
  `;
  const QUAD_VERTICE = `
    precision highp float;
    attribute vec2 a_posicao;
    uniform vec2 u_tela;
    uniform vec2 u_centro;
    uniform float u_raio;
    uniform mediump vec4 u_olho;
    varying mediump vec2 v_local;
    void main() {
      vec2 deslocamento = a_posicao * u_olho.zw * 1.12;
      v_local = deslocamento / max(u_raio, 1.0);
      vec2 p = u_centro + deslocamento;
      gl_Position = vec4(p.x / u_tela.x * 2.0 - 1.0, 1.0 - p.y / u_tela.y * 2.0, 0.0, 1.0);
    }
  `;
  const LEITO_FRAGMENTO = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
    #else
      precision mediump float;
    #endif
    varying mediump vec2 v_local;
    uniform float u_tempo;
    uniform float u_rotacao;
    uniform float u_ondul;
    uniform float u_pupila;
    uniform float u_alpha;
    uniform float u_tom;
    uniform float u_pixel;
    uniform mediump vec4 u_olho;
    ${PALPEBRAS}
    void main() {
      float r = length(v_local);
      float q = v_local.x * u_olho.w / max(u_olho.z, 1.0);
      if (abs(q) >= 1.0) discard;
      float limite = alturaPalpebra(q);
      float cobertura = 1.0 - smoothstep(limite - u_pixel * 2.0, limite + u_pixel, abs(v_local.y));
      if (cobertura <= 0.0) discard;
      // Espaço entre pálpebras, não disco: o glow é discreto, sem aro sólido.
      float distanciaGlow = (r - 0.85) * 4.0;
      float glow = exp(-distanciaGlow * distanciaGlow);
      vec3 cor = mix(vec3(0.024, 0.114, 0.192), vec3(0.031, 0.145, 0.231), glow * 0.45);
      cor = mix(cor, vec3(cor.b * 0.95, cor.g * 0.30, cor.r * 0.70), u_tom * 0.90);
      gl_FragColor = vec4(cor, cobertura * u_alpha * 0.94);
    }
  `;
  const PUPILA_FRAGMENTO = `
    precision mediump float;
    varying mediump vec2 v_local;
    uniform float u_pupila;
    uniform float u_crescimento;
    uniform float u_pixel;
    uniform float u_alpha;
    void main() {
      float raio = u_pupila * u_crescimento;
      if (raio < 0.001) discard;
      float r = length(v_local);
      if (r > raio * 1.24 + u_pixel * 2.0) discard;
      float disco = 1.0 - smoothstep(raio - max(u_pixel, 0.025), raio + max(u_pixel, 0.025), r);
      float cavidade = (1.0 - smoothstep(raio, raio * 1.24, r)) * 0.82;
      vec3 cor = mix(vec3(0.012, 0.090, 0.153), vec3(0.024, 0.106, 0.169), pow(min(r / raio, 1.0), 3.0));
      gl_FragColor = vec4(cor, max(disco, cavidade) * u_alpha);
    }
  `;

  /* ---------- recursos estáticos, recriados só ao mudar nível/contexto ---------- */
  function criarPrograma(vertice, fragmento) {
    const programa = gl.createProgram();
    for (const [tipo, fonte] of [[gl.VERTEX_SHADER, vertice], [gl.FRAGMENT_SHADER, fragmento]]) {
      const shader = gl.createShader(tipo);
      gl.shaderSource(shader, fonte);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const erro = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        gl.deleteProgram(programa);
        throw new Error(erro);
      }
      gl.attachShader(programa, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(programa);
    if (!gl.getProgramParameter(programa, gl.LINK_STATUS)) {
      const erro = gl.getProgramInfoLog(programa);
      gl.deleteProgram(programa);
      throw new Error(erro);
    }
    return programa;
  }

  function criarParticulas() {
    const total = NIVEIS[nivel].particulas;
    totalIris = Math.round(total * FRACAO_IRIS);
    let semente = 1411;
    function aleatorio() {
      semente = (Math.imul(semente, 1664525) + 1013904223) >>> 0;
      return semente / 4294967296;
    }
    const superficie = Math.round(total * 0.92);
    const dados = new Float32Array(total * 4);
    const fileiras = 48;
    let i = 0, acumulado = 0;
    // Mais amostras nas fileiras distantes; espaçamento cresce com profundidade.
    const pesoTotal = fileiras * (1.7 + 0.5) / 2;
    for (let linha = 0; linha < fileiras; linha++) {
      const d = linha / (fileiras - 1);
      acumulado += (1.7 - 1.2 * d) / pesoTotal * superficie;
      const fim = linha === fileiras - 1 ? superficie : Math.round(acumulado);
      const colunas = fim - i;
      for (let coluna = 0; i < fim; coluna++, i++) {
        // Jitter também em profundidade: dissolve fileiras sem perder as dunas.
        const profundidade = Math.max(0, Math.min(1, d + (aleatorio() - 0.5) * 0.8 / (fileiras - 1)));
        dados.set([(coluna + aleatorio() * 0.65) / colunas, profundidade, aleatorio(), 0], i * 4);
      }
    }
    for (; i < total; i++) {
      dados.set([aleatorio(), aleatorio() * 0.8, aleatorio(), 1], i * 4);
    }
    // Embaralhar só uma vez distribui os futuros filamentos por TODA a onda;
    // não extrai as primeiras fileiras nem cria um buraco após condensar.
    for (let k = total - 1; k > 0; k--) {
      const j = Math.floor(aleatorio() * (k + 1));
      for (let c = 0; c < 4; c++) {
        const v = dados[k * 4 + c];
        dados[k * 4 + c] = dados[j * 4 + c];
        dados[j * 4 + c] = v;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.onda);
    gl.bufferData(gl.ARRAY_BUFFER, dados, gl.STATIC_DRAW);

    const iris = new Float32Array(total * 4);
    for (let k = 0; k < total; k++) iris.set([-1, 0, 0, dados[k * 4 + 2]], k * 4);
    // Distribuição ponderada estática: 96 raios finos, todos no mesmo orçamento.
    semente = 1411;
    const pesos = [];
    let soma = 0;
    for (let j = 0; j < FILAMENTOS; j++) {
      const peso = 0.80 + 0.40 * (0.5 + 0.5 * Math.sin(j * 2.17));
      pesos.push(peso);
      soma += peso;
    }
    i = 0;
    acumulado = 0;
    for (let j = 0; j < FILAMENTOS; j++) {
      acumulado += pesos[j] / soma * totalIris;
      const fim = j === FILAMENTOS - 1 ? totalIris : Math.round(acumulado);
      const n = fim - i;
      for (let k = 0; i < fim; k++, i++) {
        const t = (k + aleatorio() * 0.30) / Math.max(1, n - 0.7);
        iris.set([j, Math.min(1, t), 0, aleatorio()], i * 4);
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.particulas);
    gl.bufferData(gl.ARRAY_BUFFER, iris, gl.STATIC_DRAW);
    atualizarAlvosChat();
  }

  function geometriaValida(g) {
    return !!g && [g.x, g.y, g.w, g.h].every(Number.isFinite) && g.w > 0 && g.h > 0;
  }

  function converterRetangulo(g, p) {
    if (!geometriaValida(g) || !geometriaValida(p) || !origemOnda
        || !Number.isFinite(p.scaleFactor) || p.scaleFactor <= 0) return null;
    // DOM é lógico da PRINCIPAL; a origem de ambas é física. O DPR de render
    // não entra nesta conta (níveis 1/1.5/2 não são a escala nativa do Windows).
    return { x: (p.x + g.x * p.scaleFactor - origemOnda.x) / escalaJanela,
      y: (p.y + g.y * p.scaleFactor - origemOnda.y) / escalaJanela,
      w: g.w * p.scaleFactor / escalaJanela, h: g.h * p.scaleFactor / escalaJanela };
  }

  function atualizarAlvosChat() {
    const recebida = geometriaRecebida;
    const g = recebida && converterRetangulo(recebida.painel, recebida.principal);
    painel = g || { x: 0, y: 0, w: largura, h: altura };
    const trechos = [], total = NIVEIS[nivel].particulas;
    function linha(x1, y1, x2, y2, reforco = 1) {
      const peso = Math.hypot(x2 - x1, y2 - y1) * reforco;
      if (Number.isFinite(peso) && peso > 0) trechos.push({ x1, y1, x2, y2, peso });
    }
    function elemento(id) {
      return recebida && recebida.elementos && converterRetangulo(recebida.elementos[id], recebida.principal);
    }
    // Arquitetura do app, NÃO uma borda azul ao redor de uma caixa: acento,
    // divisória lateral, cabeçalho, composer e marcas de ações alinhadas ao DOM.
    const lateral = elemento("barra-conversas") || { x: painel.x, y: painel.y, w: Math.min(240, painel.w * 0.27), h: painel.h };
    const cabecalho = elemento("cabecalho-chat") || { x: lateral.x + lateral.w, y: painel.y, w: painel.w - lateral.w, h: 82 };
    const rodape = elemento("rodape-composer") || { x: cabecalho.x, y: painel.y + painel.h - 108, w: cabecalho.w, h: 108 };
    linha(painel.x + 3, painel.y + 2, painel.x + painel.w - 3, painel.y + 2, 1.2);
    linha(lateral.x + lateral.w, lateral.y + 3, lateral.x + lateral.w, lateral.y + lateral.h - 3, 1.1);
    linha(cabecalho.x, cabecalho.y + cabecalho.h, cabecalho.x + cabecalho.w, cabecalho.y + cabecalho.h);
    linha(rodape.x, rodape.y, rodape.x + rodape.w, rodape.y, 1.1);
    for (const id of ["texto", "btn-enviar", "btn-mic", "btn-interromper", "btn-nova-sessao", "btn-fechar-chat"]) {
      const b = elemento(id);
      if (b) linha(b.x + 4, b.y + b.h, b.x + b.w - 4, b.y + b.h, 1.3);
    }
    const pesoTotal = trechos.reduce((soma, t) => soma + t.peso, 0);
    const moldura = Math.round(total * 0.70), dados = new Float32Array(total * 4);
    for (let i = 0; i < total; i++) {
      const fase = (i * 0.61803398875) % 1;
      if (i >= moldura) { dados.set([painel.x, painel.y, 1, fase], i * 4); continue; }
      let distancia = (i + 0.5) / moldura * pesoTotal;
      let trecho = trechos[trechos.length - 1];
      for (const t of trechos) {
        trecho = t;
        if (distancia <= t.peso) break;
        distancia -= t.peso;
      }
      const f = trecho.peso > 0 ? distancia / trecho.peso : 0;
      dados.set([Math.max(2, Math.min(largura - 2, trecho.x1 + (trecho.x2 - trecho.x1) * f)),
        Math.max(2, Math.min(altura - 2, trecho.y1 + (trecho.y2 - trecho.y1) * f)), 0, fase], i * 4);
    }
    if (gpu && !contextoPerdido) {
      gl.bindBuffer(gl.ARRAY_BUFFER, gpu.chat);
      gl.bufferData(gl.ARRAY_BUFFER, dados, gl.STATIC_DRAW);
    }
  }

  function prepararGPU() {
    const programa = criarPrograma(VERTICE, FRAGMENTO);
    const fundo = criarPrograma(FUNDO_VERTICE, FUNDO_FRAGMENTO);
    const uniforms = {};
    for (const nome of ["tela", "centro", "raio", "dpr", "tamanhoMax", "tempo", "fase", "agitacao",
      "brilho", "brilhoOlho", "alpha", "tom", "pulso", "abertura", "convergencia", "rotacao", "ondul", "pupila",
      "densidade", "morph", "painel", "reduzir", "temOlho", "olho", "forma"]) {
      uniforms[nome] = gl.getUniformLocation(programa, "u_" + nome);
    }
    function recursoQuad(fragmento) {
      const programa = criarPrograma(QUAD_VERTICE, fragmento), uniforms = {};
      for (const nome of ["tela", "centro", "raio", "olho", "pupila", "alpha", "tempo", "rotacao", "ondul", "tom", "pixel", "crescimento"]) {
        uniforms[nome] = gl.getUniformLocation(programa, "u_" + nome);
      }
      return { programa, uniforms, atributo: gl.getAttribLocation(programa, "a_posicao") };
    }
    gpu = {
      programa, fundo, uniforms, leito: recursoQuad(LEITO_FRAGMENTO), pupila: recursoQuad(PUPILA_FRAGMENTO),
      atributo: gl.getAttribLocation(programa, "a_particula"),
      atributoOnda: gl.getAttribLocation(programa, "a_onda"),
      atributoChat: gl.getAttribLocation(programa, "a_chat"),
      atributoFundo: gl.getAttribLocation(fundo, "a_posicao"),
      alphaFundo: gl.getUniformLocation(fundo, "u_alpha"),
      particulas: gl.createBuffer(), onda: gl.createBuffer(), chat: gl.createBuffer(), quad: gl.createBuffer(),
      tamanhoMax: gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1]
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    // RGB aditivo (SRC_ALPHA, ONE); alpha de cobertura para o compositor premultiplicado.
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // #00101C com alpha zero = RGB zero no framebuffer premultiplicado.
    gl.clearColor(0, 0, 0, 0);
    criarParticulas();
    redimensionar();
  }

  function redimensionar() {
    largura = Math.max(1, window.innerWidth);
    altura = Math.max(1, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, NIVEIS[nivel].dpr);
    tela.width = Math.round(largura * dpr);
    tela.height = Math.round(altura * dpr);
    if (gl && !contextoPerdido) gl.viewport(0, 0, tela.width, tela.height);
    atualizarAlvosChat();
  }

  function atualizarEscala() {
    escalaJanela = window.devicePixelRatio || 1;
    if (janela) {
      Promise.all([janela.innerPosition(), janela.scaleFactor()]).then(([p, valor]) => {
        if (![p.x, p.y, valor].every(Number.isFinite) || valor <= 0) return;
        origemOnda = { x: p.x, y: p.y };
        escalaJanela = valor;
        atualizarAlvosChat();
      }).catch((erro) => console.warn("Onda: origem/escala física da janela", erro));
    }
    redimensionar();
  }

  /* ---------- média móvel de 60 intervalos; histerese por tempo visível ---------- */
  function medirFPS(ms) {
    if (ms <= 0) return;
    somaFPS += ms - (amostrasFPS === JANELA_FPS ? intervalos[indiceFPS] : 0);
    intervalos[indiceFPS] = ms;
    indiceFPS = (indiceFPS + 1) % JANELA_FPS;
    amostrasFPS = Math.min(JANELA_FPS, amostrasFPS + 1);
    fps = 1000 * amostrasFPS / somaFPS;
    if (amostrasFPS < JANELA_FPS) return;
    segundosLentos = fps < FPS_REDUZIR ? segundosLentos + ms / 1000 : 0;
    segundosRapidos = fps > FPS_AUMENTAR ? segundosRapidos + ms / 1000 : 0;
    const proximo = segundosLentos >= SEGUNDOS_PARA_REDUZIR ? Math.max(0, nivel - 1)
      : segundosRapidos >= SEGUNDOS_PARA_AUMENTAR ? Math.min(NIVEIS.length - 1, nivel + 1) : nivel;
    if (proximo !== nivel) {
      nivel = proximo;
      criarParticulas();
      redimensionar();
      zerarFPS();
    }
  }

  function desenhar() {
    const batidaSintetica = 0.5 + 0.5 * Math.sin(tempo * Math.PI * 2 * RITMO_FALA_HZ);
    const batidaFala = estadoBase === "falando" ? (energiaAlvo === null ? batidaSintetica : energia) : 0;
    const fala = estadoBase === "falando" ? batidaFala : 0;
    const ambiente = 0.5 + 0.5 * Math.sin(tempo * 1.7);
    const pulsoOlho = atual.pulsoOlho * (ambiente * (1 - atual.pulso) + batidaFala * atual.pulso);
    // Interpola só a escala/centro; o relógio reversível do morph fica intacto.
    const g = olhoCompacto;
    const temOlho = !!g && !!origemOnda;
    const expandido = olhoPrincipal && olhoPrincipal.chat ? olhoPrincipal : g;
    const mistura = morph * morph * (3 - 2 * morph);
    const gx = temOlho ? g.x + (expandido.x - g.x) * mistura : 0;
    const gy = temOlho ? g.y + (expandido.y - g.y) * mistura : 0;
    const gw = temOlho ? g.w + (expandido.w - g.w) * mistura : largura;
    const gh = temOlho ? g.h + (expandido.h - g.h) * mistura : altura;
    const centroX = temOlho ? (gx + gw / 2 - origemOnda.x) / escalaJanela : largura / 2;
    const centroY = temOlho ? (gy + gh * (0.5 - atual.subir) - origemOnda.y) / escalaJanela : altura / 2;
    // 0.25W/0.15H daria 2.96:1 em 16:9. Prioriza 1.6:1 FÍSICO e altura 0.15H.
    const hReferencia = Math.min(altura * 0.075, largura * 0.125 / 1.6);
    const escalaOlho = Math.max(0.001, Math.min(1, 0.92 * Math.min(
      gw / escalaJanela * 0.95 / (hReferencia * 3.2), gh / escalaJanela * 0.95 / (hReferencia * 2))));
    const raio = Math.max(1, hReferencia * escalaOlho * atual.escala
      * (estadoBase === "falando" ? 1 + fala * 0.15 : 1 + pulsoOlho * 0.025));
    const meiaLargura = raio * 1.6;
    const formar = Math.max(0, Math.min(1, (abertura - 0.70) / 1.35));
    const revelar = formar * formar * (3 - 2 * formar);
    const dissolver = Math.min(1, morph / 0.36);
    const cobertura = temOlho ? revelar * (1 - dissolver * dissolver * (3 - 2 * dissolver)) : 0;
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(gpu.fundo);
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.quad);
    gl.enableVertexAttribArray(gpu.atributoFundo);
    gl.vertexAttribPointer(gpu.atributoFundo, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(gpu.alphaFundo, atual.alpha * Math.min(1, abertura / 2.5) * (1 - morph * 0.75));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(gpu.atributoFundo);

    function pontos(inicio, quantidade) {
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(gpu.programa);
      for (const [atributo, buffer] of [[gpu.atributo, gpu.particulas], [gpu.atributoOnda, gpu.onda], [gpu.atributoChat, gpu.chat]]) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.enableVertexAttribArray(atributo);
        gl.vertexAttribPointer(atributo, 4, gl.FLOAT, false, 0, 0);
      }
      const u = gpu.uniforms;
      gl.uniform2f(u.tela, largura, altura);
      gl.uniform2f(u.centro, centroX, centroY);
      gl.uniform1f(u.raio, raio);
      gl.uniform4f(u.olho, centroX, centroY, meiaLargura, raio);
      gl.uniform1f(u.forma, revelar);
      gl.uniform1f(u.dpr, dpr);
      gl.uniform1f(u.tamanhoMax, gpu.tamanhoMax);
      gl.uniform1f(u.tempo, tempo);
      gl.uniform1f(u.fase, fase);
      gl.uniform1f(u.agitacao, atual.agitacao);
      gl.uniform1f(u.brilho, atual.brilho);
      gl.uniform1f(u.brilhoOlho, atual.brilho * (1 + pulsoOlho * (0.35 + 0.40 * atual.pulso)));
      gl.uniform1f(u.alpha, atual.alpha);
      gl.uniform1f(u.tom, atual.tom);
      gl.uniform1f(u.pulso, fala); // EXATAMENTE a mesma batida usada pela escala/brilho da íris.
      gl.uniform1f(u.abertura, abertura);
      gl.uniform1f(u.convergencia, convergencia);
      gl.uniform1f(u.rotacao, rotacao);
      gl.uniform1f(u.ondul, atual.ondul);
      gl.uniform1f(u.pupila, atual.pupila);
      gl.uniform1f(u.densidade, Math.sqrt(2000 / totalIris));
      gl.uniform1f(u.morph, morph);
      gl.uniform1f(u.reduzir, movimentoReduzido.matches ? 1 : 0);
      gl.uniform1f(u.temOlho, temOlho ? 1 : 0);
      gl.uniform4f(u.painel, painel.x, painel.y, painel.w, painel.h);
      gl.drawArrays(gl.POINTS, inicio, quantidade);
      for (const atributo of [gpu.atributo, gpu.atributoOnda, gpu.atributoChat]) gl.disableVertexAttribArray(atributo);
    }

    function quad(recurso) {
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(recurso.programa);
      gl.bindBuffer(gl.ARRAY_BUFFER, gpu.quad);
      gl.enableVertexAttribArray(recurso.atributo);
      gl.vertexAttribPointer(recurso.atributo, 2, gl.FLOAT, false, 0, 0);
      const u = recurso.uniforms;
      gl.uniform2f(u.tela, largura, altura);
      gl.uniform2f(u.centro, centroX, centroY);
      gl.uniform1f(u.raio, raio);
      gl.uniform4f(u.olho, centroX, centroY, meiaLargura, raio);
      gl.uniform1f(u.pupila, atual.pupila);
      gl.uniform1f(u.alpha, atual.alpha * cobertura);
      gl.uniform1f(u.tempo, tempo);
      gl.uniform1f(u.rotacao, rotacao);
      gl.uniform1f(u.ondul, atual.ondul);
      gl.uniform1f(u.tom, atual.tom);
      gl.uniform1f(u.pixel, 1 / (raio * dpr));
      const crescimento = Math.max(0, Math.min(1, (abertura - 1.8) / 0.5)) - 1;
      gl.uniform1f(u.crescimento, 1 + 1.55 * crescimento ** 3 + 0.55 * crescimento ** 2);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disableVertexAttribArray(recurso.atributo);
    }

    // Ordem importa: dunas/pálpebras -> leito amendoado -> raios -> pupila.
    // Intervalos disjuntos: N pontos por quadro, nunca N + uma íris extra.
    pontos(totalIris, NIVEIS[nivel].particulas - totalIris);
    if (cobertura > 0) quad(gpu.leito);
    pontos(0, totalIris);
    if (cobertura > 0) quad(gpu.pupila);
  }

  function quadro(agora) {
    raf = null;
    if (!podeAnimar()) return;
    const ms = ultimoQuadro === null ? 0 : agora - ultimoQuadro;
    ultimoQuadro = agora;
    medirFPS(ms);
    if (dpr !== Math.min(window.devicePixelRatio || 1, NIVEIS[nivel].dpr)) atualizarEscala();
    const dt = Math.min(ms / 1000, 0.1);
    const aproximacao = 1 - Math.exp(-3.1 * dt);
    for (const nome of parametros) atual[nome] += (alvo[nome] - atual[nome]) * aproximacao;
    const nivelFala = estadoBase === "falando" && energiaAlvo !== null ? energiaAlvo : 0;
    energia += (nivelFala - energia) * (1 - Math.pow(0.85, dt * 60));
    tempo += dt;
    morph = Math.max(0, Math.min(1, morph + (chatAberto ? 1 : -1) * dt / DURACAO_MORPH));
    rotacao = (rotacao + dt * atual.giro) % (Math.PI * 2);
    fase += dt * atual.velocidade;
    abertura = movimentoReduzido.matches ? Math.max(2.5, abertura + dt) : abertura + dt;
    if (convergencia < 0 && abertura >= 2.5 && (pontoAbertura || abertura >= 6.5)) {
      convergencia = 0;
    } else if (convergencia >= 0) {
      convergencia += dt;
    }
    desenhar();
    raf = requestAnimationFrame(quadro);
  }

  function podeAnimar() {
    return !!gpu && !contextoPerdido && visivel && !document.hidden;
  }

  function atualizarAnimacao() {
    if (!podeAnimar()) {
      if (raf !== null) cancelAnimationFrame(raf);
      raf = null;
      ultimoQuadro = null;
      zerarFPS();
    } else if (raf === null) {
      ultimoQuadro = null;
      zerarFPS();
      raf = requestAnimationFrame(quadro);
    }
  }

  document.addEventListener("visibilitychange", atualizarAnimacao);
  window.addEventListener("resize", atualizarEscala);
  tela.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    contextoPerdido = true;
    atualizarAnimacao();
  });
  tela.addEventListener("webglcontextrestored", () => {
    contextoPerdido = false;
    gpu = null;
    try {
      prepararGPU();
      atualizarEscala();
      if (tauri) tauri.event.emit("jarvis:onda-pronta", {}).catch(() => {});
      atualizarAnimacao();
    } catch (erro) {
      gpu = null;
      console.warn("Onda: restauração WebGL indisponível", erro);
    }
  });

  gl = tela.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!gl) {
    console.warn("Onda: WebGL 1 indisponível; camada permanece transparente.");
    return;
  }
  try {
    prepararGPU();
    atualizarEscala();
    iniciar();
  } catch (erro) {
    gpu = null;
    console.warn("Onda: inicialização WebGL indisponível", erro);
  }
})();
