import { expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import {
  accounts,
  categories,
  transactions,
  owners,
  otherLedger,
  exampleInput,
} from "../fixtures/ledger";
import {
  golden,
  listTransactions as fixturePage,
  getDashboard as fixtureReport,
} from "../fixtures/loaders";
import { saveAccount } from "@/server/operations/accounts";
import {
  getDashboard,
  listTransactions,
  saveTransaction,
  deleteTransaction,
} from "@/server/operations/transactions";
vi.mock("server-only", () => ({}));

// Mock PostgREST transport only. SQL tests cover actual joins, permissions and constraints.
function record(tx, user_id = owners[0]) {
  return {
    user_id,
    id: tx.id,
    account_id: tx.accountId,
    date: tx.date,
    merchant: tx.merchant,
    amount_cents: tx.amountCents,
    currency: tx.currency,
    category_id: tx.categoryId,
    kind: tx.kind,
    status: tx.status,
    source: tx.source,
    category_source: tx.categorySource,
    duplicate_of_id: tx.duplicateOfId,
    refund_of_id: tx.refundOfId,
    note: tx.note,
    updated_at: tx.updatedAt,
    visible: true,
  };
}
function context(initial = [], userId = owners[0]) {
  const rows = initial.map((tx) => record(tx));
  rows.push(record(otherLedger.transaction, owners[1]));
  const other = userId === owners[1];
  const tables = {
    effective_transactions: rows,
    accounts: other ? [otherLedger.account] : accounts,
    categories: other ? [otherLedger.category] : categories,
  };
  const reads = [];
  async function transport(url, options) {
    const { pathname, searchParams: params } = new URL(url);
    const name = pathname.split("/").at(-1);
    if (name === "accounts" && options.method === "POST") {
      const account = {
        ...accounts[0],
        ...JSON.parse(options.body),
        id: crypto.randomUUID(),
        connectionId: null,
        mask: null,
      };
      tables.accounts = [...tables.accounts, account];
      return Response.json(account);
    }
    if (pathname.includes("/rpc/")) {
      const { changes, target, normalized_key } = JSON.parse(options.body);
      const saved = rows.find((r) => r.id === target && r.user_id === userId);
      if (name === "delete_transaction") {
        rows.splice(rows.indexOf(saved), 1);
        return new Response(null, { status: 204 });
      }
      const row =
        saved ??
        record(
          {
            ...transactions[0],
            id: crypto.randomUUID(),
            source: "manual",
            ...changes,
          },
          userId,
        );
      if (!saved) rows.push(row);
      if (changes.merchant) row.merchant = changes.merchant;
      if (changes.amountCents) row.amount_cents = changes.amountCents;
      if (changes.categoryId) {
        row.category_id = changes.categoryId;
        row.category_source = "override";
      }
      if (normalized_key) row.merchant_key = normalized_key;
      return Response.json(row);
    }
    expect(params.get("user_id")).toBe("eq." + userId);
    let data = tables[name];
    if (name === "effective_transactions") reads.push(params);
    for (const [key, expr] of params) {
      if (
        ["select", "order", "limit"].includes(key) ||
        (key === "user_id" && name !== "effective_transactions")
      )
        continue;
      const [op, value] = expr.split(".");
      data = data.filter((row) => {
        const field = String(row[key]);
        switch (op) {
          case "eq":
            return field === value;
          case "gt":
            return field > value;
          case "gte":
            return field >= value;
          case "lt":
            return field < value;
          default:
            throw Error("Unsupported test filter");
        }
      });
    }
    if (new Headers(options.headers).get("accept")?.includes("object"))
      return data.length === 1
        ? Response.json(data[0])
        : Response.json({ code: "PGRST116" }, { status: 406 });
    return Response.json(
      [...data].sort((a, b) => a.id.localeCompare(b.id)).slice(0, 7),
    );
  }
  const db = createClient("https://test.invalid", "synthetic", {
    global: { fetch: transport },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { db, userId, rows, reads };
}

it.each([
  { period: "2025-01" },
  { period: "2025", page: 2, sort: "amountCents", direction: "asc" },
  { period: "2024", q: "lob", sort: "merchant" },
  { period: "2025-12" },
  { period: "2025-01", categoryId: categories[0].id },
  {
    period: "2025-01",
    accountId: accounts[2].id,
    kind: "expense",
    status: "pending",
  },
])("matches fixture pages through real list operation %o", async (query) => {
  const expected = await fixturePage(query);
  // Recurrence is scheduled for F4.
  expect(await listTransactions(context(transactions), query)).toEqual({
    ...expected,
    items: expected.items.map((t) => ({ ...t, recurring: false })),
  });
});
it("includes pending entries in recent activity", async () => {
  const query = { period: "2025-01" };
  const { items } = await listTransactions(context(transactions), {
    ...query,
    pageSize: 5,
  });
  expect(items).toEqual((await fixtureReport(query)).recent);
  expect(items[0].status).toBe("pending");
});
it("limits imported edits and preserves provider status", async () => {
  const pending = transactions.find((row) => row.status === "pending");
  const ctx = context([pending]);
  for (const input of [{ amountCents: -1 }, { kind: "income" }])
    await expect(saveTransaction(ctx, input, pending.id)).rejects.toThrow(
      "VALIDATION",
    );
  expect(
    await saveTransaction(ctx, { categoryId: categories[0].id }, pending.id),
  ).toMatchObject({ categorySource: "override", status: "pending" });
  expect(pending.categorySource).toBe("provider");
});
it("creates local accounts and edits manual entries", async () => {
  const ctx = context();
  const account = await saveAccount(ctx, { type: "credit", name: "Test card" });
  const row = await saveTransaction(ctx, {
    ...exampleInput,
    accountId: account.id,
  });
  expect(row).toMatchObject({
    source: "manual",
    status: "posted",
    accountId: account.id,
  });
  expect(
    (await saveTransaction(ctx, { merchant: "New name" }, row.id)).merchant,
  ).toBe("New name");
  await expect(
    saveTransaction(ctx, { amountCents: 0 }, row.id),
  ).rejects.toThrow("VALIDATION");
});

it.each(["2024", "2025", "2025-01", "2025-11", "2025-12"])(
  "reports %s using real Finance over capped reads",
  async (period) => {
    const ctx = context(transactions);
    const report = await getDashboard(ctx, { period });
    expect(report.totals).toEqual(golden[period]);
    expect(report.yearTotals).toEqual(golden[period.slice(0, 4)]);
    expect(ctx.reads.length).toBeGreaterThan(10);
    expect(ctx.reads[1].get("id")).toMatch(/^gt\./);
    if (period === "2025-01") {
      expect(report.comparison).toMatchObject({
        previousPeriod: "2024-12",
        previous: { spendingCents: 230000 },
        spendingChangeBps: -870,
      });
      expect(report.recent[0].status).toBe("pending");
      expect(
        report.byCategory.find(
          (row) =>
            row.categoryId === categories.find((c) => c.key === "groceries").id,
        ).spendingCents,
      ).toBe(27000);
    }
  },
);

it("reads changes after add, edit, override and delete", async () => {
  const ctx = context();
  const query = { period: "2025-01" };
  const report = () => getDashboard(ctx, query);
  expect((await report()).totals.spendingCents).toBe(0);
  const tx = await saveTransaction(ctx, {
    ...exampleInput,
    merchant: "Costco   POS #12",
  });
  expect(tx.merchant).toBe("Costco");
  expect(ctx.rows.at(-1).merchant_key).toBe("costco");
  expect((await report()).totals.spendingCents).toBe(12000);
  const categoryId = categories[0].id;
  await saveTransaction(ctx, { amountCents: -4275, categoryId }, tx.id);
  expect((await report()).byCategory).toEqual([
    { categoryId, spendingCents: 4275 },
  ]);
  expect((await listTransactions(ctx, query)).items[0].amountCents).toBe(-4275);
  await deleteTransaction(ctx, {}, tx.id);
  expect((await report()).recent).toEqual([]);
  expect((await report()).totals.spendingCents).toBe(0);
});

it("excludes payments, transfers, pending and suppressed records", async () => {
  const ctx = context(
    transactions.filter(
      (t) =>
        ["transfer", "cardPayment"].includes(t.kind) || t.status === "pending",
    ),
  );
  ctx.rows.push({
    ...record(transactions[1]),
    date: "2025-01-01",
    visible: false,
  });
  const result = await getDashboard(ctx, { period: "2025-01" });
  expect(result.recent).toHaveLength(5);
  expect(result.totals).toEqual(golden["2025-12"]);
  expect(result.byCategory).toEqual([]);
});

it("links a January refund to a December purchase override", async () => {
  const refund = transactions.find((t) => t.refundOfId);
  const purchase = transactions.find((t) => t.id === refund.refundOfId);
  const ctx = context([
    { ...purchase, date: "2024-12-30", categoryId: categories[0].id },
    refund,
  ]);
  const result = await getDashboard(ctx, { period: "2025-01" });
  expect(result.byCategory).toEqual([
    { categoryId: categories[0].id, spendingCents: -5000 },
  ]);
  expect(result.comparison.previous.spendingCents).toBe(5000);
});

it("isolates owners and rejects anonymous and foreign selections", async () => {
  const query = { period: "2024" };
  const second = context(transactions, owners[1]);
  expect((await getDashboard(second, query)).recent.map((t) => t.id)).toEqual([
    otherLedger.transaction.id,
  ]);
  await expect(
    getDashboard(second, { ...query, accountId: accounts[0].id }),
  ).rejects.toThrow("NOT_FOUND");
  await expect(getDashboard(context([], null), query)).rejects.toThrow(
    "AUTH_REQUIRED",
  );
  await expect(
    saveTransaction(context(), { ...exampleInput, amountCents: 1 }),
  ).rejects.toThrow("VALIDATION");
});
