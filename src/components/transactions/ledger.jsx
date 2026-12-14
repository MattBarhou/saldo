"use client";
import { createContext, useContext, useState } from "react";
import { Button } from "@/components/ui/button";
import Link from "next/link";
const LedgerContext = createContext(null);
export function useLedger() {
  return useContext(LedgerContext);
}
export function Ledger({ seed, children }) {
  const [rows, setRows] = useState(seed?.rows);
  const [accounts, setAccounts] = useState(seed?.accounts);
  const [changed, setChanged] = useState(false);
  const [merchant, setMerchant] = useState("");
  function update(row, remove = false) {
    setChanged(true);
    setRows((previous) => {
      const rest = previous.filter((item) => item.id !== row.id);
      return remove ? rest : [row, ...rest];
    });
  }
  if (seed?.error)
    return <Unavailable forbidden={seed.error === "FORBIDDEN"} />;
  return (
    <LedgerContext.Provider
      value={
        seed && {
          ...seed,
          accounts,
          rows,
          changed,
          update,
          merchant,
          setMerchant,
          addAccount: (account) =>
            setAccounts((previous) => [...previous, account]),
        }
      }
    >
      {children}
    </LedgerContext.Provider>
  );
}
export function Unavailable({ forbidden = false }) {
  return (
    <section role="alert" className="panel space-y-4">
      <h2>{forbidden ? "Access denied" : "Financial data unavailable"}</h2>
      <p className="text-muted-foreground">
        {forbidden
          ? "You don’t have access to this account."
          : "The ledger service is unavailable. Please try again later."}
      </p>
      <Button onClick={() => window.location.reload()}>Retry</Button>{" "}
      <Link className="text-primary" href="/login">
        Sign in
      </Link>
    </section>
  );
}
