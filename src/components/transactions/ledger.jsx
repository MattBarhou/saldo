"use client";
import { createContext, useContext, useState, useEffect } from "react";
import { useBanking } from "@/hooks/use-banking";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { request } from "./api";
import {
  AccountInput,
  AccountPatch,
  AccountResponse,
} from "@/contracts/banking";
import { TransactionResponse } from "@/contracts/ledger";

const LedgerContext = createContext(null);
export function useLedger() {
  return useContext(LedgerContext);
}

export function Ledger({ seed, children }) {
  const [accounts, setAccounts] = useState(seed.accounts);
  const [revision, refresh] = useState(0);
  const banking = useBanking(setAccounts, refresh, !!seed.bankingEnvironment);
  const [merchant, setMerchant] = useState("");
  useEffect(() => {
    const restore = (e) => {
      if (e.persisted) window.location.reload();
    };
    const session = (e) => {
      if (e.key === "saldo.session") window.location.reload();
    };
    window.addEventListener("pageshow", restore);
    window.addEventListener("storage", session);
    return () => {
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("storage", session);
    };
  }, []);
  async function saveAccount(input, id) {
    const account = await request(
      id ? "accounts/" + id : "accounts",
      AccountResponse,
      {
        method: id ? "PATCH" : "POST",
        input: (id ? AccountPatch : AccountInput).parse(input),
      },
    );
    setAccounts((prev) =>
      id ? prev.map((a) => (a.id === id ? account : a)) : [...prev, account],
    );
    banking.reload();
    refresh((n) => n + 1);
  }
  async function saveTransaction(input, id) {
    const saved = await request(
      id ? "transactions/" + id : "transactions",
      TransactionResponse,
      { method: id ? "PATCH" : "POST", input },
    );
    refresh((n) => n + 1);
    return saved;
  }
  async function remove(id) {
    await request("transactions/" + id, null, { method: "DELETE" });
    refresh((n) => n + 1);
  }
  if (seed.error) return <Unavailable forbidden={seed.error === "FORBIDDEN"} />;
  return (
    <LedgerContext.Provider
      value={{
        banking: { ...banking, environment: seed.bankingEnvironment },
        accounts,
        categories: seed.categories,
        revision,
        merchant,
        setMerchant,
        saveAccount,
        saveTransaction,
        remove,
      }}
    >
      {children}
    </LedgerContext.Provider>
  );
}

/** The URL and mutation revision identify the only result safe to display. */
export function useResource(path, schema, delay = 0, attempt = 0) {
  const { revision } = useLedger();
  const [result, setResult] = useState(null);
  const key = attempt + ":" + revision + ":" + path;
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const data = await request(path, schema, { signal });
        if (!signal.aborted) setResult({ key, data });
      } catch (error) {
        if (!signal.aborted)
          setResult({ key, error: error.code ?? "INTERNAL" });
      }
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, path, schema, delay]);
  return result?.key === key ? result : {};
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
