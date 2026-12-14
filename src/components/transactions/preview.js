import { Account, AccountInput } from "@/contracts/banking";
import { DEFAULT_CURRENCY } from "@/contracts/common";
import {
  Page,
  Transaction,
  TransactionInput,
  TransactionPatch,
  ImportedTransactionPatch,
  TransactionQuery,
} from "@/contracts/ledger";

// Temporary form adapter until Finance provides parseCents at G1.
export function amountInput(text) {
  if (!/^[+-]?\d+(\.\d{1,2})?$/.test(text)) return NaN;
  const [units, fraction = ""] = text.split(".");
  return Number(units + fraction.padEnd(2, "0"));
}

/** Read a Page from the development copy, with the same ordering as the loader. */
export function readPage(rows, input) {
  const {
    period,
    accountId,
    categoryId,
    q,
    sort,
    direction,
    page,
    pageSize,
    status,
    kind,
  } = TransactionQuery.parse(input);
  const matches = rows.filter(
    (row) =>
      row.date.startsWith(period) &&
      (!accountId || row.accountId === accountId) &&
      (!categoryId || row.categoryId === categoryId) &&
      (!status || row.status === status) &&
      (!kind || row.kind === kind) &&
      (!q ||
        [row.merchant, row.note ?? ""].some((value) =>
          value.toLowerCase().includes(q.toLowerCase()),
        )),
  );
  matches.sort((a, b) => {
    const order =
      a[sort] === b[sort]
        ? a.id.localeCompare(b.id)
        : a[sort] < b[sort]
          ? -1
          : 1;
    return direction === "desc" ? -order : order;
  });
  const current = Math.min(
    page,
    Math.max(1, Math.ceil(matches.length / pageSize)),
  );
  return Page.parse({
    items: matches.slice((current - 1) * pageSize, current * pageSize),
    page: current,
    pageSize,
    total: matches.length,
  });
}
export function createAccount(input) {
  return Account.parse({
    ...AccountInput.parse(input),
    id: crypto.randomUUID(),
    mask: null,
    connectionId: null,
    archived: false,
    currency: DEFAULT_CURRENCY,
  });
}
export function saveRow(input, original, categories) {
  const schema = !original
    ? TransactionInput
    : original.source === "manual"
      ? TransactionPatch
      : ImportedTransactionPatch;
  const fields = schema.parse(input);
  const fallback = categories.find((c) => c.key === "uncategorized");
  const base = original ?? {
    id: crypto.randomUUID(),
    source: "manual",
    status: "posted",
    currency: DEFAULT_CURRENCY,
    note: null,
    refundOfId: null,
    duplicateOfId: null,
    recurring: false,
    categorySource: "default",
    categoryId: fallback.id,
  };
  return Transaction.parse({
    ...base,
    ...fields,
    categoryId: fields.categoryId ?? base.categoryId,
    categorySource: fields.categoryId ? "override" : base.categorySource,
    updatedAt: new Date().toISOString(),
  });
}
