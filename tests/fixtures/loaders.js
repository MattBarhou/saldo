import { Query } from "@/contracts/common";
import { BudgetQuery, TransactionQuery } from "@/contracts/ledger";
import { budgets, categoryIds, transactions } from "./ledger";

// Hand-authored expectations. No reporting engine in the fixture layer.
const empty = {
  spendingCents: 0,
  incomeCents: 0,
  netSavingsCents: 0,
  savingsRateBps: null,
};
const january = {
  spendingCents: 210000,
  incomeCents: 500000,
  netSavingsCents: 290000,
  savingsRateBps: 5800,
};
const february = {
  spendingCents: 220000,
  incomeCents: 500000,
  netSavingsCents: 280000,
  savingsRateBps: 5600,
};
const march = {
  spendingCents: 230000,
  incomeCents: 500000,
  netSavingsCents: 270000,
  savingsRateBps: 5400,
};
const november = {
  spendingCents: 10000,
  incomeCents: 0,
  netSavingsCents: -10000,
  savingsRateBps: null,
};
export const golden = {
  2024: {
    spendingCents: 2640000,
    incomeCents: 6000000,
    netSavingsCents: 3360000,
    savingsRateBps: 5600,
  },
  2025: {
    spendingCents: 2200000,
    incomeCents: 5000000,
    netSavingsCents: 2800000,
    savingsRateBps: 5600,
  },
  "2025-01": january,
  "2025-11": november,
  "2025-12": empty,
};
const byCategory = Object.entries({
  housing: 150000,
  groceries: 27000,
  transport: 9000,
  utilities: 8000,
  health: 5000,
  dining: 4000,
  uncategorized: 4000,
  subscriptions: 3000,
  shopping: 0,
}).map(([key, spendingCents]) => ({
  categoryId: categoryIds[key],
  spendingCents,
}));
const byMerchant = Object.entries({
  "Cedar Apartments": 150000,
  Costco: 12000,
  Loblaws: 10000,
  Rogers: 8000,
  "GoodLife Fitness": 5000,
  Shell: 5000,
  Walmart: 5000,
  "Market Kiosk": 4000,
  "Petro-Canada": 4000,
  "Uber Eats": 2500,
  Netflix: 1800,
  "Tim Hortons": 1500,
  Spotify: 1200,
  Amazon: 0,
}).map(([merchant, spendingCents]) => ({ merchant, spendingCents }));

function report(query) {
  const { period, accountId, categoryId } = Query.parse(query);
  if (period !== "2025-01" || accountId || categoryId)
    throw new RangeError("Only the unfiltered January 2025 report is recorded");
  return {
    period,
    totals: january,
    comparison: {
      previousPeriod: "2024-12",
      previous: march,
      spendingChangeBps: -870,
    },
    byCategory,
  };
}

export async function listTransactions(query) {
  const {
    period,
    accountId,
    categoryId,
    kind,
    status,
    q,
    sort,
    direction,
    page,
    pageSize,
  } = TransactionQuery.parse(query);
  const rows = transactions.filter(
    (row) =>
      row.date.startsWith(period) &&
      (!accountId || row.accountId === accountId) &&
      (!categoryId || row.categoryId === categoryId) &&
      (!kind || row.kind === kind) &&
      (!status || row.status === status) &&
      (!q ||
        [row.merchant, row.note ?? ""].some((text) =>
          text.toLowerCase().includes(q.toLowerCase()),
        )),
  );
  rows.sort((a, b) => {
    const order =
      a[sort] === b[sort]
        ? a.id.localeCompare(b.id)
        : a[sort] < b[sort]
          ? -1
          : 1;
    return direction === "asc" ? order : -order;
  });
  return structuredClone({
    items: rows.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    total: rows.length,
  });
}

export async function getDashboard(query) {
  const summary = report(query);
  const { items } = await listTransactions({ ...query, pageSize: 5 });
  return structuredClone({
    ...summary,
    yearTotals: golden["2025"],
    topMerchants: byMerchant.slice(0, 5),
    recent: items,
  });
}

export async function getAnalytics(query) {
  const summary = report(query);
  const months = [
    january,
    february,
    march,
    january,
    february,
    march,
    january,
    february,
    march,
    january,
    november,
    empty,
  ];
  const days = [
    [0, 500000],
    [150000, -150000],
    [12000, -12000],
    [5000, -5000],
    [5000, -5000],
    [4000, -4000],
    [1200, -1200],
    [1800, -1800],
    [5000, -5000],
    [2500, -2500],
    [5000, -5000],
    [8000, -8000],
    [500, -500],
    [10000, -10000],
    [-5000, 5000],
    [4000, -4000],
    [1000, -1000],
  ];
  const pad = (index) => String(index + 1).padStart(2, "0");
  return structuredClone({
    ...summary,
    priorYearPeriod: "2024-01",
    priorYear: january,
    byMerchant,
    trend: months.map((totals, index) => ({
      bucket: "2025-" + pad(index),
      totals,
    })),
    daily: Array.from({ length: 31 }, (_, index) => ({
      bucket: "2025-01-" + pad(index),
      totals: days[index]
        ? {
            spendingCents: days[index][0],
            netSavingsCents: days[index][1],
            incomeCents: index === 0 ? 500000 : 0,
            savingsRateBps: index === 0 ? 10000 : null,
          }
        : empty,
    })),
  });
}

export async function listBudgets(month) {
  BudgetQuery.parse({ month });
  return structuredClone(budgets.filter((row) => row.month === month));
}
