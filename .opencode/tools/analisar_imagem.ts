import { tool } from "@opencode-ai/plugin";
import { analyzeMedia } from "../lib/gemini.ts";

export default tool({
  description: "Analisa uma imagem local (PNG, JPEG ou WEBP) com a Gemini API oficial e devolve texto ao coordenador. Envia o arquivo ao Google e tenta removê-lo após o uso. A cota gratuita depende do projeto.",
  args: {
    caminho: tool.schema.string().min(1).describe("Caminho absoluto ou relativo à pasta da sessão; imagem de até 20 MB."),
    pergunta: tool.schema.string().trim().min(1).describe("Pergunta a responder com base na imagem."),
  },
  async execute({ caminho, pergunta }, context) {
    return analyzeMedia("image", caminho, pergunta, { directory: context.directory, signal: context.abort });
  },
});
