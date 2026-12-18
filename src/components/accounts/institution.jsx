import { useRef, useState } from "react";
import { Ellipsis, RefreshCw, Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EditAccount } from "@/components/transactions/editor";
import { useLedger } from "@/components/transactions/ledger";
import { money, displayDate } from "@/components/transactions/format";
import { REPORTING_TIMEZONE } from "@/contracts/common";
import {
  bankStatus,
  needsLink,
  syncing,
  banking,
  bankingError,
} from "./banking";
import { Consent } from "./bank-link";

const timestamp = new Intl.DateTimeFormat("en-CA", {
  timeZone: REPORTING_TIMEZONE,
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});
function time(value) {
  return timestamp.format(new Date(value));
}

export function AccountName({ account }) {
  return (
    <div className="min-w-0 wrap-anywhere">
      <p className="font-medium">{account.name}</p>
      <p className="text-sm text-muted-foreground capitalize">
        {account.type === "credit" ? "Credit card" : account.type}{" "}
        {account.mask && (
          <span className="inline-block font-mono text-xs">
            •••• {account.mask}
          </span>
        )}
      </p>
    </div>
  );
}

function Amount({ label, value }) {
  return (
    <div className="min-w-0 sm:text-right">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-medium tabular-nums wrap-anywhere">
        {value == null ? (
          <>
            <span aria-hidden>—</span>
            <span className="sr-only">Unavailable</span>
          </>
        ) : (
          money(value)
        )}
      </dd>
    </div>
  );
}

export function LinkedAccount({ account, editable }) {
  const { balance, type } = account;
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-3 border-t py-4 last:pb-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_4rem]">
      <AccountName account={account} />
      <dl className="col-span-2 row-start-2 grid grid-cols-2 gap-3 sm:col-span-1 sm:col-start-2 sm:row-start-1">
        <Amount
          label={type === "credit" ? "Amount owed" : "Current balance"}
          value={balance?.currentCents}
        />
        <Amount
          label={type === "credit" ? "Available credit" : "Available"}
          value={balance?.availableCents}
        />
      </dl>
      {editable && <EditAccount account={account} />}
      <p className="col-span-full text-xs text-muted-foreground">
        {!balance ? (
          "Balances unavailable"
        ) : (
          <>
            {balance.source === "cached" ? "Cached" : "Live"} · Retrieved{" "}
            {time(balance.fetchedAt)}
            {balance.asOf
              ? " · As of " + time(balance.asOf)
              : balance.source === "cached"
                ? " · May reflect an earlier balance"
                : ""}
          </>
        )}
      </p>
    </div>
  );
}

