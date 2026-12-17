import { createHmac } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/whatsapp/webhook/route";
import { emTransacao } from "@/lib/banco";
import {
  centavosDe, desfazerUltimo, listarLancamentos, marcarRealizado, registrarLancamento, resumoDoMes,
} from "@/lib/financeiro";
import { numeroDoFinanceiro } from "@/lib/whatsapp-financeiro";
import { bancoDeTeste } from "./banco-de-teste";

vi.mock("@/lib/banco", () => ({ emTransacao: vi.fn() }));

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("regras do financeiro", () => {
  it("lê valores como o Bruno escreve", () => {
    expect(centavosDe("3.500")).toBe(350000);
    expect(centavosDe("3.500,50")).toBe(350050);
    expect(centavosDe("89,90")).toBe(8990);
    expect(centavosDe("R$ 1.234.567,89")).toBe(123456789);
    expect(centavosDe("2000")).toBe(200000);
    expect(centavosDe("12.5")).toBe(1250);
    expect(centavosDe("abc")).toBeNull();
    expect(centavosDe("0")).toBeNull();
  });

  it("soma o mês por competência, separa previsto e marca como recebido", async () => {
    const { tx } = await bancoDeTeste();
    await registrarLancamento(tx, { tipo: "entrada", valorCentavos: 350000, descricao: "Mensalidade", cliente: "Guilda", recorrente: true, competencia: "2026-12", data: "2027-01-05" }, "painel", "bruno");
    await registrarLancamento(tx, { tipo: "saida", valorCentavos: 8990, descricao: "Easypanel", data: "2026-12-03" }, "painel", "bruno");
    const previsto = await registrarLancamento(tx, { tipo: "entrada", valorCentavos: 200000, descricao: "Site", cliente: "Beto", data: "2026-12-20", situacao: "previsto" }, "painel", "bruno");
    await registrarLancamento(tx, { tipo: "entrada", valorCentavos: 100, descricao: "Outro mês", data: "2026-11-30" }, "painel", "bruno");

    const r = await resumoDoMes(tx, "2026-12");
    expect(r).toMatchObject({ entradas: 350000, saidas: 8990, resultado: 341010, recorrente: 350000, aReceber: 200000 });
    expect(r.porCliente.find((c) => c.cliente === "Beto")).toMatchObject({ recebido: 0, aReceber: 200000 });

    await marcarRealizado(tx, previsto.id);
    expect((await resumoDoMes(tx, "2026-12")).entradas).toBe(550000);
  });

  it("o app não consegue apagar lançamento, só marcar como excluído", async () => {
    const { tx } = await bancoDeTeste();
    await registrarLancamento(tx, { tipo: "entrada", valorCentavos: 100, descricao: "x", data: "2026-12-01" }, "painel", "bruno");
    await expect(tx.query("delete from crm.lancamento", [])).rejects.toThrow();
  });
});

describe("número do financeiro", () => {
  it("aceita o número com ou sem o nono dígito e recusa os outros", () => {
    vi.stubEnv("WHATSAPP_FINANCEIRO_NUMEROS", "5554999991234");
    expect(numeroDoFinanceiro("5554999991234")).toBe(true);
    expect(numeroDoFinanceiro("555499991234")).toBe(true);
    expect(numeroDoFinanceiro("5554988887777")).toBe(false);
    vi.stubEnv("WHATSAPP_FINANCEIRO_NUMEROS", "");
    expect(numeroDoFinanceiro("5554999991234")).toBe(false);
  });
});

function assinatura(corpo: string): string {
  return `sha256=${createHmac("sha256", "segredo-de-teste").update(corpo).digest("hex")}`;
}

function aviso(from: string, id: string, texto: string) {
  return JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: {
      metadata: { phone_number_id: "123" },
      messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: texto } }],
    } }] }],
  });
}

async function postar(corpo: string) {
  return POST(new Request("https://crm.shiftsys.com.br/api/whatsapp/webhook", {
    method: "POST", headers: { "x-hub-signature-256": assinatura(corpo) }, body: corpo,
  }));
}

