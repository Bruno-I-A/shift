/**
 * Quanto cada número conectado gasta por mês, pelo relatório de preço da Meta
 * (`pricing_analytics` da conta do WhatsApp do cliente).
 *
 * Só leitura: um GET por conexão, com a permissão do próprio cliente. Nada aqui
 * muda conta, forma de pagamento ou modelo na Meta.
 *
 * O que a Meta avisa e muda a leitura:
 * - o custo é aproximado e vem na moeda da conta; a fatura dela é a referência;
 * - ela guarda só um ano para trás;
 * - conta que usa o crédito de um Solution Partner não recebe o custo, só o volume;
 * - `conversation_analytics` saiu do ar em 01/11/2026 e não é usado.
 */
import "server-only";

import * as z from "zod";

import { configuracaoConexoes, listarConexoes, permissao } from "./conexoes-whatsapp";
import type { ConexaoWhatsApp, Executor } from "./conexoes-whatsapp";
import { ErroDeDominio } from "./dominio";

const FUSO = "America/Sao_Paulo";
/** Brasília não tem horário de verão desde 2019: o mês começa às 03:00 UTC. */
const DESLOCAMENTO_S = 3 * 3_600;
export const MESES = 12;
/** A Meta guarda um ano. Uma hora de folga para o relógio dela não recusar o início. */
const ALCANCE_S = 365 * 86_400 - 3_600;
/** Desde 01/10/2026, cada número tem 1.000 mensagens de serviço grátis por mês. */
export const FRANQUIA_SERVICO = 1_000;
export const PRIMEIRO_MES_DA_FRANQUIA = "2026-10";

export const NOMES_CATEGORIAS: Record<string, string> = {
  SERVICE: "Serviço",
  UTILITY: "Utilidade",
  MARKETING: "Marketing",
  MARKETING_LITE: "Marketing leve",
  AUTHENTICATION: "Autenticação",
  AUTHENTICATION_INTERNATIONAL: "Autenticação internacional",
  REFERRAL_CONVERSION: "Conversão de anúncio",
};

export const NOMES_TIPOS: Record<string, string> = {
  REGULAR: "Cobrada",
  FREE_CUSTOMER_SERVICE: "Grátis (franquia de serviço)",
  FREE_ENTRY_POINT: "Grátis (ponto de entrada)",
};

// ---------------------------------------------------------------------------
// Meses
// ---------------------------------------------------------------------------

const formatoMes = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit" });

/** "2026-11": o mês do instante (em segundos), no horário de Brasília. */
export function mesDe(segundos: number): string {
  const partes = Object.fromEntries(formatoMes.formatToParts(new Date(segundos * 1000)).map((p) => [p.type, p.value]));
  return `${partes.year}-${partes.month}`;
}

/** O primeiro segundo do mês "AAAA-MM" em Brasília. */
export function inicioDoMes(mes: string): number {
  const [ano, numero] = mes.split("-").map(Number);
  return Date.UTC(ano, numero - 1, 1) / 1000 + DESLOCAMENTO_S;
}

export interface Janela {
  /** Do mais novo (o atual) para o mais velho. */
  meses: string[];
  inicio: number;
  fim: number;
}

