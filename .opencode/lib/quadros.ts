import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, open, rm, stat } from "node:fs/promises";
import path from "node:path";

export type Runner = (
  bin: string,
  args: string[],
  opts: { signal?: AbortSignal; timeoutMs: number },
) => Promise<string>;

type Context = { directory: string; signal?: AbortSignal };
type Stage = "validação" | "sonda" | "extração" | "limpeza";
type ErrorCode = "INVALID_PATH" | "INVALID_FORMAT" | "INVALID_SIZE" | "INVALID_FRAMES"
  | "PROBE_FAILED" | "EXTRACTION_FAILED" | "TIMEOUT" | "CANCELLED"
  | "CLEANUP_INVALID" | "CLEANUP_FAILED" | "API";

class JarvisError extends Error {
  constructor(readonly code: ErrorCode, message: string, readonly stage?: Stage) {
    super(message);
    this.name = "JarvisError";
  }
}

const MP4_BRANDS = new Set([
  "isom", "iso2", "iso3", "iso4", "iso5", "iso6", "iso7", "iso8", "iso9",
  "mp41", "mp42", "avc1", "hvc1", "hev1", "M4V ", "M4VH", "M4VP",
  "F4V ", "MSNV", "dash", "cmfc", "cmfs",
]);
const FORMATS: Record<string, string> = {
  ".mp4": "video/mp4", ".mov": "video/mov", ".webm": "video/webm",
};
const MAX_FRAMES = 10;
const MAX_BYTES = 2_000_000_000;
const DEFAULT_LIMITS = { totalMs: 5 * 60_000, probeMs: 30_000, frameMs: 60_000 };

/** Internal/testing controls, never tool arguments or credentials. */
type Options = {
  runner?: Runner;
  totalMs?: number;
  probeMs?: number;
  frameMs?: number;
};

function scope(parent: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController();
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

function sanitize(error: unknown, signal: AbortSignal | undefined, stage: Stage): JarvisError {
  if (signal?.aborted) return new JarvisError("CANCELLED", "Análise cancelada.", stage);
  if (error instanceof JarvisError) return error.stage ? error : new JarvisError(error.code, error.message, stage);
  if (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)) {
    return new JarvisError("TIMEOUT", "Tempo limite da operação excedido.", stage);
  }
  return new JarvisError("EXTRACTION_FAILED", "A extração de quadros falhou na execução local do FFmpeg.", stage);
}

function decorate(error: JarvisError): JarvisError {
  const detail = error.stage ? ` [código: ${error.code}, etapa: ${error.stage}]` : ` [código: ${error.code}]`;
  return new JarvisError(error.code, `${error.message}${detail}`, error.stage);
}

/** Default runner: real FFmpeg/FFprobe processes, argument array only (no shell). */
const defaultRunner: Runner = (bin, args, { signal, timeoutMs }) => new Promise((resolve, reject) => {
  const child = spawn(bin, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let settled = false;
  const finish = (fn: () => void) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    offAbort();
    fn();
  };
  const onAbort = () => {
    try { child.kill(); } catch { /* already exited */ }
    finish(() => reject(new JarvisError("CANCELLED", "Análise cancelada.")));
  };
  const timer = setTimeout(onAbort, timeoutMs);
  const parent = signal;
  parent?.addEventListener("abort", onAbort, { once: true });
  const offAbort = () => parent?.removeEventListener("abort", onAbort);
  child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
  child.on("error", () => finish(() => reject(new JarvisError("EXTRACTION_FAILED", "FFmpeg/FFprobe não foi encontrado ou não pôde ser executado."))));
  child.on("close", () => finish(() => {
    if (parent?.aborted) return reject(new JarvisError("CANCELLED", "Análise cancelada."));
    resolve(stdout);
  }));
});

