import assert from "node:assert/strict";
import { open, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { analyzeMedia } from "../.opencode/lib/gemini.ts";
import { fakeGoogle, fixture, json, MP4, PNG, TEST_KEY, untilAborted, type Stage } from "./fake-google.ts";

const limits = { totalMs: 2_000, requestMs: 1_000, pollMs: 1, cleanupMs: 500 };

test("imagem: resolve caminho relativo, espera ACTIVE, retorna texto e remove o arquivo", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t);
  const result = await analyzeMedia("image", "image.png", "O que aparece?", { directory }, limits);
  assert.match(result, /Análise simulada\./);
  assert.match(result, /Limpeza: exclusão do arquivo remoto confirmada\./);
  assert.deepEqual(server.calls.map(c => c.stage), ["start", "upload", "get", "generate", "delete"]);
  assert.equal(server.remoteFiles.size, 0);
  const request = server.calls.find(c => c.stage === "generate")!;
  assert.equal(request.url.pathname, "/v1beta/models/gemini-3.8-flash:generateContent");
  assert.equal(request.body.contents[0].parts[0].fileData.mimeType, "image/png");
  assert.equal(request.body.contents[0].parts[1].text, "O que aparece?");
});

test("vídeo: usa referência remota e pede timestamps pertinentes", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t, { states: ["ACTIVE"] });
  const result = await analyzeMedia("video", path.join(directory, "video.mp4"), "Resuma", { directory }, limits);
  assert.match(result, /Análise simulada\./);
  assert.match(result, /exclusão do arquivo remoto confirmada/);
  const request = server.calls.find(c => c.stage === "generate")!;
  assert.equal(request.body.contents[0].parts[0].fileData.mimeType, "video/mp4");
  assert.match(request.body.contents[0].parts[1].text, /Resuma/);
  assert.match(request.body.contents[0].parts[1].text, /timestamps.*MM:SS/i);
  assert.equal(server.remoteFiles.size, 0);
});

test("FAILED impede inferência e ainda limpa o upload", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t, { states: ["PROCESSING", "FAILED"] });
  await assert.rejects(analyzeMedia("video", "video.mp4", "Resuma", { directory }, limits), { code: "PROCESSING_FAILED" });
  assert.equal(server.calls.some(c => c.stage === "generate"), false);
  assert.equal(server.remoteFiles.size, 0);
});

test("timeout total encerra processamento e limpa com sinal independente", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t, { intercept: c => c.stage === "get" ? untilAborted(c.init.signal!) : undefined });
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory }, { ...limits, totalMs: 80 }), { code: "TIMEOUT" });
  assert.equal(server.remoteFiles.size, 0);
  assert.equal(server.calls.find(c => c.stage === "delete")!.init.signal!.aborted, false);
});

test("timeout HTTP encerra chamada que não responde e limpa", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t, { intercept: c => c.stage === "generate" ? untilAborted(c.init.signal!) : undefined });
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory }, { ...limits, requestMs: 40, generationMs: 40 }), error => {
    assert.equal((error as any).code, "TIMEOUT");
    assert.match(String(error), /etapa: geração/);
    return true;
  });
  assert.equal(server.remoteFiles.size, 0);
});

test("prazo curto por requisição continua valendo para upload e gerenciamento", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t, { intercept: c => c.stage === "start" ? untilAborted(c.init.signal!) : undefined });
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory }, { ...limits, requestMs: 40 }), error => {
    assert.equal((error as any).code, "TIMEOUT");
    assert.match(String(error), /etapa: upload/);
    return true;
  });
  assert.equal(server.calls.filter(c => c.stage === "upload").length, 0);
  assert.equal(server.remoteFiles.size, 0);
});

test("limites padrão: 60 s por requisição de upload/gerenciamento e 300 s para geração (X-Server-Timeout)", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t, { states: ["PROCESSING", "ACTIVE"] });
  await analyzeMedia("image", "image.png", "Descreva", { directory }, { pollMs: 1 });
  const header = (stage: Stage) => {
    const call = server.calls.find(c => c.stage === stage)!;
    return new Headers(call.init.headers).get("x-server-timeout");
  };
  assert.equal(header("start"), "60");
  assert.equal(header("upload"), "60");
  assert.equal(header("get"), "60");
  assert.equal(header("generate"), "300");
  assert.equal(header("delete"), "15");
});

