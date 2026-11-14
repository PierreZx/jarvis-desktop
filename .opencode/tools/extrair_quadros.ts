import { tool } from "@opencode-ai/plugin";
import { extrairQuadros } from "../lib/quadros.ts";

export default tool({
  description: "Extrai até 10 quadros de um vídeo local (MP4, MOV ou WEBM) com o FFmpeg instalado, distribuídos ao longo da duração e identificados por timestamp. Devolve a lista de quadros para leitura pelo modelo visual. Os quadros ficam numa pasta temporária da sessão e devem ser removidos depois com limpar_quadros.",
  args: {
    caminho: tool.schema.string().min(1).describe("Caminho absoluto ou relativo à pasta da sessão; vídeo de até 2 GB."),
    maxQuadros: tool.schema.number().min(1).max(10).optional().describe("Quantidade de quadros (1 a 10). Padrão: 10."),
  },
  async execute({ caminho, maxQuadros }, context) {
    return extrairQuadros(caminho, maxQuadros, { directory: context.directory, signal: context.abort });
  },
});
