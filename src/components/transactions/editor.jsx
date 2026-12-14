"use client";
import { useState } from "react";
import { Plus, Trash2, Pencil } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AccountType } from "@/contracts/common";
import { TransactionForm } from "./transaction-form";
import { useLedger } from "./ledger";
import { createAccount } from "./preview";
import { displayDate, labels, money } from "./format";

function RecordDialog({ trigger, title, children }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg sm:p-6">
        <DialogTitle className="pr-10 text-lg">{title}</DialogTitle>
        <DialogDescription>
          Preview only. Changes reset on reload.
        </DialogDescription>
        {children(() => setOpen(false))}
      </DialogContent>
    </Dialog>
  );
}
function AccountForm({ done }) {
  const { addAccount } = useLedger();
  const [error, setError] = useState(false);
  function submit(e) {
    e.preventDefault();
    try {
      addAccount(
        createAccount(Object.fromEntries(new FormData(e.currentTarget))),
      );
    } catch {
      setError(true);
      return;
    }
    toast.success("Account created");
    done();
  }
  return (
    <form className="grid gap-4" onSubmit={submit}>
      <label>
        Account name
        <Input required name="name" autoComplete="off" aria-invalid={error} />
        {error && (
          <span role="alert" className="text-destructive">
            Enter an account name.
          </span>
        )}
      </label>
      <label>
        Type
        <select name="type">
          {AccountType.options.map((type) => (
            <option key={type} value={type}>
              {type.charAt(0).toUpperCase() + type.slice(1)}
            </option>
          ))}
        </select>
      </label>
      <Button>Create account</Button>
    </form>
  );
}
export function AddRecord({ account = false }) {
  const title = account ? "Add account" : "Add transaction";
  return (
    <RecordDialog
      title={title}
      trigger={
        <Button>
          <Plus />
          {title}
        </Button>
      }
    >
      {(done) =>
        account ? <AccountForm done={done} /> : <TransactionForm done={done} />
      }
    </RecordDialog>
  );
}

function Details({ row, done }) {
  const { accounts, categories, update } = useLedger();
  const [mode, setMode] = useState("view");
  if (mode === "edit") return <TransactionForm row={row} done={done} />;
  if (mode === "delete")
    return (
      <div className="grid gap-4">
        <h2 className="wrap-anywhere">
          Delete {row.merchant} ({money(row.amountCents)})?
        </h2>
        <p>This removes the entry from the preview ledger.</p>
        <div className="flex flex-wrap gap-4">
          <Button variant="outline" autoFocus onClick={() => setMode("view")}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            className="bg-destructive text-(--destructive-foreground) hover:bg-destructive"
            onClick={() => {
              update(row, true);
              done();
              toast.success("Transaction deleted");
            }}
          >
            Confirm delete
          </Button>
        </div>
      </div>
    );
  const fields = {
    Date: displayDate(row.date),
    Account: accounts.find((a) => a.id === row.accountId)?.name,
    Category: categories.find((c) => c.id === row.categoryId)?.name,
    "Category source": row.categorySource,
    Kind: labels[row.kind],
    Status: row.status,
    Source: row.source,
    Note: row.note,
  };
  return (
    <>
      <h2 className="wrap-anywhere">{row.merchant}</h2>
      <strong className="text-2xl">{money(row.amountCents)}</strong>
      <dl className="divide-y">
        {Object.entries(fields).map(([key, value]) => (
          <div key={key} className="flex justify-between gap-4 py-2">
            <dt className="text-muted-foreground">{key}</dt>
            <dd className="text-right wrap-anywhere">{value ?? "—"}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-4">
        <Button onClick={() => setMode("edit")}>
          <Pencil />
          Edit transaction
        </Button>
        <Button
          variant="ghost"
          className="text-destructive"
          onClick={() => setMode("delete")}
        >
          <Trash2 />
          Delete
        </Button>
      </div>
    </>
  );
}
export function RowDetails({ row, category, children }) {
  return (
    <RecordDialog
      title="Transaction details"
      trigger={
        <button
          className="min-h-11 w-full text-left font-medium after:absolute after:inset-0"
          aria-label={
            "View " +
            row.merchant +
            " " +
            money(row.amountCents) +
            " on " +
            displayDate(row.date) +
            " · " +
            category +
            " · " +
            row.status +
            " · " +
            labels[row.kind]
          }
        >
          {children}
        </button>
      }
    >
      {(done) => <Details row={row} done={done} />}
    </RecordDialog>
  );
}
