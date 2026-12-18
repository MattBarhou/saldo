import { Transaction } from "@/contracts/ledger";
import { z } from "zod";
import { normalizeMerchant } from "@/finance/ledger/merchants";

function fingerprint(row) {
  return JSON.stringify([
    row.accountId,
    row.date,
    row.amountCents,
    normalizeMerchant(row.merchant).key,
  ]);
}

/** Index owned, visible rows. A match is a suggestion only, never an exclusion. */
export function duplicateIndex(existing) {
  const groups = new Map();
  for (const row of existing) {
    const key = fingerprint(row);
    const ids = groups.get(key) ?? [];
    ids.push(row.id);
    groups.set(key, ids);
  }
  return (row) => groups.get(fingerprint(row))?.find((id) => id !== row.id);
}

// A new provider write has no transaction UUID or database timestamp yet.
const candidate = z.union([
  z.strictObject({
    accountId: Transaction.shape.accountId,
    date: Transaction.shape.date,
    merchant: Transaction.shape.merchant,
    amountCents: Transaction.shape.amountCents,
  }),
  Transaction,
]);

/** @type {import("@/contracts/banking-private").FindDuplicates} */
export function findDuplicates(rows, existing) {
  const match = duplicateIndex(Transaction.array().parse(existing));
  const matches = [];
  candidate
    .array()
    .parse(rows)
    .forEach((row, index) => {
      const duplicateOfId = match(row);
      if (duplicateOfId) matches.push({ index, duplicateOfId });
    });
  return matches;
}
