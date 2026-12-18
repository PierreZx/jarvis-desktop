// Cérebro do Jarvis — troca automática entre modelos gratuitos.
//
// Objetivo: quando o modelo em uso bate no limite (429 / quota / rate limit /
// provedor sobrecarregado), este plugin NÃO deixa o Jarvis morrer nem perder
// contexto. Ele reaproveita a MESMA sessão (o histórico inteiro continua lá) e
// injeta uma continuação no próximo modelo gratuito da lista, avisando na tela.
//
// Segurança:
//  - Todo o corpo roda em try/catch. Se qualquer coisa falhar, o plugin apenas
//    ignora; ele NUNCA impede o opencode de iniciar nem a sessão de continuar.
//  - Há um teto de trocas por sessão dentro de uma janela de tempo, para nunca
//    entrar em loop.
//  - Só age em erros claramente de limite/quota. Outros erros passam batido.
//
// Lista de modelos e documentação: cerebro/modelos.json e cerebro/LEIA-ME.md.
// Depois de editar este arquivo, reinicie o opencode para aplicar.

const CADEIA = [
  "opencode/deepseek-v4.1-flash-free",
  "opencode/mimo-v2.6-flash-free",
  "opencode/hy4-flash-free",
  "opencode/nemotron-3.5-lightning-free",
  "opencode/big-pickle",
  "opencode/flint-v1.1-free",
  "opencode/iceman-free",
  "opencode/muse-ember-1.1-free",
  "opencode/subq-savant-1.4-free",
  "opencode/seaglass-alpha-free",
  "opencode/tidepool-alpha-free",
];

const LIMITE_RE =
  /(rate[-\s]?limit|quota|too many requests|insufficient|usage limit|exceeded|limit reached|capacity|overloaded|\b429\b)/i;

const MAX_TROCAS = 4; // por sessão
const JANELA_MS = 10 * 60 * 1000; // 10 minutos

function agora() {
  return Date.now();
}

function separarModelo(valor) {
  const i = valor.indexOf("/");
  if (i < 0) return null;
  return { providerID: valor.slice(0, i), modelID: valor.slice(i + 1) };
}

export default async function cerebroFallback(ctx) {
  const client = ctx && ctx.client;
  const estado = new Map(); // sessionID -> { trocas, inicio }

  function podeTrocar(sessionID) {
    const s = estado.get(sessionID);
    if (!s) return true;
    if (agora() - s.inicio > JANELA_MS) return true;
    return s.trocas < MAX_TROCAS;
  }

  function marcarTroca(sessionID) {
    const s = estado.get(sessionID) || { trocas: 0, inicio: agora() };
    if (agora() - s.inicio > JANELA_MS) {
      s.trocas = 0;
      s.inicio = agora();
    }
    s.trocas += 1;
    estado.set(sessionID, s);
  }

  // Descobre o próximo modelo. Se o atual estiver na lista, avança; senão,
  // começa pelo topo (o modelo preferido, o "você" do Jarvis).
  function proximoModelo(atual) {
    const idx = atual ? CADEIA.indexOf(atual) : -1;
    return CADEIA[(idx + 1) % CADEIA.length];
  }

  async function avisar(mensagem, variante) {
    try {
      await client.tui.showToast({
        body: {
          title: "Cérebro do Jarvis",
          message: mensagem,
          variant: variante || "warning",
          duration: 8000,
        },
      });
    } catch (_) {
      /* sem toast disponível: silencioso */
    }
  }

  async function modeloAtual(sessionID) {
    try {
      const r = await client.session.get({ path: { id: sessionID } });
      const d = (r && (r.data || r)) || {};
      if (d.providerID && d.modelID) return d.providerID + "/" + d.modelID;
      if (d.model && d.model.providerID && d.model.modelID) {
        return d.model.providerID + "/" + d.model.modelID;
      }
    } catch (_) {
      /* sem info de modelo: segue sem, escolhe o topo */
    }
    return null;
  }

  async function continuarCom(sessionID, modelo) {
    const texto =
      "[Sistema Jarvis] O modelo anterior atingiu o limite de uso. " +
      "Troquei automaticamente para " +
      modelo +
      " e sigo exatamente de onde paramos, sem repetir o que já foi feito. " +
      "Use todo o histórico desta sessão e apenas prossiga a tarefa em andamento.";

    const corpo = { model: separarModelo(modelo), parts: [{ type: "text", text: texto }] };

    // 1) caminho preferido: prompt assíncrono (não bloqueia o servidor)
    try {
      if (client.session.promptAsync) {
        await client.session.promptAsync({ path: { id: sessionID }, body: corpo });
        return true;
      }
    } catch (_) {
      /* tenta o próximo */
    }
    // 2) fallback: prompt síncrono
    try {
      if (client.session.prompt) {
        await client.session.prompt({ path: { id: sessionID }, body: corpo });
        return true;
      }
    } catch (_) {
      /* desiste com aviso */
    }
    return false;
  }

  async function tratarErro(sessionID, erro) {
    if (!sessionID || !erro) return;

    const msg = String(
      (erro.data && erro.data.message) || erro.message || "",
    );
    const status = erro.data && erro.data.statusCode;
    const eLimite = status === 429 || LIMITE_RE.test(msg);
    if (!eLimite) return;
    if (!podeTrocar(sessionID)) return;

    const atual = await modeloAtual(sessionID);
    marcarTroca(sessionID);
    const alvo = proximoModelo(atual);

    const ok = await continuarCom(sessionID, alvo);
    if (ok) {
      await avisar(
        "Limite atingido em " +
          (atual || "modelo anterior") +
          ". Troquei o cérebro para " +
          alvo +
          " e continuo daqui.",
        "warning",
      );
    } else {
      await avisar(
        "Limite atingido e não consegui trocar sozinho. Abra o seletor de modelos (Tab) e escolha um gratuito para continuar.",
        "error",
      );
    }
  }

  return {
    event: async (input) => {
      try {
        const event = input && input.event;
        if (!event || event.type !== "session.error") return;
        const props = event.properties || {};
        await tratarErro(props.sessionID, props.error);
      } catch (_) {
        /* nunca propaga erro do plugin */
      }
    },
  };
}
