import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/whatsapp/gastos/route";
import { emTransacao } from "@/lib/banco";
import type { Consulta } from "@/lib/consulta";
import { conectarNumero } from "@/lib/conexoes-whatsapp";
import {
  csvDoMes, gastosDasConexoes, inicioDoMes, janelaDeMeses, mesDe, resumirPorMes,
} from "@/lib/gastos-whatsapp";
import type { GastoLido, PontoDePreco } from "@/lib/gastos-whatsapp";
import { temSessao } from "@/lib/sessao";

import { bancoDeTeste } from "./banco-de-teste";

vi.mock("@/lib/banco", () => ({ emTransacao: vi.fn() }));
vi.mock("@/lib/sessao", () => ({ temSessao: vi.fn() }));

/** 30/11/2026, 15h em Brasília. */
const AGORA = new Date("2026-11-30T15:00:00-03:00");

let tx: Consulta;
const executar = <T,>(trabalho: (t: Consulta) => Promise<T>) => trabalho(tx);

beforeEach(async () => {
  vi.stubEnv("WHATSAPP_META_APP_ID", "1234567890");
  vi.stubEnv("WHATSAPP_META_APP_SECRET", "segredo-do-app");
  vi.stubEnv("WHATSAPP_META_CONFIG_ID", "555");
  vi.stubEnv("WHATSAPP_META_GRAPH_VERSION", "v24.0");
  vi.stubEnv("WHATSAPP_META_VERIFY_TOKEN", "token-de-verificacao");
  vi.stubEnv("APP_URL", "https://crm.exemplo.com/");
  vi.stubEnv("SESSAO_SEGREDO", "segredo-de-sessao-com-mais-de-32-caracteres");
  ({ tx } = await bancoDeTeste());
  vi.mocked(emTransacao).mockImplementation(((trabalho: (t: Consulta) => Promise<unknown>) => trabalho(tx)) as typeof emTransacao);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); vi.useRealTimers(); });

/** Conecta pelo fluxo de verdade (troca do código, número, assinatura), com a Meta simulada. */
async function conectar(waba: string, phoneId: string, numero: string, nome: string, token: string): Promise<string> {
  vi.stubGlobal("fetch", vi.fn(async (url: URL) => {
    const caminho = url.pathname.replace(/^\/v\d+\.\d+\//, "");
    if (caminho === "oauth/access_token") return Response.json({ access_token: token });
    if (caminho === phoneId) return Response.json({ display_phone_number: numero, verified_name: nome, is_on_biz_app: true, platform_type: "CLOUD_API" });
    if (caminho === `${waba}/subscribed_apps`) return Response.json({ success: true });
    return Response.json({ error: { message: "caminho inesperado" } }, { status: 404 });
  }));
  const { id } = await conectarNumero(executar, {
    codigo: "codigo-de-trinta-segundos", wabaId: waba, phoneNumberId: phoneId, evento: "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING",
  });
  vi.unstubAllGlobals();
  return id;
}

interface Chamada { url: URL; metodo: string; autorizacao: string | null }

/** Meta simulada para o relatório de preço: responde conforme a permissão que chega no cabeçalho. */
function metaDeCustos(porToken: Record<string, (campos: string) => Response>) {
  const chamadas: Chamada[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: URL, opcoes?: RequestInit) => {
    const autorizacao = new Headers(opcoes?.headers).get("authorization");
    chamadas.push({ url, metodo: opcoes?.method ?? "GET", autorizacao });
    const responder = porToken[autorizacao?.replace(/^Bearer /, "") ?? ""];
    if (!responder) return Response.json({ error: { message: "token desconhecido", code: 190 } }, { status: 401 });
    return responder(url.searchParams.get("fields") ?? "");
  }));
  return chamadas;
}

const proximo = (mes: string) => {
  const [ano, m] = mes.split("-").map(Number);
  return m === 12 ? `${ano + 1}-01` : `${ano}-${String(m + 1).padStart(2, "0")}`;
};
/** Um mês inteiro em Brasília, como a Meta manda com granularidade MONTHLY. */
const mesInteiro = (mes: string) => ({ start: inicioDoMes(mes), end: inicioDoMes(proximo(mes)) });

const NUMERO_A = "555481061477";
const ponto = (mes: string, categoria: string, tipo: string, volume: number, cost?: number, numero = NUMERO_A) => ({
  ...mesInteiro(mes), phone_number: numero, pricing_category: categoria, pricing_type: tipo, volume,
  ...(cost === undefined ? {} : { cost }),
});

const relatorio = (pontos: unknown[], currency = "USD") =>
  Response.json({ currency, id: "111", pricing_analytics: { data: [{ data_points: pontos }] } });

