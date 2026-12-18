import { sandboxSettings } from "../fixtures/banking-settings";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { banking, linkCompletion } from "@/components/accounts/banking";
import { POST as issue } from "@/app/api/plaid/link-token/route";
import { POST as exchange } from "@/app/api/plaid/exchange/route";
import {
  POST as sync,
  GET as progress,
} from "@/app/api/connections/[id]/sync/route";
import { GET as list } from "@/app/api/connections/route";
import { GET as accounts } from "@/app/api/accounts/route";
import { createClient } from "@supabase/supabase-js";
import { DELETE as disconnect } from "@/app/api/connections/[id]/route";
import { DELETE as purge } from "@/app/api/connections/[id]/history/route";
import { POST as drain } from "@/app/api/internal/banking/run/route";
import { bankingRuntime } from "@/server/banking/runtime";
import { bankingEnvironment } from "@/server/banking/configuration";
import { identity, seal } from "@/server/banking/crypto";
import { buildDashboard } from "@/finance/reports/dashboard";
import { reportingDate } from "@/finance/reports/calendar";
import { claim, lifecycle, duplicatePair } from "../fixtures/banking";
import { categories } from "../fixtures/ledger";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn() }) }));
vi.mock("@/server/auth/session", () => ({
  routeClient: async () => ({}),
  verifiedContext: async () => ({
    userId: claim.userId,
    db: createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
  }),
}));

const origin = "https://saldo.invalid";
const env = sandboxSettings(origin);
const item = { item_id: "sample", institution_id: "north" };
const account = {
  account_id: "checking",
  name: "Daily",
  type: "depository",
  subtype: "checking",
  balances: { current: 10.01, available: null, iso_currency_code: "CAD" },
};
const token = "synthetic-access-canary";
let rpc, pages, cursors, http;

