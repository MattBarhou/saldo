import { describe, expect, it, vi } from "vitest";
import * as bank from "@/contracts/banking";
import * as privateBank from "@/contracts/banking-private";
import {
  BankingErrorResponse,
  BankIssue,
  ERROR_STATUS,
} from "@/contracts/errors";
import { Transaction } from "@/contracts/ledger";
import { AccountType, Currency } from "@/contracts/common";
import * as fixture from "../fixtures/banking";
import { adapterDouble } from "../fixtures/banking-doubles";

vi.mock("server-only", () => ({}));
const {
  linkedAccounts,
  lifecycle,
  link,
  exchange,
  providerError,
  pages,
  snapshot,
  claim,
  changes,
  ownerGraphs,
} = fixture;
const rejected = (schema, input) =>
  expect(schema.safeParse(input).success).toBe(false);

describe("public banking boundary", () => {
  it("restricts providers, currency, account types and private environments", () => {
    expect(bank.BankProvider.options).toEqual(["plaid"]);
    expect(AccountType.options).toEqual(["chequing", "savings", "credit"]);
    expect(Currency.value).toBe("CAD");
    expect(privateBank.BankEnvironment.options).toEqual([
      "sandbox",
      "production",
    ]);
    rejected(bank.BankProvider, "csv");
    rejected(privateBank.AdapterFailure, "raw SDK error");
    privateBank.AdapterFailure.parse("RESTART_SYNC");
  });
  it("prevents development and production fixture imports", async () => {
    try {
      for (const mode of ["development", "production"]) {
        vi.resetModules();
        vi.stubEnv("NODE_ENV", mode);
        await expect(import("../fixtures/banking")).rejects.toThrow(
          /test-only|development-only/,
        );
      }
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
  it("accepts all recorded HTTP envelopes with independent results", () => {
    const first = fixture.routeExamples();
    expect(first.accounts.data.map((a) => a.type)).toEqual([
      "chequing",
      "savings",
      "credit",
    ]);
    first.accounts.data.pop();
    expect(fixture.routeExamples().accounts.data).toHaveLength(3);
    expect(first.exchange.data.sync.phase).toBe("queued");
    expect(first.progress.data.lastResult.added).toBe(3);
  });
  it("normalizes legacy accounts to null and preserves nullable CAD balances", () => {
    const { balance, ...legacy } = linkedAccounts[0];
    expect(bank.Account.parse(legacy).balance).toBeNull();
    expect(bank.ConnectedAccount.array().parse(linkedAccounts)).toEqual(
      linkedAccounts,
    );
    rejected(bank.Account, { ...legacy, connectionId: null, balance });
    rejected(bank.ConnectedAccount, { ...legacy, connectionId: null });
    for (const patch of [
      { currency: "USD" },
      { currentCents: 0.5 },
      { availableCents: 2 ** 53 },
      { source: "estimate" },
      { asOf: "2025-05-05" },
    ])
      rejected(bank.Balance, { ...balance, ...patch });
  });
  it("separates create, update, OAuth resume and exchange", () => {
    const connectionId = lifecycle.active.id;
    for (const input of [{}, { connectionId }, { resume: true }])
      expect(bank.LinkTokenInput.parse(input)).toEqual(input);
    for (const input of [
      { connectionId, resume: true },
      { userId: claim.userId },
      { accessToken: "private" },
    ])
      rejected(bank.LinkTokenInput, input);
    expect(bank.ExchangeInput.parse(exchange).attemptId).toBe(link.attemptId);
    expect(bank.IdempotencyKey.parse(fixture.exchangeKey)).toBe(
      fixture.exchangeKey,
    );
    rejected(bank.ExchangeInput, { publicToken: "test" });
    rejected(bank.IdempotencyKey, "retry");
    rejected(bank.ExchangeInput, { ...exchange, connectionId });
  });
  it.each([
    "accessToken",
    "access_token",
    "secret",
    "encryptionKey",
    "cursor",
    "providerItemId",
    "userId",
  ])("rejects private field %s even in nested responses", (field) => {
    const extra = { [field]: "synthetic" };
    rejected(bank.LinkTokenResponse, { data: { ...link, ...extra } });
    rejected(bank.ConnectionResponse, {
      data: { ...lifecycle.active, ...extra },
    });
    rejected(bank.SyncResponse, {
      data: { ...lifecycle.active.sync, ...extra },
    });
    rejected(bank.AccountsResponse, {
      data: [
        {
          ...linkedAccounts[0],
          balance: { ...linkedAccounts[0].balance, ...extra },
        },
      ],
    });
    rejected(BankingErrorResponse, {
      error: { ...providerError.error, ...extra },
    });
  });
  it("distinguishes bank reauthentication from a Saldo session error", () => {
    for (const state of Object.values(lifecycle)) bank.Connection.parse(state);
    bank.ReauthenticationRequired.parse(lifecycle.attention);
    rejected(bank.ReauthenticationRequired, lifecycle.active);
    rejected(bank.Connection, { ...lifecycle.attention, status: "active" });
    expect(BankIssue.parse(lifecycle.attention.sync.issue)).toBe("reauth");
    expect(
      ERROR_STATUS[BankingErrorResponse.parse(providerError).error.code],
    ).toBe(502);
    for (const patch of [
      { message: "raw SDK diagnostic" },
      { fields: { reason: ["private"] } },
      { code: "UPSTREAM" },
    ])
      rejected(BankingErrorResponse, {
        error: { ...providerError.error, ...patch },
      });
  });
  it("allows no client cursor, owner, fabricated counts or invalid history", () => {
    bank.SyncInput.parse({});
    rejected(bank.SyncInput, { cursor: "first" });
    rejected(bank.SyncInput, { userId: claim.userId });
    const { sync } = lifecycle.active;
    bank.SyncResponse.parse({ data: { ...sync, phase: "running" } });
    for (const patch of [
      { phase: "done" },
      { revision: -1 },
      { history: "lost" },
      { requestedFrom: "2025-02-29" },
      { lastResult: { ...sync.lastResult, added: -1 } },
    ])
      rejected(bank.SyncState, { ...sync, ...patch });
  });
  it("requires explicit retention and deletion choices", () => {
    bank.DisconnectInput.parse({ retainHistory: false });
    rejected(bank.DisconnectInput, {});
    bank.DisconnectResponse.parse({ data: lifecycle.disconnected });
    rejected(bank.DisconnectResponse, { data: lifecycle.active });
    bank.PurgeHistoryInput.parse({ confirm: true });
    rejected(bank.PurgeHistoryInput, { confirm: false });
  });
  it("links duplicate candidates and restricts review fields", () => {
    const [original, candidate] = Transaction.array().parse(
      fixture.duplicatePair,
    );
    expect(candidate.duplicateOfId).toBe(original.id);
    for (const duplicateDecision of ["keep", "exclude"])
      bank.DuplicateReviewInput.parse({ duplicateDecision });
    rejected(bank.DuplicateReviewInput, { duplicateDecision: "delete" });
    rejected(bank.DuplicateReviewInput, {
      duplicateDecision: "keep",
      amountCents: -1,
    });
  });
  it("keeps test owners, accounts and connection IDs disjoint", () => {
    const [first, second] = ownerGraphs;
    expect(first.userId).not.toBe(second.userId);
    expect(first.connection.id).not.toBe(second.connection.id);
    for (const graph of ownerGraphs) {
      bank.Connection.parse(graph.connection);
      for (const a of bank.ConnectedAccount.array().parse(graph.accounts))
        expect(a.connectionId).toBe(graph.connection.id);
    }
    expect(
      second.accounts.some((a) => first.accounts.some((b) => a.id === b.id)),
    ).toBe(false);
    expect(claim.userId).toBe(first.userId);
  });
});

describe("private projections and recorded sequences", () => {
  it("validates complete sequences and rejects interrupted batches", () => {
    privateBank.PrepareSyncInput.parse(fixture.initialInput);
    privateBank.PrepareSyncInput.parse({
      ...fixture.initialInput,
      pages: pages.incremental,
    });
    rejected(privateBank.PrepareSyncInput, {
      ...fixture.initialInput,
      pages: pages.interrupted,
    });
    expect(privateBank.Claim.parse(claim).cursor).toBe(
      pages.initial[0].nextCursor,
    );
    expect(lifecycle.interrupted.sync.revision).toBe(
      lifecycle.active.sync.revision,
    );
    rejected(privateBank.Claim, { ...claim, environment: "development" });
  });
  it("records pending replacement across pages, modification and removal", () => {
    const batch = privateBank.SyncBatch.parse({ snapshot, changes });
    const [first, last] = pages.incremental;
    expect(batch.changes.replacements[0]).toEqual({
      pendingId: first.removed[0],
      postedId: last.added[0].externalId,
    });
    expect(batch.changes.upserts[1]).toMatchObject(first.modified[0]);
    expect(batch.changes.removed).toEqual(["void"]);
    expect(batch.changes.nextCursor).toBe(last.nextCursor);
    privateBank.Suggestion.parse({
      externalId: "purchase",
      duplicateOfId: fixture.duplicatePair[0].id,
    });
  });
  it("rejects non-CAD projections and wrong signs", () => {
    rejected(privateBank.ProviderRow, fixture.unsupported);
    rejected(privateBank.ProviderAccount, {
      ...snapshot.accounts[0],
      currency: "USD",
    });
    for (const amountCents of [0, 0.5, 123])
      rejected(privateBank.ProviderRow, {
        ...pages.initial[0].added[0],
        amountCents,
      });
    rejected(bank.Account, snapshot.accounts[0]);
  });
  it("offers deterministic doubles and identical webhook redelivery without I/O", async () => {
    const adapter = adapterDouble(pages.incremental);
    expect(await adapter.listAccounts()).toEqual(snapshot);
    for (const page of pages.incremental)
      expect(await adapter.syncPage()).toEqual(page);
    await expect(adapter.syncPage()).rejects.toThrow("No recorded page");
    const [a, b] = fixture.webhookReplay;
    expect(a).toEqual(b);
    expect(a.item_id).toBe((await adapter.getItem()).itemId);
    rejected(bank.ExchangeResponse, { data: await adapter.exchangeToken() });
  });
});
