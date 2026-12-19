import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Consulta } from "@/lib/consulta";
import { buscarConhecimento } from "@/lib/conhecimento-shift";
import { analisarAtendimento } from "@/lib/ia-atendimento";
import * as leads from "@/lib/leads";
import { enviarTextoMeta, lerMensagensMeta } from "@/lib/whatsapp";

import { bancoDeTeste } from "./banco-de-teste";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const analise = {
  resposta: "Podemos começar pelo processo mais repetitivo da sua empresa.",
  nome: "Ana", empresa: "Indústria Ana", segmento: "Indústria", dor: "Conferência de pedidos",
  prazo: "Este mês", resumo: "Quer automatizar a conferência de pedidos.", passarParaHumano: false,
};

describe("ponte oficial da Meta e base de conhecimento", () => {
  const evento = {
    object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
      metadata: { phone_number_id: "123456" }, messages: [{
        from: "5554999991234", id: "wamid.ABC1", timestamp: Math.floor(Date.now() / 1000),
        type: "text", text: { body: "Vocês atendem indústrias?" },
      }],
    } }] }],
  };

  it("aceita apenas texto recente destinado ao número oficial", () => {
    expect(lerMensagensMeta(evento, "123456")).toEqual([{ id: "wamid.ABC1", whatsapp: "5554999991234", texto: "Vocês atendem indústrias?" }]);
    expect(lerMensagensMeta(evento, "outro")).toEqual([]);
    const imagem = structuredClone(evento);
    imagem.entry[0].changes[0].value.messages[0].type = "image";
    expect(lerMensagensMeta(imagem, "123456")).toEqual([]);
    const antiga = structuredClone(evento);
    antiga.entry[0].changes[0].value.messages[0].timestamp = 1700000000;
    expect(lerMensagensMeta(antiga, "123456")).toEqual([]);
  });

  it("lê as mensagens mesmo quando o aviso traz partes de outro tipo junto", () => {
    const misto = structuredClone(evento) as { object: string; entry: { changes: { field: string; value: unknown }[] }[] };
    misto.entry[0].changes.unshift(
      { field: "account_update", value: { event: "PARTNER_ADDED", waba_info: { waba_id: "999" } } },
      { field: "smb_message_echoes", value: { qualquer: "formato" } },
    );
    expect(lerMensagensMeta(misto, "123456")).toEqual([{ id: "wamid.ABC1", whatsapp: "5554999991234", texto: "Vocês atendem indústrias?" }]);
  });

  it("encontra conteúdo publicado da Shift sobre o setor perguntado", () => {
    const trechos = buscarConhecimento("Vocês trabalham com indústria?");
    expect(trechos[0].texto).toMatch(/indústria/i);
    expect(trechos[0].fonte).toMatch(/^https:\/\/shiftsys\.com\.br/);
    expect(buscarConhecimento("xyzzy plugh", 1)).toEqual([]);
  });

  // O agente recebe só dois trechos por resposta: o assunto certo tem de vir primeiro.
  it.each([
    ["Quanto custa?", "Modelo comercial: preço, prazo e desconto"],
    ["Qual é o preço exato de R$ 123?", "Modelo comercial: preço, prazo e desconto"],
    ["dá desconto?", "Modelo comercial: preço, prazo e desconto"],
    ["tem mensalidade?", "Modelo comercial: preço, prazo e desconto"],
    ["quanto tempo leva pra ficar pronto?", "Modelo comercial: preço, prazo e desconto"],
    ["tenho uma imobiliária, serve pra mim?", "Imobiliárias e corretores"],
    ["sou corretor de imóveis", "Imobiliárias e corretores"],
    ["trabalho numa clínica odontológica", "Clínicas, consultórios e agendamento"],
    ["perco muito tempo remarcando consulta de paciente", "Clínicas, consultórios e agendamento"],
    ["tenho uma lanchonete", "Lanchonetes, restaurantes e pedidos"],
    ["recebo pedido de pizzaria pelo zap", "Lanchonetes, restaurantes e pedidos"],
    ["tenho uma escola de inglês", "Escolas, cursos e matrículas"],
    ["sou contador, tenho um escritório de contabilidade", "Escritórios de contabilidade"],
    ["dá pra integrar com o meu CRM e a agenda?", "Integrações com sistemas e planilhas"],
    ["como funciona?", "Como o agente funciona"],
    ["o que é um agente de IA?", "Como o agente funciona"],
    ["Oi! Quero ver como funciona um atendimento com IA.", "Como o agente funciona"],
    ["vai substituir meu funcionário?", "Dúvidas comuns antes de contratar"],
    ["posso testar antes?", "Dúvidas comuns antes de contratar"],
    ["e se a IA errar?", "Dúvidas comuns antes de contratar"],
    ["e a LGPD? meus dados ficam seguros?", "Segurança, privacidade e LGPD"],
    ["quais projetos vocês já fizeram?", "Projetos feitos pela SHIFT"],
    ["vocês fazem site?", "Sites e sistemas sob medida"],
    ["onde vocês ficam? qual o instagram?", "Contato"],
    ["uso tudo em planilha, funciona?", "Integrações com sistemas e planilhas"],
    ["tenho um restaurante com delivery", "Lanchonetes, restaurantes e pedidos"],
    ["sou dentista", "Clínicas, consultórios e agendamento"],
    ["vocês são parceiros da Meta?", "Posicionamento"],
    ["tenho uma loja de roupas", "Outros setores"],
    ["vocês trabalham com indústria?", "Outros setores"],
    ["preciso de um sistema sob medida", "Sites e sistemas sob medida"],
  ])("leva a pergunta %s ao trecho %s", (pergunta, titulo) => {
    expect(buscarConhecimento(pergunta, 2)[0]?.titulo).toBe(titulo);
  });

  it("mantém a base no foco atual, sem preço inventado e sem seção cortada", () => {
    const texto = readFileSync("conhecimento/shift.md", "utf8");
    expect(texto).not.toMatch(/AI-first|Shift Systems|shift_systemss|N[ií]vel \d|R\$/);
    // Sem coincidência nenhuma, o atendimento cai nesta seção.
    expect(buscarConhecimento("posicionamento", 1)[0].titulo).toBe("Posicionamento");
    for (const secao of texto.split(/(?=^## )/m).slice(1)) expect(secao.length).toBeLessThan(3000);
  });

  it("envia texto pela Cloud API com o número configurado", async () => {
    vi.stubEnv("WHATSAPP_META_ACCESS_TOKEN", "teste");
    vi.stubEnv("WHATSAPP_META_PHONE_NUMBER_ID", "123456");
    vi.stubEnv("WHATSAPP_META_GRAPH_VERSION", "v24.0");
    const chamadas: { url: string | URL; opcoes: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string | URL, opcoes: RequestInit) => {
      chamadas.push({ url, opcoes });
      return Response.json({ messages: [{ id: 'wamid.ENVIADA' }] });
    });
    await enviarTextoMeta("5554999991234", "Olá, Shift!");
    expect(String(chamadas[0].url)).toBe("https://graph.facebook.com/v24.0/123456/messages");
    expect(chamadas[0].opcoes.headers).toMatchObject({ Authorization: "Bearer teste" });
    expect(JSON.parse(String(chamadas[0].opcoes.body))).toMatchObject({ messaging_product: "whatsapp", to: "5554999991234", type: "text", text: { body: "Olá, Shift!" } });
  });
});

