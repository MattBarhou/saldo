import "server-only";
import { AccountSnapshot } from "@/contracts/banking-private";

export async function snapshotFor(adapter, client, token) {
  const snapshot = AccountSnapshot.parse(
    await adapter.listAccounts(client, token, "cached"),
  );
  const ids = [
    ...snapshot.accounts.map((a) => a.externalId),
    ...snapshot.unsupportedIds,
  ];
  if (new Set(ids).size !== ids.length) throw new Error("review");
  return snapshot;
}