/** Novembro passa da franquia; outubro vem alinhado em UTC; setembro é antes da franquia. */
const PONTOS_A = [
  ponto("2026-11", "SERVICE", "FREE_CUSTOMER_SERVICE", 1000, 0),
  ponto("2026-11", "SERVICE", "REGULAR", 37, 0.2516),
  ponto("2026-11", "UTILITY", "REGULAR", 10, 0.068),
  ponto("2026-11", "MARKETING", "REGULAR", 5, 0.3125),
  ponto("2026-11", "MARKETING", "FREE_ENTRY_POINT", 2, 0),
  ponto("2026-11", "MARKETING", "REGULAR", 40, 2.5, "5554999990000"),
  { start: Date.UTC(2026, 9, 1) / 1000, end: Date.UTC(2026, 10, 1) / 1000, phone_number: NUMERO_A,
    pricing_category: "SERVICE", pricing_type: "FREE_CUSTOMER_SERVICE", volume: 412, cost: 0 },
  ponto("2026-09", "SERVICE", "FREE_CUSTOMER_SERVICE", 900, 0),
];

const lido = (g: unknown) => g as GastoLido;

describe("meses dos gastos", () => {
  it("vão do mês atual aos 11 anteriores, no horário de Brasília", () => {
    const janela = janelaDeMeses(AGORA);
    expect(janela.meses).toHaveLength(12);
    expect([janela.meses[0], janela.meses.at(-1)]).toEqual(["2026-11", "2025-12"]);
    expect(janela.inicio).toBe(inicioDoMes("2025-12"));
    expect(janela.fim).toBe(AGORA.getTime() / 1000);
    expect(mesDe(inicioDoMes("2026-11"))).toBe("2026-11");
    expect(mesDe(inicioDoMes("2026-11") - 1)).toBe("2026-10");
  });

  it("não pedem mais de um ano à Meta: o mês mais velho fica parcial", () => {
    // 2027-04-01 a 2028-03-31 passa de 365 dias por causa de 29/02/2028.
    const janela = janelaDeMeses(new Date("2028-03-31T23:00:00-03:00"));
    expect(janela.meses.at(-1)).toBe("2027-04");
    expect(janela.fim - janela.inicio).toBeLessThan(365 * 86_400);
    const meses = resumirPorMes([], null, janela);
    expect(meses.at(-1)!.desde).toBe(janela.inicio);
    expect(meses[0].desde).toBeNull();
  });

  it("reconhecem o número com ou sem o nono dígito", () => {
    const janela = janelaDeMeses(AGORA);
    const pontos = [{ ...mesInteiro("2026-11"), phone_number: "555499990000", pricing_category: "UTILITY", pricing_type: "REGULAR", volume: 3, cost: 0.0204 }] as PontoDePreco[];
    expect(resumirPorMes(pontos, "+55 54 99999-0000", janela)[0]).toMatchObject({ mensagens: 3, custo: 0.0204 });
  });
});

