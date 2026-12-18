import { GoogleGenAI } from "@google/genai";
import { randomUUID } from "node:crypto";
import { open } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

type MediaKind = "image" | "video";
type Context = { directory: string; signal?: AbortSignal };
type Limits = { totalMs: number; requestMs: number; generationMs: number; pollMs: number; cleanupMs: number };
type Stage = "validação" | "autenticação" | "upload" | "processamento" | "geração";
type CleanupState = "not-started" | "confirmed" | "unconfirmed";
type ErrorCode = "INVALID_PATH" | "INVALID_FORMAT" | "INVALID_SIZE" | "INVALID_QUESTION"
  | "AUTH" | "QUOTA" | "CONNECTION" | "API" | "TIMEOUT" | "CANCELLED"
  | "PROCESSING_FAILED" | "EMPTY_RESPONSE";

const MODEL = "gemini-3.8-flash";
const GOOGLE_ORIGIN = "https://generativelanguage.googleapis.com";
const DEFAULT_LIMITS: Limits = {
  totalMs: 15 * 60_000,
  requestMs: 60_000,
  // Content generation may legitimately run longer than management requests;
  // this deadline is also sent to the server via the X-Server-Timeout header,
  // keeping it below the documented 10-minute unary bound.
  generationMs: 5 * 60_000,
  pollMs: 5_000,
  cleanupMs: 15_000,
};
const FORMATS: Record<MediaKind, Record<string, string>> = {
  image: { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" },
  video: { ".mp4": "video/mp4", ".mov": "video/mov", ".webm": "video/webm" },
};
const MP4_BRANDS = new Set([
  "isom", "iso2", "iso3", "iso4", "iso5", "iso6", "iso7", "iso8", "iso9",
  "mp41", "mp42", "avc1", "hvc1", "hev1", "M4V ", "M4VH", "M4VP",
  "F4V ", "MSNV", "dash", "cmfc", "cmfs",
]);

class JarvisError extends Error {
  constructor(readonly code: ErrorCode, message: string, readonly stage?: Stage, readonly httpStatus?: number) {
    super(message);
    this.name = "JarvisError";
  }
}

function scope(parent: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController();
  // External cancellation reasons may contain secrets; never propagate them.
  const cancel = () => controller.abort(new JarvisError("CANCELLED", "Análise cancelada."));
  const timer = setTimeout(() => controller.abort(new JarvisError("TIMEOUT", "Tempo limite da operação excedido.")), timeoutMs);
  parent?.addEventListener("abort", cancel, { once: true });
  if (parent?.aborted) cancel();
  return {
    signal: controller.signal,
    close() {
      clearTimeout(timer);
      parent?.removeEventListener("abort", cancel);
    },
  };
}

function statusOf(error: unknown): number {
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = Number(error.status);
    return Number.isSafeInteger(status) ? status : 0;
  }
  return 0;
}

function stamp(error: JarvisError, stage: Stage) {
  return error.stage ? error : new JarvisError(error.code, error.message, stage, error.httpStatus);
}

function safeError(error: unknown, signal: AbortSignal | undefined, stage: Stage): JarvisError {
  if (signal?.aborted && signal.reason instanceof JarvisError) return stamp(signal.reason, stage);
  if (error instanceof JarvisError) return stamp(error, error.stage ?? stage);
  const status = statusOf(error);
  if (status === 401 || status === 403 || (status === 400 && error instanceof Error && /API_KEY_INVALID|API key not valid/i.test(error.message))) {
    return new JarvisError("AUTH", `Autenticação ou permissão recusada (HTTP ${status}). Verifique GEMINI_API_KEY e as restrições da chave no Google.`, stage, status);
  }
  if (status === 429) return new JarvisError("QUOTA", "Cota ou limite de requisições atingido (HTTP 429). Confira os limites do projeto no Google AI Studio; a modalidade gratuita não é garantida pelo adaptador.", stage, status);
  if (status === 408) return new JarvisError("TIMEOUT", "O servidor indicou tempo limite da requisição (HTTP 408).", stage, status);
  if (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)) {
    return new JarvisError("TIMEOUT", "Tempo limite da requisição excedido.", stage, status || undefined);
  }
  if (status >= 500) {
    return new JarvisError("CONNECTION", `O serviço do Google está indisponível ou instável (HTTP ${status}). Tente novamente mais tarde.`, stage, status);
  }
  if (status >= 400 && status < 500) return new JarvisError("API", `A API recusou a solicitação (HTTP ${status}). Verifique o modelo, o formato e os limites do arquivo.`, stage, status);
  if (error instanceof TypeError) {
    return new JarvisError("CONNECTION", "Falha de rede ao contatar a API do Google (sem resposta HTTP). Verifique a conexão local. Tente novamente mais tarde.", stage);
  }
  // SDK/API anomalies without an HTTP status (e.g. upload finalization failures).
  return new JarvisError("API", "O SDK reportou uma falha sem status HTTP durante a comunicação com a API do Google.", stage);
}

