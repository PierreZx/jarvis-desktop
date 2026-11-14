import { tool } from "@opencode-ai/plugin";
import { limparQuadros } from "../lib/quadros.ts";

export default tool({
  description: "Remove a pasta temporária de quadros criada por extrair_quadros, inclusive em caso de erro na análise. Aceita somente pastas de quadros dentro do diretório da sessão.",
  args: {
    pasta: tool.schema.string().trim().min(1).describe("Pasta temporária retornada por extrair_quadros."),
  },
  async execute({ pasta }, context) {
    return limparQuadros(pasta, { directory: context.directory });
  },
});
