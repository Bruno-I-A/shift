import "server-only";

import { emTransacao } from "./banco";
import {
  concluirMensagemFinanceira, desfazerUltimo, descreverLancamento, descreverResumo, hoje, mesAtual,
  receberMensagemFinanceira, registrarLancamento, resumoDoMes,
} from "./financeiro";
import { interpretarMensagemFinanceira } from "./ia-financeiro";
import type { MensagemRecebida } from "./whatsapp";

/**
 * O WhatsApp do Bruno com o número da Shift vira o caixa da empresa: ele conta
 * o que entrou ou saiu, e o CRM lança e confirma. Só os números de
 * WHATSAPP_FINANCEIRO_NUMEROS chegam aqui; qualquer outro contato segue para o
 * atendimento comercial, que nunca enxerga o financeiro.
 */

const AJUDA = `Aqui é o caixa da Shift. Exemplos:
• entrou 3.500 da Guilda, mensalidade de dezembro
• paguei 89,90 de Easypanel
• Beto vai pagar 2 mil dia 10
• quanto entrou em dezembro?
• desfaz (apaga o último lançamento)`;

/** Variantes de um número do Brasil com e sem o nono dígito, como a Meta às vezes manda. */
function variantes(numero: string): string[] {
  const d = numero.replace(/\D/g, "");
  const m13 = /^55(\d{2})9(\d{8})$/.exec(d);
  if (m13) return [d, `55${m13[1]}${m13[2]}`];
  const m12 = /^55(\d{2})(\d{8})$/.exec(d);
  if (m12) return [d, `55${m12[1]}9${m12[2]}`];
  return [d];
}

export function numeroDoFinanceiro(whatsapp: string): boolean {
  const lista = (process.env.WHATSAPP_FINANCEIRO_NUMEROS ?? "").split(",").map((n) => n.replace(/\D/g, "")).filter((n) => n.length >= 10);
  if (!lista.length) return false;
  const autorizados = new Set(lista.flatMap(variantes));
  return variantes(whatsapp).some((v) => autorizados.has(v));
}

type Enviar = (whatsapp: string, texto: string) => Promise<string>;

async function responder(mensagem: MensagemRecebida): Promise<string> {
  const texto = mensagem.texto.trim();
  if (mensagem.tipo && mensagem.tipo !== "text") return "Por enquanto eu só leio texto. Escreva o valor e do que é, que eu lanço.";
  if (/^(ajuda|menu|\?)$/i.test(texto)) return AJUDA;
  if (/^(desfaz|desfazer|desfa[cç]a|apaga o [uú]ltimo|cancela o [uú]ltimo)\b/i.test(texto)) {
    const desfeito = await emTransacao((tx) => desfazerUltimo(tx, "whatsapp"));
    return desfeito ? `Desfeito: ${descreverLancamento(desfeito)}` : "Não achei lançamento feito por aqui nas últimas 24 horas para desfazer.";
  }

  const pedido = await interpretarMensagemFinanceira(texto, hoje());
  if (pedido.acao === "consultar") {
    const resumo = await emTransacao((tx) => resumoDoMes(tx, pedido.mes ?? mesAtual()));
    return descreverResumo(resumo);
  }
  if (pedido.acao === "lancar" && pedido.lancamentos.length) {
    const feitos = await emTransacao(async (tx) => {
      const lista = [];
      for (const l of pedido.lancamentos) lista.push(await registrarLancamento(tx, l, "whatsapp", "bruno"));
      return lista;
    });
    const linhas = feitos.map((l) => `• ${descreverLancamento(l)}`);
    return `${feitos.length > 1 ? "Registrei:" : "Registrado:"}\n${linhas.join("\n")}\n\nSe errei, responda "desfaz".`;
  }
  return pedido.resposta ? `${pedido.resposta}\n\n${AJUDA}` : AJUDA;
}

/**
 * Lança e responde. Só lança exceção se não conseguir nem gravar a chegada da
 * mensagem: aí a Meta reenvia e a próxima tentativa recomeça.
 */
export async function atenderFinanceiro(mensagem: MensagemRecebida, enviar: Enviar): Promise<void> {
  const nova = await emTransacao((tx) => receberMensagemFinanceira(tx, mensagem.id, mensagem.texto));
  if (!nova) return;

  let resposta: string;
  let ok = true;
  try {
    resposta = await responder(mensagem);
  } catch {
    ok = false;
    // Sem valores nem texto no log: é dinheiro da empresa.
    console.error("[financeiro] mensagem não processada; nada foi lançado.");
    resposta = "Não consegui registrar agora e nada foi lançado. Tente de novo em instantes ou lance pelo CRM.";
  }
  await emTransacao((tx) => concluirMensagemFinanceira(tx, mensagem.id, ok)).catch(() => {});
  try { await enviar(mensagem.whatsapp, resposta); }
  catch { console.error("[financeiro] confirmação não enviada; confira em /financeiro."); }
}
