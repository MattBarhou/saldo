"use client";
import { useEffect, useLayoutEffect, useState } from "react";
import { Landmark } from "lucide-react";
import { useLedger } from "@/components/transactions/ledger";
import { AddRecord, EditAccount } from "@/components/transactions/editor";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AccountName, Institution, LinkedAccount } from "./institution";
import { Consent, BankLink } from "./bank-link";

export function Accounts() {
  const {
    accounts,
    banking: { banks, error, reload, checking, environment },
  } = useLedger();
  const [link, setLink] = useState(null);
  const [notice, setNotice] = useState("");
  // Next can hide this route in Activity. Returning must not reopen Plaid.
  useLayoutEffect(() => () => setLink(null), []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  const empty =
    banks && !error && banks.every((b) => b.status === "disconnected");
  const manual = accounts.filter((a) => !a.connectionId && !a.archived);
  const archived = accounts.filter((a) => a.archived);
  const unmatched = accounts.filter(
    (a) =>
      a.connectionId &&
      !a.archived &&
      !banks?.some((b) => b.id === a.connectionId),
  );
  function start(connectionId, trigger) {
    setNotice("");
    setLink({ connectionId, trigger });
  }
  function done(message) {
    setLink(null);
    setNotice(message);
    requestAnimationFrame(() => {
      const target = link.trigger?.isConnected
        ? link.trigger
        : document.querySelector("#main");
      target?.focus({ preventScroll: true });
    });
  }
  const actions = (
    <div className="flex flex-wrap justify-center gap-2">
      {environment && (
        <Consent start={start} busy={!!link || !banks || !!error} />
      )}
      <AddRecord
        account
        variant="outline"
        label={empty ? "Add manually" : "Add account"}
      />
    </div>
  );
  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Bank accounts · CAD{" "}
          {environment === "sandbox" && (
            <strong className="ml-2 rounded-full bg-accent px-3 py-1 text-accent-foreground">
              Sandbox
            </strong>
          )}
        </p>
        {!empty && actions}
      </div>
      {link && <BankLink connectionId={link.connectionId} done={done} />}
      {notice && (
        <p role="status" className="text-sm text-primary">
          {notice}
        </p>
      )}
      {!environment ? (
        <p role="status">
          Bank connections unavailable. Saved balances may be out of date.
        </p>
      ) : error ? (
        <div
          role="alert"
          className="panel flex flex-wrap items-center justify-between gap-3 text-sm"
        >
          <p>
            Connection status unavailable. {error} Saved balances may be out of
            date.
          </p>
          <Button variant="outline" disabled={checking} onClick={reload}>
            Retry
          </Button>
        </div>
      ) : !banks ? (
        <div role="status" aria-busy="true" className="panel space-y-4">
          <p>Checking connections…</p>
          <Skeleton className="h-16" />
        </div>
      ) : (
        empty && (
          <section className="panel text-center">
            <div className="mx-auto grid max-w-md justify-items-center gap-4 py-6 md:py-10">
              <span className="rounded-2xl bg-accent p-4 text-accent-foreground">
                <Landmark />
              </span>
              <div className="space-y-2">
                <h2 className="text-2xl tracking-tight">Connect your bank</h2>
                <p className="text-muted-foreground">
                  Automatically organize your transactions and understand where
                  your money goes.
                </p>
              </div>
              {actions}
            </div>
          </section>
        )
      )}
      {banks?.map((bank) => (
        <Institution
          key={bank.id}
          bank={bank}
          accounts={accounts.filter((a) => a.connectionId === bank.id)}
          busy={!!link || !!error || checking}
          start={start}
        />
      ))}
      {!!unmatched.length && (
        <section className="panel">
          <h2 className="mb-4">Saved bank accounts</h2>
          {unmatched.map((a) => (
            <LinkedAccount account={a} key={a.id} />
          ))}
        </section>
      )}
      {[
        [manual, "Manual accounts"],
        [archived, "Archived accounts"],
      ].map(
        ([items, title]) =>
          items.length > 0 && (
            <section key={title} className="panel">
              <h2 className="mb-4">{title}</h2>
              {items.map((account) => {
                const bank = banks?.find((b) => b.id === account.connectionId);
                return (
                  <div
                    key={account.id}
                    className="flex items-center justify-between gap-4 border-t py-4 last:pb-0"
                  >
                    <div className="min-w-0 wrap-anywhere">
                      <AccountName account={account} />
                      {account.connectionId && (
                        <p className="text-xs text-muted-foreground">
                          {bank?.institution ?? "Linked account"}
                        </p>
                      )}
                    </div>
                    {(!account.connectionId || bank?.status === "active") && (
                      <EditAccount account={account} />
                    )}
                  </div>
                );
              })}
            </section>
          ),
      )}
    </div>
  );
}