function clientFor(apiKey: string, signal: AbortSignal, requestMs: number, onUploadChunk?: () => void) {
  const transport = globalThis.fetch.bind(globalThis);
  return new GoogleGenAI({
    apiKey,
    vertexai: false,
    enterprise: false,
    apiVersion: "v1beta",
    httpOptions: {
      baseUrl: GOOGLE_ORIGIN,
      timeout: requestMs,
      retryOptions: { attempts: 1 },
      // Upload currently drops config.abortSignal in parts of @google/genai.
      // Enforce it for every request, including upload initiation and chunks.
      fetch: async (input, init) => {
        const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
        if (url.origin !== GOOGLE_ORIGIN || url.username || url.password) {
          throw new JarvisError("API", "Destino inesperado bloqueado: use somente a API oficial do Google.");
        }
        const command = new Headers(init?.headers).get("x-goog-upload-command");
        // Any non-start command means upload bytes were sent to the server.
        if (command && !command.split(",")[0].trim().startsWith("start")) onUploadChunk?.();
        const requestSignal = AbortSignal.any([
          signal,
          AbortSignal.timeout(requestMs),
          ...(init?.signal ? [init.signal] : []),
        ]);
        requestSignal.throwIfAborted();
        try {
          return await transport(input, { ...init, signal: requestSignal, redirect: "error" });
        } catch (error) {
          if (signal.aborted) throw signal.reason;
          if (requestSignal.aborted) throw new JarvisError("TIMEOUT", "Tempo limite da requisição excedido.");
          throw error;
        }
      },
    },
  });
}

function matchesHeader(extension: string, header: Buffer) {
  if (extension === ".png") return header.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  if ([".jpg", ".jpeg"].includes(extension)) return header.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"));
  if (extension === ".webp") return header.toString("ascii", 0, 4) === "RIFF" && header.toString("ascii", 8, 12) === "WEBP";
  if (extension === ".webm") return header.subarray(0, 4).equals(Buffer.from("1a45dfa3", "hex")) && header.includes(Buffer.from("webm"));
  const atom = header.toString("ascii", 4, 8);
  if (extension === ".mov" && ["moov", "mdat", "wide"].includes(atom)) return true;
  if (header.length < 16 || atom !== "ftyp") return false;
  const boxSize = header.readUInt32BE(0);
  if (boxSize < 16 || boxSize > header.length || boxSize % 4 !== 0) return false;
  // ISO-BMFF is shared by videos, audio and still images. Require a known
  // video major brand instead of accepting every brand not on an image denylist.
  const majorBrand = header.toString("ascii", 8, 12);
  return MP4_BRANDS.has(majorBrand) || (extension === ".mov" && majorBrand === "qt  ");
}

