import { Cents, Query } from "@/contracts/common";
import { Dashboard } from "@/contracts/reports";
import { ledgerRows } from "@/finance/ledger/rows";
import { normalizeMerchant } from "@/finance/ledger/merchants";
import { ratioBps } from "@/finance/money";
import { calendarWindow } from "@/finance/reports/calendar";
import {
  eligibleRows,
  periodRows,
  totalEligible,
} from "@/finance/reports/summary";

function breakdown(rows, field) {
  const groups = new Map();
  for (const row of rows) {
    if (row.kind === "income") continue;
    const { key, display } =
      field === "merchant"
        ? normalizeMerchant(row.merchant)
        : { key: row.categoryId, display: row.categoryId };
    const group = groups.get(key) ?? { label: display, spending: 0n };
    if (display.localeCompare(group.label, "en-CA") < 0) group.label = display;
    group.spending -= BigInt(row.amountCents);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map(({ label, spending }) => ({
      [field]: label,
      spendingCents: Cents.parse(Number(spending)),
    }))
    .sort(
      (a, b) =>
        b.spendingCents - a.spendingCents ||
        a[field].localeCompare(b[field], "en-CA"),
    );
}

/** Build a Dashboard from an owned, unsuppressed ledger before pagination. */
export function buildDashboard(rows, query) {
  const { period, accountId, categoryId } = Query.parse(query);
  const { previousPeriod } = calendarWindow(period);
  if (!previousPeriod)
    throw new RangeError("Previous period outside supported years");
  const filtered = ledgerRows(rows).filter(
    (row) =>
      (!accountId || row.accountId === accountId) &&
      (!categoryId || row.categoryId === categoryId),
  );
  const current = periodRows(filtered, period);
  const eligible = eligibleRows(current);
  const totals = totalEligible(eligible);
  const previous = totalEligible(
    eligibleRows(periodRows(filtered, previousPeriod)),
  );
  const year = period.slice(0, 4);
  return Dashboard.parse({
    period,
    totals,
    comparison: {
      previousPeriod,
      previous,
      spendingChangeBps: ratioBps(
        BigInt(totals.spendingCents) - BigInt(previous.spendingCents),
        BigInt(previous.spendingCents),
      ),
    },
    yearTotals:
      year === period
        ? totals
        : totalEligible(eligibleRows(periodRows(filtered, year))),
    byCategory: breakdown(eligible, "categoryId"),
    topMerchants: breakdown(eligible, "merchant").slice(0, 5),
    recent: current
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
      .slice(0, 5),
  });
}