test("cancelamento durante inferência aborta HTTP e remove o arquivo", async (t) => {
  const directory = await fixture(t);
  const controller = new AbortController();
  const server = fakeGoogle(t, { intercept: c => {
    if (c.stage === "generate") {
      controller.abort(new Error(`motivo externo ${TEST_KEY}`));
      return untilAborted(c.init.signal!);
    }
  } });
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory, signal: controller.signal }, limits), error => {
    assert.equal((error as any).code, "CANCELLED");
    assert.equal(String(error).includes(TEST_KEY), false);
    return true;
  });
  assert.equal(server.remoteFiles.size, 0);
});

test("cancelamento após upload finalizado ainda remove o identificador reservado", async (t) => {
  const directory = await fixture(t);
  const controller = new AbortController();
  const server = fakeGoogle(t, { intercept: c => {
    if (c.stage === "upload") {
      controller.abort();
      return untilAborted(c.init.signal!);
    }
  } });
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory, signal: controller.signal }, limits), { code: "CANCELLED" });
  assert.equal(server.remoteFiles.size, 0);
  assert.equal(server.calls.some(c => c.stage === "generate"), false);
});

test("sinal já cancelado não envia nenhum pedido e informa que não houve upload", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t);
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory, signal: AbortSignal.abort() }, limits), error => {
    assert.equal((error as any).code, "CANCELLED");
    assert.match(String(error), /Nenhum upload foi iniciado/);
    return true;
  });
  assert.equal(server.calls.length, 0);
});

test("falha no início do upload sem bytes enviados não tenta exclusão e informa ausência de upload", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t, { intercept: c => c.stage === "start" ? json({ error: { code: 503, message: "indisponível" } }, 503) : undefined });
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory }, limits), error => {
    assert.equal((error as any).code, "CONNECTION");
    assert.match(String(error), /código: CONNECTION/);
    assert.match(String(error), /HTTP 503/);
    assert.match(String(error), /etapa: upload/);
    assert.match(String(error), /Nenhum upload foi iniciado/);
    return true;
  });
  assert.equal(server.calls.filter(c => c.stage === "delete").length, 0);
});

test("validação rejeita caminho ausente, diretório, URL, extensão e assinatura incompatíveis", async (t) => {
  const directory = await fixture(t);
  await writeFile(path.join(directory, "fake.png"), "não é uma imagem");
  await writeFile(path.join(directory, "file.txt"), PNG);
  const server = fakeGoogle(t);
  for (const [kind, file, question, code] of [
    ["image", "missing.png", "Descreva", "INVALID_PATH"],
    ["image", directory, "Descreva", "INVALID_PATH"],
    ["image", "https://example.com/image.png", "Descreva", "INVALID_PATH"],
    ["image", "file.txt", "Descreva", "INVALID_FORMAT"],
    ["image", "fake.png", "Descreva", "INVALID_FORMAT"],
    ["image", "video.mp4", "Descreva", "INVALID_FORMAT"],
    ["video", "image.png", "Descreva", "INVALID_FORMAT"],
    ["image", "image.png", "   ", "INVALID_QUESTION"],
  ] as const) {
    await assert.rejects(analyzeMedia(kind, file, question, { directory }, limits), { code });
  }
  assert.equal(server.calls.length, 0);
});

test("mensagem de diagnóstico inclui o código seguro e a etapa, sem HTTP quando indisponível", async (t) => {
  const directory = await fixture(t);
  await assert.rejects(analyzeMedia("image", "missing.png", "Descreva", { directory }, limits), error => {
    assert.equal((error as any).code, "INVALID_PATH");
    assert.match(String(error), / \[código: INVALID_PATH, etapa: validação\]/);
    assert.doesNotMatch(String(error), /HTTP \d+/);
    return true;
  });
});

