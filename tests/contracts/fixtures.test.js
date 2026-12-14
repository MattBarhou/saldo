import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TransactionResponse } from "@/contracts/ledger";
import { ErrorResponse } from "@/contracts/errors";
import { Id, Period } from "@/contracts/common";
import {
  AccountsResponse,
  ConnectionsResponse,
  Account,
} from "@/contracts/banking";
import {
  CategoriesResponse,
  BudgetsResponse,
  RulesResponse,
  Transaction,
  TransactionInput,
  PageResponse,
  Category,
} from "@/contracts/ledger";
import {
  DashboardResponse,
  AnalyticsResponse,
  Totals,
} from "@/contracts/reports";
import {
  accounts,
  categories,
  connections,
  transactions,
  rules,
  budgets,
  owners,
  otherLedger,
  replacement,
  exampleInput,
} from "../fixtures/ledger";
import {
  golden,
  getDashboard,
  getAnalytics,
  listBudgets,
  listTransactions,
} from "../fixtures/loaders";

const ids = (rows) => rows.map((row) => row.id);

it("keeps the documented JSON exchanges compatible with the schemas", () => {
  const doc = readFileSync(
    new URL("../../CONTRACTS.md", import.meta.url),
    "utf8",
  );
  const examples = doc
    .split(/\r?\n/)
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line));
  const schemas = [
    TransactionInput,
    TransactionResponse,
    DashboardResponse,
    ErrorResponse,
  ];
  expect(examples).toHaveLength(schemas.length);
  schemas.forEach((schema, index) =>
    expect(schema.parse(examples[index])).toEqual(examples[index]),
  );
});

it("prevents production use of fixture loaders", async () => {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", "production");
  try {
    await expect(import("../fixtures/loaders")).rejects.toThrow(
      "development-only",
    );
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});
it("validates every synthetic record and envelope", () => {
  for (const [schema, data] of [
    [AccountsResponse, accounts],
    [CategoriesResponse, categories],
    [ConnectionsResponse, connections],
    [RulesResponse, rules],
    [BudgetsResponse, budgets],
  ]) {
    expect(schema.parse({ data })).toEqual({ data });
  }
  expect(Transaction.array().parse(transactions)).toEqual(transactions);
  expect(TransactionInput.parse(exampleInput)).toEqual(exampleInput);
  for (const [period, totals] of Object.entries(golden)) {
    Period.parse(period);
    Totals.parse(totals);
  }
});
it("keeps owner graphs disjoint and resolves links", () => {
  Id.array().parse(owners);
  const all = [
    ...owners,
    ...ids([
      ...accounts,
      ...categories,
      ...connections,
      ...transactions,
      ...rules,
      ...budgets,
      ...Object.values(otherLedger),
    ]),
    replacement.pending.id,
  ];
  expect(new Set(all).size).toBe(all.length);
  const { account, category, transaction } = otherLedger;
  expect(Transaction.parse(transaction).accountId).toBe(
    Account.parse(account).id,
  );
  expect(transaction.categoryId).toBe(Category.parse(category).id);
  for (const account of accounts)
    expect(ids(connections)).toContain(account.connectionId);
  for (const row of [...transactions, ...rules, ...budgets])
    expect(ids(categories)).toContain(row.categoryId);
  const index = new Map(transactions.map((row) => [row.id, row]));
  for (const row of transactions) {
    expect(ids(accounts)).toContain(row.accountId);
    if (row.refundOfId)
      expect(index.get(row.refundOfId)).toMatchObject({
        kind: "expense",
        categoryId: row.categoryId,
      });
    if (row.duplicateOfId)
      expect(index.get(row.duplicateOfId)).toMatchObject({
        accountId: row.accountId,
        date: row.date,
        merchant: row.merchant,
        amountCents: row.amountCents,
      });
  }
  expect(Transaction.parse(replacement.pending).status).toBe("pending");
  expect(index.get(replacement.posted.id)).toMatchObject({
    status: "posted",
    merchant: replacement.pending.merchant,
  });
});
it("supports reproducible annual, monthly, empty and paginated views", async () => {
  const query = { period: "2024" };
  const page = PageResponse.parse({ data: await listTransactions(query) }).data;
  expect(page.total).toBe(168);
  expect(page.items).toHaveLength(25);
  expect(page.items[0].date).toBe("2024-12-14");
  page.items[0].merchant = "Edited";
  expect((await listTransactions(query)).items[0].merchant).toBe("Loblaws");
  expect(
    (await listTransactions({ period: "2024-02", q: "loblaws" })).items[0].date,
  ).toBe("2024-02-29");
  expect((await listTransactions({ period: "2025-12" })).total).toBe(0);
  expect(
    (await listTransactions({ period: "2025-01", status: "pending" })).total,
  ).toBe(1);
});
it("validates static report expectations through the live response contracts", async () => {
  const query = { period: "2025-01" };
  const dashboard = DashboardResponse.parse({
    data: await getDashboard(query),
  }).data;
  const analytics = AnalyticsResponse.parse({
    data: await getAnalytics(query),
  }).data;
  expect(dashboard.totals).toEqual({
    spendingCents: 210000,
    incomeCents: 500000,
    netSavingsCents: 290000,
    savingsRateBps: 5800,
  });
  expect(dashboard.yearTotals.spendingCents).toBe(2200000);
  expect(dashboard.recent[0].status).toBe("pending");
  expect(analytics.totals).toEqual(dashboard.totals);
  expect(analytics.trend[10].totals.savingsRateBps).toBeNull();
  expect(analytics.daily).toHaveLength(31);
  expect(analytics.daily[14].totals.spendingCents).toBe(-5000);
  for (const group of analytics.byCategory)
    expect(ids(categories)).toContain(group.categoryId);
  expect(await listBudgets(query.period)).toMatchObject([
    { overspent: true, remainingCents: -7000 },
  ]);
  await expect(getDashboard({ period: "2026" })).rejects.toThrow(RangeError);
});
