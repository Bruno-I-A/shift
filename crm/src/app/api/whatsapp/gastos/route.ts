import * as z from "zod";

import { emTransacao } from "@/lib/banco";
import { csvDoMes, gastoDaConexao, janelaDeMeses } from "@/lib/gastos-whatsapp";
import { temSessao } from "@/lib/sessao";

export const runtime = "nodejs";

const pedidoCsv = z.object({
  conexao: z.uuid(),
  mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});

const texto = (mensagem: string, status: number) =>
  new Response(mensagem, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });

/** CSV do mês de um número, para repassar ao dono. Só lê: nada muda na Meta nem no banco. */
export async function GET(pedido: Request): Promise<Response> {
  if (!(await temSessao())) return new Response(null, { status: 401 });
  const busca = new URL(pedido.url).searchParams;
  const lido = pedidoCsv.safeParse({ conexao: busca.get("conexao"), mes: busca.get("mes") });
  if (!lido.success) return texto("Pedido inválido.", 400);

  const agora = new Date();
  if (!janelaDeMeses(agora).meses.includes(lido.data.mes)) return texto("Só os últimos 12 meses.", 400);
  const gasto = await gastoDaConexao(emTransacao, lido.data.conexao, agora);
  if (!gasto) return texto("Conexão não encontrada.", 404);
  if (gasto.erro !== undefined) return texto(gasto.erro, 502);

  const numero = (gasto.numero ?? "").replace(/\D/g, "") || gasto.id.slice(0, 8);
  // O BOM faz o Excel abrir em UTF-8, com os acentos certos.
  return new Response(`﻿${csvDoMes(gasto, lido.data.mes)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="gastos-whatsapp-${numero}-${lido.data.mes}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