test("tamanho vazio, imagem maior que 20 MB e vídeo maior que 2 GB são rejeitados sem upload", async (t) => {
  const directory = await fixture(t);
  await writeFile(path.join(directory, "empty.png"), Buffer.alloc(0));
  const image = await open(path.join(directory, "large.png"), "w");
  await image.write(PNG);
  await image.truncate(20_000_001);
  await image.close();
  const video = await open(path.join(directory, "large.mp4"), "w");
  await video.write(MP4);
  await video.truncate(2_000_000_001);
  await video.close();
  const server = fakeGoogle(t);
  for (const [kind, file] of [["image", "empty.png"], ["image", "large.png"], ["video", "large.mp4"]] as const) {
    await assert.rejects(analyzeMedia(kind, file, "Descreva", { directory }, limits), { code: "INVALID_SIZE" });
  }
  assert.equal(server.calls.length, 0);
});

test("chave ausente não usa outra variável como alternativa", async (t) => {
  const directory = await fixture(t);
  delete process.env.GEMINI_API_KEY;
  const server = fakeGoogle(t);
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory }, limits), { code: "AUTH" });
  assert.equal(server.calls.length, 0);
});

for (const [status, code] of [[400, "API"], [401, "AUTH"], [403, "AUTH"], [429, "QUOTA"], [503, "CONNECTION"]] as const) {
  test(`HTTP ${status}: erro ${code} sanitizado, com status e etapa, e limpeza após falha de inferência`, async (t) => {
    const directory = await fixture(t);
    const server = fakeGoogle(t, { intercept: c => c.stage === "generate" ? json({ error: {
      code: status, status: "SIMULATED", message: `não divulgar ${TEST_KEY}`,
    } }, status) : undefined });
    await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory }, limits), error => {
      assert.equal((error as any).code, code);
      assert.match(String(error), new RegExp(`código: ${code}`));
      assert.match(String(error), new RegExp(`HTTP ${status}`));
      assert.match(String(error), /etapa: geração/);
      assert.equal(String(error).includes(TEST_KEY), false);
      assert.equal((error as any).cause, undefined);
      return true;
    });
    assert.equal(server.remoteFiles.size, 0);
  });
}

test("falha de rede real (sem resposta HTTP) é distinguida de indisponibilidade do serviço", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t, { intercept: c => {
    if (c.stage === "generate") throw new TypeError(`fetch failed ${TEST_KEY}`);
    return undefined;
  } });
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory }, limits), error => {
    assert.equal((error as any).code, "CONNECTION");
    assert.match(String(error), /sem resposta HTTP/);
    assert.match(String(error), /etapa: geração/);
    assert.doesNotMatch(String(error), /HTTP \d+/);
    assert.equal(String(error).includes(TEST_KEY), false);
    return true;
  });
  assert.equal(server.remoteFiles.size, 0);
});

test("falha do SDK sem status HTTP é classificada como API, não como conexão", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t, { intercept: c => {
    if (c.stage === "upload") throw new Error(`Upload status is not finalized. ${TEST_KEY}`);
    return undefined;
  } });
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory }, limits), error => {
    assert.equal((error as any).code, "API");
    assert.match(String(error), /sem status HTTP/);
    assert.match(String(error), /etapa: upload/);
    assert.equal(String(error).includes(TEST_KEY), false);
    return true;
  });
  assert.equal(server.remoteFiles.size, 0);
});

test("resposta vazia é falha e ainda remove o arquivo", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t, { text: "   " });
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory }, limits), { code: "EMPTY_RESPONSE" });
  assert.equal(server.remoteFiles.size, 0);
});

test("limpeza tenta novamente e mantém a análise se recuperar", async (t) => {
  const directory = await fixture(t);
  let deletes = 0;
  const server = fakeGoogle(t, { intercept: c => c.stage === "delete" && ++deletes === 1 ? json({ error: { code: 503, message: "indisponível" } }, 503) : undefined });
  const result = await analyzeMedia("image", "image.png", "Descreva", { directory }, limits);
  assert.match(result, /Análise simulada\./);
  assert.match(result, /exclusão do arquivo remoto confirmada/);
  assert.equal(deletes, 2);
  assert.equal(server.remoteFiles.size, 0);
});

test("limpeza que não responde tem prazo próprio e devolve aviso junto da análise", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t, { intercept: c => c.stage === "delete" ? untilAborted(c.init.signal!) : undefined });
  const result = await analyzeMedia("image", "image.png", "Descreva", { directory }, { ...limits, cleanupMs: 40 });
  assert.match(result, /Análise simulada/);
  assert.match(result, /remoção.*não.*confirmada/i);
  assert.equal(server.remoteFiles.size, 1);
  assert.equal(result.includes(TEST_KEY), false);
});

