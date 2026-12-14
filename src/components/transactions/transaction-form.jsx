import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kind } from "@/contracts/common";
import { usePeriod } from "@/components/shell/period";
import { useLedger } from "./ledger";
import { parseCents } from "@/finance/money";
import {
  TransactionInput,
  TransactionPatch,
  ImportedTransactionPatch,
  Transaction,
} from "@/contracts/ledger";
import { decimal, labels } from "./format";
export function TransactionForm({ row, done }) {
  const { accounts, categories, saveTransaction } = useLedger();
  const { today, period } = usePeriod();
  const [error, setError] = useState({});
  const locked = row && row.source !== "manual";
  const date = today.startsWith(period)
    ? today
    : period + (period.length === 4 ? "-01-01" : "-01");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    const { amount, ...fields } = form;
    if (!locked) {
      try {
        fields.amountCents = parseCents(amount);
      } catch {
        setError({
          amountCents: "Enter a signed amount with up to two decimal places.",
        });
        return;
      }
    }
    if (!fields.categoryId) {
      if (row?.categorySource === "override" && !row.refundOfId)
        fields.categoryId = null;
      else delete fields.categoryId;
    }
    if (row) {
      if (!fields.note) fields.note = null;
      if (row.refundOfId && fields.kind !== "refund") fields.refundOfId = null;
      for (const key in fields)
        if (row[key] === fields[key]) delete fields[key];
      if (!Object.keys(fields).length) {
        done();
        return;
      }
    }
    try {
      const schema = !row
        ? TransactionInput
        : locked
          ? ImportedTransactionPatch
          : TransactionPatch;
      const input = schema.parse(fields);
      if (row)
        Transaction.parse({
          ...row,
          ...input,
          categoryId: input.categoryId ?? row.categoryId,
        });
      setBusy(true);
      const saved = await saveTransaction(input, row?.id);
      toast.success(
        saved.date.startsWith(period)
          ? "Transaction saved"
          : "Saved outside the selected period",
      );
      done();
    } catch (err) {
      setBusy(false);
      const errors = {};
      for (const issue of err.issues ?? []) {
        const name = issue.path[0] ?? "kind";
        errors[name] =
          name === "amountCents"
            ? "Enter a non-zero signed amount with up to two decimal places."
            : name === "kind"
              ? "Use a negative expense or positive income or refund."
              : "Check this field.";
      }
      setError(
        Object.keys(errors).length
          ? errors
          : { form: "Unable to save. Check your entries and retry." },
      );
    }
  }
  function message(name) {
    return (
      error[name] && (
        <span className="text-destructive" role="alert">
          {error[name]}
        </span>
      )
    );
  }
  return (
    <form className="grid min-w-0 gap-4" onSubmit={submit}>
      {locked && (
        <p>
          Imported from {row.source.toUpperCase()}. Amount, account and date are
          fixed. Changing the category creates an override.
        </p>
      )}
      <label>
        Merchant
        <Input
          name="merchant"
          autoFocus
          defaultValue={row?.merchant}
          required
          maxLength={160}
          aria-invalid={!!error.merchant}
        />
        {message("merchant")}
      </label>
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <label>
          Signed amount (CAD)
          <Input
            name="amount"
            type="text"
            placeholder="Use - for expenses"
            disabled={locked}
            required
            defaultValue={row ? decimal(row.amountCents) : ""}
            aria-invalid={!!error.amountCents}
          />
          {message("amountCents")}
        </label>
        <label>
          Kind
          <select
            name="kind"
            defaultValue={row?.kind}
            aria-invalid={!!error.kind}
          >
            {Kind.options.map((kind) => (
              <option key={kind} value={kind}>
                {labels[kind]}
              </option>
            ))}
          </select>
          {message("kind")}
        </label>
        <label>
          Date
          <Input
            type="date"
            name="date"
            defaultValue={row?.date ?? date}
            required
            disabled={locked}
          />
          {message("date")}
        </label>
        <label>
          Account
          <select
            name="accountId"
            disabled={locked}
            defaultValue={row?.accountId}
            required
          >
            {accounts
              .filter((a) => !a.archived || a.id === row?.accountId)
              .map((a) => (
                <option value={a.id} key={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
          {message("accountId")}
        </label>
      </div>
      <label>
        Category
        <select
          name="categoryId"
          defaultValue={row?.categoryId ?? ""}
          disabled={!!row?.refundOfId}
        >
          <option value="">
            {row ? "Use original category" : "Uncategorized (default)"}
          </option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {message("categoryId")}
      </label>
      <label>
        Note (optional)
        <Input name="note" defaultValue={row?.note ?? ""} maxLength={500} />
        {message("note")}
      </label>
      {message("form")}
      <Button disabled={busy}>
        {row ? "Save changes" : "Add transaction"}
      </Button>
    </form>
  );
}
