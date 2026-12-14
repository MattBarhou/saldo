import { loadPreview } from "@/components/transactions/seed";
import { Ledger } from "@/components/transactions/ledger";
import { Suspense } from "react";
import { connection } from "next/server";
import { REPORTING_TIMEZONE } from "@/contracts/common";
import { Shell } from "@/components/shell/shell";
import Loading from "./loading";

async function Workspace({ children }) {
  await connection();
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: REPORTING_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return (
    <Shell today={today}>
      <Ledger seed={await loadPreview().catch(() => ({ error: "INTERNAL" }))}>
        {children}
      </Ledger>
    </Shell>
  );
}
export default function Layout({ children }) {
  return (
    <Suspense fallback={<Loading />}>
      <Workspace>{children}</Workspace>
    </Suspense>
  );
}
