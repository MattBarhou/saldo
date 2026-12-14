import { expect, it } from "vitest";
import {
  transactions,
  replacement,
  accounts,
  otherLedger,
} from "../../../tests/fixtures/ledger";
import { golden } from "../../../tests/fixtures/loaders";
import { assertOwnedAccounts } from "@/finance/ledger/rows";
import { parseCents, ratioBps } from "@/finance/money";
import { reportingDate, calendarWindow } from "@/finance/reports/calendar";
import { summarize } from "@/finance/reports/summary";

const [income, expense, second] = transactions;
const max = Number.MAX_SAFE_INTEGER;

it.each([
  ["0", 0],
  ["-0.00", 0],
  ["+1.2", 120],
  ["0.29", 29],
  ["90071992547409.91", max],
  ["-90071992547409.91", -max],
])("parses %s exactly", (text, cents) => expect(parseCents(text)).toBe(cents));

it.each([
  "",
  "1.005",
  "1e3",
  "1,000",
  "90071992547409.92",
  "-90071992547409.92",
  1.2,
])("rejects invalid decimal %s", (value) =>
  expect(() => parseCents(value)).toThrow(),
);

it("rounds ties away from zero and rejects unsafe ratios", () => {
  expect(ratioBps(1n, 20000n)).toBe(1);
  expect(ratioBps(-1n, 20000n)).toBe(-1);
  expect(ratioBps(-1n, 20001n)).toBe(0);
  expect(ratioBps(1n, -1n)).toBeNull();
  expect(() => ratioBps(BigInt(max), 1n)).toThrow();
});

it("uses Toronto midnight in winter and summer", () => {
  expect(reportingDate("2025-01-01T04:59:59Z")).toBe("2024-12-31");
  expect(reportingDate("2025-07-01T04:00:00Z")).toBe("2025-07-01");
  expect(calendarWindow("2025-01").previousPeriod).toBe("2024-12");
  expect(calendarWindow("2024-12").endExclusive).toBe("2025-01-01");
});

it.each(Object.entries(golden))(
  "matches recorded totals for %s",
  (period, expected) => {
    expect(summarize(transactions, period)).toEqual(expected);
  },
);

it("includes leap day and posts partial refunds in the following month", () => {
  const rows = [
    { ...expense, date: "2024-02-29", amountCents: -125 },
    { ...income, date: "2024-02-01", amountCents: 100 },
    {
      ...second,
      date: "2024-03-01",
      kind: "refund",
      refundOfId: expense.id,
      amountCents: 50,
    },
  ];
  expect(summarize(rows, "2024-02")).toEqual({
    spendingCents: 125,
    incomeCents: 100,
    netSavingsCents: -25,
    savingsRateBps: -2500,
  });
  expect(summarize(rows, "2024-03").spendingCents).toBe(-50);
  expect(summarize(rows, "2024").savingsRateBps).toBe(2500);
});

it("counts posted replacements once and refuses conflicting replays", () => {
  const { pending, posted } = replacement;
  expect(summarize([pending], "2025")).toEqual(golden["2025-12"]);
  expect(summarize([pending, posted, posted], "2025").spendingCents).toBe(5000);
  expect(() =>
    summarize([posted, { ...posted, amountCents: -1 }], "2025"),
  ).toThrow();
});

it("permits intermediate overflow but rejects unsafe outputs", () => {
  const rows = [
    { ...expense, amountCents: -max },
    { ...second, amountCents: -2 },
  ];
  expect(() => summarize(rows, "2024")).toThrow();
  expect(
    summarize([...rows, { ...income, kind: "refund", amountCents: 2 }], "2024")
      .spendingCents,
  ).toBe(max);
});

it("rejects foreign rows before aggregation with verified accounts", () => {
  assertOwnedAccounts(transactions, accounts);
  expect(() =>
    assertOwnedAccounts([...transactions, otherLedger.transaction], accounts),
  ).toThrow();
});

it.each([
  { currency: "USD" },
  { amountCents: 10 },
  { date: "2025-02-29" },
  { userId: "x" },
])("rejects malformed transactions %j", (change) => {
  expect(() => summarize([{ ...expense, ...change }], "2024")).toThrow();
});