async function validate(kind: MediaKind, caminho: string, pergunta: string, directory: string) {
  if (typeof pergunta !== "string" || !pergunta.trim()) throw new JarvisError("INVALID_QUESTION", "Informe uma pergunta não vazia.");
  if (typeof caminho !== "string" || !caminho.trim() || caminho.includes("\0") || /^[a-z]+:\/\//i.test(caminho)) {
    throw new JarvisError("INVALID_PATH", "Informe um caminho local válido para um arquivo.");
  }
  const absolute = path.resolve(directory, caminho);
  let handle;
  try {
    handle = await open(absolute, "r");
    const info = await handle.stat();
    if (!info.isFile()) throw new JarvisError("INVALID_PATH", "O caminho precisa apontar para um arquivo regular.");
    const extension = path.extname(absolute).toLowerCase();
    const mimeType = FORMATS[kind]?.[extension];
    if (!mimeType) throw new JarvisError("INVALID_FORMAT", "Formato não suportado para esta ferramenta. Imagens: PNG, JPEG, WEBP. Vídeos: MP4, MOV, WEBM.");
    const maxBytes = kind === "image" ? 20_000_000 : 2_000_000_000;
    if (info.size <= 0 || info.size > maxBytes) throw new JarvisError("INVALID_SIZE", `Arquivo vazio ou maior que o limite local de ${kind === "image" ? "20 MB" : "2 GB"}.`);
    const buffer = Buffer.alloc(Math.min(info.size, 4096));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (!matchesHeader(extension, buffer.subarray(0, bytesRead))) throw new JarvisError("INVALID_FORMAT", "O cabeçalho do arquivo não corresponde ao formato informado pela extensão.");
    return { absolute, mimeType };
  } catch (error) {
    if (error instanceof JarvisError) throw error;
    throw new JarvisError("INVALID_PATH", "Não foi possível abrir o arquivo local. Verifique o caminho e a permissão de leitura.");
  } finally {
    await handle?.close();
  }
}

async function removeRemote(apiKey: string, name: string, limits: Limits, uploadAcknowledged: boolean) {
  // Cleanup has its own budget and must survive user cancellation / analysis timeout.
  const cleanup = scope(undefined, limits.cleanupMs);
  try {
    const client = clientFor(apiKey, cleanup.signal, Math.min(limits.requestMs, limits.cleanupMs));
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        cleanup.signal.throwIfAborted();
        await client.files.delete({ name, config: { abortSignal: cleanup.signal } });
        return true;
      } catch (error) {
        // Before the final upload response, 404 may mean creation is still pending.
        // It confirms absence only for an acknowledged, completed upload.
        if (uploadAcknowledged && typeof error === "object" && error !== null && "status" in error && error.status === 404) return true;
        if (attempt === 1 || cleanup.signal.aborted) return false;
        await sleep(100, undefined, { signal: cleanup.signal });
      }
    }
    return false;
  } catch {
    return false;
  } finally {
    cleanup.close();
  }
}

