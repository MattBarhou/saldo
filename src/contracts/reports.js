import { z } from "zod";
import {
  Id,
  Name,
  Cents,
  Bps,
  Period,
  Month,
  DateOnly,
  success,
} from "./common";
import { Transaction } from "./ledger";

export const Totals = z.strictObject({
  spendingCents: Cents,
  incomeCents: Cents,
  netSavingsCents: Cents,
  savingsRateBps: Bps.nullable(),
});
export const Comparison = z.strictObject({
  previousPeriod: Period,
  previous: Totals,
  spendingChangeBps: Bps.nullable(),
});
export const CategorySpend = z.strictObject({
  categoryId: Id,
  spendingCents: Cents,
});
export const MerchantSpend = z.strictObject({
  merchant: Name,
  spendingCents: Cents,
});
const report = z.strictObject({
  period: Period,
  totals: Totals,
  comparison: Comparison,
  byCategory: CategorySpend.array(),
});
/** @typedef {z.infer<typeof Dashboard>} DashboardSummary */
export const Dashboard = report.extend({
  yearTotals: Totals,
  topMerchants: MerchantSpend.array().max(5),
  recent: Transaction.array().max(5),
});
export const Point = z.strictObject({
  bucket: z.union([DateOnly, Month]),
  totals: Totals,
});
/** @typedef {z.infer<typeof Analytics>} AnalyticsReport */
export const Analytics = report.extend({
  priorYearPeriod: Period,
  priorYear: Totals,
  trend: Point.extend({ bucket: Month }).array().length(12),
  daily: Point.extend({ bucket: DateOnly }).array().min(28).max(366),
  byMerchant: MerchantSpend.array(),
});
export const DashboardResponse = success(Dashboard);
export const AnalyticsResponse = success(Analytics);
