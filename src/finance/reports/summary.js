import { Totals } from "@/contracts/reports";
import { ledgerRows } from "@/finance/ledger/rows";
import { ratioBps } from "@/finance/money";
import { calendarWindow } from "@/finance/reports/calendar";

/** Select visible rows in a period, including activity shown only in recent. */
export function periodRows(rows, period) {
  const { start, endExclusive } = calendarWindow(period);
  return rows.filter(
    ({ date }) => date >= start && (!endExclusive || date < endExclusive),
  );
}

/** Eligible posted activity from validated rows for totals and breakdowns. */
export function eligibleRows(rows) {
  return rows.filter(
    ({ status, kind }) =>
      status === "posted" && kind !== "transfer" && kind !== "cardPayment",
  );
}

/** Sum eligible rows exactly, checking safe bounds only on final results. */
export function totalEligible(rows) {
  let spending = 0n;
  let income = 0n;
  for (const row of rows) {
    if (row.kind === "income") income += BigInt(row.amountCents);
    else spending -= BigInt(row.amountCents);
  }
  const savings = income - spending;
  return Totals.parse({
    spendingCents: Number(spending),
    incomeCents: Number(income),
    netSavingsCents: Number(savings),
    savingsRateBps: ratioBps(savings, income),
  });
}

/** Return Totals for one owner's effective transactions in YYYY or YYYY-MM. */
export function summarize(rows, period) {
  return totalEligible(eligibleRows(periodRows(ledgerRows(rows), period)));
}
