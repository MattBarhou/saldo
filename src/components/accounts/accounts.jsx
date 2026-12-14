"use client";
import { Landmark } from "lucide-react";
import { useLedger, Unavailable } from "@/components/transactions/ledger";
import { AddRecord, EditAccount } from "@/components/transactions/editor";
export function Accounts() {
  const data = useLedger();
  if (!data) return <Unavailable />;
  return (
    <section className="panel">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <h2>Accounts in CAD</h2>
        <AddRecord account />
      </div>
      {data.accounts.map((account) => (
        <div key={account.id} className="flex items-center gap-4 border-t py-4">
          <Landmark />
          <div className="min-w-0 flex-1 wrap-anywhere">
            {account.name}
            <div className="text-sm text-muted-foreground capitalize">
              {account.type}
              {account.archived ? " · Archived" : ""}
            </div>
          </div>
          {account.mask && (
            <span className="font-mono text-sm">•••• {account.mask}</span>
          )}
          <EditAccount account={account} />
        </div>
      ))}
      {!data.accounts.length && (
        <p className="text-sm text-muted-foreground">
          Add a CAD account to start recording transactions.
        </p>
      )}
    </section>
  );
}
