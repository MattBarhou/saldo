import {
  ArrowDownLeft,
  Wallet,
  Percent,
  TrendingDown,
  TrendingUp,
  Minus,
} from "lucide-react";
import { money, rate } from "@/components/transactions/format";
import { periodName } from "@/components/shell/period";

function Value({ value, percent }) {
  if (value === null)
    return (
      <span aria-label="Ratio unavailable" title="Ratio unavailable">
        —
      </span>
    );
  return percent ? rate(value) : money(value);
}
export function Summary({ report }) {
  const { period, totals, yearTotals, comparison } = report;
  const { previous, previousPeriod, spendingChangeBps: delta } = comparison;
  const Trend = delta < 0 ? TrendingDown : delta > 0 ? TrendingUp : Minus;
  const prior = periodName(previousPeriod);
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-6 lg:grid-cols-3">
      <section className="panel flex flex-wrap items-center justify-between gap-6 sm:col-span-2 lg:col-span-3">
        <div>
          <h2 className="text-sm font-medium text-muted-foreground">
            Total spending
          </h2>
          <div className="my-2 text-[28px]/9 font-semibold tracking-[-.02em] wrap-anywhere lg:text-4xl/11">
            {money(totals.spendingCents)}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1 text-xs font-medium text-foreground">
              <Trend />
              <Value value={delta} percent />
            </span>
            vs. {prior}
          </div>
        </div>
        {period.length > 4 && (
          <div className="sm:border-l sm:pr-8 sm:pl-8">
            <p className="text-sm text-muted-foreground">
              {period.slice(0, 4)} spending
            </p>
            <p className="mt-2 text-2xl font-semibold tracking-[-.02em]">
              {money(yearTotals.spendingCents)}
            </p>
          </div>
        )}
      </section>
      {[
        ["incomeCents", "Income", ArrowDownLeft],
        ["netSavingsCents", "Net savings", Wallet],
        ["savingsRateBps", "Savings rate", Percent],
      ].map(([key, title, Icon]) => (
        <section className="panel" key={key}>
          <h2 className="flex items-center justify-between gap-2 text-sm font-medium text-muted-foreground">
            {title}
            <Icon />
          </h2>
          <div
            className={
              "my-2 text-2xl font-semibold tracking-[-.02em] wrap-anywhere " +
              (key === "incomeCents" ? "text-primary" : "")
            }
          >
            <Value value={totals[key]} percent={key === "savingsRateBps"} />
          </div>
          <p className="text-xs text-muted-foreground">
            {prior} ·{" "}
            <Value value={previous[key]} percent={key === "savingsRateBps"} />
          </p>
        </section>
      ))}
    </div>
  );
}
