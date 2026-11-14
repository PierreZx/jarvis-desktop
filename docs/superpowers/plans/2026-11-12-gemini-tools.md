# Jarvis Gemini Tools Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline. Track steps here; no commits or repository creation are authorized.

**Goal:** Expose analisar_imagem(caminho, pergunta) and analisar_video(caminho, pergunta) as project-local OpenCode tools.

**Architecture:** Two thin TypeScript tool definitions share a Gemini adapter. The adapter validates local media, uploads with the official SDK, waits for ACTIVE, generates text and deletes its remote file in finally. Network behavior is tested using a simulated transport underneath the real SDK.

**Tech Stack:** Node >=22, TypeScript, @google/genai 3.2.0, @opencode-ai/plugin 1.19.5, node:test through tsx.

**Spec:** User-approved plan and implementation requirements in this conversation, 2026-11-12; reproduced in Global Constraints below.

## Global Constraints

- Work only inside C:\Users\Hugo Pierre\Jarvis; inspect before editing, preserve preexisting content.
- Preserve GPT-6.1 Sol, global configuration, integrations and skills.
- Use gemini-3.8-flash and read credentials only from process.env.GEMINI_API_KEY.
- No inference or uploads to Google during implementation or verification.
- No billing changes; a catalog listing or this adapter cannot guarantee free quota.
- Validate path, supported media format and size; support FAILED, timeout, cancellation and finally cleanup.
- Dependencies and npm cache stay inside the project; use .cmd launchers without changing Windows execution policy.

## Review Focus

- Cancellation during upload: retain ownership of any returned remote file and attempt cleanup.
- Cleanup after a primary failure: preserve both sanitized failure and cleanup outcome.
- Invalid or empty SDK output: report failure instead of returning apparent success.
- A filename with a valid extension but incompatible bytes: reject before upload.
- SDK requests must not leak keys through errors or use a non-Google endpoint.

## Task 1: Adapter and simulated contract tests

**Files:** .opencode/package.json, .opencode/tsconfig.json, .opencode/lib/gemini.ts, tests/gemini.test.ts.

**Interfaces:** analyzeMedia(kind, caminho, pergunta, {directory, signal}, optional time limits) -> Promise<string>. Uses the official SDK with a simulated fetch transport in tests.

- [x] Inspect the project; create local package metadata and install dependencies.
- [x] Write success, validation, FAILED, timeout, cancellation, cleanup and sanitized-error tests.
- [x] Observe failures before implementing the adapter.
- [x] Implement validation, SDK operations, bounded lifecycle and finally cleanup.
- [x] Run npm.cmd --prefix .opencode test; expected: all tests pass with no external requests.

## Task 2: OpenCode definitions and operating instructions

**Files:** .opencode/tools/analisar_imagem.ts, .opencode/tools/analisar_video.ts, tests/tools.test.ts, README.md, .gitignore.

**Interfaces:** default tool({ args: {caminho, pergunta}, execute(args, context) }); forwards context.directory and context.abort to the adapter.

- [x] Verify both names and validation/cancellation behavior through loaded definitions.
- [x] Implement thin definitions and document limits, npm commands and same-session opencode.cmd startup.
- [x] Run npm.cmd --prefix .opencode test and npm.cmd --prefix .opencode run typecheck.
- [x] Review the whole change and distinguish offline tests from pending live verification.

## Execution ledger

- Ruling: Execute the approved plan directly in the requested empty folder, without git/worktree setup or commits. The explicit target and lack of an existing repository make additional repository machinery unnecessary.
- Ruling: Add a TypeScript configuration, lockfile and this execution record to the previously proposed files so dependency versions and verification commands are reproducible.
- Pre-flight: Both tools consume the same adapter contract; use context.directory for path resolution and context.abort for cancellation.
- Task 1: complete. Observed missing-adapter RED, then 22/22 SDK transport tests GREEN. No external fetch implementation is retained by the simulated service.
- Ruling: The installed SDK upload implementation does not propagate config.abortSignal through all calls. A per-client guarded fetch enforces the lifecycle signal, official origin and redirect rejection for upload as well as inference. A reserved 39-character file ID supports finally cleanup if the upload response is lost.
- Typecheck found one test interceptor inferred as void; explicitly returning undefined matches the simulated transport contract.
- Task 2 RED: missing tool definitions. After implementation, the harness exposed a module-scope mismatch: tests outside .opencode were treated as CommonJS, but @opencode-ai/plugin exports ESM only. Added tests/package.json with type=module to match OpenCode's dynamic-import loading instead of changing the tool contract. Typecheck already passes.
- Task 2: complete. Both tool definitions loaded through the actual plugin and tested with the simulated Google transport; initial whole suite 26/26 GREEN.
- Final review: one fresh read-only reviewer; no critical or minor issues, two important findings. No second review or implementation agents.
- Final: fixed unacknowledged-upload DELETE 404 confirmation race — two regression tests observed RED then GREEN, suite 28/28. An unacknowledged upload cannot claim successful cleanup from 404 alone.
- Final: fixed permissive ISO-BMFF header recognition — renamed HEIF/heix rejection observed RED then GREEN, recognized M4V/QuickTime acceptance retained, suite 30/30.
- Final: Ruling: live model/quota/billing behavior and actual upload/inference/deletion remain pending because real Google operations are explicitly excluded. The local catalog from the diagnostic is not an inference or free-quota guarantee.
- Final: Ruling: actual discovery in a running OpenCode session remains a user-side check because booting the host was excluded from verification to preserve existing startup state. Installed SDK confirms the local tool-ID route; README provides the same-environment .cmd launch and read-only endpoint check.
- Final verification: npm.cmd --prefix .opencode test -> 30 passed, 0 failed; npm.cmd --prefix .opencode run typecheck -> exit 0. No real inference/upload performed, no credentials persisted, no global configuration edits or commits.
