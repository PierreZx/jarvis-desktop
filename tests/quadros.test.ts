import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { extrairQuadros, limparQuadros, type Runner } from "../.opencode/lib/quadros.ts";
import extrairTool from "../.opencode/tools/extrair_quadros.ts";
import limparTool from "../.opencode/tools/limpar_quadros.ts";
import { MP4 } from "./fake-google.ts";

async function fixture(t: test.TestContext, file = "video.mp4") {
  const directory = await mkdtemp(path.join(tmpdir(), "jarvis-quadros-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(path.join(directory, file), MP4);
  return directory;
}

function fakeRunner(options: { duration?: number; failFrame?: number } = {}) {
  const probeCalls: string[][] = [];
  const ffmpegCalls: string[][] = [];
  const runner: Runner = async (bin, args, { signal }) => {
    if (bin === "ffprobe") {
      probeCalls.push(args);
      if (options.duration === undefined) throw new Error("probe quebrado");
      return JSON.stringify({ format: { duration: String(options.duration) } });
    }
    if (bin === "ffmpeg") {
      ffmpegCalls.push(args);
      if (signal?.aborted) throw new Error("cancelado");
      if (ffmpegCalls.length >= (options.failFrame ?? Number.POSITIVE_INFINITY)) {
        throw new Error("falha simulada do ffmpeg");
      }
      await writeFile(args[args.length - 1]!, Buffer.from("ffd8ff01000200", "hex"));
      return "";
    }
    throw new Error(`binário inesperado: ${bin}`);
  };
  return { runner, probeCalls, ffmpegCalls };
}

async function framesDirOf(directory: string): Promise<string | undefined> {
  return (await readdir(directory)).find(e => e.startsWith(".quadros-"));
}

test("extrai quadros distribuídos, com timestamps e instrução de limpeza", async (t) => {
  const directory = await fixture(t);
  const { runner, probeCalls, ffmpegCalls } = fakeRunner({ duration: 100 });
  const result = await extrairQuadros("video.mp4", 3, { directory }, { runner });
  assert.equal(probeCalls.length, 1);
  assert.match(probeCalls[0]![probeCalls[0]!.length - 1]!, /video\.mp4$/);
  assert.equal(ffmpegCalls.length, 3);
  assert.deepEqual(ffmpegCalls.map(c => c[c.indexOf("-ss") + 1]), ["16.667", "50.000", "83.333"]);
  for (const call of ffmpegCalls) {
    assert.equal(call[call.indexOf("-frames:v") + 1], "1");
    assert.match(call[call.length - 1]!, /quadro-\d\d_t[\d.]+s\.jpg$/);
  }
  assert.match(result, /Quadros extraídos: 3/);
  assert.match(result, /t=00:16\.7/);
  assert.match(result, /t=00:50\.0/);
  assert.match(result, /t=01:23\.3/);
  assert.match(result, /pode deixar passar movimentos/);
  assert.match(result, /limpar_quadros/);
  const dir = await framesDirOf(directory);
  assert.ok(dir);
  assert.equal((await readdir(path.join(directory, dir!))).length, 3);
});

test("padrão usa 10 quadros distribuídos ao longo do vídeo", async (t) => {
  const directory = await fixture(t);
  const { runner, ffmpegCalls } = fakeRunner({ duration: 200 });
  const result = await extrairQuadros("video.mp4", undefined, { directory }, { runner });
  assert.equal(ffmpegCalls.length, 10);
  assert.deepEqual(ffmpegCalls.map(c => c[c.indexOf("-ss") + 1])[0], "10.000");
  assert.deepEqual(ffmpegCalls.map(c => c[c.indexOf("-ss") + 1])[9], "190.000");
  assert.match(result, /Quadros extraídos: 10/);
});

test("maxQuadros fora de 1 a 10 é rejeitado sem chamar binários", async (t) => {
  const directory = await fixture(t);
  const { runner, probeCalls, ffmpegCalls } = fakeRunner({ duration: 10 });
  for (const bad of [0, 11, 2.5, Number.NaN]) {
    await assert.rejects(extrairQuadros("video.mp4", bad, { directory }, { runner }), error => {
      assert.equal((error as any).code, "INVALID_FRAMES");
      assert.match(String(error), /etapa: validação/);
      return true;
    });
  }
  assert.equal(probeCalls.length, 0);
  assert.equal(ffmpegCalls.length, 0);
});

test("valida caminho, extensão e cabeçalho antes de chamar binários", async (t) => {
  const directory = await fixture(t);
  await writeFile(path.join(directory, "fake.mp4"), "não é um vídeo");
  await writeFile(path.join(directory, "arquivo.txt"), MP4);
  const { runner, probeCalls, ffmpegCalls } = fakeRunner({ duration: 10 });
  for (const [file, code] of [
    ["missing.mp4", "INVALID_PATH"],
    ["fake.mp4", "INVALID_FORMAT"],
    ["arquivo.txt", "INVALID_FORMAT"],
    ["https://example.com/video.mp4", "INVALID_PATH"],
  ] as const) {
    await assert.rejects(extrairQuadros(file, 3, { directory }, { runner }), error => {
      assert.equal((error as any).code, code);
      assert.match(String(error), /etapa: validação/);
      return true;
    });
  }
  assert.equal(probeCalls.length, 0);
  assert.equal(ffmpegCalls.length, 0);
});

test("duração indisponível falha na sonda e não deixa pasta", async (t) => {
  const directory = await fixture(t);
  const { runner } = fakeRunner();
  await assert.rejects(extrairQuadros("video.mp4", 3, { directory }, { runner }), error => {
    assert.equal((error as any).code, "PROBE_FAILED");
    assert.match(String(error), /etapa: sonda/);
    return true;
  });
  assert.equal(await framesDirOf(directory), undefined);
});

test("falha do ffmpeg no meio remove a pasta parcial e reporta extração", async (t) => {
  const directory = await fixture(t);
  const { runner } = fakeRunner({ duration: 100, failFrame: 2 });
  await assert.rejects(extrairQuadros("video.mp4", 3, { directory }, { runner }), error => {
    assert.equal((error as any).code, "EXTRACTION_FAILED");
    assert.match(String(error), /etapa: extração/);
    return true;
  });
  assert.equal(await framesDirOf(directory), undefined);
});

test("cancelamento antes e durante a extração informa CANCELLED e limpa", async (t) => {
  const directory = await fixture(t);
  const { runner, probeCalls, ffmpegCalls } = fakeRunner({ duration: 100 });
  await assert.rejects(extrairQuadros("video.mp4", 3, { directory, signal: AbortSignal.abort() }, { runner }), { code: "CANCELLED" });
  assert.equal(probeCalls.length, 0);

  const controller = new AbortController();
  const original = runner;
  let calls = 0;
  const aborting: Runner = async (bin, args, opts) => {
    const result = original(bin, args, opts);
    if (bin === "ffmpeg" && ++calls === 1) controller.abort();
    return result;
  };
  await assert.rejects(extrairQuadros("video.mp4", 3, { directory, signal: controller.signal }, { runner: aborting }), { code: "CANCELLED" });
  assert.equal(ffmpegCalls.length, 1);
  assert.equal(await framesDirOf(directory), undefined);
});

test("limpar_quadros remove a pasta, tolera repetição e valida caminhos", async (t) => {
  const directory = await fixture(t);
  const target = path.join(directory, ".quadros-teste");
  await mkdir(target, { recursive: true });
  await writeFile(path.join(target, "quadro-01_t0.50s.jpg"), Buffer.from("ffd8ff", "hex"));
  const result = await limparQuadros(target, { directory });
  assert.match(result, /Quadros temporários removidos/);
  assert.equal(await framesDirOf(directory), undefined);
  const again = await limparQuadros(".quadros-teste", { directory });
  assert.match(again, /já não existe/);
  for (const bad of ["../fora", "outra-pasta"]) {
    await assert.rejects(limparQuadros(bad, { directory }), error => {
      assert.equal((error as any).code, "CLEANUP_INVALID");
      assert.match(String(error), /etapa: limpeza/);
      return true;
    });
  }
  await assert.rejects(limparQuadros("", { directory }), { code: "INVALID_PATH" });
  await assert.rejects(limparQuadros(path.join(directory, "..", "arquivo-fora"), { directory }), { code: "CLEANUP_INVALID" });
});

test("definições das ferramentas validam argumentos pelo zod do plugin", async (t) => {
  assert.equal(extrairTool.args.caminho.safeParse("").success, false);
  assert.equal(extrairTool.args.maxQuadros!.safeParse(11).success, false);
  assert.equal(extrairTool.args.maxQuadros!.safeParse(10).success, true);
  assert.equal(extrairTool.args.maxQuadros!.safeParse(undefined).success, true);
  assert.equal(limparTool.args.pasta.safeParse("   ").success, false);
  assert.equal(limparTool.args.pasta.safeParse(".quadros-abc").success, true);
});