function matchesHeader(extension: string, header: Buffer) {
  if (header.length < 16) return false;
  if (extension === ".webm") {
    return header.subarray(0, 4).equals(Buffer.from("1a45dfa3", "hex")) && header.includes(Buffer.from("webm"));
  }
  const atom = header.toString("ascii", 4, 8);
  if (extension === ".mov" && ["moov", "mdat", "wide"].includes(atom)) return true;
  if (atom !== "ftyp") return false;
  const boxSize = header.readUInt32BE(0);
  if (boxSize < 16 || boxSize > header.length || boxSize % 4 !== 0) return false;
  const majorBrand = header.toString("ascii", 8, 12);
  return MP4_BRANDS.has(majorBrand) || (extension === ".mov" && majorBrand === "qt  ");
}

async function validate(caminho: string, directory: string) {
  if (typeof caminho !== "string" || !caminho.trim() || caminho.includes("\0") || /^[a-z]+:\/\//i.test(caminho)) {
    throw new JarvisError("INVALID_PATH", "Informe um caminho local válido para um vídeo.");
  }
  const absolute = path.resolve(directory, caminho);
  let handle;
  try {
    handle = await open(absolute, "r");
    const info = await handle.stat();
    if (!info.isFile()) throw new JarvisError("INVALID_PATH", "O caminho precisa apontar para um arquivo regular.");
    const extension = path.extname(absolute).toLowerCase();
    if (!FORMATS[extension]) {
      throw new JarvisError("INVALID_FORMAT", "Formato não suportado para extração de quadros. Vídeos: MP4, MOV, WEBM.");
    }
    if (info.size <= 0 || info.size > MAX_BYTES) {
      throw new JarvisError("INVALID_SIZE", "Arquivo vazio ou maior que o limite local de 2 GB.");
    }
    const buffer = Buffer.alloc(Math.min(info.size, 4096));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (!matchesHeader(extension, buffer.subarray(0, bytesRead))) {
      throw new JarvisError("INVALID_FORMAT", "O cabeçalho do arquivo não corresponde ao formato informado pela extensão.");
    }
    return absolute;
  } catch (error) {
    if (error instanceof JarvisError) throw error;
    throw new JarvisError("INVALID_PATH", "Não foi possível abrir o arquivo local. Verifique o caminho e a permissão de leitura.");
  } finally {
    await handle?.close();
  }
}

