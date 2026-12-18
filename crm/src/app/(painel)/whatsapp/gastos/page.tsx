import type { Metadata } from "next";
import Link from "next/link";

import { estilos } from "@/componentes/estilos";
import { Secao, Vazio } from "@/componentes/secao";
import { emTransacao } from "@/lib/banco";
import {
  FRANQUIA_SERVICO,
  NOMES_CATEGORIAS,
  gastosDasConexoes,
  janelaDeMeses,
} from "@/lib/gastos-whatsapp";
import type { GastoDoMes, GastoLido } from "@/lib/gastos-whatsapp";
import { exigirSessao } from "@/lib/sessao";

export const metadata: Metadata = { title: "Gastos do WhatsApp" };
export const dynamic = "force-dynamic";

function nomeDoMes(mes: string, longo = false): string {
  const [ano, numero] = mes.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", { month: longo ? "long" : "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(ano, numero - 1, 15)));
}

const inteiro = (n: number) => n.toLocaleString("pt-BR");

const dia = (segundos: number) =>
  new Date(segundos * 1000).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

/** Valor na moeda da conta. Fração de centavo aparece com quatro casas para não virar zero. */
function dinheiro(valor: number, moeda: string | null): string {
  const casas = valor > 0 && valor < 0.01 ? 4 : 2;
  const opcoes = { minimumFractionDigits: casas, maximumFractionDigits: casas };
  if (!moeda) return valor.toLocaleString("pt-BR", opcoes);
  try {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: moeda, ...opcoes }).format(valor);
  } catch {
    return `${moeda} ${valor.toLocaleString("pt-BR", opcoes)}`;
  }
}

const custo = (gasto: GastoLido, valor: number) => (gasto.custoDisponivel ? dinheiro(valor, gasto.moeda) : "—");

const linkCsv = (id: string, mes: string) => `/api/whatsapp/gastos?conexao=${id}&mes=${mes}`;

function Identificacao({ nome, numero, numeroDaShift }: { nome: string | null; numero: string | null; numeroDaShift: boolean }) {
  return (
    <span>
      <span className="font-medium">{nome ?? "Sem nome"}</span>{" "}
      <span className="whitespace-nowrap text-suave">{numero ?? ""}</span>
      {numeroDaShift && <span className="ml-2 rounded bg-destaque-fundo px-1.5 py-0.5 text-xs text-destaque">Shift</span>}
    </span>
  );
}

function Franquia({ dados }: { dados: GastoDoMes }) {
  if (dados.franquiaUsada === null) {
    return <p className="text-xs text-apagado">A franquia de 1.000 mensagens de serviço grátis começou em outubro de 2026.</p>;
  }
  const usada = Math.min(dados.franquiaUsada, FRANQUIA_SERVICO);
  const porcento = Math.round((usada / FRANQUIA_SERVICO) * 100);
  return (
    <div className="space-y-1.5">
      <p className="flex justify-between gap-2 text-sm">
        <span>Serviço grátis usado</span>
        <span className="font-mono">{inteiro(usada)} de {inteiro(FRANQUIA_SERVICO)}</span>
      </p>
      <div
        role="progressbar" aria-label="Mensagens de serviço grátis usadas no mês"
        aria-valuemin={0} aria-valuemax={FRANQUIA_SERVICO} aria-valuenow={usada}
        className="h-1.5 overflow-hidden rounded-full bg-superficie-2"
      >
        <div className={`h-full rounded-full ${porcento >= 100 ? "bg-perigo" : "bg-destaque"}`} style={{ width: `${porcento}%` }} />
      </div>
      {dados.servicoCobrado > 0 && (
        <p className="text-xs text-perigo">
          Passou da franquia: {inteiro(dados.servicoCobrado)} mensagens de serviço cobradas como utilidade.
        </p>
      )}
    </div>
  );
}

