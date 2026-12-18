/*
 * Trazido de Guilda/src/domain/ofx.ts, onde já lê extratos de vários bancos.
 * Puro de propósito: roda no navegador, e o extrato não sobe para o servidor.
 */
/**
 * Leitura de extratos OFX (versões 1.x em SGML e 2.x em XML).
 *
 * Só lê o que o banco exportou: não há OCR nem leitura de PDF aqui. Os
 * valores viram centavos inteiros, para que nenhuma soma do relatório passe
 * por ponto flutuante.
 */

export class OfxParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OfxParseError";
  }
}

export type OfxTransaction = {
  type: string;
  postedOn: string;
  amountCents: number;
  fitId: string;
  name: string;
  memo: string;
};

export type OfxStatement = {
  bankId: string;
  accountId: string;
  currency: string;
  periodStart: string | null;
  periodEnd: string | null;
  ledgerBalanceCents: number | null;
  transactions: OfxTransaction[];
};

/**
 * Decide a codificação pelo cabeçalho. Bancos brasileiros costumam gravar
 * `CHARSET:1252` ou `ENCODING:USASCII` com acentos em Latin-1, então um
 * UTF-8 inválido também cai para windows-1252.
 */
export function decodeOfx(bytes: Uint8Array): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 600)).toUpperCase();
  const declaresLatin =
    /CHARSET\s*:\s*(1252|8859|ISO-8859-1|LATIN)/.test(head) ||
    /ENCODING\s*=\s*"(WINDOWS-1252|ISO-8859-1|LATIN1)"/.test(head);
  if (declaresLatin) return new TextDecoder("windows-1252").decode(bytes);
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  if (utf8.includes("�")) return new TextDecoder("windows-1252").decode(bytes);
  return utf8.charCodeAt(0) === 0xfeff ? utf8.slice(1) : utf8;
}

const ENTITY_MAP: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }
    return ENTITY_MAP[code.toLowerCase()] ?? whole;
  });
}

/** Primeiro valor folha de uma tag (`<TAG>valor` em SGML ou `<TAG>valor</TAG>`). */
function leaf(block: string, tag: string): string {
  const match = new RegExp(`<${tag}>([^<\\r\\n]*)`, "i").exec(block);
  return match ? decodeEntities(match[1]).replace(/\s+/g, " ").trim() : "";
}

function section(text: string, tag: string): string | null {
  const open = new RegExp(`<${tag}>`, "i").exec(text);
  if (!open) return null;
  const rest = text.slice(open.index + open[0].length);
  const close = new RegExp(`</${tag}>`, "i").exec(rest);
  return close ? rest.slice(0, close.index) : rest;
}

/** `20260315`, `20260315120000[-3:BRT]` → `2026-03-15`. */
export function parseOfxDate(value: string): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})/.exec(value.trim());
  if (!match) return null;
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (
    date.getUTCFullYear() !== Number(y) ||
    date.getUTCMonth() !== Number(m) - 1 ||
    date.getUTCDate() !== Number(d)
  ) {
    return null;
  }
  return `${y}-${m}-${d}`;
}

/**
 * `-1234.56`, `1234,56`, `1.234,56` e `1,234.56` → centavos. O último
 * separador é o decimal; os demais são de milhar.
 */
export function parseOfxAmount(value: string): number | null {
  let raw = value.replace(/\s+/g, "");
  let sign = 1;
  if (raw.startsWith("+")) raw = raw.slice(1);
  else if (raw.startsWith("-")) {
    sign = -1;
    raw = raw.slice(1);
  }
  if (!/^[0-9.,]+$/.test(raw) || !/[0-9]/.test(raw)) return null;
  const lastSep = Math.max(raw.lastIndexOf("."), raw.lastIndexOf(","));
  let integerPart = raw;
  let fraction = "";
  if (lastSep >= 0) {
    const tail = raw.slice(lastSep + 1);
    // Um único separador seguido de 3 dígitos e sem decimal é ambíguo; o OFX
    // usa ponto decimal, então só tratamos como milhar quando há outro
    // separador antes.
    integerPart = raw.slice(0, lastSep);
    fraction = tail;
  }
  integerPart = integerPart.replace(/[.,]/g, "");
  if (!/^\d*$/.test(integerPart) || !/^\d*$/.test(fraction)) return null;
  const padded = (fraction + "00").slice(0, 2);
  let cents = Number(integerPart || "0") * 100 + Number(padded);
  if (fraction.length > 2 && Number(fraction[2]) >= 5) cents += 1;
  if (!Number.isSafeInteger(cents)) return null;
  return sign * cents;
}