function formatTimestamp(seconds: number): string {
  const total = Math.max(0, seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  const secLabel = secs.toFixed(1).padStart(4, "0");
  return hours > 0 ? `${hours}:${two(minutes)}:${secLabel}` : `${two(minutes)}:${secLabel}`;
}

async function removeFramesDir(framesDir: string | undefined) {
  if (!framesDir) return;
  await rm(framesDir, { recursive: true, force: true }).catch(() => { /* best effort on failure paths */ });
}

export async function extrairQuadros(
  caminho: string,
  maxQuadros: number | undefined,
  context: Context,
  overrides: Options = {},
): Promise<string> {
  const limits = { ...DEFAULT_LIMITS, ...overrides };
  for (const value of [limits.totalMs, limits.probeMs, limits.frameMs]) {
    if (!Number.isSafeInteger(value) || value <= 0) throw decorate(new JarvisError("API", "Limites de tempo internos inválidos."));
  }
  const count = maxQuadros ?? MAX_FRAMES;
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_FRAMES) {
    throw decorate(new JarvisError("INVALID_FRAMES", `Informe de 1 a ${MAX_FRAMES} quadros.`, "validação"));
  }
  const operation = scope(context.signal, limits.totalMs);
  const runner = overrides.runner ?? defaultRunner;
  let stage: Stage = "validação";
  let framesDir: string | undefined;
  try {
    operation.signal.throwIfAborted();
    const absolute = await validate(caminho, context.directory);
    operation.signal.throwIfAborted();
    stage = "sonda";
    let probeOut: string;
    try {
      probeOut = await runner(
        "ffprobe",
        ["-v", "error", "-print_format", "json", "-show_format", absolute],
        { signal: operation.signal, timeoutMs: limits.probeMs },
      );
    } catch (error) {
      if (error instanceof JarvisError && ["CANCELLED", "TIMEOUT"].includes(error.code)) throw error;
      throw new JarvisError("PROBE_FAILED", "FFmpeg não conseguiu ler o vídeo.", stage);
    }
    operation.signal.throwIfAborted();
    let duration: number;
    try {
      const parsed = JSON.parse(probeOut) as { format?: { duration?: unknown } };
      duration = Number(parsed.format?.duration);
    } catch {
      throw new JarvisError("PROBE_FAILED", "FFmpeg não conseguiu informar a duração do vídeo.", stage);
    }
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new JarvisError("PROBE_FAILED", "FFmpeg não conseguiu determinar a duração do vídeo.", stage);
    }
    stage = "extração";
    framesDir = path.join(context.directory, `.quadros-${randomUUID().replaceAll("-", "")}`);
    await mkdir(framesDir, { recursive: true });
    const lines: string[] = [];
    for (let index = 0; index < count; index++) {
      operation.signal.throwIfAborted();
      const at = duration * (index + 0.5) / count;
      const output = path.join(
        framesDir,
        `quadro-${String(index + 1).padStart(2, "0")}_t${at.toFixed(2)}s.jpg`,
      );
      await runner(
        "ffmpeg",
        [
          "-hide_banner", "-loglevel", "error",
          "-ss", at.toFixed(3),
          "-i", absolute,
          "-frames:v", "1",
          "-vf", "scale='min(1024,iw)':-2",
          "-q:v", "2",
          "-y", output,
        ],
        { signal: operation.signal, timeoutMs: limits.frameMs },
      );
      operation.signal.throwIfAborted();
      const frame = await stat(output);
      if (!frame.isFile() || frame.size <= 0) {
        throw new JarvisError("EXTRACTION_FAILED", `FFmpeg não produziu o quadro ${index + 1}.`, stage);
      }
      lines.push(`${String(index + 1).padStart(2, "0")}. t=${formatTimestamp(at)} — ${output}`);
    }
    return [
      `Quadros extraídos: ${count} de ${absolute} (duração ~${formatTimestamp(duration)})`,
      ...lines,
      "Observação: a análise por quadros pode deixar passar movimentos e acontecimentos entre os quadros extraídos.",
      `Ao concluir a análise (inclusive em caso de erro), chame limpar_quadros para remover a pasta temporária: ${framesDir}`,
    ].join("\n");
  } catch (error) {
    const failure = sanitize(error, operation.signal, stage);
    await removeFramesDir(framesDir);
    throw decorate(failure);
  } finally {
    operation.close();
  }
}

export async function limparQuadros(pasta: string, context: Context): Promise<string> {
  try {
    if (typeof pasta !== "string" || !pasta.trim() || pasta.includes("\0") || /^[a-z]+:\/\//i.test(pasta)) {
      throw new JarvisError("INVALID_PATH", "Informe a pasta de quadros retornada por extrair_quadros.");
    }
    const base = path.resolve(context.directory);
    const resolved = path.resolve(context.directory, pasta);
    const relative = path.relative(base, resolved);
    if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new JarvisError("CLEANUP_INVALID", "A pasta informada está fora do diretório da sessão.", "limpeza");
    }
    if (!path.basename(resolved).startsWith(".quadros-")) {
      throw new JarvisError("CLEANUP_INVALID", "A pasta informada não é uma pasta de quadros temporários.", "limpeza");
    }
    const info = await stat(resolved).catch(() => undefined);
    if (!info) return `A pasta informada já não existe; nada a remover. (pasta: ${resolved})`;
    if (!info.isDirectory()) {
      throw new JarvisError("CLEANUP_INVALID", "O caminho informado não é uma pasta.", "limpeza");
    }
    await rm(resolved, { recursive: true, force: true });
    return `Quadros temporários removidos: ${resolved}`;
  } catch (error) {
    if (error instanceof JarvisError) throw decorate(error);
    throw decorate(new JarvisError("CLEANUP_FAILED", "Não foi possível remover a pasta temporária.", "limpeza"));
  }
}
