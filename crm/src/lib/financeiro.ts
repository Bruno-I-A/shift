/**
 * Regra de negócio do financeiro da Shift. A tela, o MCP e o WhatsApp do Bruno
 * chamam estas funções; nenhum deles grava lançamento por conta própria.
 */
import * as z from "zod";

import type { Consulta } from "./consulta";
import { ErroDeDominio } from "./dominio";

const FUSO = "America/Sao_Paulo";

export type Origem = "whatsapp" | "painel" | "agente" | "extrato";

export interface Lancamento {
  id: string;
  tipo: "entrada" | "saida";
  valorCentavos: number;
  descricao: string;
  cliente: string | null;
  categoria: string;
  recorrente: boolean;
  competencia: string; // AAAA-MM
  data: string; // AAAA-MM-DD
  situacao: "realizado" | "previsto";
  origem: Origem;
  criadoPor: string;
  criadoEm: Date;
}

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(`${v}T12:00:00Z`)), "Data inválida.");
const mesIso = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mês no formato AAAA-MM.");

export const esquemaLancamento = z.object({
  tipo: z.enum(["entrada", "saida"]),
  valorCentavos: z.number().int("Valor em centavos inteiros.").positive("O valor precisa ser maior que zero.").max(100_000_000_000),
  descricao: z.string().trim().min(1, "Diga do que é o lançamento.").max(200),
  cliente: z.string().trim().max(120).optional().transform((v) => v || null),
  categoria: z.string().trim().max(60).optional().transform((v) => (v || "outros").toLowerCase()),
  recorrente: z.boolean().default(false),
  /** Sem competência, vale o mês da data. */
  competencia: mesIso.optional(),
  data: dataIso.optional(),
  situacao: z.enum(["realizado", "previsto"]).default("realizado"),
});
export type NovoLancamento = z.input<typeof esquemaLancamento>;

/** Hoje no fuso de Brasília, AAAA-MM-DD. */
export function hoje(agora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}

export function mesAtual(agora = new Date()): string {
  return hoje(agora).slice(0, 7);
}

export function validarMes(mes: string | undefined, agora = new Date()): string {
  return mes && mesIso.safeParse(mes).success ? mes : mesAtual(agora);
}

/** 350000 → "R$ 3.500,00". */
export function reais(centavos: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(centavos / 100).replace(/ /g, " ");
}

/** "3.500,50", "3500.5", "3500" → centavos. Devolve null se não for um valor. */
export function centavosDe(texto: string): number | null {
  const limpo = texto.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(limpo)) return null;
  const normal = /,\d{1,2}$/.test(limpo) || /^\d{1,3}(\.\d{3})+$/.test(limpo)
    ? limpo.replace(/\./g, "").replace(",", ".")
    : limpo.replace(",", ".");
  const valor = Math.round(Number(normal) * 100);
  return Number.isSafeInteger(valor) && valor > 0 ? valor : null;
}

