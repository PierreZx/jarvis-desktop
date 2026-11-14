import assert from "node:assert/strict";
import test from "node:test";
import image from "../.opencode/tools/analisar_imagem.ts";
import video from "../.opencode/tools/analisar_video.ts";
import { fakeGoogle, fixture } from "./fake-google.ts";

for (const [name, definition, file] of [
  ["analisar_imagem", image, "image.png"],
  ["analisar_video", video, "video.mp4"],
] as const) {
  test(`${name}: definição local valida argumentos e resolve pelo diretório da sessão`, async (t) => {
    const directory = await fixture(t);
    const server = fakeGoogle(t, { states: ["ACTIVE"] });
    assert.equal(definition.args.caminho.safeParse("").success, false);
    assert.equal(definition.args.pergunta.safeParse("   ").success, false);
    const result = await definition.execute({ caminho: file, pergunta: "Descreva" }, {
      directory, worktree: directory, agent: "build", sessionID: "offline-session", messageID: "offline-message",
      abort: new AbortController().signal, metadata() {}, async ask() {},
    });
    const text = typeof result === "string" ? result : result.output;
    assert.match(text, /Análise simulada\./);
    assert.match(text, /exclusão do arquivo remoto confirmada/);
    assert.equal(server.remoteFiles.size, 0);
  });

  test(`${name}: encaminha cancelamento do OpenCode sem enviar arquivo`, async (t) => {
    const directory = await fixture(t);
    const server = fakeGoogle(t);
    await assert.rejects(definition.execute({ caminho: file, pergunta: "Descreva" }, {
      directory, worktree: directory, agent: "build", sessionID: "offline-session", messageID: "offline-message",
      abort: AbortSignal.abort(), metadata() {}, async ask() {},
    }), { code: "CANCELLED" });
    assert.equal(server.calls.length, 0);
  });
}
