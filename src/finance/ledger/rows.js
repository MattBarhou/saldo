import { Account } from "@/contracts/banking";
import { Transaction } from "@/contracts/ledger";

/** Fail closed if a read includes an account outside the verified owner's scope. */
export function assertOwnedAccounts(rows, ownedAccounts) {
  const ids = new Set(
    Account.array()
      .parse(ownedAccounts)
      .map(({ id }) => id),
  );
  for (const row of rows) {
    if (!ids.has(row.accountId)) throw new RangeError("Account outside ledger");
  }
}

/** Validate one owner's effective, unsuppressed ledger. Keep duplicate suggestions. */
export function ledgerRows(rows) {
  const index = new Map();
  for (const row of Transaction.array().parse(rows)) {
    const existing = index.get(row.id);
    if (
      existing &&
      Object.keys(row).some((key) => existing[key] !== row[key])
    ) {
      throw new RangeError("Conflicting transaction snapshots");
    }
    index.set(row.id, row);
  }
  for (const row of index.values()) {
    const purchase = index.get(row.refundOfId);
    // Older purchases may be outside the supplied effective reporting window.
    if (!purchase) continue;
    if (purchase.kind !== "expense")
      throw new RangeError("Invalid refund target");
    row.categoryId = purchase.categoryId;
  }
  return [...index.values()];
}