test("falha primária é preservada quando a limpeza também falha", async (t) => {
  const directory = await fixture(t);
  fakeGoogle(t, { states: ["FAILED"], intercept: c => c.stage === "delete" ? json({ error: { code: 403, message: TEST_KEY } }, 403) : undefined });
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory }, limits), error => {
    assert.equal((error as any).code, "PROCESSING_FAILED");
    assert.match(String(error), /remoção.*não.*confirmada/i);
    assert.equal(String(error).includes(TEST_KEY), false);
    return true;
  });
});

test("upload com erro após reservar o nome também executa limpeza e confirma exclusão", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t, { intercept: c => c.stage === "upload" ? json({ error: { code: 503, message: TEST_KEY } }, 503) : undefined });
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory }, limits), error => {
    assert.equal((error as any).code, "CONNECTION");
    assert.match(String(error), /exclusão do arquivo remoto confirmada/);
    assert.equal(String(error).includes(TEST_KEY), false);
    return true;
  });
  assert.equal(server.remoteFiles.size, 0);
});

test("upload sem confirmação: DELETE 404 permanece inconclusivo e produz aviso", async (t) => {
  const directory = await fixture(t);
  const controller = new AbortController();
  const server = fakeGoogle(t, { intercept: c => {
    if (c.stage === "upload") {
      controller.abort();
      return untilAborted(c.init.signal!);
    }
    if (c.stage === "delete") return json({ error: { code: 404, message: "finalização pendente" } }, 404);
    return undefined;
  } });
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory, signal: controller.signal }, limits), error => {
    assert.equal((error as any).code, "CANCELLED");
    assert.match(String(error), /remoção.*não.*confirmada/i);
    return true;
  });
  assert.equal(server.calls.filter(c => c.stage === "delete").length, 2);
  assert.equal(server.remoteFiles.size, 1);
});

test("upload sem confirmação: repete DELETE 404 e confirma exclusão na segunda tentativa", async (t) => {
  const directory = await fixture(t);
  const controller = new AbortController();
  let deletes = 0;
  const server = fakeGoogle(t, { intercept: c => {
    if (c.stage === "upload") {
      controller.abort();
      return untilAborted(c.init.signal!);
    }
    if (c.stage === "delete" && ++deletes === 1) return json({ error: { code: 404, message: "finalização pendente" } }, 404);
    return undefined;
  } });
  await assert.rejects(analyzeMedia("image", "image.png", "Descreva", { directory, signal: controller.signal }, limits), error => {
    assert.equal((error as any).code, "CANCELLED");
    assert.doesNotMatch(String(error), /remoção.*não.*confirmada/i);
    return true;
  });
  assert.equal(deletes, 2);
  assert.equal(server.remoteFiles.size, 0);
});

test("imagem HEIF com marca heix renomeada para MP4 ou MOV é rejeitada antes de upload", async (t) => {
  const directory = await fixture(t);
  const incompatible = Buffer.from(MP4);
  incompatible.write("heix", 8, "ascii");
  const server = fakeGoogle(t);
  for (const file of ["renamed.mp4", "renamed.mov"]) {
    await writeFile(path.join(directory, file), incompatible);
    await assert.rejects(analyzeMedia("video", file, "Descreva", { directory }, limits), { code: "INVALID_FORMAT" });
  }
  assert.equal(server.calls.length, 0);
});

test("marcas de vídeo M4V e QuickTime são aceitas sem aceitar marcas de imagem", async (t) => {
  const directory = await fixture(t);
  const server = fakeGoogle(t, { states: ["ACTIVE"] });
  for (const [file, brand] of [["export.mp4", "M4V "], ["export.mov", "qt  "]]) {
    const bytes = Buffer.from(MP4);
    bytes.write(brand, 8, "ascii");
    await writeFile(path.join(directory, file), bytes);
    const result = await analyzeMedia("video", file, "Descreva", { directory }, limits);
    assert.match(result, /Análise simulada\./);
  }
  assert.equal(server.remoteFiles.size, 0);
});
