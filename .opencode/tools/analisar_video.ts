import { tool } from "@opencode-ai/plugin";
import { analyzeMedia } from "../lib/gemini.ts";

export default tool({
  description: "Analisa um vídeo local (MP4, MOV ou WEBM) com a Gemini API oficial, incluindo timestamps quando pertinentes. Devolve texto ao coordenador; envia o arquivo ao Google e tenta removê-lo após o uso. A cota gratuita depende do projeto.",
  args: {
    caminho: tool.schema.string().min(1).describe("Caminho absoluto ou relativo à pasta da sessão; vídeo de até 2 GB."),
    pergunta: tool.schema.string().trim().min(1).describe("Pergunta a responder com base no vídeo."),
  },
  async execute({ caminho, pergunta }, context) {
    return analyzeMedia("video", caminho, pergunta, { directory: context.directory, signal: context.abort });
  },
});