describe("gastos dos números conectados", () => {
  it("pede o relatório de preço da conta só com GET e a permissão do cliente no cabeçalho", async () => {
    await conectar("111", "222", "+55 54 8106-1477", "Padaria Teste", "TOKEN-A-SIGILOSO");
    const chamadas = metaDeCustos({ "TOKEN-A-SIGILOSO": () => relatorio([]) });

    const [gasto] = await gastosDasConexoes(executar, AGORA);

    expect(gasto.erro).toBeUndefined();
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].metodo).toBe("GET");
    expect(chamadas[0].url.pathname).toBe("/v24.0/111");
    expect(chamadas[0].url.searchParams.get("fields")).toBe(
      "currency,pricing_analytics.start(1764558000).end(1796061600).granularity(MONTHLY)"
      + ".dimensions(PHONE,PRICING_CATEGORY,PRICING_TYPE)",
    );
    expect(chamadas[0].autorizacao).toBe("Bearer TOKEN-A-SIGILOSO");
    expect(chamadas[0].url.toString()).not.toContain("TOKEN-A-SIGILOSO");
    expect(JSON.stringify(gasto)).not.toContain("TOKEN-A-SIGILOSO");
  });

  it("soma mensagens e custo por categoria e conta a franquia de serviço grátis", async () => {
    await conectar("111", "222", "+55 54 8106-1477", "Padaria Teste", "TOKEN-DO-CLIENTE-A");
    metaDeCustos({ "TOKEN-DO-CLIENTE-A": () => relatorio(PONTOS_A) });

    const gasto = lido((await gastosDasConexoes(executar, AGORA))[0]);
    expect(gasto).toMatchObject({ nome: "Padaria Teste", numero: "+55 54 8106-1477", moeda: "USD", custoDisponivel: true, incompleto: false });
    expect(gasto.meses.map((m) => m.mes)).toEqual(janelaDeMeses(AGORA).meses);

    const [novembro, outubro, setembro] = gasto.meses;
    expect(novembro).toMatchObject({ mes: "2026-11", mensagens: 1054, franquiaUsada: 1000, servicoCobrado: 37 });
    expect(novembro.custo).toBeCloseTo(0.6321, 6);
    expect(novembro.categorias.map((c) => [c.categoria, c.mensagens, c.gratis, c.cobradas])).toEqual([
      ["SERVICE", 1037, 1000, 37],
      ["UTILITY", 10, 0, 10],
      ["MARKETING", 7, 2, 5],
    ]);
    expect(novembro.categorias.map((c) => c.custo)).toEqual([0.2516, 0.068, 0.3125]);
    // Outro número da mesma conta fica à parte, fora do total.
    expect(novembro.outrosNumeros).toEqual({ mensagens: 40, custo: 2.5 });

    // Outubro chegou alinhado em UTC (começa 30/09 às 21h em Brasília) e mesmo assim cai em outubro.
    expect(outubro).toMatchObject({ mes: "2026-10", mensagens: 412, custo: 0, franquiaUsada: 412, servicoCobrado: 0 });
    // Antes de 10/2026 não havia franquia de 1.000.
    expect(setembro).toMatchObject({ mes: "2026-09", mensagens: 900, franquiaUsada: null });
    expect(gasto.meses[3]).toMatchObject({ mes: "2026-08", mensagens: 0, custo: 0, categorias: [] });
  });

  it("o erro de uma conexão fica na linha dela e não derruba as outras", async () => {
    const ok = await conectar("111", "222", "+55 54 8106-1477", "Padaria Teste", "TOKEN-DO-CLIENTE-OK");
    const expirada = await conectar("333", "444", "+55 54 3333-0000", "Oficina", "TOKEN-EXPIRADO");
    const semCusto = await conectar("555", "666", "+55 54 5555-0000", "Loja", "TOKEN-SEM-CUSTO");
    const semPermissao = await conectar("777", "888", "+55 54 7777-0000", "Mercado", "TOKEN-SEM-PERMISSAO");
    const foraDoAr = await conectar("999", "1010", "+55 54 9999-0000", "Bar", "TOKEN-FORA-DO-AR");

    const chamadas = metaDeCustos({
      "TOKEN-DO-CLIENTE-OK": () => relatorio(PONTOS_A),
      "TOKEN-EXPIRADO": () => Response.json({ error: {
        message: "Error validating access token: Session has expired", type: "OAuthException", code: 190, error_subcode: 463,
      } }, { status: 400 }),
      // Conta no crédito de um parceiro: recusa o custo, mas entrega o volume.
      "TOKEN-SEM-CUSTO": (campos) => campos.includes("metric_types(VOLUME)")
        ? relatorio([{ ...mesInteiro("2026-11"), phone_number: "555455550000", pricing_category: "UTILITY", pricing_type: "REGULAR", volume: 8 }], "BRL")
        : Response.json({ error: { message: "Cost not available for this account", code: 100 } }, { status: 400 }),
      "TOKEN-SEM-PERMISSAO": () => Response.json({ error: { message: "(#200) Requires whatsapp_business_management permission", code: 200 } }, { status: 403 }),
      "TOKEN-FORA-DO-AR": () => { throw new TypeError("fetch failed"); },
    });

    const gastos = await gastosDasConexoes(executar, AGORA);
    const porId = Object.fromEntries(gastos.map((g) => [g.id, g]));

    expect(gastos).toHaveLength(5);
    expect(lido(porId[ok]).meses[0]).toMatchObject({ mensagens: 1054, franquiaUsada: 1000 });
    expect(porId[expirada]).toMatchObject({ nome: "Oficina", erro: expect.stringMatching(/expirou/) });
    expect(porId[semPermissao]).toMatchObject({ erro: expect.stringMatching(/whatsapp_business_management/) });
    expect(porId[foraDoAr]).toMatchObject({ erro: expect.stringMatching(/Sem conexão com a Meta/) });
    expect(porId[semCusto].erro).toBeUndefined();
    expect(porId[semCusto]).toMatchObject({ custoDisponivel: false, moeda: "BRL" });
    expect(lido(porId[semCusto]).meses[0]).toMatchObject({ mensagens: 8, custo: 0 });

    // Só leitura: nenhuma chamada além de GET.
    expect(chamadas.every((c) => c.metodo === "GET")).toBe(true);
  });

  it("mensagem cobrada sem custo marca a conta como sem custo, mesmo sem recusa da Meta", async () => {
    await conectar("111", "222", "+55 54 8106-1477", "Padaria Teste", "TOKEN-DO-CLIENTE-A");
    metaDeCustos({ "TOKEN-DO-CLIENTE-A": () => relatorio([ponto("2026-11", "UTILITY", "REGULAR", 4), ponto("2026-11", "SERVICE", "FREE_CUSTOMER_SERVICE", 9)]) });
    const gasto = lido((await gastosDasConexoes(executar, AGORA))[0]);
    expect(gasto.custoDisponivel).toBe(false);
    expect(gasto.meses[0]).toMatchObject({ mensagens: 13, franquiaUsada: 9 });
  });

  it("avisa quando a Meta manda a resposta em páginas", async () => {
    await conectar("111", "222", "+55 54 8106-1477", "Padaria Teste", "TOKEN-DO-CLIENTE-A");
    metaDeCustos({ "TOKEN-DO-CLIENTE-A": () => Response.json({ currency: "USD", pricing_analytics: {
      data: [{ data_points: PONTOS_A }], paging: { next: "https://graph.facebook.com/v24.0/111?after=abc" },
    } }) });
    expect(lido((await gastosDasConexoes(executar, AGORA))[0]).incompleto).toBe(true);
  });
});

