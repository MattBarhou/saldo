"use client";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight } from "lucide-react";

import { periodName, usePeriod } from "@/components/shell/period";
import {
  useLedger,
  Unavailable,
  useResource,
} from "@/components/transactions/ledger";
import { DashboardResponse } from "@/contracts/reports";
import { Rows } from "@/components/transactions/rows";
import { AddRecord } from "@/components/transactions/editor";
import { HistoryNotice } from "@/components/accounts/history-notice";
import { Summary } from "./summary";
import { Breakdown } from "./breakdown";

export function Dashboard() {
  const ledger = useLedger();
  const { period, today } = usePeriod();
  const reduced = useReducedMotion();
  const { data: report, error } = useResource(
    "dashboard?period=" + period,
    DashboardResponse,
  );
  if (error) return <Unavailable forbidden={error === "FORBIDDEN"} />;
  if (!report)
    return (
      <p role="status" aria-busy="true">
        Loading summary…
      </p>
    );
  const { setMerchant } = ledger;
  const recent = {
    items: report.recent,
    total: report.recent.length,
    page: 1,
    pageSize: 5,
  };
  return (
    <motion.div
      key={period}
      initial={reduced ? false : { opacity: 0.6 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.12 }}
      className="grid min-w-0 grid-cols-1 gap-8"
    >
      <div className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          {periodName(period)}
          {today.startsWith(period) ? " to date" : ""}
        </p>
        <HistoryNotice period={period} />
        <Summary report={report} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-6 lg:grid-cols-12">
        <Breakdown items={report.byCategory} />
        <Breakdown items={report.topMerchants} merchants />
      </div>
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
            No transactions in {periodName(period)}.{" "}
            <Link className="text-primary underline" href="/accounts">
              Connect a bank
            </Link>{" "}
            or add a transaction manually.
          </p>
        )}
      </section>
    </motion.div>
  );
}