export function parseOfx(text: string): OfxStatement {
  const start = text.search(/<OFX>/i);
  if (start < 0) {
    throw new OfxParseError("O arquivo não é um extrato OFX. Exporte o extrato do banco no formato OFX.");
  }
  const body = text.slice(start);

  const statementCount = (body.match(/<STMTRS>/gi) ?? []).length;
  if (statementCount === 0) {
    if (/<CCSTMTRS>/i.test(body)) {
      throw new OfxParseError("Este OFX é de fatura de cartão de crédito. Envie o extrato da conta corrente.");
    }
    throw new OfxParseError("O OFX não traz extrato de conta corrente.");
  }
  if (statementCount > 1) {
    throw new OfxParseError("O OFX traz mais de uma conta. Exporte um arquivo por conta.");
  }

  const stmt = section(body, "STMTRS") ?? "";
  const account = section(stmt, "BANKACCTFROM") ?? stmt;
  const tranList = section(stmt, "BANKTRANLIST") ?? "";
  const ledger = section(stmt, "LEDGERBAL");

  const transactions: OfxTransaction[] = [];
  const parts = tranList.split(/<STMTTRN>/i).slice(1);
  for (const part of parts) {
    const block = part.split(/<\/STMTTRN>/i)[0];
    const postedOn = parseOfxDate(leaf(block, "DTPOSTED"));
    const amountCents = parseOfxAmount(leaf(block, "TRNAMT"));
    if (!postedOn || amountCents === null) {
      throw new OfxParseError("Há um lançamento sem data ou valor válidos no OFX.");
    }
    if (amountCents === 0) continue;
    transactions.push({
      type: leaf(block, "TRNTYPE").toUpperCase(),
      postedOn,
      amountCents,
      fitId: leaf(block, "FITID"),
      name: leaf(block, "NAME"),
      memo: leaf(block, "MEMO"),
    });
  }

  const ledgerAmount = ledger ? parseOfxAmount(leaf(ledger, "BALAMT")) : null;

  return {
    bankId: leaf(account, "BANKID"),
    accountId: leaf(account, "ACCTID"),
    currency: leaf(stmt, "CURDEF").toUpperCase() || "BRL",
    periodStart: parseOfxDate(leaf(tranList, "DTSTART")),
    periodEnd: parseOfxDate(leaf(tranList, "DTEND")),
    ledgerBalanceCents: ledgerAmount,
    transactions,
  };
}

/** Descrição única do lançamento, juntando NAME e MEMO sem repetir. */
export function ofxDescription(tx: Pick<OfxTransaction, "name" | "memo">): string {
  const name = tx.name.trim();
  const memo = tx.memo.trim();
  if (!name) return memo;
  if (!memo || memo === name || memo.includes(name)) return memo || name;
  if (name.includes(memo)) return name;
  return `${name} · ${memo}`;
}

/** Só os últimos dígitos da conta ficam gravados. */
export function maskAccountId(accountId: string): string {
  const digits = accountId.replace(/\D/g, "");
  if (!digits) return "";
  return digits.slice(-4);
}

/**
 * Chave de deduplicação estável entre arquivos que se sobrepõem. O FITID
 * sozinho não basta (há bancos que repetem o mesmo FITID em lançamentos
 * diferentes), então ele vai junto com data e valor; sem FITID, ou com FITID
 * repetido no arquivo, vale a descrição e a ordem de ocorrência.
 */
export function ofxDedupeKeys(
  statement: Pick<OfxStatement, "bankId" | "accountId" | "transactions">,
): string[] {
  const accountKey = `${statement.bankId || "?"}:${maskAccountId(statement.accountId) || "?"}`;
  const fitCount = new Map<string, number>();
  for (const tx of statement.transactions) {
    if (!tx.fitId) continue;
    const key = `${tx.fitId}|${tx.postedOn}|${tx.amountCents}`;
    fitCount.set(key, (fitCount.get(key) ?? 0) + 1);
  }
  const occurrences = new Map<string, number>();
  return statement.transactions.map((tx) => {
    const fitKey = `${tx.fitId}|${tx.postedOn}|${tx.amountCents}`;
    if (tx.fitId && fitCount.get(fitKey) === 1) return `${accountKey}|fit|${fitKey}`;
    const description = ofxDescription(tx).toUpperCase().replace(/\s+/g, " ").slice(0, 200);
    const raw = `${tx.postedOn}|${tx.amountCents}|${description}`;
    const n = (occurrences.get(raw) ?? 0) + 1;
    occurrences.set(raw, n);
    return `${accountKey}|raw|${raw}|${n}`;
  });
}
