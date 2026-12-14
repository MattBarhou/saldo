import { it, expect } from "vitest";
import {
  accounts,
  categoryIds,
  transactions,
  merchantVariants,
  otherLedger,
} from "../../../tests/fixtures/ledger";
import { golden, getDashboard } from "../../../tests/fixtures/loaders";
import { buildDashboard } from "@/finance/reports/dashboard";
import { summarize } from "@/finance/reports/summary";

it("matches the entire independent dashboard including pending, ties and duplicate suggestions", async () => {
  const query = { period: "2025-01" };
  const rows = structuredClone(transactions).reverse();
  expect(rows).toHaveLength(318);
  expect(buildDashboard(rows, query)).toEqual(await getDashboard(query));
  expect(rows).toEqual([...transactions].reverse());
});

it.each(["2024", "2025"])(
  "reconciles %s with all months and categories",
  (period) => {
    const annual = buildDashboard(transactions, { period });
    expect(annual.totals).toEqual(golden[period]);
    expect(annual.yearTotals).toEqual(annual.totals);
    const sums = { incomeCents: 0, spendingCents: 0, netSavingsCents: 0 };
    for (let i = 1; i <= 12; i++) {
      const month = period + "-" + String(i).padStart(2, "0");
      const report = buildDashboard(transactions, { period: month });
      expect(
        report.byCategory.reduce((sum, row) => sum + row.spendingCents, 0),
      ).toBe(report.totals.spendingCents);
      expect(report.yearTotals).toEqual(annual.totals);
      for (const key of Object.keys(sums)) sums[key] += report.totals[key];
    }
    expect(annual.totals).toMatchObject(sums);
  },
);

it("compares calendar years using annual sums", () => {
  expect(buildDashboard(transactions, { period: "2025" }).comparison).toEqual({
    previousPeriod: "2024",
    previous: golden["2024"],
    spendingChangeBps: -1667,
  });
});

it("filters recent, prior and annual activity with the same account and category scope", () => {
  const query = {
    period: "2025-01",
    accountId: accounts[2].id,
    categoryId: categoryIds.groceries,
  };
  const report = buildDashboard(
    [...transactions, otherLedger.transaction],
    query,
  );
  expect(report.totals.spendingCents).toBe(27000);
  expect(report.comparison.previous.spendingCents).toBe(43689);
  expect(report.recent.map((row) => row.merchant)).toEqual([
    "Loblaws",
    "Walmart",
    "Costco",
  ]);
  const scoped = transactions.filter(
    (row) =>
      row.accountId === query.accountId && row.categoryId === query.categoryId,
  );
  expect(report.yearTotals).toEqual(summarize(scoped, "2025"));
});

it("uses the original override before filtering cross-year linked refunds", () => {
  const purchase = {
    ...transactions[1],
    date: "2024-12-31",
    categorySource: "override",
  };
  const refund = {
    ...transactions[2],
    kind: "refund",
    date: "2025-01-01",
    refundOfId: purchase.id,
    amountCents: 125,
  };
  const report = buildDashboard([refund, purchase], {
    period: "2025",
    categoryId: purchase.categoryId,
  });
  expect(report.byCategory).toEqual([
    { categoryId: purchase.categoryId, spendingCents: -125 },
  ]);
  expect(report.topMerchants[0].spendingCents).toBe(-125);
  expect(report.comparison.previous.spendingCents).toBe(150000);
  expect(refund.categoryId).toBe(categoryIds.groceries);
  expect(
    buildDashboard([refund, purchase], { period: "2025-02" }).comparison
      .spendingChangeBps,
  ).toBeNull();
});

it("groups merchant spellings while counting distinct IDs", () => {
  const rows = merchantVariants.map((merchant, i) => ({
    ...transactions[i + 1],
    merchant,
    amountCents: -1,
  }));
  expect(buildDashboard(rows, { period: "2024" }).topMerchants).toEqual([
    { merchant: "Tim Hortons", spendingCents: 3 },
  ]);
});

it("returns empty periods with null change and rejects invalid queries", () => {
  expect(buildDashboard([], { period: "2026-03" })).toMatchObject({
    totals: golden["2025-12"],
    comparison: { spendingChangeBps: null },
    topMerchants: [],
    byCategory: [],
    recent: [],
  });
  expect(() => buildDashboard([], { period: "2025-13" })).toThrow();
});
