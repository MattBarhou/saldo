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
import { DuplicateReview } from "./duplicate-review";
import { TransactionForm } from "./transaction-form";
import { useLedger } from "./ledger";

import { displayDate, labels, money } from "./format";

function RecordDialog({ trigger, title, children }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg sm:p-6">
        <DialogTitle className="pr-10 text-lg">{title}</DialogTitle>
        <DialogDescription>
          All amounts are in Canadian dollars.
        </DialogDescription>
        {children(() => setOpen(false))}
      </DialogContent>
    </Dialog>
  );
}
function AccountForm({ done, account }) {
  const { saveAccount } = useLedger();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const input = Object.fromEntries(form);
    if (account) input.archived = form.has("archived");
    setBusy(true);
    try {
      await saveAccount(input, account?.id);
      toast.success(account ? "Account updated" : "Account created");
      done();
    } catch (err) {
      setError(
        err.issues
          ? "Enter an account name."
          : "Unable to save account. Check your connection and try again.",
      );
      setBusy(false);
    }
  }
  return (
    <form className="grid gap-4" onSubmit={submit}>
      <label>
        Account name
        <Input
          required
          name="name"
          defaultValue={account?.name}
          autoComplete="off"
        />
      </label>
      {account ? (
        <label>
          <input
            type="checkbox"
            name="archived"
            defaultChecked={account.archived}
          />{" "}
          Archived
        </label>
      ) : (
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
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <Button disabled={busy}>
        {account ? "Save account" : "Create account"}
      </Button>
    </form>
  );
}
export function EditAccount({ account }) {
  return (
    <RecordDialog
      title="Edit account"
      trigger={
        <Button variant="outline" aria-label={"Edit " + account.name}>
          Edit
        </Button>
      }
    >
      {(done) => <AccountForm done={done} account={account} />}
    </RecordDialog>
  );
}
export function AddRecord({ account = false, variant, label }) {
  const { accounts } = useLedger();
  account = account || !accounts.some((item) => !item.archived);
  const title = account ? "Add account" : "Add transaction";
  return (
    <RecordDialog
      title={title}
      trigger={
        <Button variant={variant}>
          <Plus />
          {label ?? title}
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
  const { accounts, categories, remove } = useLedger();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState("view");
  if (mode === "edit") return <TransactionForm row={row} done={done} />;
  if (mode === "delete")
    return (
      <div className="grid gap-4">
        <h2 className="wrap-anywhere">
          Delete {row.merchant} ({money(row.amountCents)})?
        </h2>
        <p>This removes the entry from your ledger.</p>
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap gap-4">
          <Button variant="outline" autoFocus onClick={() => setMode("view")}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            className="bg-destructive text-(--destructive-foreground) hover:bg-destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await remove(row.id);
                done();
                toast.success("Transaction deleted");
              } catch {
                setBusy(false);
                setError("Unable to delete. Refresh before retrying.");
              }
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
      {row.duplicateOfId && <DuplicateReview row={row} done={done} />}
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
            labels[row.kind] +
            (row.duplicateOfId ? " · Possible duplicate" : "")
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
