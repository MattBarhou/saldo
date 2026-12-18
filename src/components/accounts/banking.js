import {
  AccountsResponse,
  ConnectionsResponse,
  SyncResponse,
  SyncInput,
  LinkTokenResponse,
  LinkTokenInput,
  ExchangeResponse,
  ExchangeInput,
  IdempotencyKey,
  DisconnectResponse,
  DisconnectInput,
  PurgeHistoryInput,
} from "@/contracts/banking";
import { request } from "@/components/transactions/api";

const path = (id) => "connections/" + id;

export const banking = {
  list: (signal) => request("connections", ConnectionsResponse, { signal }),
  accounts: (signal) => request("accounts", AccountsResponse, { signal }),
  progress: (id, signal) =>
    request(path(id) + "/sync", SyncResponse, { signal }),
  sync: (id) =>
    request(path(id) + "/sync", SyncResponse, {
      method: "POST",
      input: SyncInput.parse({}),
    }),
  issue: (input, signal) =>
    request("plaid/link-token", LinkTokenResponse, {
      method: "POST",
      input: LinkTokenInput.parse(input),
      signal,
    }),
  disconnect: (id, retainHistory) =>
    request(path(id), DisconnectResponse, {
      method: "DELETE",
      input: DisconnectInput.parse({ retainHistory }),
    }),
  purge: (id) =>
    request(path(id) + "/history", null, {
      method: "DELETE",
      input: PurgeHistoryInput.parse({ confirm: true }),
    }),
};

// A retry of the same exchange must reuse both the attempt and its UUID.
export function linkCompletion({ connectionId, attemptId }, publicToken) {
  if (connectionId) return () => banking.sync(connectionId);
  const input = ExchangeInput.parse({ attemptId, publicToken });
  const idempotencyKey = IdempotencyKey.parse(crypto.randomUUID());
  return () =>
    request("plaid/exchange", ExchangeResponse, {
      method: "POST",
      input,
      idempotencyKey,
    });
}

export function bankingError(error) {
  switch (error?.code) {
    case "FORBIDDEN":
      return "You don’t have permission to manage this connection.";
    case "RATE_LIMITED":
      return "Too many requests. Wait a few minutes before trying again.";
    case "CONFLICT":
      return "Check existing connections and retained history before trying again. This bank may already be linked.";
    case "VALIDATION":
      return "Check your selection. Only supported Canadian dollar accounts can be linked.";
    case "PROVIDER_ERROR":
      return "Banking service unavailable. Try again later.";
    default:
      return "Couldn’t confirm the bank update. Check your connections before retrying.";
  }
}

export function syncing({ phase }) {
  return phase === "queued" || phase === "running";
}

export function needsLink({ status, sync }) {
  return status === "attention" && ["reauth", "consent"].includes(sync.issue);
}

export function bankStatus(bank) {
  const { status, sync } = bank;
  if (status === "disconnected") return "Disconnected";
  if (status === "disconnecting")
    return sync.issue === "revocation" ? "Revocation delayed" : "Disconnecting";
  if (needsLink(bank)) return "Reconnect required";
  if (sync.issue === "unavailable") return "Institution unavailable";
  if (sync.phase === "failed") return "Synchronization failed";
  if (status === "attention" || sync.issue) return "Needs attention";
  if (sync.history === "waiting" || (!bank.lastSyncedAt && syncing(sync)))
    return "Initial synchronization";
  if (sync.history === "initial") return "Loading history";
  if (syncing(sync))
    return sync.phase === "queued" ? "Sync queued" : "Synchronizing";
  return "Connected";
}
