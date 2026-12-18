import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { verifiedContext } from "@/server/auth/session";
import { bankingEnvironment } from "@/server/banking/configuration";
import { listAccounts, listCategories } from "@/server/operations/accounts";
import { reportingDate } from "@/finance/reports/calendar";
import { Ledger } from "@/components/transactions/ledger";
import { Shell } from "@/components/shell/shell";
import Loading from "./loading";

async function Workspace({ children }) {
  // Partial prefetch can resolve cookies before Supabase checks session expiry.
  await io();
  const ctx = await verifiedContext().catch(() => null);
  if (!ctx) redirect("/login");
  let seed;
  try {
    const [accounts, categories] = await Promise.all([
      listAccounts(ctx),
      listCategories(ctx),
    ]);
    if (!categories.some((c) => c.key === "uncategorized"))
      throw new Error("Missing categories");
    seed = { accounts, categories, bankingEnvironment: bankingEnvironment() };
  } catch {
    seed = { error: "INTERNAL" };
  }
  return (
    <Shell today={reportingDate(new Date().toISOString())}>
      <Ledger seed={seed}>{children}</Ledger>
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