/** O mês atual, até agora, e os anteriores, até completar 12, dentro do ano que a Meta guarda. */
export function janelaDeMeses(agora: Date, quantos = MESES): Janela {
  const fim = Math.floor(agora.getTime() / 1000);
  const [ano, mes] = mesDe(fim).split("-").map(Number);
  const meses = Array.from({ length: quantos }, (_, i) => {
    const data = new Date(Date.UTC(ano, mes - 1 - i, 1));
    return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, "0")}`;
  });
  return { meses, inicio: Math.max(inicioDoMes(meses.at(-1)!), fim - ALCANCE_S), fim };
}

// ---------------------------------------------------------------------------
// Leitura na Meta
// ---------------------------------------------------------------------------

/** Erro de uma conexão, já em português, para aparecer na linha dela. */
export class ErroDosCustos extends Error {}

const numero = z.union([z.number(), z.string().regex(/^-?\d+(\.\d+)?$/).transform(Number)]);

const esquemaPonto = z.object({
  start: numero,
  end: numero,
  phone_number: z.union([z.string().max(40), z.number()]).optional(),
  pricing_category: z.string().max(60).optional(),
  pricing_type: z.string().max(60).optional(),
  volume: numero.optional(),
  cost: numero.optional(),
});
export type PontoDePreco = z.infer<typeof esquemaPonto>;

const esquemaRelatorio = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  pricing_analytics: z.object({
    data: z.array(z.object({ data_points: z.array(esquemaPonto).optional() })).optional(),
    paging: z.object({ next: z.string().optional() }).optional(),
  }).optional(),
});

const esquemaErroMeta = z.object({
  error: z.object({ message: z.string().optional(), code: z.number().optional() }),
});

/** Códigos de limite de chamadas da Graph API. */
const LIMITE_DE_CHAMADAS = new Set([4, 17, 32, 613, 80004, 80008]);

function explicarRecusa(status: number, corpo: unknown): { mensagem: string; semCusto: boolean } {
  const lido = esquemaErroMeta.safeParse(corpo);
  const codigo = lido.success ? lido.data.error.code : undefined;
  const texto = (lido.success ? lido.data.error.message ?? "" : "").slice(0, 200);
  if (/cost/i.test(texto) && /not available|unavailable/i.test(texto)) {
    return { semCusto: true, mensagem: "A Meta não informa o custo desta conta." };
  }
  if (codigo === 190) {
    return { semCusto: false, mensagem: "A permissão deste número expirou ou foi retirada. Conecte o número de novo em Conectar números." };
  }
  if (codigo === 10 || (codigo !== undefined && codigo >= 200 && codigo <= 299)) {
    return { semCusto: false, mensagem: "Falta a permissão whatsapp_business_management para ler os custos desta conta. Conecte o número de novo." };
  }
  if (codigo !== undefined && LIMITE_DE_CHAMADAS.has(codigo)) {
    return { semCusto: false, mensagem: "A Meta limitou as consultas agora. Tente de novo em alguns minutos." };
  }
  return { semCusto: false, mensagem: `A Meta recusou a consulta (${status})${texto ? `: ${texto}` : "."}` };
}

type Leitura = { ok: true; dados: unknown } | { ok: false; mensagem: string; semCusto: boolean };

/** Só GET: esta leitura nunca muda nada na conta do cliente. O token vai no cabeçalho, nunca na URL. */
async function lerDaMeta(caminho: string, token: string, consulta: Record<string, string>): Promise<Leitura> {
  const { versao } = configuracaoConexoes();
  const url = new URL(`https://graph.facebook.com/${versao}/${caminho}`);
  for (const [chave, valor] of Object.entries(consulta)) url.searchParams.set(chave, valor);
  let resposta: Response;
  try {
    resposta = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (erro) {
    const tempo = erro instanceof Error && (erro.name === "TimeoutError" || erro.name === "AbortError");
    throw new ErroDosCustos(tempo ? "A Meta não respondeu a tempo. Tente de novo." : "Sem conexão com a Meta agora. Tente de novo.");
  }
  const dados: unknown = await resposta.json().catch(() => ({}));
  return resposta.ok ? { ok: true, dados } : { ok: false, ...explicarRecusa(resposta.status, dados) };
}

/** O pedido da doc: `GET /{waba_id}?fields=pricing_analytics.start(...).end(...)...`. */
export function camposDoRelatorio(janela: Janela, soVolume = false): string {
  return `currency,pricing_analytics.start(${janela.inicio}).end(${janela.fim}).granularity(MONTHLY)`
    + `.dimensions(PHONE,PRICING_CATEGORY,PRICING_TYPE)${soVolume ? ".metric_types(VOLUME)" : ""}`;
}

export interface Relatorio {
  moeda: string | null;
  pontos: PontoDePreco[];
  semCusto: boolean;
  /** A Meta mandou a resposta em páginas; os números podem estar incompletos. */
  incompleto: boolean;
}

async function lerRelatorio(wabaId: string, token: string, janela: Janela): Promise<Relatorio> {
  let leitura = await lerDaMeta(wabaId, token, { fields: camposDoRelatorio(janela) });
  let semCusto = false;
  if (!leitura.ok && leitura.semCusto) {
    // Conta no crédito de um parceiro: o custo não vem, mas o volume ainda serve.
    semCusto = true;
    leitura = await lerDaMeta(wabaId, token, { fields: camposDoRelatorio(janela, true) });
  }
  if (!leitura.ok) throw new ErroDosCustos(leitura.mensagem);
  const lido = esquemaRelatorio.safeParse(leitura.dados);
  if (!lido.success) throw new ErroDosCustos("A Meta respondeu num formato inesperado.");
  const pontos = (lido.data.pricing_analytics?.data ?? []).flatMap((d) => d.data_points ?? []);
  return {
    moeda: lido.data.currency ?? null,
    pontos,
    // Mensagem cobrada sem custo: a conta não recebe o custo, mesmo sem a Meta avisar.
    semCusto: semCusto || pontos.some((p) => p.cost === undefined && !(p.pricing_type ?? "").startsWith("FREE_")),
    incompleto: Boolean(lido.data.pricing_analytics?.paging?.next),
  };
}

// ---------------------------------------------------------------------------
// Soma por mês
// ---------------------------------------------------------------------------

export interface GastoPorCategoria {
  categoria: string;
  mensagens: number;
  gratis: number;
  cobradas: number;
  custo: number;
}

export interface GastoPorTipo {
  categoria: string;
  tipo: string;
  mensagens: number;
  custo: number;
}

export interface GastoDoMes {
  mes: string;
  /** Quando o mês começa depois do dia 1º, porque a Meta só guarda um ano. */
  desde: number | null;
  mensagens: number;
  custo: number;
  categorias: GastoPorCategoria[];
  detalhes: GastoPorTipo[];
  /** Mensagens de serviço grátis já usadas das 1.000 do mês; `null` antes de 10/2026. */
  franquiaUsada: number | null;
  /** Mensagens de serviço cobradas por passar da franquia. */
  servicoCobrado: number;
  /** Outros números da mesma conta: aparecem à parte e não entram no total. */
  outrosNumeros: { mensagens: number; custo: number };
}

const ORDEM = Object.keys(NOMES_CATEGORIAS);
const posicao = (categoria: string) => (ORDEM.includes(categoria) ? ORDEM.indexOf(categoria) : ORDEM.length);
/** Seis casas: o bastante para somar frações de centavo sem acumular erro de ponto flutuante. */
const arredondar = (valor: number) => Math.round(valor * 1e6) / 1e6;
const digitos = (valor: unknown) => String(valor ?? "").replace(/\D/g, "");
/** Número brasileiro com e sem o nono dígito é o mesmo número. */
const semNono = (d: string) => (/^55\d{2}9\d{8}$/.test(d) ? d.slice(0, 4) + d.slice(5) : d);

function doNumero(ponto: PontoDePreco, numeroDaConexao: string): boolean {
  if (!numeroDaConexao || ponto.phone_number === undefined) return true;
  const doPonto = digitos(ponto.phone_number);
  return doPonto === numeroDaConexao || semNono(doPonto) === semNono(numeroDaConexao);
}

/**
 * Soma os pontos da Meta por mês de Brasília. Cada ponto vai para o mês do
 * meio do seu intervalo (recortado à janela pedida): assim não importa se a
 * Meta alinha o mês ao fuso da conta ou ao UTC.
 */
export function resumirPorMes(pontos: PontoDePreco[], numeroDaConexao: string | null, janela: Janela): GastoDoMes[] {
  const meu = digitos(numeroDaConexao);
  const porMes = new Map<string, GastoDoMes & { _cat: Map<string, GastoPorCategoria>; _tipo: Map<string, GastoPorTipo> }>();
  for (const mes of janela.meses) {
    const comeco = inicioDoMes(mes);
    porMes.set(mes, {
      mes, desde: janela.inicio > comeco ? janela.inicio : null, mensagens: 0, custo: 0, categorias: [], detalhes: [],
      franquiaUsada: mes >= PRIMEIRO_MES_DA_FRANQUIA ? 0 : null, servicoCobrado: 0,
      outrosNumeros: { mensagens: 0, custo: 0 }, _cat: new Map(), _tipo: new Map(),
    });
  }

  for (const ponto of pontos) {
    const de = Math.max(ponto.start, janela.inicio);
    const ate = Math.min(ponto.end, janela.fim);
    const mes = porMes.get(mesDe(ate > de ? (de + ate) / 2 : ponto.start));
    if (!mes) continue;
    const volume = ponto.volume ?? 0;
    const custo = ponto.cost ?? 0;
    if (!doNumero(ponto, meu)) {
      mes.outrosNumeros.mensagens += volume;
      mes.outrosNumeros.custo += custo;
      continue;
    }
    const categoria = ponto.pricing_category ?? "SEM_CATEGORIA";
    const tipo = ponto.pricing_type ?? "SEM_TIPO";
    const gratis = tipo.startsWith("FREE_");

    mes.mensagens += volume;
    mes.custo += custo;
    const porCategoria = mes._cat.get(categoria) ?? { categoria, mensagens: 0, gratis: 0, cobradas: 0, custo: 0 };
    porCategoria.mensagens += volume;
    porCategoria.custo += custo;
    if (gratis) porCategoria.gratis += volume;
    else porCategoria.cobradas += volume;
    mes._cat.set(categoria, porCategoria);
    const chave = `${categoria}|${tipo}`;
    const porTipo = mes._tipo.get(chave) ?? { categoria, tipo, mensagens: 0, custo: 0 };
    porTipo.mensagens += volume;
    porTipo.custo += custo;
    mes._tipo.set(chave, porTipo);

    if (categoria === "SERVICE" && tipo === "FREE_CUSTOMER_SERVICE" && mes.franquiaUsada !== null) mes.franquiaUsada += volume;
    if (categoria === "SERVICE" && !gratis) mes.servicoCobrado += volume;
  }

  return [...porMes.values()].map(({ _cat, _tipo, ...mes }) => ({
    ...mes,
    custo: arredondar(mes.custo),
    outrosNumeros: { mensagens: mes.outrosNumeros.mensagens, custo: arredondar(mes.outrosNumeros.custo) },
    categorias: [..._cat.values()]
      .map((c) => ({ ...c, custo: arredondar(c.custo) }))
      .sort((a, b) => posicao(a.categoria) - posicao(b.categoria)),
    detalhes: [..._tipo.values()]
      .map((d) => ({ ...d, custo: arredondar(d.custo) }))
      .sort((a, b) => posicao(a.categoria) - posicao(b.categoria) || a.tipo.localeCompare(b.tipo)),
  }));
}

// ---------------------------------------------------------------------------
// Por conexão
// ---------------------------------------------------------------------------

interface Identificacao {
  id: string;
  nome: string | null;
  numero: string | null;
  numeroDaShift: boolean;
}

export type GastoComErro = Identificacao & { erro: string };
export type GastoLido = Identificacao & {
  erro?: undefined;
  moeda: string | null;
  custoDisponivel: boolean;
  incompleto: boolean;
  meses: GastoDoMes[];
};
export type GastoDaConexao = GastoComErro | GastoLido;

function mensagemDeErro(erro: unknown): string {
  if (erro instanceof ErroDosCustos || erro instanceof ErroDeDominio) return erro.message;
  console.error("[whatsapp] falha inesperada ao ler custos:", erro instanceof Error ? erro.name : typeof erro);
  return "Falha inesperada ao ler os custos deste número.";
}

async function gastoDe(executar: Executor, conexao: ConexaoWhatsApp, janela: Janela): Promise<GastoDaConexao> {
  const identificacao: Identificacao = {
    id: conexao.id, nome: conexao.nomeVerificado, numero: conexao.numeroExibicao, numeroDaShift: conexao.numeroDaShift,
  };
  try {
    let token: string;
    try {
      ({ token } = await executar((tx) => permissao(tx, conexao.id)));
    } catch (erro) {
      if (erro instanceof ErroDeDominio) throw erro;
      throw new ErroDosCustos("Não deu para abrir a permissão guardada deste número. Conecte o número de novo.");
    }
    const relatorio = await lerRelatorio(conexao.wabaId, token, janela);
    return {
      ...identificacao,
      moeda: relatorio.moeda,
      custoDisponivel: !relatorio.semCusto,
      incompleto: relatorio.incompleto,
      meses: resumirPorMes(relatorio.pontos, conexao.numeroExibicao, janela),
    };
  } catch (erro) {
    return { ...identificacao, erro: mensagemDeErro(erro) };
  }
}

/** Uma linha por número conectado. Um erro fica na linha do número e não derruba as outras. */
export async function gastosDasConexoes(executar: Executor, agora = new Date()): Promise<GastoDaConexao[]> {
  const conexoes = await executar(listarConexoes);
  const janela = janelaDeMeses(agora);
  return Promise.all(conexoes.map((conexao) => gastoDe(executar, conexao, janela)));
}

export async function gastoDaConexao(executar: Executor, id: string, agora = new Date()): Promise<GastoDaConexao | null> {
  const conexao = (await executar(listarConexoes)).find((c) => c.id === id);
  return conexao ? gastoDe(executar, conexao, janelaDeMeses(agora)) : null;
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

const decimal = (valor: number) => valor.toFixed(4).replace(".", ",");

/** Texto para planilha: entre aspas quando precisa e sem virar fórmula ao abrir no Excel. */
function texto(valor: string): string {
  const seguro = /^[=+\-@\t\r]/.test(valor) ? `'${valor}` : valor;
  return /[";\r\n]/.test(seguro) ? `"${seguro.replaceAll('"', '""')}"` : seguro;
}

/** O mês de um número, no formato do Excel em português (`;` e vírgula decimal). */
export function csvDoMes(gasto: GastoLido, mes: string): string {
  const dados = gasto.meses.find((m) => m.mes === mes);
  if (!dados) throw new ErroDeDominio("Mês fora dos últimos 12.");
  const numeroSemMais = (gasto.numero ?? "").replace(/^\+/, "");
  const custo = (valor: number) => (gasto.custoDisponivel ? decimal(valor) : "");
  const identificacao = [mes, texto(numeroSemMais), texto(gasto.nome ?? "")];
  const linhas = [
    ["Mês", "Número", "Nome", "Categoria", "Tipo de preço", "Mensagens", `Custo (${gasto.moeda ?? "moeda da conta"})`],
    ...dados.detalhes.map((d) => [
      ...identificacao, texto(NOMES_CATEGORIAS[d.categoria] ?? d.categoria), texto(NOMES_TIPOS[d.tipo] ?? d.tipo),
      String(d.mensagens), custo(d.custo),
    ]),
    [...identificacao, "Total", "", String(dados.mensagens), custo(dados.custo)],
  ];
  return linhas.map((linha) => linha.join(";")).join("\r\n") + "\r\n";
}
