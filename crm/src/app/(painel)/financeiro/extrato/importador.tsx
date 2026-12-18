"use client";

import { useState, useTransition } from "react";

import { importarExtratoBancario } from "@/app/acoes";
import { estilos } from "@/componentes/estilos";
import { Secao, Vazio } from "@/componentes/secao";
import { conciliar, lerLinhas, type LancamentoAberto, type LinhaConciliada } from "@/lib/conciliacao";
import { decodeOfx, OfxParseError, parseOfx } from "@/lib/ofx";

type Base = { lancamentos: LancamentoAberto[]; clientes: string[]; chaves: string[] };
type Linha = LinhaConciliada & { descricao: string; nome: string; categoria: string; recorrente: boolean };

const dinheiro = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dia = (data: string) => data.split("-").reverse().join("/");

function ItemDoExtrato({ linha, mudar }: { linha: Linha; mudar: (campos: Partial<Linha>) => void }) {
  const l = linha.lancamento;
  return (
    <li className="px-4 py-3 text-sm">
      <label className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1">
        <input type="checkbox" checked={linha.marcada} onChange={(e) => mudar({ marcada: e.target.checked })} />
        <span className={`w-32 shrink-0 font-mono ${linha.tipo === "entrada" ? "text-sucesso" : "text-perigo"}`}>
          {linha.tipo === "entrada" ? "+" : "−"}{dinheiro.format(linha.valorCentavos / 100)}
        </span>
        <span className="min-w-0 flex-1 basis-48 break-words">
          {linha.texto}
          <span className="block text-xs text-apagado">
            {dia(linha.data)}
            {l && ` · ${linha.situacao === "confirmar" ? (linha.tipo === "entrada" ? "marca como recebido" : "marca como pago") : "já lançado, não soma de novo"}: ${[l.descricao, l.cliente].filter(Boolean).join(" · ")} (${dia(l.data)})`}
          </span>
        </span>
      </label>
      {linha.marcada && !l && (
        <div className="mt-3 grid gap-2 sm:grid-cols-4 sm:pl-7">
          <input aria-label="Descrição" maxLength={200} value={linha.descricao} onChange={(e) => mudar({ descricao: e.target.value })} placeholder="Descrição" className={estilos.campo} />
          <input aria-label="Cliente ou fornecedor" maxLength={120} value={linha.nome} onChange={(e) => mudar({ nome: e.target.value })} placeholder="Cliente ou fornecedor" className={estilos.campo} />
          <input aria-label="Categoria" maxLength={60} value={linha.categoria} onChange={(e) => mudar({ categoria: e.target.value })} placeholder="Categoria" className={estilos.campo} />
          <label className="flex items-center gap-2 text-suave">
            <input type="checkbox" checked={linha.recorrente} onChange={(e) => mudar({ recorrente: e.target.checked })} />
            Recorrente
          </label>
        </div>
      )}
    </li>
  );
}

export function ImportadorDeExtrato({ base }: { base: Base }) {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [aviso, setAviso] = useState<{ erro?: string; ok?: string }>({});
  const [busca, setBusca] = useState("");
  const [pendente, iniciar] = useTransition();

  async function abrir(arquivo: File | undefined) {
    setAviso({});
    setLinhas(null);
    setBusca("");
    if (!arquivo) return;
    if (arquivo.size > 5_000_000) return setAviso({ erro: "Arquivo grande demais. Exporte um período menor." });
    try {
      const extrato = parseOfx(decodeOfx(new Uint8Array(await arquivo.arrayBuffer())));
      if (extrato.currency !== "BRL") return setAviso({ erro: "Só extratos em reais." });
      setLinhas(conciliar(await lerLinhas(extrato), base).map((l) => ({
        ...l, descricao: l.texto.slice(0, 200), nome: l.cliente ?? "", categoria: "", recorrente: false,
      })));
    } catch (erro) {
      setAviso({ erro: erro instanceof OfxParseError ? erro.message : "Não consegui ler este arquivo." });
    }
  }

  const mudar = (chave: string, campos: Partial<Linha>) =>
    setLinhas((atuais) => atuais?.map((l) => (l.chave === chave ? { ...l, ...campos } : l)) ?? null);

  const marcadas = linhas?.filter((l) => l.marcada) ?? [];
  const reconhecidas = linhas?.filter((l) => ["confirmar", "vincular", "cliente"].includes(l.situacao)) ?? [];
  const outras = linhas?.filter((l) => l.situacao === "outra") ?? [];
  const importadas = linhas?.filter((l) => l.situacao === "importada").length ?? 0;
  const filtro = busca.trim().toLowerCase();
  const visiveis = filtro ? outras.filter((l) => l.marcada || l.texto.toLowerCase().includes(filtro)) : outras;

  function importar() {
    iniciar(async () => {
      const r = await importarExtratoBancario(marcadas.map((l) => {
        const comum = { chave: l.chave, tipo: l.tipo, valorCentavos: l.valorCentavos, data: l.data };
        return l.lancamento
          ? { ...comum, acao: "casar" as const, lancamentoId: l.lancamento.id }
          : { ...comum, acao: "novo" as const, descricao: l.descricao, cliente: l.nome, categoria: l.categoria, recorrente: l.recorrente };
      }));
      setAviso(r ?? {});
      if (!r?.erro) setLinhas(null);
    });
  }

  const lista = (itens: Linha[]) => (
    <ul className="divide-y divide-linha rounded-lg border border-linha bg-superficie">
      {itens.map((l) => <ItemDoExtrato key={l.chave} linha={l} mudar={(c) => mudar(l.chave, c)} />)}
    </ul>
  );

  return (
    <div className="space-y-8">
      {/* Sem `accept`: celular e alguns Windows não reconhecem .ofx e esconderiam o arquivo. O conteúdo é conferido ao abrir. */}
      <label className="block max-w-md space-y-1">
        <span className="block text-sm text-suave">Arquivo OFX do banco (final .ofx)</span>
        <input type="file" disabled={pendente} className={estilos.campo}
          onClick={(e) => { e.currentTarget.value = ""; }} onChange={(e) => void abrir(e.target.files?.[0])} />
      </label>
      {aviso.erro && <p role="alert" className="text-sm text-perigo">{aviso.erro}</p>}
      {aviso.ok && <p role="status" className="text-sm text-suave">{aviso.ok}</p>}

      {linhas && (
        <>
          <Secao titulo="Reconhecidas como da Shift" contagem={reconhecidas.length}>
            {reconhecidas.length ? lista(reconhecidas) : <Vazio>Nenhuma linha bateu com clientes ou lançamentos. Procure abaixo.</Vazio>}
          </Secao>
          <Secao titulo="Outras linhas" contagem={outras.length}>
            <p className="mb-3 text-sm text-apagado">Marque só o que for da Shift. O que ficar desmarcado não é gravado.</p>
            <input type="search" aria-label="Buscar no extrato" placeholder="Buscar no extrato" value={busca}
              onChange={(e) => setBusca(e.target.value)} className={`${estilos.campo} mb-3 max-w-md`} />
            {visiveis.length ? lista(visiveis) : <Vazio>Nenhuma linha aqui.</Vazio>}
          </Secao>
          {importadas > 0 && <p className="text-sm text-apagado">{importadas} linha(s) deste extrato já foram importadas antes.</p>}
          <div className="sticky bottom-0 border-t border-linha bg-fundo py-4">
            <button type="button" onClick={importar} disabled={pendente || !marcadas.length} aria-busy={pendente}
              className={`${estilos.primario} disabled:opacity-60`}>
              {pendente ? "Gravando…" : `Gravar ${marcadas.length} linha(s)`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