describe("CSV do mês", () => {
  it("sai no formato do Excel em português, por categoria e tipo, com o total", async () => {
    await conectar("111", "222", "+55 54 8106-1477", "Padaria Teste", "TOKEN-DO-CLIENTE-A");
    metaDeCustos({ "TOKEN-DO-CLIENTE-A": () => relatorio(PONTOS_A) });
    const gasto = lido((await gastosDasConexoes(executar, AGORA))[0]);

    expect(csvDoMes(gasto, "2026-11").split("\r\n")).toEqual([
      "Mês;Número;Nome;Categoria;Tipo de preço;Mensagens;Custo (USD)",
      "2026-11;55 54 8106-1477;Padaria Teste;Serviço;Grátis (franquia de serviço);1000;0,0000",
      "2026-11;55 54 8106-1477;Padaria Teste;Serviço;Cobrada;37;0,2516",
      "2026-11;55 54 8106-1477;Padaria Teste;Utilidade;Cobrada;10;0,0680",
      "2026-11;55 54 8106-1477;Padaria Teste;Marketing;Grátis (ponto de entrada);2;0,0000",
      "2026-11;55 54 8106-1477;Padaria Teste;Marketing;Cobrada;5;0,3125",
      "2026-11;55 54 8106-1477;Padaria Teste;Total;;1054;0,6321",
      "",
    ]);
  });

  it("protege o nome contra fórmula e deixa o custo vazio quando a Meta não informa", () => {
    const janela = janelaDeMeses(AGORA);
    const gasto: GastoLido = {
      id: "x", nome: '=HIPERLINK("x");Cia', numero: "+55 54 8106-1477", numeroDaShift: false,
      moeda: null, custoDisponivel: false, incompleto: false,
      meses: resumirPorMes([ponto("2026-11", "UTILITY", "REGULAR", 4)] as PontoDePreco[], "+55 54 8106-1477", janela),
    };
    expect(csvDoMes(gasto, "2026-11").split("\r\n").slice(0, 3)).toEqual([
      "Mês;Número;Nome;Categoria;Tipo de preço;Mensagens;Custo (moeda da conta)",
      `2026-11;55 54 8106-1477;"'=HIPERLINK(""x"");Cia";Utilidade;Cobrada;4;`,
      `2026-11;55 54 8106-1477;"'=HIPERLINK(""x"");Cia";Total;;4;`,
    ]);
  });

  it("a rota exige sessão, baixa o arquivo e devolve o erro da conexão", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(AGORA);
    const id = await conectar("111", "222", "+55 54 8106-1477", "Padaria Teste", "TOKEN-DO-CLIENTE-A");
    const pedir = (consulta: string) => GET(new Request(`https://crm.exemplo.com/api/whatsapp/gastos?${consulta}`));

    vi.mocked(temSessao).mockResolvedValue(false);
    expect((await pedir(`conexao=${id}&mes=2026-11`)).status).toBe(401);

    vi.mocked(temSessao).mockResolvedValue(true);
    metaDeCustos({ "TOKEN-DO-CLIENTE-A": () => relatorio(PONTOS_A) });
    const resposta = await pedir(`conexao=${id}&mes=2026-11`);
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(resposta.headers.get("content-disposition")).toBe('attachment; filename="gastos-whatsapp-555481061477-2026-11.csv"');
    // `text()` descarta o BOM ao decodificar; o Excel precisa dele nos bytes.
    const bytes = new Uint8Array(await resposta.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toContain("Total;;1054;0,6321");

    expect((await pedir(`conexao=${id}&mes=2024-01`)).status).toBe(400);
    expect((await pedir("conexao=nao-e-uuid&mes=2026-11")).status).toBe(400);

    metaDeCustos({});
    const erro = await pedir(`conexao=${id}&mes=2026-11`);
    expect(erro.status).toBe(502);
    expect(await erro.text()).toMatch(/expirou/);
  });
});
