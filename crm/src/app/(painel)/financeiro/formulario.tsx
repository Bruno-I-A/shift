"use client";

import { useActionState } from "react";

import { lancarNoFinanceiro } from "@/app/acoes";
import { estilos } from "@/componentes/estilos";

export function FormularioLancamento({ hoje }: { hoje: string }) {
  const [estado, lancar, pendente] = useActionState(lancarNoFinanceiro, undefined);
  const v = estado?.erro ? estado.valores ?? {} : {};

  return (
    <form action={lancar} className="grid gap-3 rounded-lg border border-linha bg-superficie p-4 sm:grid-cols-6">
      <label className="space-y-1 sm:col-span-1">
        <span className="block text-xs text-suave">Tipo</span>
        <select name="tipo" defaultValue={v.tipo ?? "entrada"} className={estilos.campo}>
          <option value="entrada">Entrada</option>
          <option value="saida">Saída</option>
        </select>
      </label>
      <label className="space-y-1 sm:col-span-1">
        <span className="block text-xs text-suave">Valor (R$)</span>
        <input name="valor" required inputMode="decimal" placeholder="3.500,00" defaultValue={v.valor} className={estilos.campo} />
      </label>
      <label className="space-y-1 sm:col-span-2">
        <span className="block text-xs text-suave">Descrição</span>
        <input name="descricao" required maxLength={200} placeholder="Mensalidade" defaultValue={v.descricao} className={estilos.campo} />
      </label>
      <label className="space-y-1 sm:col-span-2">
        <span className="block text-xs text-suave">Cliente ou fornecedor</span>
        <input name="cliente" maxLength={120} placeholder="Guilda" defaultValue={v.cliente} className={estilos.campo} />
      </label>
      <label className="space-y-1 sm:col-span-1">
        <span className="block text-xs text-suave">Categoria</span>
        <input name="categoria" maxLength={60} placeholder="mensalidade" defaultValue={v.categoria} className={estilos.campo} />
      </label>
      <label className="space-y-1 sm:col-span-1">
        <span className="block text-xs text-suave">Data</span>
        <input type="date" name="data" defaultValue={v.data ?? hoje} className={estilos.campo} />
      </label>
      <label className="space-y-1 sm:col-span-1">
        <span className="block text-xs text-suave">Competência</span>
        <input type="month" name="competencia" defaultValue={v.competencia} className={estilos.campo} />
      </label>
      <label className="space-y-1 sm:col-span-1">
        <span className="block text-xs text-suave">Situação</span>
        <select name="situacao" defaultValue={v.situacao ?? "realizado"} className={estilos.campo}>
          <option value="realizado">Já aconteceu</option>
          <option value="previsto">Previsto</option>
        </select>
      </label>
      <label className="flex items-center gap-2 self-end pb-2 text-sm text-suave sm:col-span-1">
        <input type="checkbox" name="recorrente" value="sim" defaultChecked={v.recorrente === "sim"} />
        Recorrente
      </label>
      <div className="flex items-center gap-3 self-end sm:col-span-1">
        <button type="submit" disabled={pendente} className={`${estilos.primario} disabled:opacity-60`}>
          Lançar
        </button>
      </div>
      {estado?.erro && <p role="alert" className="text-sm text-perigo sm:col-span-6">{estado.erro}</p>}
      {estado?.ok && <p role="status" className="text-sm text-suave sm:col-span-6">{estado.ok}</p>}
    </form>
  );
}
