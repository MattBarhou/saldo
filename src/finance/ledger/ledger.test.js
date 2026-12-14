import { it, expect } from "vitest";
import {
  categories,
  categoryIds,
  rules,
  merchantVariants,
  transactions,
  otherLedger,
} from "../../../tests/fixtures/ledger";
import { categorize, normalizeMerchant } from "@/finance/ledger/merchants";
import { identifyTransfers } from "@/finance/ledger/transfers";
import { summarize } from "@/finance/reports/summary";

it("normalizes variants without erasing meaningful numbers", () => {
  for (const raw of merchantVariants)
    expect(normalizeMerchant(raw).key).toBe("tim hortons");
  expect(normalizeMerchant("  Store  42 Terminal #012 ")).toEqual({
    key: "store 42",
    display: "Store 42",
  });
  expect(() => normalizeMerchant(" ")).toThrow();
});

it("uses override, highest exact rule, mapped provider, then uncategorized", () => {
  const higher = { ...rules[0], priority: 2, categoryId: categoryIds.dining };
  const ordered = [rules[0], higher];
  const resolve = (key, provider, override) =>
    categorize(key, ordered, provider, override, categories);
  expect(resolve("walmart", "shopping", categoryIds.groceries)).toEqual({
    categoryId: categoryIds.groceries,
    categorySource: "override",
  });
  expect(resolve("Walmart", "shopping")).toEqual({
    categoryId: categoryIds.dining,
    categorySource: "rule",
  });
  expect(resolve("walmart express", "health")).toEqual({
    categoryId: categoryIds.health,
    categorySource: "provider",
  });
  expect(resolve("unknown", "unmapped")).toEqual({
    categoryId: categoryIds.uncategorized,
    categorySource: "default",
  });
  expect(() => resolve("unknown", null, otherLedger.category.id)).toThrow();
  expect(ordered[0]).toEqual(rules[0]);
});

const legs = transactions.filter(({ kind }) =>
  ["cardPayment", "transfer"].includes(kind),
);
const [out, incoming, debit, credit] = legs;

it("pairs both directions and excludes even single confirmed legs", () => {
  expect(identifyTransfers(transactions)).toEqual([
    { outId: out.id, inId: incoming.id, kind: "transfer" },
    { outId: debit.id, inId: credit.id, kind: "cardPayment" },
  ]);
  for (const row of legs)
    expect(summarize([row], "2025")).toMatchObject({
      spendingCents: 0,
      incomeCents: 0,
    });
});

it("keeps purchases despite equal card payments", () => {
  const purchase = {
    ...transactions[2],
    date: credit.date,
    amountCents: debit.amountCents,
  };
  expect(identifyTransfers([purchase, credit])).toEqual([]);
  expect(summarize([purchase, debit, credit], "2025").spendingCents).toBe(
    45000,
  );
});

it("requires distinct accounts, equal amounts, unique evidence and at most three days", () => {
  const a = { ...out, kind: "expense", date: "2024-12-30" };
  const b = { ...incoming, kind: "income", date: "2025-01-02" };
  expect(identifyTransfers([b, a])).toEqual([
    { outId: a.id, inId: b.id, kind: "transfer" },
  ]);
  for (const change of [
    { accountId: a.accountId },
    { amountCents: 1 },
    { status: "pending" },
    { date: "2025-01-03" },
    { merchant: "Salary" },
  ])
    expect(identifyTransfers([a, { ...b, ...change }])).toEqual([]);
  expect(identifyTransfers([a, b, { ...b, id: credit.id }])).toEqual([]);
  expect(identifyTransfers([a, b, { ...a, id: debit.id }])).toEqual([]);
});
