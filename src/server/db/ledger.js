import "server-only";
import { Transaction } from "@/contracts/ledger";
import { fail } from "@/server/http/errors";
import { bankingEnvironment } from "@/server/banking/configuration";

const codes = {
  PT429: "RATE_LIMITED",
  P0002: "NOT_FOUND",
  PGRST116: "NOT_FOUND",
  23503: "NOT_FOUND",
  23505: "CONFLICT",
  40001: "CONFLICT",
  "40P01": "CONFLICT",
  23514: "VALIDATION",
  23502: "VALIDATION",
  22003: "VALIDATION",
  "22P02": "VALIDATION",
  42501: "FORBIDDEN",
  PGRST301: "AUTH_REQUIRED",
};
export async function result(request) {
  const { data, error } = await request;
  if (error)
    fail(Object.hasOwn(codes, error.code) ? codes[error.code] : "INTERNAL");
  return data;
}

/** Retry a multi-request ledger read if a bank commit crossed the read window. */
export async function stableRead(ctx, read) {
  const env = bankingEnvironment();
  if (!env) return read();
  const revision = async () =>
    JSON.stringify(
      (await result(ctx.db.rpc("bank_connections", { env }))).map((c) => [
        c.id,
        c.sync.revision,
      ]),
    );
  let before = await revision();
  for (let attempt = 0; attempt < 3; attempt++) {
    const data = await read();
    const after = await revision();
    if (before === after) return data;
    before = after;
  }
  fail("CONFLICT");
}

export function owned({ db, userId }, table, columns) {
  if (!userId) fail("AUTH_REQUIRED");
  return db.from(table).select(columns).eq("user_id", userId);
}

// Keyset batches also work when PostgREST caps responses below our limit.
export async function collect(makeQuery) {
  const rows = [];
  for (;;) {
    const request = makeQuery().order("id").limit(500);
    if (rows.length) request.gt("id", rows.at(-1).id);
    const batch = await result(request);
    if (!batch.length) return rows;
    rows.push(...batch);
  }
}

export async function checkReferences(ctx, { accountId, categoryId }) {
  if (accountId)
    await result(owned(ctx, "accounts", "id").eq("id", accountId).single());
  if (categoryId)
    await result(owned(ctx, "categories", "id").eq("id", categoryId).single());
}

export const transactionColumns =
  "id,account_id,date,merchant,amount_cents,currency,category_id,kind,status,source,category_source,duplicate_of_id,duplicate_decision,refund_of_id,note,updated_at";

export function transactionDto(row) {
  return Transaction.parse({
    id: row.id,
    accountId: row.account_id,
    date: row.date,
    merchant: row.merchant,
    amountCents: row.amount_cents,
    currency: row.currency,
    categoryId: row.category_id,
    kind: row.kind,
    status: row.status,
    source: row.source,
    categorySource: row.category_source,
    recurring: false,
    duplicateOfId: row.duplicate_decision ? null : row.duplicate_of_id,
    refundOfId: row.refund_of_id,
    note: row.note,
    updatedAt: row.updated_at.replace(/\+00:00$/, "Z"),
  });
}
