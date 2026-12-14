import { ledgerRows } from "@/finance/ledger/rows";
import { normalizeMerchant } from "@/finance/ledger/merchants";

function evidence(row) {
  if (row.kind === "refund") return null;
  if (row.kind === "transfer" || row.kind === "cardPayment") return row.kind;
  const { key } = normalizeMerchant(row.merchant);
  if (/^(?:credit )?card payment$/.test(key)) return "cardPayment";
  if (/^(?:internal|savings|account) transfer$/.test(key)) return "transfer";
  return null;
}

/** Propose only mutually unique posted pairs. Require evidence on both legs. */
export function identifyTransfers(rows) {
  const inflows = new Map();
  const outflows = [];
  for (const row of ledgerRows(rows)) {
    if (row.status !== "posted") continue;
    const kind = evidence(row);
    if (!kind) continue;
    if (row.amountCents < 0) outflows.push({ row, kind });
    else {
      const group = inflows.get(row.amountCents) ?? [];
      group.push({ row, kind });
      inflows.set(row.amountCents, group);
    }
  }

  const candidates = [];
  const counts = new Map();
  for (const { row: out, kind } of outflows) {
    for (const { row: incoming, kind: otherKind } of inflows.get(
      -out.amountCents,
    ) ?? []) {
      if (out.accountId === incoming.accountId) continue;
      // ISO date-only UTC midnights measure calendar days without DST shifts.
      if (
        Math.abs(Date.parse(out.date) - Date.parse(incoming.date)) >
        3 * 86400000
      )
        continue;
      candidates.push({
        outId: out.id,
        inId: incoming.id,
        kind: [kind, otherKind].includes("cardPayment")
          ? "cardPayment"
          : "transfer",
      });
      for (const id of [out.id, incoming.id])
        counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return candidates.filter(
    ({ outId, inId }) => counts.get(outId) === 1 && counts.get(inId) === 1,
  );
}
