import "server-only";
import { EmptyInput, Id, Query } from "@/contracts/common";
import {
  Transaction,
  TransactionInput,
  TransactionPatch,
  ImportedTransactionPatch,
  TransactionQuery,
  Page,
} from "@/contracts/ledger";
import { Dashboard } from "@/contracts/reports";
import {
  checkReferences,
  collect,
  owned,
  result,
  transactionColumns,
  transactionDto,
} from "@/server/db/ledger";
import { fail, validate } from "@/server/http/errors";
import { buildDashboard, normalizeMerchant } from "./finance";

function ledger(ctx) {
  return owned(ctx, "effective_transactions", transactionColumns);
}

export async function getTransaction(ctx, id) {
  return transactionDto(
    await result(ledger(ctx).eq("id", validate(Id, id)).single()),
  );
}

/** The SQL function locks and rechecks the graph, including refund targets. */
export async function saveTransaction(ctx, input, id) {
  const current = id === undefined ? null : await getTransaction(ctx, id);
  const schema = !current
    ? TransactionInput
    : current.source === "manual"
      ? TransactionPatch
      : ImportedTransactionPatch;
  const changes = validate(schema, input);
  if (current) {
    const { duplicateDecision, ...patch } = changes;
    if (duplicateDecision && !current.duplicateOfId) fail("VALIDATION");
    // Clearing a category restores the stored category in the RPC.
    validate(Transaction, {
      ...current,
      ...patch,
      categoryId: patch.categoryId ?? current.categoryId,
    });
  }
  await checkReferences(ctx, changes);
  if (
    changes.refundOfId &&
    (await getTransaction(ctx, changes.refundOfId)).kind !== "expense"
  )
    fail("VALIDATION");
  const merchant = changes.merchant
    ? normalizeMerchant(changes.merchant)
    : null;
  if (merchant) changes.merchant = merchant.display;
  const row = await result(
    ctx.db
      .rpc("save_transaction", {
        changes,
        target: id ?? null,
        normalized_key: merchant?.key ?? null,
      })
      .single(),
  );
  return transactionDto(row);
}

export async function deleteTransaction(ctx, input, id) {
  validate(EmptyInput, input);
  await result(ctx.db.rpc("delete_transaction", { target: validate(Id, id) }));
}

async function windowRows(ctx, query, start, end) {
  await checkReferences(ctx, query);
  const rows = await collect(() => {
    const request = ledger(ctx)
      .eq("visible", true)
      .gte("date", start)
      .lte("date", end);
    for (const [field, column] of Object.entries({
      accountId: "account_id",
      categoryId: "category_id",
      kind: "kind",
      status: "status",
    })) {
      if (query[field]) request.eq(column, query[field]);
    }
    return request;
  });
  return rows.map(transactionDto);
}

/** Match the G0 literal search and sort order, independent of DB collation. */
export async function listTransactions(ctx, input) {
  const query = validate(TransactionQuery, input);
  const { period, q, sort, direction, page, pageSize } = query;
  const year = period.slice(0, 4);
  const rows = await windowRows(ctx, query, year + "-01-01", year + "-12-31");
  const matches = rows.filter(
    (row) =>
      row.date.startsWith(period) &&
      (!q ||
        [row.merchant, row.note ?? ""].some((text) =>
          text.toLowerCase().includes(q.toLowerCase()),
        )),
  );
  matches.sort((a, b) => {
    const order =
      a[sort] === b[sort]
        ? a.id.localeCompare(b.id)
        : a[sort] < b[sort]
          ? -1
          : 1;
    return direction === "asc" ? order : -order;
  });
  return Page.parse({
    items: matches.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    total: matches.length,
  });
}

/** Send complete selected and preceding calendar years to Finance. */
export async function getDashboard(ctx, input) {
  const query = validate(Query, input);
  const year = query.period.slice(0, 4);
  const prior = String(Math.max(1, Number(year) - 1)).padStart(4, "0");
  const rows = await windowRows(ctx, query, prior + "-01-01", year + "-12-31");
  return Dashboard.parse(buildDashboard(rows, query));
}
