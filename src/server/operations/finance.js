import "server-only";
import { fail } from "@/server/http/errors";

// G1 handoff: replace these stubs with the F2 exports. Never invent balances.
export function normalizeMerchant(raw) {
  return { display: raw, key: raw };
}

export function buildDashboard(rows, { period }) {
  if (rows.length) fail("INTERNAL");
  const [year, month] = period.split("-");
  const prior = String(Number(year) - 1).padStart(4, "0");
  const previousPeriod = !month
    ? prior
    : month === "01"
      ? prior + "-12"
      : year + "-" + String(Number(month) - 1).padStart(2, "0");
  const zero = {
    spendingCents: 0,
    incomeCents: 0,
    netSavingsCents: 0,
    savingsRateBps: null,
  };
  return {
    period,
    totals: zero,
    yearTotals: zero,
    comparison: { previousPeriod, previous: zero, spendingChangeBps: null },
    recent: [],
    byCategory: [],
    topMerchants: [],
  };
}
