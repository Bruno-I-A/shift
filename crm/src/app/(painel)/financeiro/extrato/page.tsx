import type { Metadata } from "next";
import Link from "next/link";

import { estilos } from "@/componentes/estilos";
import { emTransacao } from "@/lib/banco";
import { baseParaConciliar } from "@/lib/financeiro";
import { exigirSessao } from "@/lib/sessao";

import { ImportadorDeExtrato } from "./importador";

export const metadata: Metadata = { title: "Importar extrato" };

export default async function Extrato() {
  await exigirSessao();
  const { lancamentos, clientes, chaves } = await emTransacao(baseParaConciliar);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight">Importar extrato</h1>
          <p className="mt-1 text-sm text-apagado">
            O arquivo OFX é lido aqui no navegador e não é enviado. Só as linhas que você marcar vão para o financeiro.
          </p>
        </div>
        <Link href="/financeiro" className={estilos.fantasma}>Voltar ao financeiro</Link>
      </header>
      <ImportadorDeExtrato
        base={{
          clientes, chaves,
          lancamentos: lancamentos.map(({ id, tipo, valorCentavos, descricao, cliente, data, situacao }) => (
            { id, tipo, valorCentavos, descricao, cliente, data, situacao }
          )),
        }}
      />
    </div>
  );
}
