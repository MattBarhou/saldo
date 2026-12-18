import Link from "next/link";
import { useLedger } from "@/components/transactions/ledger";
import { bankStatus } from "./banking";
import { displayDate } from "@/components/transactions/format";

export function HistoryNotice({ period, accountId }) {
  const {
    banking: { banks, error },
    accounts,
  } = useLedger();
  const relevant = accounts.filter(
    (a) => a.connectionId && (!accountId || a.id === accountId),
  );
  if (error && relevant.length)
    return (
      <p role="status" className="text-sm text-(--warning)">
        Bank status unavailable. Saved data may be out of date.{" "}
        <Link className="underline" href="/accounts">
          Check accounts
        </Link>
      </p>
    );
  const notices = banks?.filter(
    (b) =>
      (!accountId || relevant.some((a) => a.connectionId === b.id)) &&
      (b.status !== "disconnected" || b.retainHistory) &&
      (b.status !== "active" ||
        b.sync.phase !== "idle" ||
        b.sync.history !== "complete" ||
        b.sync.issue ||
        !b.sync.earliestPosted ||
        b.sync.earliestPosted.slice(0, 4) >= period.slice(0, 4) ||
        b.sync.requestedFrom?.slice(0, 4) >= period.slice(0, 4)),
  );
  if (!notices?.length) return null;
  return (
    <div
      role="status"
      className="rounded-xl bg-muted p-4 text-sm wrap-anywhere"
    >
      {notices.map((b) => (
        <p key={b.id}>
          {b.institution} · {bankStatus(b)}
          {b.sync.earliestPosted &&
            " · Earliest posted entry " + displayDate(b.sync.earliestPosted)}
        </p>
      ))}
      Totals and comparisons may be incomplete.{" "}
      <Link href="/accounts" className="font-medium text-primary underline">
        Check accounts
      </Link>
    </div>
  );
}
