"use client";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { usePeriod } from "@/components/shell/period";
import { TransactionQuery } from "@/contracts/ledger";
import { useLedger, Unavailable } from "./ledger";
import { readPage } from "./preview";
import { AddRecord } from "./editor";
import { Rows } from "./rows";

export function Transactions() {
  const ledger = useLedger();
  const { period } = usePeriod();
  const params = useSearchParams();
  if (!ledger) return <Unavailable />;
  const { categories, accounts, rows, merchant, setMerchant } = ledger;
  const parsed = TransactionQuery.safeParse({
    ...Object.fromEntries(params),
    period,
    q: merchant,
  });
  const query = parsed.success
    ? parsed.data
    : TransactionQuery.parse({ period });
  const result = readPage(rows, query);
  const { total, page, pageSize } = result;
  function change(fields, reset = false) {
    const next = reset
      ? new URLSearchParams({ period })
      : new URLSearchParams(params);
    next.delete("page");
    for (const [key, value] of Object.entries(fields))
      if (value) next.set(key, value);
      else next.delete(key);
    window.history.replaceState(null, "", "?" + next);
  }
  function reset() {
    setMerchant("");
    change({}, true);
  }
  function sort(id) {
    change({
      sort: id,
      direction:
        query.sort === id && query.direction === "desc" ? "asc" : "desc",
    });
  }
  return (
    <section className="panel grid grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2>Sample activity</h2>
        <AddRecord />
      </div>
      <div className="flex flex-wrap gap-3">
        <Input
          aria-label="Search merchant or note"
          placeholder="Search merchant or note"
          className="flex-[2_1_200px]"
          type="search"
          maxLength={100}
          value={merchant}
          onChange={(e) => {
            setMerchant(e.target.value);
            change({});
          }}
        />
        {[
          ["accountId", "accounts", accounts],
          ["categoryId", "categories", categories],
        ].map(([key, label, options]) => (
          <select
            key={key}
            aria-label={"Filter " + label}
            className="flex-[1_1_145px]"
            value={query[key] ?? ""}
            onChange={(e) => change({ [key]: e.target.value })}
          >
            <option value="">All {label}</option>
            {options.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        ))}
        <select
          className="sm:hidden"
          aria-label="Sort transactions"
          value={query.sort + " " + query.direction}
          onChange={(e) => {
            const [sort, direction] = e.target.value.split(" ");
            change({ sort, direction });
          }}
        >
          {Object.entries({
            "date desc": "Newest first",
            "date asc": "Oldest first",
            "merchant asc": "Merchant A–Z",
            "merchant desc": "Merchant Z–A",
            "amountCents asc": "Lowest amount",
            "amountCents desc": "Highest amount",
          }).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <Button variant="ghost" onClick={reset}>
          Reset
        </Button>
      </div>
      {!parsed.success ? (
        <div role="alert">Invalid filters. Reset to continue.</div>
      ) : total ? (
        <>
          <Rows result={result} query={query} onSort={sort} />
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span aria-live="polite">
              {(page - 1) * pageSize + 1}–
              {(page - 1) * pageSize + result.items.length} of {total}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                aria-label="Previous page"
                disabled={page === 1}
                onClick={() => change({ page: page - 1 })}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="outline"
                aria-label="Next page"
                disabled={page * pageSize >= total}
                onClick={() => change({ page: page + 1 })}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        </>
      ) : (
        <p role="status" className="py-12 text-center text-muted-foreground">
          No transactions found. Reset filters or choose another period.
        </p>
      )}
    </section>
  );
}