/** Optional limits are internal/testing controls, never tool arguments or credentials. */
export async function analyzeMedia(
  kind: MediaKind,
  caminho: string,
  pergunta: string,
  context: Context,
  overrides: Partial<Limits> = {},
): Promise<string> {
  const limits = { ...DEFAULT_LIMITS, ...overrides };
  if (Object.values(limits).some(value => !Number.isSafeInteger(value) || value <= 0)) {
    throw new JarvisError("API", "Limites de tempo internos inválidos.");
  }
  const operation = scope(context.signal, limits.totalMs);
  let apiKey = "";
  let remoteName: string | undefined;
  let uploadAcknowledged = false;
  let uploadBytesSent = false;
  let stage: Stage = "validação";
  let result = "";
  let failure: JarvisError | undefined;
  let cleanup: CleanupState = "not-started";
  try {
    operation.signal.throwIfAborted();
    const local = await validate(kind, caminho, pergunta, context.directory);
    operation.signal.throwIfAborted();
    stage = "autenticação";
    apiKey = process.env.GEMINI_API_KEY?.trim() ?? "";
    if (!apiKey) throw new JarvisError("AUTH", "GEMINI_API_KEY está ausente ou vazia no processo do OpenCode.", stage);
    stage = "upload";
    const client = clientFor(apiKey, operation.signal, limits.requestMs, () => {
      uploadBytesSent = true;
    });
    // At most 40 lowercase alphanumeric/hyphen characters after "files/".
    // Knowing the name before upload allows cleanup after a lost final response.
    remoteName = `files/jarvis-${randomUUID().replaceAll("-", "")}`;
    let file = await client.files.upload({
      file: local.absolute,
      config: { name: remoteName, mimeType: local.mimeType, abortSignal: operation.signal },
    });
    uploadAcknowledged = true;
    operation.signal.throwIfAborted();
    stage = "processamento";
    while (file.state !== "ACTIVE") {
      if (file.state === "FAILED") throw new JarvisError("PROCESSING_FAILED", "O Google não conseguiu processar o arquivo enviado.", stage);
      await sleep(limits.pollMs, undefined, { signal: operation.signal });
      file = await client.files.get({ name: remoteName, config: { abortSignal: operation.signal } });
      operation.signal.throwIfAborted();
    }
    let reference: URL;
    try {
      reference = new URL(file.uri ?? "");
    } catch {
      throw new JarvisError("API", "A API retornou uma referência de arquivo inválida.", stage);
    }
    if (file.name !== remoteName || !file.uri || reference.origin !== GOOGLE_ORIGIN) {
      throw new JarvisError("API", "A API retornou uma referência de arquivo inválida.", stage);
    }
    stage = "geração";
    // Separate client so generation gets its own per-request deadline
    // (generationMs) without loosening upload and management requests.
    const generationClient = clientFor(apiKey, operation.signal, limits.generationMs);
    const question = kind === "video"
      ? `${pergunta.trim()}\n\nQuando pertinente, inclua timestamps em MM:SS ou HH:MM:SS para os eventos citados. Não invente horários.`
      : pergunta.trim();
    const response = await generationClient.models.generateContent({
      model: MODEL,
      contents: [
        { fileData: { fileUri: file.uri, mimeType: local.mimeType } },
        { text: question },
      ],
      config: { abortSignal: operation.signal, maxOutputTokens: 8192 },
    });
    operation.signal.throwIfAborted();
    result = (response.candidates?.[0]?.content?.parts ?? [])
      .filter(part => !part.thought && typeof part.text === "string")
      .map(part => part.text).join("\n").trim();
    if (!result) throw new JarvisError("EMPTY_RESPONSE", "O modelo não retornou análise textual. A resposta pode ter sido bloqueada ou estar vazia.", stage);
    result = result.replaceAll(apiKey, "[credencial redigida]");
  } catch (error) {
    failure = safeError(error, operation.signal, stage);
  } finally {
    operation.close();
    // Cleanup only makes sense after upload bytes reached the server.
    if (remoteName && uploadBytesSent) {
      cleanup = await removeRemote(apiKey, remoteName, limits, uploadAcknowledged) ? "confirmed" : "unconfirmed";
    }
    apiKey = "";
  }
  const confirmation = cleanup === "confirmed"
    ? "Limpeza: exclusão do arquivo remoto confirmada."
    : "";
  const warning = cleanup === "unconfirmed"
    ? `Aviso (etapa: limpeza): remoção do arquivo remoto não foi confirmada (${remoteName}). Tente removê-lo pela Files API; a expiração automática documentada é de 48 horas.`
    : cleanup === "not-started"
      ? "Nenhum upload foi iniciado: nenhum arquivo foi enviado ao Google."
      : "";
  if (failure) {
    // Diagnostics rendered for the coordinator: safe code, stage and HTTP
    // status when available.
    const detailParts = [`código: ${failure.code}`];
    if (failure.stage) detailParts.push(`etapa: ${failure.stage}`);
    if (failure.httpStatus) detailParts.push(`HTTP ${failure.httpStatus}`);
    const detail = ` [${detailParts.join(", ")}]`;
    const note = [confirmation, warning].filter(Boolean).join("\n\n");
    throw new JarvisError(failure.code, `${failure.message}${detail}${note ? `\n\n${note}` : ""}`, failure.stage, failure.httpStatus);
  }
  return [result, confirmation, warning].filter(Boolean).join("\n\n");
}