function DetalheDoNumero({ gasto, mes, meses }: { gasto: GastoLido; mes: string; meses: string[] }) {
  const dados = gasto.meses.find((m) => m.mes === mes)!;
  return (
    <article className="space-y-5 rounded-lg border border-linha bg-superficie p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <Identificacao nome={gasto.nome} numero={gasto.numero} numeroDaShift={gasto.numeroDaShift} />
        <span className="text-xs text-apagado">Moeda da conta: {gasto.moeda ?? "não informada"}</span>
      </header>

      {!gasto.custoDisponivel && (
        <p className="rounded-md bg-superficie-2 px-3 py-2 text-sm text-suave">
          A Meta não informa o custo desta conta (acontece quando ela usa o crédito de um parceiro). Aparecem só as mensagens.
        </p>
      )}
      {gasto.incompleto && (
        <p role="alert" className="text-sm text-perigo">A Meta mandou a resposta em partes; os números abaixo podem estar incompletos.</p>
      )}

      <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[28rem] text-sm">
              <caption className="pb-2 text-left text-xs text-apagado">
                {nomeDoMes(mes, true)} por categoria{dados.desde !== null && ` · desde ${dia(dados.desde)} (a Meta guarda só um ano)`}
              </caption>
              <thead className="text-left text-xs text-apagado">
                <tr className="border-b border-linha">
                  <th scope="col" className="py-1.5 font-normal">Categoria</th>
                  <th scope="col" className="py-1.5 text-right font-normal">Mensagens</th>
                  <th scope="col" className="py-1.5 text-right font-normal">Grátis</th>
                  <th scope="col" className="py-1.5 text-right font-normal">Cobradas</th>
                  <th scope="col" className="py-1.5 text-right font-normal">Custo</th>
                </tr>
              </thead>
              <tbody>
                {dados.categorias.length === 0 && (
                  <tr><td colSpan={5} className="py-3 text-apagado">Nenhuma mensagem entregue neste mês.</td></tr>
                )}
                {dados.categorias.map((c) => (
                  <tr key={c.categoria} className="border-b border-linha/60">
                    <th scope="row" className="py-1.5 text-left font-normal">{NOMES_CATEGORIAS[c.categoria] ?? c.categoria}</th>
                    <td className="py-1.5 text-right font-mono">{inteiro(c.mensagens)}</td>
                    <td className="py-1.5 text-right font-mono text-suave">{inteiro(c.gratis)}</td>
                    <td className="py-1.5 text-right font-mono">{inteiro(c.cobradas)}</td>
                    <td className="py-1.5 text-right font-mono">{custo(gasto, c.custo)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" className="pt-2 text-left">Total do mês</th>
                  <td className="pt-2 text-right font-mono">{inteiro(dados.mensagens)}</td>
                  <td colSpan={2} />
                  <td className="pt-2 text-right font-mono font-medium">{custo(gasto, dados.custo)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <Franquia dados={dados} />
          {dados.outrosNumeros.mensagens > 0 && (
            <p className="text-xs text-apagado">
              A mesma conta tem outros números: {inteiro(dados.outrosNumeros.mensagens)} mensagens
              {gasto.custoDisponivel && `, ${dinheiro(dados.outrosNumeros.custo, gasto.moeda)}`} neste mês, fora do total acima.
            </p>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="pb-2 text-left text-xs text-apagado">Últimos 12 meses</caption>
            <thead className="sr-only">
              <tr><th scope="col">Mês</th><th scope="col">Mensagens</th><th scope="col">Custo</th></tr>
            </thead>
            <tbody>
              {gasto.meses.map((m) => (
                <tr key={m.mes} className={`border-b border-linha/60 ${m.mes === mes ? "text-texto" : "text-suave"}`}>
                  <th scope="row" className="py-1 text-left font-normal">
                    <Link href={`/whatsapp/gastos?mes=${m.mes}`} aria-current={m.mes === mes ? "page" : undefined}
                      className={m.mes === mes ? "font-medium" : "hover:text-texto"}>
                      {nomeDoMes(m.mes)}{m.mes === meses[0] && " · até hoje"}
                    </Link>
                  </th>
                  <td className="py-1 text-right font-mono">{inteiro(m.mensagens)}</td>
                  <td className="py-1 text-right font-mono">{custo(gasto, m.custo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </article>
  );
}

export default async function GastosWhatsApp({ searchParams }: PageProps<"/whatsapp/gastos">) {
  await exigirSessao();
  const { mes: pedido } = await searchParams;
  const agora = new Date();
  const { meses } = janelaDeMeses(agora);
  const mes = typeof pedido === "string" && meses.includes(pedido) ? pedido : meses[0];
  const gastos = await gastosDasConexoes(emTransacao, agora);
  const lidos = gastos.filter((g): g is GastoLido => g.erro === undefined);

  return (
    <div className="max-w-5xl space-y-8">
      <header>
        <p className="text-sm text-apagado">
          <Link href="/whatsapp" className="hover:text-texto">WhatsApp</Link>
          <span aria-hidden> / </span>
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Gastos do WhatsApp</h1>
        <p className="mt-1 text-sm text-suave">
          Quanto a Meta cobra de cada número conectado, mês a mês. O valor é o aproximado que ela informa, na moeda da
          conta de cada cliente; a fatura da Meta é a referência final. Mensagem recebida não é cobrada. Desde outubro de
          2026, cada número tem {inteiro(FRANQUIA_SERVICO)} mensagens de serviço grátis por mês; depois disso, o serviço
          custa o mesmo que utilidade.
        </p>
      </header>

      <nav aria-label="Mês" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex min-w-max gap-1.5">
          {meses.map((m) => (
            <li key={m}>
              <Link
                href={`/whatsapp/gastos?mes=${m}`}
                aria-current={m === mes ? "page" : undefined}
                className={`inline-flex rounded-md border px-3 py-1.5 text-sm transition-colors ${
                  m === mes ? "border-destaque bg-destaque-fundo text-texto" : "border-linha text-suave hover:border-linha-forte hover:text-texto"
                }`}
              >
                {nomeDoMes(m)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <Secao titulo={`${nomeDoMes(mes, true)}${mes === meses[0] ? ", até hoje" : ""}`} contagem={gastos.length}>
        {gastos.length === 0 ? (
          <Vazio>
            Nenhum número conectado. Conecte em <Link href="/whatsapp/conectar" className="text-texto underline">Conectar números</Link>.
          </Vazio>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-linha bg-superficie">
            <table className="w-full min-w-[36rem] text-sm">
              <thead className="bg-superficie-2 text-left text-xs text-apagado">
                <tr>
                  <th scope="col" className="px-3 py-2 font-normal">Número</th>
                  <th scope="col" className="px-3 py-2 text-right font-normal">Mensagens</th>
                  <th scope="col" className="px-3 py-2 text-right font-normal">Serviço grátis</th>
                  <th scope="col" className="px-3 py-2 text-right font-normal">Total do mês</th>
                  <th scope="col" className="px-3 py-2"><span className="sr-only">Exportar</span></th>
                </tr>
              </thead>
              <tbody>
                {gastos.map((g) => {
                  const dados = g.erro === undefined ? g.meses.find((m) => m.mes === mes)! : null;
                  return (
                    <tr key={g.id} className="border-t border-linha align-top">
                      <th scope="row" className="px-3 py-2.5 text-left font-normal">
                        <Identificacao nome={g.nome} numero={g.numero} numeroDaShift={g.numeroDaShift} />
                      </th>
                      {g.erro !== undefined || !dados ? (
                        <td colSpan={4} role="alert" className="px-3 py-2.5 text-perigo">{g.erro}</td>
                      ) : (
                        <>
                          <td className="px-3 py-2.5 text-right font-mono">{inteiro(dados.mensagens)}</td>
                          <td className="px-3 py-2.5 text-right font-mono">
                            {dados.franquiaUsada !== null
                              ? `${inteiro(Math.min(dados.franquiaUsada, FRANQUIA_SERVICO))} / ${inteiro(FRANQUIA_SERVICO)}`
                              : "—"}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-medium">{custo(g, dados.custo)}</td>
                          <td className="px-3 py-2.5 text-right">
                            <a href={linkCsv(g.id, mes)} download className={estilos.fantasma}>CSV</a>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Secao>

      {lidos.map((g) => <DetalheDoNumero key={g.id} gasto={g} mes={mes} meses={meses} />)}
    </div>
  );
}
