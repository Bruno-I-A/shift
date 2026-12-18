/**
 * Compara as linhas do extrato com o que já está no financeiro. Puro: roda no
 * navegador, sem mandar o extrato para lugar nenhum.
 *
 * A conta é pessoal, então a regra é conservadora: só vem marcado o que tem
 * nome reconhecido. Valor igual sem nome aparece como possível e espera o Bruno.
 */
import { ofxDedupeKeys, ofxDescription, type OfxStatement } from "./ofx";

export interface LancamentoAberto {
  id: string;
  tipo: "entrada" | "saida";
  valorCentavos: number;
  descricao: string;
  cliente: string | null;
  data: string;
  situacao: "realizado" | "previsto";
}

export interface LinhaExtrato {
  chave: string;
  tipo: "entrada" | "saida";
  valorCentavos: number;
  data: string;
  texto: string;
}

export interface LinhaConciliada extends LinhaExtrato {
  situacao: "importada" | "confirmar" | "vincular" | "cliente" | "outra";
  /** Só o que tem nome reconhecido já vem marcado. */
  marcada: boolean;
  lancamento?: LancamentoAberto;
  cliente?: string;
}

const COMUNS = new Set(["LTDA", "EIRELI", "EPP", "DOS", "DAS", "COM", "PARA", "PIX", "ENVIADO", "RECEBIDO", "PAGAMENTO", "TRANSFERENCIA", "SISTEMAS", "SERVICOS", "EMPRESA"]);

function palavras(texto: string): string[] {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().split(/[^A-Z0-9]+/)
    .filter((p) => p.length >= 3 && !COMUNS.has(p) && !/^\d+$/.test(p));
}

const dias = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** Quantos dias o banco pode se afastar da data lançada à mão. */
const FOLGA = { realizado: 5, previsto: 45 };

export async function lerLinhas(extrato: OfxStatement): Promise<LinhaExtrato[]> {
  const chaves = ofxDedupeKeys(extrato);
  return Promise.all(extrato.transactions.map(async (t, i) => {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(chaves[i]));
    return {
      chave: [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join(""),
      tipo: t.amountCents > 0 ? "entrada" as const : "saida" as const,
      valorCentavos: Math.abs(t.amountCents),
      data: t.postedOn,
      texto: ofxDescription(t) || "Sem descrição",
    };
  }));
}

export function conciliar(
  linhas: LinhaExtrato[],
  base: { lancamentos: LancamentoAberto[]; clientes: string[]; chaves: string[] },
): LinhaConciliada[] {
  const importadas = new Set(base.chaves);
  const pares: { linha: LinhaExtrato; lancamento: LancamentoAberto; nome: boolean; distancia: number }[] = [];
  for (const linha of linhas) {
    if (importadas.has(linha.chave)) continue;
    const texto = new Set(palavras(linha.texto));
    for (const l of base.lancamentos) {
      const distancia = dias(l.data, linha.data);
      if (l.tipo !== linha.tipo || l.valorCentavos !== linha.valorCentavos || distancia > FOLGA[l.situacao]) continue;
      pares.push({ linha, lancamento: l, distancia, nome: palavras(`${l.cliente ?? ""} ${l.descricao}`).some((p) => texto.has(p)) });
    }
  }
  // Nome reconhecido primeiro, depois a data mais próxima; cada lançamento
  // casa com uma linha só.
  pares.sort((a, b) => Number(b.nome) - Number(a.nome) || a.distancia - b.distancia);
  const daLinha = new Map<string, (typeof pares)[number]>();
  const usados = new Set<string>();
  for (const par of pares) {
    if (daLinha.has(par.linha.chave) || usados.has(par.lancamento.id)) continue;
    daLinha.set(par.linha.chave, par);
    usados.add(par.lancamento.id);
  }

  return linhas.map((linha) => {
    if (importadas.has(linha.chave)) return { ...linha, situacao: "importada", marcada: false };
    const par = daLinha.get(linha.chave);
    if (par) {
      return {
        ...linha, marcada: par.nome, lancamento: par.lancamento,
        situacao: par.lancamento.situacao === "previsto" ? "confirmar" : "vincular",
      };
    }
    const texto = new Set(palavras(linha.texto));
    const cliente = linha.tipo === "entrada"
      ? base.clientes.find((c) => { const ps = palavras(c); return ps.length > 0 && ps.every((p) => texto.has(p)); })
      : undefined;
    return cliente ? { ...linha, situacao: "cliente", marcada: true, cliente } : { ...linha, situacao: "outra", marcada: false };
  });
}
