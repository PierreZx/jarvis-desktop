import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

new Function(readFileSync(new URL("../desktop/ui/voz-nucleo.js", import.meta.url), "utf8"))();
const { normalizar, classificarIntencao } = globalThis.VozNucleo;

test("normaliza caixa, acentos, pontuação e espaços", () => {
  assert.equal(normalizar("  Olá, SENHOR!  "), "ola senhor");
});
for (const [texto, tipo, comando = ""] of [
  ["Jarvis, que horas são?", "wake-comando", "que horas são"],
  ["jarvis", "wake"], ["Jarbas!", "wake"],
  ["sim, pode falar", "afirmativo"], ["não", "negativo"],
  ["fala Jarvis beleza", "wake-comando", "beleza"],
  ["que horas são?", "outro"], ["", "outro"],
  ["a televisão disse sim", "outro"], ["jarvista", "outro"],
  ["agora não, senhor", "negativo"], ["pode sim", "afirmativo"],
  ["não pode", "negativo"], ["Jarvis, não faça isso!", "wake-comando", "não faça isso"],
]) {
  test(`classifica ${JSON.stringify(texto)} como ${tipo}`, () => {
    assert.deepEqual(classificarIntencao(texto), { tipo, comando });
  });
}
