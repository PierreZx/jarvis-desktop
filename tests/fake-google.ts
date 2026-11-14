import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { TestContext } from "node:test";

export const TEST_KEY = "offline-placeholder-not-a-google-key";
export const PNG = Buffer.from("89504e470d0a1a0a0000000d494844520000000100000001", "hex");
export const MP4 = Buffer.from("000000186674797069736f6d0000020069736f6d6d703432", "hex");
const root = fileURLToPath(new URL("../", import.meta.url));

export async function fixture(t: TestContext) {
  const directory = path.join(root, ".cache", `test-${randomUUID()}`);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, "image.png"), PNG);
  await writeFile(path.join(directory, "video.mp4"), MP4);
  t.after(() => rm(directory, { recursive: true, force: true }));
  const originalKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = TEST_KEY;
  t.after(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  });
  return directory;
}

export type Stage = "start" | "upload" | "get" | "generate" | "delete";
type Call = { stage: Stage; url: URL; init: RequestInit; body?: any };
type Options = {
  states?: string[];
  text?: string;
  intercept?: (call: Call) => Promise<Response | undefined> | Response | undefined;
};

/** The real SDK runs against this in-memory HTTP service; no real fetch is kept. */
export function fakeGoogle(t: TestContext, options: Options = {}) {
  const remoteFiles = new Map<string, object>();
  const calls: Call[] = [];
  const states = [...(options.states ?? ["PROCESSING", "ACTIVE"])];
  let name = "";
  let mimeType = "";
  let sizeBytes = "";
  const remote = (state: string) => ({
    name, mimeType, sizeBytes, state,
    uri: `https://generativelanguage.googleapis.com/v1beta/${name}`,
    createTime: "2026-11-12T12:00:00Z",
    expirationTime: "2026-11-14T12:00:00Z",
  });
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    assert.equal(url.origin, "https://generativelanguage.googleapis.com", "unexpected network destination");
    assert.equal(url.searchParams.has("key"), false, "credentials must stay out of URLs");
    assert.equal(new Headers(init.headers).get("x-goog-api-key"), TEST_KEY);
    const command = new Headers(init.headers).get("x-goog-upload-command");
    const stage: Stage = command === "start" ? "start"
      : command?.includes("upload") ? "upload"
      : init.method === "DELETE" ? "delete"
      : url.pathname.endsWith(":generateContent") ? "generate" : "get";
    const call: Call = { stage, url, init };
    if (typeof init.body === "string") call.body = JSON.parse(init.body);
    calls.push(call);
    if (stage === "start") {
      name = call.body.file.name;
      mimeType = call.body.file.mimeType;
      sizeBytes = call.body.file.sizeBytes;
    }
    if (stage === "upload") remoteFiles.set(name, remote("PROCESSING"));
    const intercepted = await options.intercept?.(call);
    if (intercepted) return intercepted;
    if (stage === "start") return json({}, 200, {
      "x-goog-upload-url": "https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=offline",
    });
    if (stage === "upload") return json({ file: remote(states.shift() ?? "ACTIVE") }, 200, {
      "x-goog-upload-status": "final",
    });
    if (stage === "get") return json(remote(states.shift() ?? "ACTIVE"));
    if (stage === "generate") return json({
      candidates: [{ content: { role: "model", parts: [{ text: options.text ?? "Análise simulada." }] }, finishReason: "STOP", index: 0 }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
    });
    remoteFiles.delete(name);
    return json({});
  });
  return { calls, remoteFiles };
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

export function untilAborted(signal: AbortSignal) {
  return new Promise<never>((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}
