import type { Metadata } from "next";
import Link from "next/link";

import { excluirLancamento, marcarLancamentoRealizado } from "@/app/acoes";
import { BotaoAcao } from "@/componentes/botao-acao";
import { estilos } from "@/componentes/estilos";
import { Secao, Vazio } from "@/componentes/secao";
import { emTransacao } from "@/lib/banco";
import { hoje, listarLancamentos, mesPorExtenso, reais, resumoDoMes, validarMes } from "@/lib/financeiro";
import { exigirSessao } from "@/lib/sessao";

import { FormularioLancamento } from "./formulario";

export const metadata: Metadata = { title: "Financeiro" };

function deslocar(mes: string, meses: number): string {
  const [ano, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(ano, m - 1 + meses, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function Cartao({ rotulo, valor, destaque }: { rotulo: string; valor: number; destaque?: boolean }) {
  return (
    <div className="rounded-lg border border-linha bg-superficie p-4">
      <p className="text-sm text-suave">{rotulo}</p>
      <p className={`mt-1 font-mono text-xl font-medium ${destaque ? (valor < 0 ? "text-perigo" : "text-sucesso") : "text-texto"}`}>{reais(valor)}</p>
    </div>
  );
}

export default async function Financeiro({ searchParams }: PageProps<"/financeiro">) {
  await exigirSessao();
  const { mes: pedido } = await searchParams;
  const mes = validarMes(typeof pedido === "string" ? pedido : undefined);
  const [resumo, lancamentos] = await emTransacao((tx) => Promise.all([resumoDoMes(tx, mes), listarLancamentos(tx, mes)]));

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Financeiro</h1>
          <p className="mt-1 text-sm text-apagado">
            O caixa da Shift. Lance por aqui ou mande uma mensagem do seu WhatsApp para o número da Shift.
          </p>
        </div>
        <nav aria-label="Mês" className="flex items-center gap-2 text-sm">
          <Link href={`/financeiro?mes=${deslocar(mes, -1)}`} className={estilos.fantasma} aria-label="Mês anterior">←</Link>
          <span className="min-w-36 text-center first-letter:uppercase">{mesPorExtenso(mes)}</span>
          <Link href={`/financeiro?mes=${deslocar(mes, 1)}`} className={estilos.fantasma} aria-label="Próximo mês">→</Link>
        </nav>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Cartao rotulo="Entrou" valor={resumo.entradas} />
        <Cartao rotulo="Saiu" valor={resumo.saidas} />
        <Cartao rotulo="Resultado" valor={resumo.resultado} destaque />
        <Cartao rotulo="Recorrente no mês" valor={resumo.recorrente} />
        <Cartao rotulo="A receber" valor={resumo.aReceber} />
      </div>

      <div className="flex flex-wrap items-start gap-3">
        {/* O formulário fica recolhido para os lançamentos aparecerem sem rolar. */}
        <details className="group open:w-full">
          <summary className={`${estilos.primario} cursor-pointer list-none`}>Novo lançamento</summary>
          <div className="mt-3">
            <FormularioLancamento hoje={hoje()} />
          </div>
        </details>
        <Link href="/financeiro/extrato" className={estilos.secundario}>Importar extrato</Link>
      </div>

      <div className={resumo.porCliente.length > 0 ? "grid gap-8 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" : ""}>
      <Secao titulo="Lançamentos" contagem={lancamentos.length}>
        {lancamentos.length === 0 ? (
          <Vazio>Nada lançado em {mesPorExtenso(mes)}.</Vazio>
        ) : (
          <ul className="divide-y divide-linha rounded-lg border border-linha bg-superficie">
            {lancamentos.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
                <span className={`w-32 shrink-0 font-mono ${l.tipo === "entrada" ? "text-sucesso" : "text-perigo"}`}>
                  {l.tipo === "entrada" ? "+" : "−"}{reais(l.valorCentavos)}
                </span>
                <span className="min-w-0 flex-1 basis-48 break-words">
                  {l.descricao}
                  {l.cliente && <span className="text-suave"> · {l.cliente}</span>}
                  <span className="block text-xs text-apagado">
                    {l.data.split("-").reverse().join("/")} · {l.categoria}
                    {l.recorrente && " · recorrente"}
                    {l.situacao === "previsto" && " · previsto"}
                    {l.origem === "whatsapp" && " · pelo WhatsApp"}
                    {l.origem === "extrato" && " · do extrato"}
                  </span>
                </span>
                <span className="flex items-center gap-1">
                  {l.situacao === "previsto" && (
                    <BotaoAcao acao={marcarLancamentoRealizado.bind(null, l.id)} className={estilos.fantasma}>
                      {l.tipo === "entrada" ? "Recebido" : "Pago"}
                    </BotaoAcao>
                  )}
                  <BotaoAcao acao={excluirLancamento.bind(null, l.id)} className={estilos.perigo} confirmar="Excluir este lançamento?">
                    Excluir
                  </BotaoAcao>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Secao>

      {resumo.porCliente.length > 0 && (
        <Secao titulo="Por cliente" contagem={resumo.porCliente.length}>
          <ul className="divide-y divide-linha rounded-lg border border-linha bg-superficie">
            {resumo.porCliente.map((c) => (
              <li key={c.cliente} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                <span>{c.cliente}</span>
                <span className="font-mono text-suave">
                  {reais(c.recebido)}
                  {c.aReceber > 0 && <span className="ml-3 text-destaque">+ {reais(c.aReceber)} a receber</span>}
                </span>
              </li>
            ))}
          </ul>
        </Secao>
      )}
      </div>
    </div>
  );
}
