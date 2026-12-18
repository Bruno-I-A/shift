"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

const ITENS = [
  { href: "/", rotulo: "Hoje" },
  { href: "/projetos", rotulo: "Projetos" },
  { href: "/leads", rotulo: "Leads" },
  { href: "/whatsapp", rotulo: "WhatsApp" },
  { href: "/instagram", rotulo: "Instagram" },
  { href: "/financeiro", rotulo: "Financeiro" },
  { href: "/agentes", rotulo: "Agentes" },
];

function Contador({ n, rotulo }: { n: number; rotulo: string }) {
  if (n <= 0) return null;
  return (
    <span className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-destaque px-1.5 text-xs font-medium text-fundo">
      {n}
      <span className="sr-only"> {rotulo}</span>
    </span>
  );
}

export function Navegacao({
  pendentes,
  leadsNovos,
  publicacoes,
}: {
  pendentes: number;
  leadsNovos: number;
  publicacoes: number;
}) {
  const caminho = usePathname();
  const barra = useRef<HTMLElement>(null);
  // No celular o menu rola para o lado: traz a tela atual para dentro da vista.
  useEffect(() => {
    const menu = barra.current;
    const atual = menu?.querySelector<HTMLElement>('[aria-current="page"]');
    if (menu && atual) menu.scrollLeft = atual.offsetLeft - (menu.clientWidth - atual.offsetWidth) / 2;
  }, [caminho]);
  const ativo = (href: string) => (href === "/" ? caminho === "/" : caminho.startsWith(href));

  return (
    <nav ref={barra} aria-label="Principal" className="relative flex [scrollbar-width:none] min-w-0 items-center gap-0.5 overflow-x-auto lg:flex-col lg:items-stretch lg:gap-1 lg:overflow-visible">
      {ITENS.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={ativo(item.href) ? "page" : undefined}
          className={`relative flex shrink-0 items-center justify-between rounded-md px-2.5 py-2 text-sm transition-colors lg:px-3 ${
            ativo(item.href) ? "bg-superficie-2 font-medium text-texto" : "text-suave hover:bg-superficie-2 hover:text-texto"
          }`}
        >
          {item.rotulo}
          {item.href === "/" && <Contador n={pendentes} rotulo="esperando você" />}
          {item.href === "/leads" && <Contador n={leadsNovos} rotulo="novos" />}
          {item.href === "/instagram" && <Contador n={publicacoes} rotulo="esperando aprovação" />}
        </Link>
      ))}
    </nav>
  );
}
