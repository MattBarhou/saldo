import { sandboxSettings } from "../../../tests/fixtures/banking-settings";
import { beforeEach, expect, test, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { ErrorResponse } from "@/contracts/errors";
import { linkedAccounts, lifecycle } from "../../../tests/fixtures/banking";
import { GET as list, POST as create } from "@/app/api/transactions/route";
import {
  GET as detail,
  PATCH as edit,
  DELETE as remove,
} from "@/app/api/transactions/[id]/route";
import { GET as dashboard } from "@/app/api/dashboard/route";
import {
  POST as addAccount,
  GET as accountsList,
} from "@/app/api/accounts/route";
import { PATCH as archive } from "@/app/api/accounts/[id]/route";
import { GET as categoriesList } from "@/app/api/categories/route";
import {
  accounts,
  categories,
  transactions,
  exampleInput,
} from "../../../tests/fixtures/ledger";
import {
  listTransactions,
  getDashboard,
} from "../../../tests/fixtures/loaders";

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", async () => {
  const { fail } = await import("@/server/http/errors");
  return {
    routeClient: () => db,
    verifiedContext: () =>
      authenticated ? { db, userId } : fail("AUTH_REQUIRED"),
  };
});
const userId = crypto.randomUUID();
const origin = "https://test.invalid";
let authenticated;
const transport = vi.fn();
const db = createClient(origin, "synthetic", {
  global: { fetch: transport },
  auth: { persistSession: false, autoRefreshToken: false },
});
const request = (query = "", method = "GET", body) =>
  new Request(origin + "/" + query, {
    method,
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const params = (id) => ({ params: Promise.resolve({ id }) });
const reply = (data, status = 200) =>
  transport.mockResolvedValueOnce(Response.json(data, { status }));
const url = (index) => new URL(transport.mock.calls[index][0]);
const row = (tx) => ({
  user_id: userId,
  id: tx.id,
  account_id: tx.accountId,
  date: tx.date,
  merchant: tx.merchant,
  amount_cents: tx.amountCents,
  currency: tx.currency,
  category_id: tx.categoryId,
  kind: tx.kind,
  status: tx.status,
  source: tx.source,
  category_source: tx.categorySource,
  duplicate_of_id: tx.duplicateOfId,
  refund_of_id: tx.refundOfId,
  note: tx.note,
  updated_at: tx.updatedAt.replace("Z", "+00:00"),
});
beforeEach(() => {
  transport.mockReset();
  authenticated = true;
  vi.stubEnv("APP_ORIGIN", origin);
  vi.stubEnv("PLAID_ENV", undefined);
});

test("a revision change discards a mixed account snapshot and retries", async () => {
  for (const [key, value] of Object.entries(sandboxSettings(origin)))
    vi.stubEnv(key, value);
  const { balance, ...account } = linkedAccounts[0];
  reply([lifecycle.queued]);
  reply([account]);
  reply([]);
  reply([lifecycle.active]);
  reply([
    {
      ...account,
      current_cents: balance.currentCents,
      available_cents: balance.availableCents,
      fetched_at: balance.fetchedAt,
      as_of: null,
      balance_source: "cached",
    },
  ]);
  reply([]);
  reply([lifecycle.active]);
  const response = await accountsList(request());
  expect((await response.json()).data[0].balance).toEqual({
    ...balance,
    fetchedAt: new Date(balance.fetchedAt).toISOString(),
  });
  expect(url(1).searchParams.get("select")).not.toContain("external_id");
});

test.each(["keep", "exclude"])(
  "review a flagged pair with %s and remove the suggestion",
  async (duplicateDecision) => {
    const tx = transactions.find((t) => t.source !== "manual");
    const flagged = { ...row(tx), duplicate_of_id: crypto.randomUUID() };
    reply(flagged);
    reply({ ...flagged, duplicate_decision: duplicateDecision });
    const res = await edit(
      request("", "PATCH", { duplicateDecision }),
      params(tx.id),
    );
    expect((await res.json()).data.duplicateOfId).toBeNull();
    expect(JSON.parse(transport.mock.calls[1][1].body).changes).toEqual({
      duplicateDecision,
    });
  },
);

test("anonymous reads and writes stop before database access", async () => {
  authenticated = false;
  for (const handler of [
    list,
    detail,
    dashboard,
    accountsList,
    categoriesList,
  ]) {
    expect((await handler(request())).status).toBe(401);
  }
  expect((await create(request("", "POST", exampleInput))).status).toBe(401);
  expect(transport).not.toHaveBeenCalled();
});

test("cross-origin edits are rejected before any database calls", async () => {
  const req = request("", "PATCH", { amountCents: -100 });
  req.headers.set("origin", "https://other.invalid");
  const res = await edit(req, params(transactions[0].id));
  expect(res.status).toBe(403);
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect(transport).not.toHaveBeenCalled();
});

test("strict validation rejects spoofed ownership, malformed IDs and query pollution", async () => {
  for (const query of [
    "?period=2025-02-30",
    "?period=2025&period=2024",
    "?period=2025&owner=x",
    "?period=2025&pageSize=101",
  ]) {
    expect((await list(request(query))).status).toBe(400);
  }
  expect((await detail(request(), params("bad"))).status).toBe(400);
  expect(
    (await create(request("", "POST", { ...exampleInput, userId }))).status,
  ).toBe(400);
  expect(
    (
      await addAccount(
        request("", "POST", {
          name: "Daily",
          type: "credit",
          connectionId: userId,
        }),
      )
    ).status,
  ).toBe(400);
  expect(transport).not.toHaveBeenCalled();
});

test("accounts and categories are owner scoped and use DTO envelopes", async () => {
  reply(accounts);
  reply([]);
  expect(await (await accountsList(request())).json()).toEqual({
    data: accounts,
  });
  expect(url(0).searchParams.get("user_id")).toBe("eq." + userId);
  reply(categories);
  reply([]);
  expect(await (await categoriesList(request())).json()).toEqual({
    data: categories,
  });
  reply(accounts[0]);
  expect(
    (await addAccount(request("", "POST", { name: "Test", type: "credit" })))
      .status,
  ).toBe(201);
  reply({ ...accounts[0], archived: true });
  const res = await archive(
    request("", "PATCH", { archived: true }),
    params(accounts[0].id),
  );
  expect((await res.json()).data.archived).toBe(true);
  expect(url(5).searchParams.get("user_id")).toBe("eq." + userId);
});

test.each([
  "?period=2025&pageSize=4&page=2",
  "?period=2025-01&q=Ma&sort=merchant&direction=asc",
  "?period=2025&sort=amountCents",
])("stable pages across batches %s", async (query) => {
  const rows = transactions
    .filter((t) => t.date.startsWith("2025"))
    .map(row)
    .sort((a, b) => a.id.localeCompare(b.id));
  reply(rows.slice(0, 3));
  reply(rows.slice(3));
  reply([]);
  const res = await list(request(query));
  expect(res.headers.get("cache-control")).toContain("no-store");
  const expected = await listTransactions(
    Object.fromEntries(new URLSearchParams(query)),
  );
  expect((await res.json()).data).toEqual({
    ...expected,
    items: expected.items.map((t) => ({ ...t, recurring: false })),
  });
  expect(url(0).searchParams.get("visible")).toBe("eq.true");
  expect(url(1).searchParams.get("id")).toBe("gt." + rows[2].id);
});

test("manual creation checks foreign keys and projects safe columns", async () => {
  const tx = transactions[0];
  reply({ id: exampleInput.accountId });
  if (exampleInput.categoryId) reply({ id: exampleInput.categoryId });
  reply(row(tx));
  const res = await create(request("", "POST", exampleInput));
  expect(res.status).toBe(201);
  expect(await res.json()).toEqual({ data: { ...tx, recurring: false } });
  expect(url(transport.mock.calls.length - 1).pathname).toBe(
    "/rest/v1/rpc/save_transaction",
  );
});

test("imported edits validate immutable fields and merged signs, deletion has no body", async () => {
  const tx = transactions.find(
    (t) => t.source !== "manual" && t.kind === "expense",
  );
  for (const patch of [{ amountCents: -20 }, { kind: "income" }]) {
    reply(row(tx));
    expect(
      (await edit(request("", "PATCH", patch), params(tx.id))).status,
    ).toBe(400);
  }
  reply(row(tx));
  reply(row({ ...tx, merchant: "New" }));
  expect(
    (
      await (
        await edit(request("", "PATCH", { merchant: "New" }), params(tx.id))
      ).json()
    ).data.merchant,
  ).toBe("New");
  transport.mockResolvedValueOnce(new Response(null, { status: 204 }));
  const res = await remove(request("", "DELETE"), params(tx.id));
  expect(res.status).toBe(204);
  expect(await res.text()).toBe("");
});

test("foreign keys, missing rows and unexpected database errors are sanitized", async () => {
  for (const [code, status] of [
    ["PGRST116", 404],
    ["P0002", 404],
    ["23503", 404],
    ["23505", 409],
    ["unexpected", 500],
  ]) {
    reply({ code, message: "private" }, 400);
    const res = await create(request("", "POST", exampleInput));
    expect(res.status).toBe(status);
    const json = ErrorResponse.parse(await res.json());
    expect(JSON.stringify(json)).not.toContain("private");
  }
});

test("dashboard combines the year and prior December before aggregation", async () => {
  const expected = await getDashboard({ period: "2025-01" });
  transport.mockImplementation(async (input) => {
    const { pathname, searchParams } = new URL(input);
    if (searchParams.has("id")) return Response.json([]);
    return Response.json(
      pathname.endsWith("/accounts") ? accounts : transactions.map(row),
    );
  });
  const res = await dashboard(request("?period=2025-01"));
  expect((await res.json()).data).toMatchObject({
    totals: expected.totals,
    yearTotals: expected.yearTotals,
    comparison: expected.comparison,
    topMerchants: expected.topMerchants,
  });
  const selection = transport.mock.calls
    .map(([input]) => new URL(input))
    .find((u) => u.searchParams.has("date"));
  expect(selection.searchParams.getAll("date")).toEqual([
    "gte.2024-12-01",
    "lt.2026-01-01",
  ]);
});
test("dashboard distinguishes empty periods from unavailable totals", async () => {
  reply([]);
  reply([]);
  const empty = await dashboard(request("?period=2025-01"));
  expect((await empty.json()).data.comparison.previousPeriod).toBe("2024-12");
  transport.mockImplementation(async (input) => {
    const { pathname, searchParams } = new URL(input);
    return Response.json(
      pathname.endsWith("/accounts") || searchParams.has("id")
        ? []
        : [row(transactions[0])],
    );
  });
  const unavailable = await dashboard(request("?period=2025"));
  expect(unavailable.status).toBe(500);
  expect((await unavailable.json()).error.code).toBe("INTERNAL");
});