const nomeDoMes = (mes: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${mes}-15T12:00:00Z`));
export const mesPorExtenso = nomeDoMes;

interface Linha {
  id: string; tipo: "entrada" | "saida"; valor_centavos: string; descricao: string; cliente: string | null;
  categoria: string; recorrente: boolean; competencia: string; data: string; situacao: "realizado" | "previsto";
  origem: Origem; criado_por: string; criado_em: Date;
}

const COLUNAS = `id, tipo, valor_centavos::text, descricao, cliente, categoria, recorrente,
  to_char(competencia, 'YYYY-MM') as competencia, to_char(data, 'YYYY-MM-DD') as data,
  situacao, origem, criado_por, criado_em`;

function paraLancamento(l: Linha): Lancamento {
  return {
    id: l.id, tipo: l.tipo, valorCentavos: Number(l.valor_centavos), descricao: l.descricao, cliente: l.cliente,
    categoria: l.categoria, recorrente: l.recorrente, competencia: l.competencia, data: l.data, situacao: l.situacao,
    origem: l.origem, criadoPor: l.criado_por, criadoEm: l.criado_em,
  };
}

export async function registrarLancamento(tx: Consulta, entrada: NovoLancamento, origem: Origem, ator: string): Promise<Lancamento> {
  const d = esquemaLancamento.parse(entrada);
  const data = d.data ?? hoje();
  const competencia = d.competencia ?? data.slice(0, 7);
  const { rows } = await tx.query<Linha>(
    `insert into crm.lancamento (tipo, valor_centavos, descricao, cliente, categoria, recorrente, competencia, data, situacao, origem, criado_por)
     values ($1, $2, $3, $4, $5, $6, ($7 || '-01')::date, $8::date, $9, $10, $11)
     returning ${COLUNAS}`,
    [d.tipo, d.valorCentavos, d.descricao, d.cliente, d.categoria, d.recorrente, competencia, data, d.situacao, origem, ator],
  );
  return paraLancamento(rows[0]);
}

export async function listarLancamentos(tx: Consulta, mes: string): Promise<Lancamento[]> {
  const { rows } = await tx.query<Linha>(
    `select ${COLUNAS} from crm.lancamento
      where excluido_em is null and competencia = ($1 || '-01')::date
      order by data desc, criado_em desc`,
    [mesIso.parse(mes)],
  );
  return rows.map(paraLancamento);
}

export interface ResumoDoMes {
  mes: string;
  entradas: number; // realizadas
  saidas: number; // realizadas
  resultado: number;
  recorrente: number; // entradas recorrentes do mês, realizadas ou previstas
  aReceber: number; // entradas previstas
  aPagar: number; // saídas previstas
  porCliente: { cliente: string; recebido: number; aReceber: number }[];
}

export async function resumoDoMes(tx: Consulta, mes: string): Promise<ResumoDoMes> {
  const lista = await listarLancamentos(tx, mes);
  const soma = (filtro: (l: Lancamento) => boolean) => lista.filter(filtro).reduce((t, l) => t + l.valorCentavos, 0);
  const entradas = soma((l) => l.tipo === "entrada" && l.situacao === "realizado");
  const saidas = soma((l) => l.tipo === "saida" && l.situacao === "realizado");
  const clientes = new Map<string, { recebido: number; aReceber: number }>();
  for (const l of lista) {
    if (l.tipo !== "entrada" || !l.cliente) continue;
    const c = clientes.get(l.cliente) ?? { recebido: 0, aReceber: 0 };
    if (l.situacao === "realizado") c.recebido += l.valorCentavos; else c.aReceber += l.valorCentavos;
    clientes.set(l.cliente, c);
  }
  return {
    mes, entradas, saidas, resultado: entradas - saidas,
    recorrente: soma((l) => l.tipo === "entrada" && l.recorrente),
    aReceber: soma((l) => l.tipo === "entrada" && l.situacao === "previsto"),
    aPagar: soma((l) => l.tipo === "saida" && l.situacao === "previsto"),
    porCliente: [...clientes].map(([cliente, v]) => ({ cliente, ...v })).sort((a, b) => b.recebido + b.aReceber - (a.recebido + a.aReceber)),
  };
}

/** Desfaz o último lançamento feito pelo WhatsApp nas últimas 24 horas. */
export async function desfazerUltimo(tx: Consulta, origem: Origem): Promise<Lancamento | null> {
  const { rows } = await tx.query<Linha>(
    `update crm.lancamento set excluido_em = now()
      where id = (select id from crm.lancamento
                   where excluido_em is null and origem = $1 and criado_em > now() - interval '24 hours'
                   order by criado_em desc limit 1)
      returning ${COLUNAS}`,
    [origem],
  );
  return rows[0] ? paraLancamento(rows[0]) : null;
}

export async function excluirLancamento(tx: Consulta, id: string): Promise<void> {
  const { rows } = await tx.query(`update crm.lancamento set excluido_em = now() where id = $1 and excluido_em is null returning id`, [z.uuid().parse(id)]);
  if (!rows.length) throw new ErroDeDominio("Lançamento não encontrado.");
}

/** Previsto que entrou (ou saiu): vira realizado com a data de hoje. */
export async function marcarRealizado(tx: Consulta, id: string): Promise<Lancamento> {
  const { rows } = await tx.query<Linha>(
    `update crm.lancamento set situacao = 'realizado', data = $2::date
      where id = $1 and excluido_em is null and situacao = 'previsto' returning ${COLUNAS}`,
    [z.uuid().parse(id), hoje()],
  );
  if (!rows[0]) throw new ErroDeDominio("Lançamento previsto não encontrado.");
  return paraLancamento(rows[0]);
}

// ---------------------------------------------------------------------------
// Extrato bancário

/** O que a tela precisa para comparar o extrato no navegador. */
export async function baseParaConciliar(tx: Consulta): Promise<{ lancamentos: Lancamento[]; clientes: string[]; chaves: string[] }> {
  const abertos = await tx.query<Linha>(
    `select ${COLUNAS} from crm.lancamento where excluido_em is null and banco_chave is null order by data desc, criado_em desc`,
  );
  const clientes = await tx.query<{ nome: string }>(
    `select nome from crm.cliente union select cliente from crm.lancamento where cliente is not null and tipo = 'entrada' and excluido_em is null order by 1`,
  );
  const chaves = await tx.query<{ banco_chave: string }>(
    `select banco_chave from crm.lancamento where banco_chave is not null and excluido_em is null`,
  );
  return { lancamentos: abertos.rows.map(paraLancamento), clientes: clientes.rows.map((c) => c.nome), chaves: chaves.rows.map((c) => c.banco_chave) };
}

const linhaDoExtrato = {
  chave: z.string().regex(/^[0-9a-f]{64}$/),
  tipo: z.enum(["entrada", "saida"]),
  valorCentavos: z.number().int().positive().max(100_000_000_000),
  data: dataIso,
};
export const esquemaExtrato = z.array(z.discriminatedUnion("acao", [
  z.object({ ...linhaDoExtrato, acao: z.literal("casar"), lancamentoId: z.uuid() }),
  z.object({
    ...linhaDoExtrato, acao: z.literal("novo"),
    descricao: z.string().trim().min(1, "Diga do que é cada lançamento marcado.").max(200),
    cliente: z.string().trim().max(120).optional(),
    categoria: z.string().trim().max(60).optional(),
    recorrente: z.boolean().default(false),
  }),
])).min(1, "Marque ao menos uma linha.").max(500, "Até 500 linhas por vez.");
export type ItemDoExtrato = z.input<typeof esquemaExtrato>[number];

/**
 * Grava as linhas marcadas, tudo ou nada. `casar` liga a linha a um lançamento
 * que já existe (o previsto vira realizado na data do banco), sem somar de novo.
 */
export async function importarExtrato(tx: Consulta, itens: ItemDoExtrato[], ator: string): Promise<{ novos: number; casados: number; repetidos: number }> {
  const total = { novos: 0, casados: 0, repetidos: 0 };
  for (const i of esquemaExtrato.parse(itens)) {
    const { rows: ja } = await tx.query(`select 1 from crm.lancamento where banco_chave = $1 and excluido_em is null`, [i.chave]);
    if (ja.length) { total.repetidos++; continue; }
    if (i.acao === "novo") {
      const novo = await registrarLancamento(tx, i, "extrato", ator);
      await tx.query(`update crm.lancamento set banco_chave = $2 where id = $1`, [novo.id, i.chave]);
      total.novos++;
      continue;
    }
    const { rows } = await tx.query(
      `update crm.lancamento set banco_chave = $2, situacao = 'realizado', data = $3::date
        where id = $1 and tipo = $4 and valor_centavos = $5 and banco_chave is null and excluido_em is null returning id`,
      [i.lancamentoId, i.chave, i.data, i.tipo, i.valorCentavos],
    );
    if (!rows.length) throw new ErroDeDominio("Um lançamento mudou enquanto você conferia. Nada foi gravado; abra o extrato de novo.");
    total.casados++;
  }
  return total;
}

// ---------------------------------------------------------------------------
// Mensagens do WhatsApp do Bruno

/** Grava a mensagem antes de processar. Devolve false se ela já tinha chegado. */
export async function receberMensagemFinanceira(tx: Consulta, id: string, texto: string): Promise<boolean> {
  const { rows } = await tx.query(
    `insert into crm.mensagem_financeira (id, texto) values ($1, $2) on conflict (id) do nothing returning id`,
    [id, texto.slice(0, 4000)],
  );
  return rows.length > 0;
}

export async function concluirMensagemFinanceira(tx: Consulta, id: string, ok: boolean): Promise<void> {
  await tx.query(
    `update crm.mensagem_financeira set estado = $2, texto = null, processada_em = now() where id = $1`,
    [id, ok ? "processada" : "falhou"],
  );
}

/** A confirmação que volta para o WhatsApp. Montada aqui, nunca pela IA. */
export function descreverLancamento(l: Lancamento): string {
  const sinal = l.tipo === "entrada" ? "+" : "−";
  const partes = [`${sinal}${reais(l.valorCentavos)}`, l.descricao];
  if (l.cliente) partes.push(l.cliente);
  if (l.recorrente) partes.push("recorrente");
  partes.push(l.situacao === "previsto" ? `previsto para ${l.data.split("-").reverse().join("/")}` : `competência ${l.competencia.split("-").reverse().join("/")}`);
  return partes.join(" · ");
}

export function descreverResumo(r: ResumoDoMes): string {
  const linhas = [
    `${mesPorExtenso(r.mes)}`,
    `Entrou: ${reais(r.entradas)}`,
    `Saiu: ${reais(r.saidas)}`,
    `Resultado: ${reais(r.resultado)}`,
    `Recorrente no mês: ${reais(r.recorrente)}`,
  ];
  if (r.aReceber) linhas.push(`A receber: ${reais(r.aReceber)}`);
  if (r.aPagar) linhas.push(`A pagar: ${reais(r.aPagar)}`);
  const pendentes = r.porCliente.filter((c) => c.aReceber > 0);
  if (pendentes.length) linhas.push("", "Falta receber de:", ...pendentes.slice(0, 10).map((c) => `• ${c.cliente}: ${reais(c.aReceber)}`));
  return linhas.join("\n");
}