describe("qualificação pelo WhatsApp", () => {
  let tx: Consulta;
  beforeEach(async () => { ({ tx } = await bancoDeTeste()); });

  it("inicia sem inventar aceite e mantém os aceites reais registrados anteriormente", async () => {
    const a=await leads.iniciarAtendimentoWhatsApp(tx,'5554999991234');
    expect((await leads.listarLeads(tx))[0].consentimentoEm).toBeNull();
    const data='2026-10-01T12:00:00.000Z';
    await tx.query('update crm.lead set consentimento_em=$2 where id=$1',[a.leadId,data]);
    await leads.iniciarAtendimentoWhatsApp(tx,a.whatsapp);
    expect(new Date((await leads.listarLeads(tx))[0].consentimentoEm!).toISOString()).toBe(data);
    await expect(tx.query(`insert into crm.lead(nome,whatsapp,origem) values('Site','5554988880000','site')`)).rejects.toThrow(/lead_consentimento_por_origem/);
  });

  it("cria lead no início do atendimento, qualifica e não processa o mesmo evento duas vezes", async () => {
    expect(await leads.buscarAtendimentoWhatsApp(tx, "5554999991234")).toBeNull();
    const atendimento = await leads.iniciarAtendimentoWhatsApp(tx, "5554999991234");
    expect(await leads.iniciarAtendimentoWhatsApp(tx, "5554999991234")).toMatchObject({ leadId: atendimento.leadId });
    expect(await leads.registrarRespostaWhatsApp(tx, atendimento, "ABC1", analise)).toBe(true);
    expect(await leads.registrarRespostaWhatsApp(tx, atendimento, "ABC1", analise)).toBe(false);
    await leads.marcarEnvioWhatsApp(tx, "ABC1", true);
    const [lead] = await leads.listarLeads(tx);
    expect(lead).toMatchObject({ nome: "Ana", empresa: "Indústria Ana", dor: "Conferência de pedidos", etapa: "qualificado", enviosPendentes: 0 });
    expect(lead.respostas.prazo).toBe("Este mês");
    expect((await leads.listarLeads(tx)).length).toBe(1);
  });

  it("permite a tomada humana e mostra falha de envio para acompanhamento", async () => {
    const atendimento = await leads.iniciarAtendimentoWhatsApp(tx, "5554999991234");
    await leads.registrarRespostaWhatsApp(tx, atendimento, "ABC2", { ...analise, passarParaHumano: true });
    await leads.marcarEnvioWhatsApp(tx, "ABC2", false);
    expect(await leads.buscarAtendimentoWhatsApp(tx, atendimento.whatsapp)).toMatchObject({ modo: "humano" });
    expect((await leads.listarLeads(tx))[0].enviosPendentes).toBe(1);
    await leads.mudarModoAtendimentoWhatsApp(tx, atendimento.leadId, "agente");
    expect(await leads.buscarAtendimentoWhatsApp(tx, atendimento.whatsapp)).toMatchObject({ modo: "agente" });
  });

  it("lembra os dados salvos e a última resposta entregue, sem misturar contatos", async () => {
    const atendimento = await leads.iniciarAtendimentoWhatsApp(tx, "5554999991234");
    expect(atendimento.nome).toBe("");
    await leads.registrarRespostaWhatsApp(tx, atendimento, "MEM1", {
      ...analise, nome: "Ana Maria", resposta: "Ana, em que sistema vocês conferem os pedidos?",
    });
    await leads.marcarEnvioWhatsApp(tx, "MEM1", true);
    // Uma tentativa que não foi entregue não pode virar a pergunta anterior.
    await leads.registrarRespostaWhatsApp(tx, atendimento, "MEM2", { ...analise, nome: "", resposta: "Qual o prazo?", resumo: "" });
    await leads.marcarEnvioWhatsApp(tx, "MEM2", false);
    const memoria = (await leads.buscarAtendimentoWhatsApp(tx, atendimento.whatsapp))!;
    expect(memoria).toMatchObject({
      nome: "Ana Maria", empresa: "Indústria Ana", segmento: "Indústria", dor: "Conferência de pedidos",
      prazo: "Este mês", resumo: analise.resumo, ultimaResposta: "Ana, em que sistema vocês conferem os pedidos?",
    });

    vi.stubEnv("ANTHROPIC_API_KEY", "teste");
    vi.stubEnv("ANTHROPIC_MODEL", "modelo-de-teste");
    vi.stubGlobal("fetch", async (_url: string, opcoes: RequestInit) => {
      const texto = JSON.parse(String(opcoes.body)).messages[0].content;
      expect(texto).toContain('"nome":"Ana Maria"');
      expect(texto).toContain('"empresa":"Indústria Ana"');
      expect(texto).toContain("em que sistema vocês conferem os pedidos?");
      expect(texto).not.toContain(memoria.whatsapp);
      return Response.json({ content: [{ type: "tool_use", name: "registrar_atendimento", input: {
        ...analise, nome: "", empresa: "", segmento: "", dor: "", prazo: "",
        resposta: "Entendi. Vamos olhar como essa conferência acontece hoje.",
        resumo: "Quer automatizar a conferência de pedidos; hoje usa Excel.",
      } }] });
    });
    const proxima = await analisarAtendimento("Usamos Excel", memoria);
    await leads.registrarRespostaWhatsApp(tx, memoria, "MEM3", proxima);
    expect(await leads.buscarAtendimentoWhatsApp(tx, memoria.whatsapp)).toMatchObject({
      nome: "Ana Maria", empresa: "Indústria Ana", resumo: proxima.resumo,
    });
    const outro = await leads.iniciarAtendimentoWhatsApp(tx, "5554988885678");
    expect(outro).toMatchObject({ nome: "", empresa: null, resumo: "", ultimaResposta: "" });
  });

  it("aceita correções explícitas e preserva campos não atualizados", async () => {
    const atendimento = await leads.iniciarAtendimentoWhatsApp(tx, "5554999991234");
    await leads.registrarRespostaWhatsApp(tx, atendimento, "COR1", analise);
    await leads.registrarRespostaWhatsApp(tx, atendimento, "COR2", {
      ...analise, nome: "Ana Maria", empresa: "Indústria Nova", dor: "Conferência de notas",
      segmento: "", prazo: "", resumo: "Quer automatizar a conferência de notas da Indústria Nova.",
    });
    expect(await leads.buscarAtendimentoWhatsApp(tx, atendimento.whatsapp)).toMatchObject({
      nome: "Ana Maria", empresa: "Indústria Nova", dor: "Conferência de notas", segmento: "Indústria", prazo: "Este mês",
    });
    await leads.registrarRespostaWhatsApp(tx, atendimento, "COR3", {
      ...analise, nome: "", empresa: "", segmento: "", dor: "", prazo: "", resumo: "",
    });
    expect(await leads.buscarAtendimentoWhatsApp(tx, atendimento.whatsapp)).toMatchObject({
      nome: "Ana Maria", empresa: "Indústria Nova", resumo: "Quer automatizar a conferência de notas da Indústria Nova.",
    });
  });

  it("reaproveita a identificação do diagnóstico ao autorizar o WhatsApp", async () => {
    const { id } = await leads.receberLead(tx, {
      nome: "Ana Maria", empresa: "Indústria Ana", whatsapp: "5554999991234", respostas: { segmento: "Indústria", prazo: "Este mês" },
      nivel: null, oferta: null, processo: null, origem: "site",
    });
    expect(await leads.iniciarAtendimentoWhatsApp(tx, "5554999991234")).toMatchObject({
      leadId: id, nome: "Ana Maria", empresa: "Indústria Ana", segmento: "Indústria", prazo: "Este mês",
    });
  });

  it("guarda a descoberta do site nos detalhes, preserva o quiz e qualifica pelo objetivo", async () => {
    const { id } = await leads.receberLead(tx, {
      nome: "Bruno", empresa: "Clínica B", whatsapp: "5554999991234", respostas: { segmento: "Odontologia", controle: "Planilhas" },
      nivel: null, oferta: null, processo: null, origem: "site",
    });
    const atendimento = await leads.iniciarAtendimentoWhatsApp(tx, "5554999991234");
    await leads.registrarRespostaWhatsApp(tx, atendimento, "SITE1", {
      ...analise, nome: "", empresa: "", segmento: "", dor: "", prazo: "Ainda não definido", resumo: "Quer o primeiro site para atrair pacientes.",
      qualificacao: { interesse: "site", objetivo: "Atrair pacientes", cidade: "Passo Fundo", siteAtual: "Primeiro site", materiais: "Tem logo", investimento: "Prefere não informar", preferenciaContato: "À tarde; ana@example.com" },
    });
    expect(await leads.buscarAtendimentoWhatsApp(tx, atendimento.whatsapp)).toMatchObject({
      qualificacao: { interesse: "site", objetivo: "Atrair pacientes", controle: "Planilhas", materiais: "Tem logo", preferenciaContato: "À tarde; [e-mail]" },
    });
    const [lead] = await leads.listarLeads(tx);
    expect(lead).toMatchObject({ id, etapa: "qualificado", dor: null });
    await leads.registrarRespostaWhatsApp(tx, atendimento, "SITE2", {
      ...analise, nome: "", empresa: "", segmento: "", dor: "", prazo: "", resumo: "",
      qualificacao: { materiais: "Ainda não tem logo", investimento: "" },
    });
    expect((await leads.listarLeads(tx))[0].respostas).toMatchObject({
      materiais: "Ainda não tem logo", investimento: "Prefere não informar", controle: "Planilhas", prazo: "Ainda não definido",
    });
  });

  it("pausa ao detectar resposta manual, mas ignora o eco de uma resposta do agente", async () => {
    const atendimento = await leads.iniciarAtendimentoWhatsApp(tx, "5554999991234");
    await leads.registrarRespostaWhatsApp(tx, atendimento, "ABC3", analise);
    expect(await leads.pausarSeRespostaHumana(tx, atendimento.whatsapp, analise.resposta)).toBe(false);
    expect(await leads.pausarSeRespostaHumana(tx, atendimento.whatsapp, "Vou verificar isso para você.")).toBe(true);
    expect(await leads.buscarAtendimentoWhatsApp(tx, atendimento.whatsapp)).toMatchObject({ modo: "humano" });
  });

  it("um contato que volta após Ganho inicia novo lead sem inventar novo consentimento", async () => {
    const primeiro = await leads.iniciarAtendimentoWhatsApp(tx, "5554999991234");
    await leads.mudarEtapaDoLead(tx, primeiro.leadId, "ganho", "bruno");
    const anterior = await leads.buscarAtendimentoWhatsApp(tx, primeiro.whatsapp);
    expect(anterior?.etapa).toBe("ganho");
    const segundo = await leads.iniciarAtendimentoWhatsApp(tx, primeiro.whatsapp);
    expect(segundo.leadId).not.toBe(primeiro.leadId);
    expect((await leads.listarLeads(tx)).map((lead) => lead.etapa).sort()).toEqual(["ganho", "novo"]);
    expect((await leads.listarLeads(tx)).every(lead=>lead.consentimentoEm===null)).toBe(true);
  });
});
