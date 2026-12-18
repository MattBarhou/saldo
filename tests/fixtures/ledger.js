import { DEFAULT_CATEGORIES, DEFAULT_CURRENCY } from "@/contracts/common";

if (process.env.NODE_ENV === "production")
  throw new Error("Synthetic data is development-only");

const id = (group, index) =>
  `${group}0000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
export const categories = Object.entries(DEFAULT_CATEGORIES).map(
  ([key, name], index) => ({
    id: id(2, index + 1),
    key,
    name,
    colorKey: key,
  }),
);
export const categoryIds = Object.fromEntries(
  categories.map(({ key, id }) => [key, id]),
);
export const connections = [
  {
    id: id(4, 1),
    institution: "Sandbox North",
    status: "active",
    lastSyncedAt: "2025-01-31T19:00:00Z",
    unsupportedAccountCount:0,retainHistory:false,
    sync:{phase:"idle",history:"complete",revision:1,requestedFrom:null,earliestPosted:null,lastResult:null,issue:null},
  },
];
export const accounts = ["chequing", "savings", "credit"].map(
  (type, index) => ({
    id: id(1, index + 1),
    name: ["Daily Chequing", "Rainy Day Savings", "Rewards Card"][index],
    type,
    currency: DEFAULT_CURRENCY,
    mask: ["0001", "0002", "0003"][index],
    connectionId: connections[0].id,
    balance:null,
    archived: false,
  }),
);
const [bank, savings, card] = accounts;
export const rules = [
  {
    id: id(5, 1),
    merchantKey: "walmart",
    categoryId: categoryIds.shopping,
    priority: 1,
  },
];
export const budgets = [
  {
    id: id(6, 1),
    month: "2025-01",
    categoryId: categoryIds.groceries,
    limitCents: 20000,
    spentCents: 27000,
    remainingCents: -7000,
    progressBps: 13500,
    overspent: true,
  },
];

const rows = [];
function add(date, merchant, amountCents, key, account = card, options = {}) {
  const row = {
    id: id(3, rows.length + 1),
    accountId: account.id,
    date,
    merchant,
    amountCents,
    currency: DEFAULT_CURRENCY,
    categoryId: categoryIds[key],
    kind: "expense",
    status: "posted",
    source: "csv",
    categorySource: "default",
    recurring: false,
    duplicateOfId: null,
    refundOfId: null,
    note: null,
    updatedAt: date + "T18:00:00Z",
    ...options,
  };
  rows.push(row);
  return row;
}

const pad = (value) => String(value).padStart(2, "0");
for (let index = 0; index < 22; index++) {
  const month = (index < 12 ? "2024" : "2025") + "-" + pad((index % 12) + 1);
  const recurring = index >= 2;
  add(month + "-01", "Maple Studio Payroll", 500000, "income", bank, {
    kind: "income",
  });
  add(month + "-02", "Cedar Apartments", -150000, "housing", bank, {
    recurring,
  });
  const [costco, walmart, shell, petro] = [
    [-12000, -5000, -5000, -4000],
    [-10352, -6648, -4219, -4781],
    [-13689, -3311, -5536, -3464],
  ][index % 3];
  add(month + "-03", "Costco", costco, "groceries");
  const override = month === "2025-01";
  add(
    month + "-04",
    "Walmart",
    walmart,
    override ? "groceries" : "shopping",
    card,
    {
      categorySource: override ? "override" : "rule",
    },
  );
  add(month + "-05", "Shell", shell, "transport");
  add(month + "-06", "Petro-Canada", petro, "transport");
  add(month + "-07", "Spotify", -1200, "subscriptions", card, { recurring });
  add(month + "-08", "Netflix", -1800, "subscriptions", card, { recurring });
  add(
    month + "-09",
    "Amazon",
    -5000,
    "shopping",
    card,
    month === "2025-01" ? { source: "plaid" } : {},
  );
  add(month + "-10", "Uber Eats", -2500, "dining");
  add(month + "-11", "GoodLife Fitness", -5000, "health", bank, { recurring });
  add(month + "-12", "Rogers", -8000, "utilities", bank, { recurring });
  add(month + "-13", "Tim Hortons", -500, "dining");
  add(
    month === "2024-02" ? "2024-02-29" : month + "-14",
    "Loblaws",
    [-10000, -20000, -30000][index % 3],
    "groceries",
  );
}
const purchase = rows.find((row) => row.date === "2025-01-09");
add("2025-01-15", "Amazon", 5000, "shopping", card, {
  kind: "refund",
  refundOfId: purchase.id,
});
add("2025-01-16", "Market Kiosk", -4000, "uncategorized", bank, {
  source: "manual",
});
const first = add("2025-01-17", "Tim Hortons", -500, "dining");
add(first.date, first.merchant, -500, "dining", card, {
  duplicateOfId: first.id,
});
add("2025-01-18", "Savings Transfer", -75000, "transfers", bank, {
  kind: "transfer",
});
add("2025-01-18", "Savings Transfer", 75000, "transfers", savings, {
  kind: "transfer",
});
add("2025-01-19", "Card Payment", -45000, "transfers", bank, {
  kind: "cardPayment",
});
add("2025-01-19", "Card Payment", 45000, "transfers", card, {
  kind: "cardPayment",
});
add("2025-01-31", "Shell", -6100, "transport", card, {
  source: "plaid",
  status: "pending",
  categorySource: "provider",
});
add("2025-11-01", "Loblaws", -10000, "groceries", bank);
export const transactions = rows;

// Separate before/after snapshots. Never count both in the current ledger.
export const replacement = {
  pending: {
    ...purchase,
    id: id(3, 9999),
    source: "plaid",
    status: "pending",
    date: "2025-01-08",
    updatedAt: "2025-01-08T18:00:00Z",
  },
  posted: purchase,
};
export const merchantVariants = [
  "Tim Hortons",
  "TIM HORTONS",
  " Tim  Hortons ",
];
export const owners = [id(7, 1), id(7, 2)];
export const otherLedger = {
  account: { ...bank, id: id(1, 4), connectionId: null, mask: null },
  category: { ...categories[0], id: id(2, 99) },
  transaction: {
    ...rows[1],
    id: id(3, 9998),
    accountId: id(1, 4),
    categoryId: id(2, 99),
  },
};
export const exampleInput = {
  accountId: bank.id,
  date: "2025-01-03",
  merchant: "Costco",
  amountCents: -12000,
  kind: "expense",
  categoryId: categoryIds.groceries,
};
