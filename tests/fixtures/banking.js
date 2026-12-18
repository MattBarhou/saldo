import * as bank from "@/contracts/banking";
import {
  accounts,
  connections,
  owners,
  otherLedger,
  transactions,
  categories,
  categoryIds,
} from "./ledger";
import { DEFAULT_CURRENCY } from "@/contracts/common";
import { PROVIDER_ERROR_MESSAGE } from "@/contracts/errors";

if (process.env.NODE_ENV !== "test")
  throw new Error("Banking examples are test-only");
const id = (n) => "80000000-0000-4000-8000-" + String(n).padStart(12, "0");
const syncedAt = "2025-02-01T17:00:00Z";
const balance = {
  currency: DEFAULT_CURRENCY,
  source: "cached",
  fetchedAt: syncedAt,
  asOf: null,
};
export const linkedAccounts = accounts.map((account, i) => ({
  ...account,
  balance: {
    ...balance,
    currentCents: [145020, 350000, 4510][i],
    availableCents: [142000, null, 195490][i],
  },
}));
const lastResult = { added: 3, modified: 0, removed: 0, syncedAt };
const sync = {
  phase: "idle",
  history: "complete",
  revision: 1,
  requestedFrom: "2024-01-01",
  earliestPosted: "2025-01-29",
  lastResult,
  issue: null,
};
const active = { ...connections[0], lastSyncedAt: syncedAt, sync };
const queued = {
  ...active,
  lastSyncedAt: null,
  sync: {
    ...sync,
    revision: 0,
    phase: "queued",
    history: "waiting",
    lastResult: null,
    earliestPosted: null,
  },
};
const attention = {
  ...active,
  status: "attention",
  sync: { ...sync, phase: "failed", issue: "reauth" },
};
const disconnecting = {
  ...active,
  status: "disconnecting",
  retainHistory: true,
};
export const lifecycle = {
  queued,
  active,
  attention,
  reauthenticated: { ...active, sync: { ...sync, phase: "queued" } },
  interrupted: {
    ...active,
    sync: { ...sync, phase: "failed", issue: "unavailable" },
  },
  disconnecting,
  disconnected: { ...disconnecting, status: "disconnected" },
};
export const link = {
  linkToken: "synthetic-link",
  expiration: "2025-02-01T18:00:00Z",
  attemptId: id(1),
  connectionId: null,
};
export const exchange = {
  attemptId: link.attemptId,
  publicToken: "synthetic-public",
};
export const exchangeKey = id(2);
export const updateLink = {
  ...link,
  attemptId: id(3),
  connectionId: active.id,
};
export const providerError = {
  error: {
    requestId: id(4),
    code: "PROVIDER_ERROR",
    message: PROVIDER_ERROR_MESSAGE,
  },
};
export const ownerGraphs = [
  { userId: owners[0], connection: active, accounts: linkedAccounts },
  {
    userId: owners[1],
    connection: { ...queued, id: id(5) },
    accounts: [{ ...otherLedger.account, connectionId: id(5) }],
  },
];
const purchase = {
  ...transactions[2],
  id: id(6),
  date: "2025-01-30",
  updatedAt: syncedAt,
  source: "manual",
};
export const duplicatePair = [
  purchase,
  { ...purchase, id: id(7), source: "plaid", duplicateOfId: purchase.id },
];

// These are synthetic provider projections, never application responses.
export const snapshot = {
  accounts: linkedAccounts.map(
    ({ name, type, mask, currency, balance }, i) => ({
      externalId: "account-" + i,
      name,
      type,
      mask,
      currency,
      balance,
    }),
  ),
  unsupportedIds: [],
};
const pending = {
  externalId: "hold",
  externalAccountId: "account-2",
  pendingExternalId: null,
  date: "2025-01-29",
  merchant: "Shell",
  amountCents: -5000,
  currency: DEFAULT_CURRENCY,
  status: "pending",
  kind: "expense",
  providerKey: "transport",
};
const posted = {
  ...pending,
  externalId: "posted",
  pendingExternalId: "hold",
  status: "posted",
  amountCents: -4510,
  date: "2025-02-01",
};
const original = {
  ...pending,
  externalId: "purchase",
  status: "posted",
  merchant: "Costco",
  date: purchase.date,
  amountCents: purchase.amountCents,
  providerKey: "groceries",
};
const initial = {
  added: [
    pending,
    original,
    { ...original, externalId: "void", merchant: "Market" },
  ],
  modified: [],
  removed: [],
  nextCursor: "first",
  hasMore: false,
  history: "complete",
};
const first = {
  added: [],
  modified: [{ ...original, amountCents: -11900 }],
  removed: ["hold", "void"],
  nextCursor: "partial",
  hasMore: true,
  history: "complete",
};
const last = {
  added: [posted],
  modified: [],
  removed: [],
  nextCursor: "second",
  hasMore: false,
  history: "complete",
};
export const pages = {
  initial: [initial],
  incremental: [first, last],
  interrupted: [first],
};
export const unsupported = { ...original, currency: "USD" };
export const claim = {
  userId: owners[0],
  connectionId: active.id,
  environment: "sandbox",
  leaseId: id(8),
  generation: 2,
  revision: 1,
  cursor: initial.nextCursor,
};
export const initialInput = {
  pages: pages.initial,
  accounts: snapshot.accounts,
  existing: [{ row: purchase, externalId: null, suppressed: false }],
  categories,
  rules: [],
};
export const changes = {
  upserts: [
    {
      ...posted,
      merchantKey: "shell",
      categoryId: categoryIds.transport,
      categorySource: "provider",
    },
    {
      ...first.modified[0],
      merchantKey: "costco",
      categoryId: categoryIds.groceries,
      categorySource: "provider",
    },
  ],
  removed: ["void"],
  replacements: [{ pendingId: "hold", postedId: "posted" }],
  suggestions: [],
  history: "complete",
  nextCursor: last.nextCursor,
};
export const delivery = {
  webhook_type: "TRANSACTIONS",
  webhook_code: "SYNC_UPDATES_AVAILABLE",
  item_id: "synthetic-item",
  environment: "sandbox",
};
export const webhookReplay = [
  structuredClone(delivery),
  structuredClone(delivery),
];

// Cloned schema outputs per test. No transport or persistent state.
export function routeExamples() {
  return {
    accounts: bank.AccountsResponse.parse({ data: linkedAccounts }),
    connections: bank.ConnectionsResponse.parse({ data: [lifecycle.active] }),
    link: bank.LinkTokenResponse.parse({ data: link }),
    update: bank.LinkTokenResponse.parse({ data: updateLink }),
    exchange: bank.ExchangeResponse.parse({ data: lifecycle.queued }),
    refresh: bank.SyncResponse.parse({ data: lifecycle.reauthenticated.sync }),
    progress: bank.SyncResponse.parse({ data: lifecycle.active.sync }),
    disconnect: bank.DisconnectResponse.parse({
      data: lifecycle.disconnecting,
    }),
  };
}
