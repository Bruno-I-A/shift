import { cookies } from "next/headers";
import Link from "next/link";

import { sair } from "@/app/acoes";
import { BotaoTema } from "@/componentes/botao-tema";
import { Marca } from "@/componentes/marca";
import { Navegacao } from "@/componentes/navegacao";
import { emTransacao } from "@/lib/banco";
import { exigirSessao } from "@/lib/sessao";
import { COOKIE_TEMA, lerTema } from "@/lib/tema";

export default async function LayoutPainel({ children }: LayoutProps<"/">) {
  await exigirSessao();
  const { rows } = await emTransacao((tx) =>
    tx.query<{ propostas: number; leads: number; publicacoes: number }>(
      `select (select count(*)::int from crm.proposta_etapa where decisao is null) as propostas,
              (select count(*)::int from crm.lead where etapa = 'novo') as leads,
              (select count(*)::int from crm.publicacao where estado = 'aguardando_aprovacao') as publicacoes`,
    ),
  );

  return (
    <div className="min-h-screen lg:flex">
      {/* Uma barra só: no topo no celular, na lateral no computador. Escura nos dois temas. */}
      <header
        data-theme="escuro"
        className="sticky top-0 z-10 flex h-14 items-center gap-1 border-b border-linha bg-fundo px-3 text-texto lg:h-dvh lg:w-56 lg:shrink-0 lg:flex-col lg:items-stretch lg:gap-6 lg:border-r lg:border-b-0 lg:p-4"
      >
        <Link href="/" aria-label="Shift CRM, início" className="hidden px-2 pt-1 lg:block">
          <Marca />
        </Link>
        <Navegacao
          pendentes={rows[0]?.propostas ?? 0}
          leadsNovos={rows[0]?.leads ?? 0}
          publicacoes={rows[0]?.publicacoes ?? 0}
        />
        <div className="ml-auto flex shrink-0 items-center lg:mt-auto lg:ml-0 lg:flex-col lg:items-stretch">
          <BotaoTema inicial={lerTema((await cookies()).get(COOKIE_TEMA)?.value)} />
          <form action={sair}>
            <button
              type="submit"
              className="rounded-md px-2 py-2 text-left text-sm text-suave transition-colors hover:bg-superficie-2 hover:text-texto lg:w-full lg:px-3"
            >
              Sair
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl min-w-0 flex-1 px-4 py-8 sm:px-6 lg:px-8">{children}</main>
    </div>
  );
}
