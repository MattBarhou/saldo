import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DuplicateReviewInput } from "@/contracts/banking";
import { TransactionResponse } from "@/contracts/ledger";
import { useLedger, useResource } from "./ledger";
import { money, displayDate } from "./format";

export function DuplicateReview({ row, done }) {
  const { saveTransaction, accounts } = useLedger();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const { data: other, error } = useResource(
    "transactions/" + row.duplicateOfId,
    TransactionResponse,
    0,
    attempt,
  );
  async function decide(duplicateDecision) {
    setBusy(true);
    try {
      await saveTransaction(
        DuplicateReviewInput.parse({ duplicateDecision }),
        row.id,
      );
      done();
      toast.success(
        duplicateDecision === "keep"
          ? "Both transactions kept"
          : "Transaction excluded",
      );
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <section className="grid gap-3 rounded-xl border p-3 text-sm">
      <h3 className="font-semibold text-(--warning)">Possible duplicate</h3>
      {error || (other && other.id !== row.duplicateOfId) ? (
        <p role="alert">
          Couldn’t load the match.{" "}
          <Button variant="outline" onClick={() => retry((n) => n + 1)}>
            Retry
          </Button>
        </p>
      ) : !other ? (
        <p role="status">Loading match…</p>
      ) : (
        <>
          {[row, other].map((item, i) => {
            const account = accounts.find((a) => a.id === item.accountId);
            return (
              <div key={item.id} className="wrap-anywhere">
                <p className="text-xs text-muted-foreground">
                  {i ? "Possible match" : "This entry"} · {item.source} ·{" "}
                  {item.status}
                </p>
                <p className="font-medium">
                  {item.merchant} · {money(item.amountCents)}
                </p>
                <p>
                  {displayDate(item.date)} · {account?.name}
                  {account?.mask && (
                    <>
                      {" "}
                      <span className="inline-block font-mono text-xs">
                        •••• {account.mask}
                      </span>
                    </>
                  )}
                </p>
                {item.note && <p>{item.note}</p>}
              </div>
            );
          })}
          <p>
            {confirm
              ? "Exclude this entry from the ledger and totals? The matching entry will stay."
              : "Both entries stay in your ledger unless you exclude this one."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy}
              variant="outline"
              onClick={() => (confirm ? setConfirm(false) : decide("keep"))}
            >
              {confirm ? "Cancel" : "Keep both"}
            </Button>
            <Button
              disabled={busy}
              variant={confirm ? "destructive" : "ghost"}
              onClick={() => (confirm ? decide("exclude") : setConfirm(true))}
            >
              {confirm ? "Confirm exclusion" : "Exclude this entry"}
            </Button>
          </div>
          {failed && (
            <p role="alert">
              Couldn’t confirm your decision. Refresh before trying again.
            </p>
          )}
        </>
      )}
    </section>
  );
}