beforeEach(() => {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  rpc = vi.fn();
  pages = [];
  cursors = [];
  http = vi.fn(async (url, init) => {
    const request = new Request(new URL(url, origin), init);
    const { origin: host, pathname } = new URL(request.url);
    if (host === origin) {
      request.headers.set("origin", origin);
      const base = "/api/connections/" + claim.connectionId;
      const handler = {
        "/api/plaid/link-token": issue,
        "/api/plaid/exchange": exchange,
        "/api/accounts": accounts,
        "/api/connections": list,
        [base + "/sync"]: request.method === "GET" ? progress : sync,
        [base]: disconnect,
        [base + "/history"]: purge,
      }[pathname];
      return handler(request, {
        params: Promise.resolve({ id: claim.connectionId }),
      });
    }
    const body = request.method === "GET" ? {} : await request.json();
    if (host === env.SUPABASE_URL)
      return Response.json(await rpc(pathname.split("/").at(-1), body));
    if (host !== "https://sandbox.plaid.com")
      throw new Error("Unexpected host");
    if (pathname === "/transactions/sync") {
      cursors.push(body.cursor);
      return pages.shift();
    }
    return Response.json(
      {
        "/link/token/create": {
          link_token: "synthetic-link",
          expiration: "2099-01-01T00:00:00Z",
        },
        "/item/public_token/exchange": {
          access_token: token,
          item_id: item.item_id,
        },
        "/item/get": { item },
        "/institutions/get_by_id": {
          institution: {
            institution_id: "north",
            name: "North",
            products: ["transactions"],
            country_codes: ["CA"],
          },
        },
        "/accounts/get": { accounts: [account] },
      }[pathname],
    );
  });
  vi.stubGlobal("fetch", http);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("exposes only validated deployment mode, independent of build mode", () => {
  expect(bankingEnvironment({ ...env, NODE_ENV: "production" })).toBe(
    "sandbox",
  );
  expect(bankingEnvironment({ ...env, PLAID_SECRET: undefined })).toBeNull();
  expect(
    bankingEnvironment({ ...env, PLAID_PRODUCTION_ENABLED: "true" }),
  ).toBeNull();
  expect(bankingEnvironment({ ...env, PLAID_ENV: "production" })).toBeNull();
});

it("reads progress and nullable cached balances through the browser contracts", async () => {
  const linked = {
    id: manual.accountId,
    name: "Daily",
    type: "chequing",
    mask: null,
    archived: false,
    currency: "CAD",
    connectionId: claim.connectionId,
  };
  let first = true;
  rpc.mockImplementation((name) => {
    if (name === "bank_connections") return [lifecycle.active];
    if (!first) return [];
    first = false;
    return [
      {
        ...linked,
        current_cents: 1001,
        available_cents: null,
        fetched_at: lifecycle.active.lastSyncedAt,
        as_of: null,
        balance_source: "cached",
      },
    ];
  });
  expect(await banking.list()).toEqual([lifecycle.active]);
  expect(await banking.progress(claim.connectionId)).toEqual(
    lifecycle.active.sync,
  );
  expect(await banking.accounts()).toMatchObject([
    {
      ...linked,
      balance: {
        currentCents: 1001,
        availableCents: null,
        source: "cached",
        asOf: null,
      },
    },
  ]);
});

it("keeps G1 reads independent when only part of banking is configured", async () => {
  vi.stubEnv("BANK_TOKEN_KEYS", undefined);
  rpc.mockResolvedValue([]);
  expect(await banking.accounts()).toEqual([]);
  expect(rpc.mock.calls.map(([name]) => name)).toEqual(["accounts"]);
  await expect(banking.list()).rejects.toMatchObject({
    code: "PROVIDER_ERROR",
  });
});

it("passes browser mutations through routes, real SDK and encrypted staging", async () => {
  rpc.mockImplementation(
    (_, { op }) =>
      ({
        start: {},
        activate: lifecycle.queued,
        sync: lifecycle.reauthenticated,
        disconnect: lifecycle.disconnecting,
      })[op] ?? null,
  );
  const attempt = await banking.issue({});
  const result = await linkCompletion(attempt, "synthetic-public")();
  expect(result).toEqual(lifecycle.queued);
  expect(
    await linkCompletion({ ...attempt, connectionId: result.id })(),
  ).toEqual(lifecycle.reauthenticated.sync);
  expect(await banking.disconnect(result.id, true)).toEqual(
    lifecycle.disconnecting,
  );
  await banking.purge(result.id);
  const calls = rpc.mock.calls.map(([, body]) => body);
  expect(calls.map((x) => x.op)).toEqual([
    "start",
    "save",
    "reserve",
    "stage",
    "activate",
    "sync",
    "disconnect",
    "purge",
  ]);
  expect(calls.every((x) => x.owner_id === claim.userId)).toBe(true);
  expect(calls[4].p.snapshot.accounts[0].balance).toMatchObject({
    currentCents: 1001,
    availableCents: null,
  });
  expect(JSON.stringify(calls)).not.toContain(token);
  expect(JSON.stringify(calls)).not.toContain(attempt.linkToken);
});

function row(transaction_id, name, amount, extra = {}) {
  return {
    transaction_id,
    name,
    amount,
    account_id: "checking",
    iso_currency_code: "CAD",
    date: "2025-01-30",
    pending: false,
    ...extra,
  };
}
function page(added, next_cursor, has_more = false, extra = {}) {
  return Response.json({
    added,
    next_cursor,
    has_more,
    modified: [],
    removed: [],
    transactions_update_status: "HISTORICAL_UPDATE_COMPLETE",
    ...extra,
  });
}
const [manual] = duplicatePair;
function worker() {
  const { ring } = bankingRuntime();
  const record = {
    claim,
    envelope: seal(ring, identity(claim, item.item_id), token),
    itemId: item.item_id,
    institutionId: item.institution_id,
    revoke: false,
  };
  let pending = true;
  rpc.mockImplementation((name, { op }) => {
    if (name === "bank_claim" && pending) {
      pending = false;
      return record;
    }
    if (op === "read")
      return {
        categories,
        accountIds: [{ externalId: "checking", id: manual.accountId }],
        existing: [{ row: manual, suppressed: false, externalId: null }],
      };
    if (name === "bank_apply") return lifecycle.active.sync.lastResult;
    return null;
  });
  return drain(
    new Request(origin + "/api/internal/banking/run", {
      method: "POST",
      headers: { authorization: "Bearer " + env.BANK_WORKER_SECRET },
    }),
  );
}

it("discards interrupted pages and matches a first bank row against a local manual account entry", async () => {
  pages.push(
    page([row("discard", "Discard", 999)], "stale", true),
    Response.json(
      { error_code: "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" },
      { status: 400 },
    ),
    page(
      [
        row("purchase", manual.merchant, -manual.amountCents / 100),
        row("pay", "Payroll", -1000.01, {
          personal_finance_category: { primary: "INCOME" },
        }),
        row("refund", "Refund", -1.01),
        row("transfer", "Internal Transfer", 400),
        row("card", "Credit Card Payment", 75),
      ],
      "mid",
      true,
      { removed: [{ transaction_id: "hold" }, { transaction_id: "void" }] },
    ),
    page(
      [row("posted", "Cafe", 2.03, { pending_transaction_id: "hold" })],
      "final",
      false,
      { modified: [row("changed", "Cafe", 3.04, { date: "2025-02-01" })] },
    ),
  );
  expect(await (await worker()).json()).toEqual({ data: { processed: 1 } });
  expect(cursors).toEqual(["first", "stale", "first", "mid"]);
  const applies = rpc.mock.calls.filter(([name]) => name === "bank_apply");
  expect(applies).toHaveLength(1);
  const { changes } = applies[0][1].batch;
  expect(changes).toMatchObject({
    nextCursor: "final",
    removed: ["void"],
    replacements: [{ pendingId: "hold", postedId: "posted" }],
    suggestions: [{ externalId: "purchase", duplicateOfId: manual.id }],
  });
  expect(changes.upserts.map((x) => x.kind)).toEqual([
    "expense",
    "income",
    "refund",
    "transfer",
    "cardPayment",
    "expense",
    "expense",
  ]);
  const rows = changes.upserts.map(
    ({ date, merchant, amountCents, kind, categoryId, categorySource }) => ({
      ...manual,
      id: crypto.randomUUID(),
      date,
      merchant,
      amountCents,
      kind,
      categoryId,
      categorySource,
      source: "plaid",
    }),
  );
  const report = buildDashboard(rows, {
    period: reportingDate("2025-02-01T04:59:59Z").slice(0, 7),
  });
  expect(report.totals).toMatchObject({
    incomeCents: 100001,
    spendingCents: -manual.amountCents + 102,
  });
  expect(report.yearTotals.spendingCents).toBe(-manual.amountCents + 406);
});

it("rejects hidden sub-cent wire precision before apply or cursor advancement", async () => {
  const raw = await page([row("unsafe", "Cafe", 1.23)], "bad").text();
  pages.push(
    new Response(raw.replace("1.23", "1.23000000000000001"), {
      headers: { "content-type": "application/json" },
    }),
  );
  await worker();
  expect(rpc.mock.calls.some(([name]) => name === "bank_apply")).toBe(false);
  expect(rpc).toHaveBeenCalledWith(
    "bank_job",
    expect.objectContaining({ op: "fail", p: { issue: "review" } }),
  );
});
