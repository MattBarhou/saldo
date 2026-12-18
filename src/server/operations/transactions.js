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
  stableRead,
  transactionColumns,
  transactionDto,
} from "@/server/db/ledger";
import { fail, validate } from "@/server/http/errors";
import { buildDashboard } from "@/finance/reports/dashboard";
import { calendarWindow } from "@/finance/reports/calendar";
import { normalizeMerchant } from "@/finance/ledger/merchants";
import { assertOwnedAccounts } from "@/finance/ledger/rows";
import { listAccounts } from "./accounts";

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

async function windowRows(ctx, query, start, endExclusive) {
  await checkReferences(ctx, query);
  const rows = await collect(() => {
    const request = ledger(ctx).eq("visible", true).gte("date", start);
    if (endExclusive) request.lt("date", endExclusive);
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
  const { start, endExclusive } = calendarWindow(period);
  const rows = await stableRead(ctx, () =>
    windowRows(ctx, query, start, endExclusive),
  );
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

/** Include the full year and the previous comparison bucket, before pagination. */
export async function getDashboard(ctx, input) {
  const query = validate(Query, input);
  const year = calendarWindow(query.period.slice(0, 4));
  const { previousPeriod } = calendarWindow(query.period);
  if (!previousPeriod) fail("VALIDATION");
  const previous = calendarWindow(previousPeriod);
  const [rows, accounts] = await stableRead(ctx, () =>
    Promise.all([
      windowRows(
        ctx,
        query,
        previous.start < year.start ? previous.start : year.start,
        year.endExclusive,
      ),
      listAccounts(ctx),
    ]),
  );
  assertOwnedAccounts(rows, accounts);
  return Dashboard.parse(buildDashboard(rows, query));
}
