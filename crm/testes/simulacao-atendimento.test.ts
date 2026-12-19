import { afterEach, describe, expect, it, vi } from "vitest";

import { analisarAtendimento, type ContextoAtendimento } from "@/lib/ia-atendimento";
import { pediuSimulacao } from "@/lib/qualificacao-atendimento";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const PEDIDO = "Quero testar o atendimento com IA de uma imobiliária.";

function contexto(extra: Partial<ContextoAtendimento> = {}): ContextoAtendimento {
  return { nome: "", empresa: null, segmento: null, dor: null, prazo: null, resumo: "", ultimaResposta: "", ...extra };
}

function iaResponde(input: Record<string, unknown>) {
  vi.stubEnv("ANTHROPIC_API_KEY", "teste");
  const envio = vi.fn<(url: string, opcoes: RequestInit) => Promise<Response>>(async () => Response.json({
    stop_reason: "tool_use", content: [{ type: "tool_use", name: "registrar_atendimento", input }],
  }));
  vi.stubGlobal("fetch", envio);
  return envio;
}

const emTeste = (ultimaResposta: string) => contexto({
  ultimaResposta, historico: [{ autor: "cliente", texto: PEDIDO }, { autor: "agente", texto: ultimaResposta }],
});

describe("simulação de atendimento", () => {
  it.each(["uma imobiliária", "uma clínica", "uma lanchonete"])("reconhece a mensagem do botão do site para %s", (negocio) => {
    expect(pediuSimulacao(`Quero testar o atendimento com IA de ${negocio}.`)).toBe(true);
  });

  it("não grava no contato o que a pessoa diz no papel de cliente", async () => {
    iaResponde({
      resposta: "Combinado, amanhã às 14h com a Ana.", simulacao: true, nome: "Carlos", segmento: "Imobiliária",
      dor: "Visitar apartamento", prazo: "Amanhã", qualificacao: { objetivo: "Visita" }, resumo: "Testou a simulação de imobiliária.",
    });
    const r = await analisarAtendimento("Às 14h, sou o Carlos", emTeste("Pode ser às 10h ou às 14h?"));
    expect(r).toMatchObject({ nome: "", empresa: "", segmento: "", dor: "", prazo: "", qualificacao: {}, simulacao: true });
    expect(r.resumo).toBe("Testou a simulação de imobiliária.");
  });

  it("pedir atendente dentro do papel não chama a equipe de verdade", async () => {
    const resposta = "Aqui a Ana assumiria a conversa, já com o histórico. Para falar com a equipe da SHIFT de verdade, é só pedir.";
    iaResponde({ resposta, simulacao: true });
    const r = await analisarAtendimento("Quero falar com uma pessoa", emTeste("Pode ser às 10h ou às 14h?"));
    expect(r.passarParaHumano).toBe(false);
    expect(r.resposta).toBe(resposta);
  });

  it.each([
    ["Quero falar com a equipe da SHIFT", "Pode ser às 10h ou às 14h?"],
    ["Quero falar com uma pessoa", "Para falar com a equipe da SHIFT de verdade, é só pedir."],
    ["sim", "Posso encaminhar seu caso para a equipe da SHIFT desenhar esse atendimento com você?"],
  ])("o pedido real continua valendo: %s", async (texto, ultima) => {
    iaResponde({ resposta: "Certo.", simulacao: true });
    expect((await analisarAtendimento(texto, emTeste(ultima))).passarParaHumano).toBe(true);
  });

  it("numa conversa comum, a marca errada do modelo não esconde pedido de pessoa nem apaga dados", async () => {
    iaResponde({ resposta: "Certo.", simulacao: true, nome: "Ana", segmento: "Clínica" });
    const r = await analisarAtendimento("Sou a Ana, da clínica. Quero falar com uma pessoa", contexto());
    expect(r).toMatchObject({ simulacao: false, nome: "Ana", segmento: "Clínica", passarParaHumano: true });
  });

  it("ok depois de uma pergunta é resposta, não despedida", async () => {
    const envio = iaResponde({ resposta: "Visita marcada para as 14h.", simulacao: true });
    expect((await analisarAtendimento("ok", emTeste("Pode ser às 14h?"))).resposta).toBe("Visita marcada para as 14h.");
    expect(envio).toHaveBeenCalledOnce();
  });

  it("as instruções proíbem dado real e separam os preços fictícios", async () => {
    const envio = iaResponde({ resposta: "Vamos lá.", simulacao: true });
    await analisarAtendimento(PEDIDO, contexto());
    const pedido = JSON.parse(String(envio.mock.calls[0][1].body));
    expect(pedido.system[0].text).toContain("Não peça CPF, endereço real, dado de saúde nem pagamento");
    expect(pedido.system[0].text).toContain("Os dados fictícios nunca valem como informação da SHIFT");
    expect(pedido.tools[0].input_schema.required).toEqual(["resposta", "simulacao"]);
  });
});