describe("caixa pelo WhatsApp", () => {
  async function preparar(respostaIa: unknown) {
    const { tx } = await bancoDeTeste();
    vi.mocked(emTransacao).mockImplementation((executar) => executar(tx));
    vi.stubEnv("WHATSAPP_ATIVO", "não");
    vi.stubEnv("WHATSAPP_META_APP_SECRET", "segredo-de-teste");
    vi.stubEnv("WHATSAPP_META_PHONE_NUMBER_ID", "123");
    vi.stubEnv("WHATSAPP_META_ACCESS_TOKEN", "meta-teste");
    vi.stubEnv("WHATSAPP_META_GRAPH_VERSION", "v24.0");
    vi.stubEnv("ANTHROPIC_API_KEY", "ia-teste");
    vi.stubEnv("WHATSAPP_FINANCEIRO_NUMEROS", "5554999991234");
    const enviados: { para: string; texto: string }[] = [];
    let chamadasIa = 0;
    vi.stubGlobal("fetch", async (url: string, opcoes: RequestInit) => {
      const corpo = JSON.parse(String(opcoes.body));
      if (url.startsWith("https://graph.facebook.com/")) {
        enviados.push({ para: corpo.to, texto: corpo.text.body });
        return Response.json({ messages: [{ id: `wamid.saida${enviados.length}` }] });
      }
      chamadasIa++;
      return Response.json({ stop_reason: "tool_use", content: [{ type: "tool_use", name: "registrar_pedido", input: respostaIa }] });
    });
    return { tx, enviados, ia: () => chamadasIa };
  }

  it("lança, confirma, ignora o reenvio da Meta e desfaz", async () => {
    const { tx, enviados, ia } = await preparar({
      acao: "lancar",
      lancamentos: [{ tipo: "entrada", valor: 3500, descricao: "Mensalidade", cliente: "Guilda", categoria: "mensalidade", recorrente: true, competencia: "2026-12", data: "2026-12-17", situacao: "realizado" }],
    });
    const corpo = aviso("5554999991234", "wamid.um", "entrou 3.500 da Guilda, mensalidade de dezembro");
    expect((await postar(corpo)).status).toBe(200);
    expect((await postar(corpo)).status).toBe(200); // reenvio da Meta

    expect(ia()).toBe(1);
    const lista = await listarLancamentos(tx, "2026-12");
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ valorCentavos: 350000, cliente: "Guilda", recorrente: true, origem: "whatsapp" });
    expect(enviados).toHaveLength(1);
    expect(enviados[0].para).toBe("5554999991234");
    expect(enviados[0].texto).toContain("+R$ 3.500,00");
    expect(enviados[0].texto).toContain("desfaz");
    // Nada do número do Bruno vira lead.
    expect((await tx.query("select count(*)::int as n from crm.lead", [])).rows[0]).toEqual({ n: 0 });
    // O texto não fica guardado depois de processado.
    expect((await tx.query("select texto, estado from crm.mensagem_financeira", [])).rows[0]).toEqual({ texto: null, estado: "processada" });

    await postar(aviso("5554999991234", "wamid.dois", "desfaz"));
    expect(ia()).toBe(1);
    expect(await listarLancamentos(tx, "2026-12")).toHaveLength(0);
    expect(enviados[1].texto).toMatch(/^Desfeito/);
  });

  it("responde a consulta com números somados pelo CRM", async () => {
    const { tx, enviados } = await preparar({ acao: "consultar", mes: "2026-12" });
    await registrarLancamento(tx, { tipo: "entrada", valorCentavos: 350000, descricao: "Mensalidade", cliente: "Guilda", data: "2026-12-05" }, "painel", "bruno");
    await registrarLancamento(tx, { tipo: "entrada", valorCentavos: 200000, descricao: "Site", cliente: "Beto", data: "2026-12-20", situacao: "previsto" }, "painel", "bruno");
    await postar(aviso("5554999991234", "wamid.tres", "quanto entrou em dezembro?"));
    expect(enviados[0].texto).toContain("Entrou: R$ 3.500,00");
    expect(enviados[0].texto).toContain("Beto: R$ 2.000,00");
  });

  it("valor inválido vindo da IA não grava nada e avisa", async () => {
    const { tx, enviados } = await preparar({ acao: "lancar", lancamentos: [{ tipo: "entrada", valor: -5, descricao: "x", recorrente: false, situacao: "realizado" }] });
    await postar(aviso("5554999991234", "wamid.quatro", "entrou menos cinco"));
    expect(await listarLancamentos(tx, "2026-12")).toHaveLength(0);
    expect(enviados[0].texto).not.toContain("Registrado");
  });

  it("outro contato continua no atendimento e nunca chega ao financeiro", async () => {
    const { tx, enviados, ia } = await preparar({ acao: "lancar", lancamentos: [] });
    await postar(aviso("5511988887777", "wamid.cinco", "entrou 10 mil"));
    expect(ia()).toBe(0);
    expect(enviados).toHaveLength(0);
    expect((await tx.query("select count(*)::int as n from crm.mensagem_financeira", [])).rows[0]).toEqual({ n: 0 });
  });

  it("só desfaz o que veio pelo WhatsApp", async () => {
    const { tx } = await preparar({});
    await registrarLancamento(tx, { tipo: "entrada", valorCentavos: 100, descricao: "painel", data: "2026-12-01" }, "painel", "bruno");
    expect(await desfazerUltimo(tx, "whatsapp")).toBeNull();
  });
});
