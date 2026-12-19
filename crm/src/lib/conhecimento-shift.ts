import "server-only";

import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface TrechoShift { titulo: string; texto: string; fonte: string; pontuacao: number }

const PARADAS = new Set("a ao aos as com como da das de do dos e em eu na nas no nos o os ou para por que se um uma uns umas voce voces vocês sua seu suas seus tem ter quais qual quanto é são faz fazem me minha meu pra vai onde sou isso empresa empresas shift sistemas sistema ia inteligência artificial".split(" "));

function termos(texto: string): string[] {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !PARADAS.has(t))
    // "imobiliária" precisa achar "Imobiliárias": o plural simples não conta.
    .map((t) => t.replace(/s$/, ""));
}

const FONTES: [RegExp, string][] = [
  [/diagn[oó]stico online/i, "diagnostico.html"],
  [/integra[cç]|fica com a equipe/i, "solucoes.html"],
  [/comercial/i, "processo.html"],
  [/projetos|escolas|contabilidade/i, "cases.html"],
  [/setores|imobili|cl[ií]nicas|lanchonetes/i, "segmentos.html"],
  [/privacidade/i, "privacidade.html"],
  [/sites/i, "sites.html"],
  [/contato/i, "contato.html"],
];

function fonteDe(titulo: string): string {
  return `https://shiftsys.com.br/${FONTES.find(([padrao]) => padrao.test(titulo))?.[1] ?? ""}`;
}

let cache: Omit<TrechoShift, "pontuacao">[] | null = null;

function base(): Omit<TrechoShift, "pontuacao">[] {
  if (cache) return cache;
  const texto = readFileSync(join(process.cwd(), "conhecimento", "shift.md"), "utf8");
  const secoes = texto.split(/(?=^## )/m).filter((s) => s.startsWith("## "));
  cache = secoes.map((secao) => {
    const [primeira, ...linhas] = secao.trim().split("\n");
    const titulo = primeira.replace(/^## /, "").trim();
    return { titulo, texto: linhas.join("\n").trim().slice(0, 3000), fonte: fonteDe(titulo) };
  });
  return cache;
}

/** Busca lexical pequena e auditável sobre o conteúdo publicado pela Shift. */
export function buscarConhecimento(pergunta: string, limite = 3): TrechoShift[] {
  const consulta = [...new Set(termos(pergunta))];
  if (consulta.length === 0) return [];
  return base().map((item) => {
    const titulo = termos(item.titulo);
    const corpo = new Set(termos(item.texto));
    const pontuacao = consulta.reduce((n, termo) => n + (titulo.includes(termo) ? 3 : 0) + (corpo.has(termo) ? 1 : 0), 0);
    return { ...item, pontuacao };
  }).filter((item) => item.pontuacao > 0)
    .sort((a, b) => b.pontuacao - a.pontuacao)
    .slice(0, limite);
}