function Removal({ bank, accounts, disabled }) {
  const {
    banking: { reload },
  } = useLedger();
  const [open, setOpen] = useState(false);
  const [keep, setKeep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const trigger = useRef(null);
  const purge = bank.status === "disconnected";
  const action = purge ? "Delete history" : "Disconnect";
  async function confirm() {
    setBusy(true);
    try {
      if (purge) await banking.purge(bank.id);
      else await banking.disconnect(bank.id, keep);
      setOpen(false);
    } catch (err) {
      setError(bankingError(err));
    } finally {
      setBusy(false);
      reload();
    }
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            ref={trigger}
            disabled={disabled}
            aria-label={"Manage " + bank.institution}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(e) => {
            if (open) e.preventDefault();
          }}
        >
          <DropdownMenuItem
            className="min-h-11 text-destructive"
            onSelect={() => {
              setKeep(false);
              setError("");
              setOpen(true);
            }}
          >
            {action}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
      >
        <DialogContent
          showCloseButton={!busy}
          className="sm:max-w-md sm:p-6"
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            trigger.current?.focus();
          }}
        >
          <DialogTitle className="pr-10 text-lg wrap-anywhere">
            {purge ? "Delete history for " : "Disconnect "}
            {bank.institution}?
          </DialogTitle>
          <DialogDescription>
            {purge
              ? "Permanently delete retained bank transactions and their edits. This cannot be undone."
              : "Sync stops immediately. After the bank confirms revocation, Saldo clears balances and archives these accounts."}{" "}
            Independent manual entries stay in your ledger.
          </DialogDescription>
          <ul className="divide-y">
            {accounts.map((a) => (
              <li key={a.id} className="py-2">
                <AccountName account={a} />
              </li>
            ))}
          </ul>
          {!purge && (
            <>
              <label className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  className="size-5 accent-primary"
                  disabled={busy}
                  checked={keep}
                  onChange={(e) => setKeep(e.target.checked)}
                />
                Keep synced history and edits
              </label>
              <p
                className={keep ? "text-muted-foreground" : "text-destructive"}
              >
                {keep
                  ? "You can delete retained history later."
                  : "After revocation, synced transactions and their edits will be permanently deleted."}
              </p>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button disabled={busy} variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button
              disabled={busy || disabled}
              variant="destructive"
              className="bg-destructive text-(--destructive-foreground) hover:bg-destructive"
              onClick={confirm}
            >
              {purge
                ? "Delete history"
                : keep
                  ? "Disconnect"
                  : "Disconnect and delete"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

const issues = {
  reauth: "Sign in again to resume updates.",
  consent: "Renew bank access to resume updates.",
  unavailable: "Your bank is temporarily unavailable. Try again later.",
  duplicate: "Check for an existing connection or retained history.",
  unsupported:
    "This selection isn’t supported. You can add an account manually.",
  review: "Some changes need review before they can sync.",
  revocation: "Waiting for the bank to confirm removal.",
};

export function Institution({ bank, accounts, start, busy }) {
  const {
    banking: { reload },
  } = useLedger();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const { status, sync, unsupportedAccountCount: count } = bank;
  const result = sync.lastResult;
  const active = status === "active" || status === "attention";
  const stale =
    sync.phase === "failed" || status === "attention" || !!sync.issue;
  const working = syncing(sync);
  async function refresh() {
    setPending(true);
    setError("");
    try {
      await banking.sync(bank.id);
    } catch (err) {
      setError(bankingError(err));
    } finally {
      reload();
      setPending(false);
    }
  }
  return (
    <section className="panel grid grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="rounded-xl bg-muted p-3">
            <Landmark />
          </div>
          <div className="min-w-0">
            <h2 className="wrap-anywhere">{bank.institution}</h2>
            <p
              role="status"
              className={
                "text-sm font-medium " +
                (stale
                  ? "text-(--warning)"
                  : active
                    ? "text-primary"
                    : "text-muted-foreground")
              }
            >
              {bankStatus(bank)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {active &&
            (needsLink(bank) ? (
              <Consent bank={bank} busy={busy || working} start={start} />
            ) : (
              <Button
                variant="outline"
                disabled={busy || pending || working}
                onClick={refresh}
                title="Check for available bank updates"
              >
                <RefreshCw
                  className={
                    working || pending ? "motion-safe:animate-spin" : ""
                  }
                />
                {stale ? "Retry sync" : "Refresh"}
              </Button>
            ))}
          {(active || (status === "disconnected" && bank.retainHistory)) && (
            <Removal
              key={status === "disconnected" ? "purge" : "disconnect"}
              bank={bank}
              accounts={accounts}
              disabled={busy || pending}
            />
          )}
        </div>
      </div>
      <div className="grid gap-1 text-sm text-muted-foreground">
        <p>
          Last successful sync ·{" "}
          {bank.lastSyncedAt ? time(bank.lastSyncedAt) : "Not yet synced"}
        </p>
        {status === "disconnecting" ? (
          <p>
            Sync stopped. Awaiting confirmation from the bank. History will be{" "}
            {bank.retainHistory ? "kept" : "deleted"}.
            {sync.phase === "failed" && (
              <Button variant="outline" disabled={busy} onClick={reload}>
                Check status
              </Button>
            )}
          </p>
        ) : !active ? (
          <p>
            {bank.retainHistory
              ? "History retained. Use Manage to delete it permanently."
              : "No synced history retained."}
          </p>
        ) : (
          <>
            {stale && (
              <p className="text-(--warning)">
                {issues[sync.issue]} Saved data may be out of date.
              </p>
            )}
            {sync.history !== "complete" && (
              <p>History is incomplete. Totals may change.</p>
            )}
            {count > 0 && (
              <p>
                {count} unsupported {count === 1 ? "account" : "accounts"}{" "}
                skipped. Only CAD chequing, savings and credit cards can sync.
              </p>
            )}
            {(result || sync.requestedFrom) && (
              <details>
                <summary className="w-fit cursor-pointer py-2 font-medium text-primary">
                  Sync details
                </summary>
                {result && (
                  <p>
                    Last sync · {result.added} added, {result.modified} updated,{" "}
                    {result.removed} removed
                  </p>
                )}
                {sync.requestedFrom && (
                  <p>Requested from {displayDate(sync.requestedFrom)}</p>
                )}
                {sync.earliestPosted && (
                  <p>
                    Earliest posted entry · {displayDate(sync.earliestPosted)}
                  </p>
                )}
                <p>
                  Refresh checks for available bank updates. Your bank may
                  provide a shorter history.
                </p>
              </details>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
      {accounts
        .filter((a) => !a.archived)
        .map((a) => (
          <LinkedAccount key={a.id} account={a} editable={active} />
        ))}
    </section>
  );
}
