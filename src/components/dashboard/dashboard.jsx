"use client";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { periodName, usePeriod } from "@/components/shell/period";
import { useLedger, Unavailable } from "@/components/transactions/ledger";
import { readPage } from "@/components/transactions/preview";
import { Rows } from "@/components/transactions/rows";
import { AddRecord } from "@/components/transactions/editor";
import { Summary } from "./summary";
import { Breakdown } from "./breakdown";

export function Dashboard() {
  const ledger = useLedger();
  const { period, changePeriod, today } = usePeriod();
  const reduced = useReducedMotion();
  if (!ledger) return <Unavailable />;
  const { report, rows, changed, setMerchant } = ledger;
  const recorded = period === report.period;
  const recent = readPage(rows, { period, pageSize: 5 });
  return (
    <motion.div
      key={period}
      initial={reduced ? false : { opacity: 0.6 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.12 }}
      className="grid min-w-0 grid-cols-1 gap-8"
    >
      {recorded ? (
        <>
          <div className="grid gap-4">
            <p className="text-sm text-muted-foreground" role="status">
              Sample report · {periodName(period)}
              {changed
                ? " · Recorded totals and rankings exclude preview edits."
                : ""}
            </p>
            <Summary report={report} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-6 lg:grid-cols-12">
            <Breakdown items={report.byCategory} />
            <Breakdown items={report.topMerchants} merchants />
          </div>
        </>
      ) : (
        <section className="panel flex flex-wrap items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <span className="rounded-xl bg-accent p-3 text-primary">
              <CalendarDays />
            </span>
            <div>
              <h2>
                {periodName(period)}
                {today.startsWith(period) ? " to date" : ""}
              </h2>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">
                No summary is recorded for this period. Explore the sample
                report to see spending, savings and top merchants.
              </p>
            </div>
          </div>
          <Button onClick={() => changePeriod(report.period)}>
            View {periodName(report.period)} <ArrowRight />
          </Button>
        </section>
      )}
      <section className="panel">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <h2>Recent transactions</h2>
          <div className="flex flex-wrap items-center gap-4">
            <Link
              className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary"
              href={"/transactions?period=" + period}
              onClick={() => setMerchant("")}
            >
              View all <ArrowRight />
            </Link>
            <AddRecord />
          </div>
        </div>
        {recent.items.length ? (
          <Rows result={recent} query={{ period }} />
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No transactions in {periodName(period)}. Add a transaction to get
            started.
          </p>
        )}
        <p className="mt-4 border-t pt-4 text-xs text-muted-foreground">
          Sample ledger · Edits reset on reload. CSV import and bank connections
          are coming soon.
        </p>
      </section>
    </motion.div>
  );
}
