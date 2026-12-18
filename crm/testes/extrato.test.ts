import { describe, expect, it } from "vitest";

import { conciliar, lerLinhas } from "@/lib/conciliacao";
import { baseParaConciliar, excluirLancamento, importarExtrato, listarLancamentos, registrarLancamento, resumoDoMes } from "@/lib/financeiro";
import { decodeOfx, parseOfx, parseOfxAmount } from "@/lib/ofx";
import { bancoDeTeste } from "./banco-de-teste";

const linha = (data: string, valor: string, id: string, memo: string) =>
  `<STMTTRN><TRNTYPE>OTHER<DTPOSTED>${data}000000[-3:BRT]<TRNAMT>${valor}<FITID>${id}<MEMO>${memo}</STMTTRN>`;
const ofx = (...linhas: string[]) => `OFXHEADER:100\nCHARSET:1252\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL
<BANKACCTFROM><BANKID>336<ACCTID>12345678</BANKACCTFROM><BANKTRANLIST>${linhas.join("\n")}</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

const EXTRATO = ofx(
  linha("20261220", "2000.00", "a", "Pix recebido de BETO GALINA"),
  linha("20261205", "3500.00", "b", "Pix recebido GUILDA CONTABILIDADE"),
  linha("20261206", "-89.90", "c", "EASYPANEL"),
  linha("20261207", "-54.30", "d", "FARMACIA"),
  linha("20261208", "450.00", "e", "Pix recebido FULANO"),
);
const ler = async (texto: string) => lerLinhas(parseOfx(texto));

describe("leitura do OFX", () => {
  it("lê valores, acentos e recusa o que não é extrato de conta", () => {
    expect(parseOfxAmount("-1.234,56")).toBe(-123456);
    expect(decodeOfx(new Uint8Array([...new TextEncoder().encode("CHARSET:1252\n<OFX>"), 0xe7]))).toContain("ç");
    expect(() => parseOfx("%PDF-1.4")).toThrow(/não é um extrato OFX/);
    expect(() => parseOfx("<OFX><CCSTMTRS></CCSTMTRS></OFX>")).toThrow(/cartão de crédito/);
  });

  it("a chave é estável entre arquivos que se sobrepõem", async () => {
    const [a] = await ler(EXTRATO);
    const [, b] = await ler(ofx(linha("20261221", "1.00", "z", "outro"), linha("20261220", "2000.00", "a", "Pix recebido de BETO GALINA")));
    expect(b.chave).toBe(a.chave);
  });
});

describe("conciliação do extrato", () => {
  it("reconhece previsto, já lançado e cliente; deixa o pessoal desmarcado", async () => {
    const { tx } = await bancoDeTeste();
    await registrarLancamento(tx, { tipo: "entrada", valorCentavos: 200000, descricao: "Site", cliente: "Beto", data: "2026-12-10", situacao: "previsto" }, "whatsapp", "bruno");
    await registrarLancamento(tx, { tipo: "saida", valorCentavos: 8990, descricao: "Easypanel", data: "2026-12-05" }, "whatsapp", "bruno");
    await registrarLancamento(tx, { tipo: "entrada", valorCentavos: 100, descricao: "Mensalidade", cliente: "Guilda", data: "2026-11-05" }, "painel", "bruno");

    const linhas = conciliar(await ler(EXTRATO), await baseParaConciliar(tx));
    expect(linhas.map((l) => [l.situacao, l.marcada])).toEqual([
      ["confirmar", true], ["cliente", true], ["vincular", true], ["outra", false], ["outra", false],
    ]);
  });

  it("valor igual sem nome reconhecido não vem marcado, e cada lançamento casa uma vez", async () => {
    const { tx } = await bancoDeTeste();
    await registrarLancamento(tx, { tipo: "entrada", valorCentavos: 45000, descricao: "Consultoria", cliente: "Ana", data: "2026-12-08" }, "painel", "bruno");
    const linhas = conciliar(
      await ler(ofx(linha("20261208", "450.00", "1", "Pix FULANO"), linha("20261209", "450.00", "2", "Pix ANA SOUZA"))),
      await baseParaConciliar(tx),
    );
    expect(linhas[0]).toMatchObject({ situacao: "outra", marcada: false });
    expect(linhas[1]).toMatchObject({ situacao: "vincular", marcada: true });
  });

  it("grava sem somar duas vezes, ignora repetição e libera ao excluir", async () => {
    const { tx } = await bancoDeTeste();
    const previsto = await registrarLancamento(tx, { tipo: "entrada", valorCentavos: 200000, descricao: "Site", cliente: "Beto", data: "2026-12-10", situacao: "previsto" }, "whatsapp", "bruno");
    const [beto, guilda] = await ler(EXTRATO);
    const itens = [
      { ...beto, acao: "casar" as const, lancamentoId: previsto.id },
      { ...guilda, acao: "novo" as const, descricao: "Mensalidade", cliente: "Guilda", recorrente: true },
    ];
    expect(await importarExtrato(tx, itens, "bruno")).toEqual({ novos: 1, casados: 1, repetidos: 0 });
    expect(await resumoDoMes(tx, "2026-12")).toMatchObject({ entradas: 550000, aReceber: 0, recorrente: 350000 });
    expect((await listarLancamentos(tx, "2026-12")).find((l) => l.id === previsto.id)).toMatchObject({ situacao: "realizado", data: "2026-12-20" });

    expect(await importarExtrato(tx, itens, "bruno")).toEqual({ novos: 0, casados: 0, repetidos: 2 });
    expect(conciliar([guilda], await baseParaConciliar(tx))[0].situacao).toBe("importada");

    await excluirLancamento(tx, (await listarLancamentos(tx, "2026-12")).find((l) => l.cliente === "Guilda")!.id);
    expect((await importarExtrato(tx, [itens[1]], "bruno")).novos).toBe(1);
  });

  it("recusa casar com lançamento de outro valor", async () => {
    const { tx } = await bancoDeTeste();
    const l = await registrarLancamento(tx, { tipo: "entrada", valorCentavos: 1, descricao: "x", data: "2026-12-20" }, "painel", "bruno");
    const [beto] = await ler(EXTRATO);
    await expect(importarExtrato(tx, [{ ...beto, acao: "casar", lancamentoId: l.id }], "bruno")).rejects.toThrow(/Nada foi gravado/);
  });
});
