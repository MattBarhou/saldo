import { afterEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  routeExamples,
  lifecycle,
  exchange,
  providerError,
  duplicatePair,
} from "../../../tests/fixtures/banking";
import { watchBanks } from "@/hooks/use-banking";
import { banking, bankingError, bankStatus, linkCompletion } from "./banking";
import { LinkedAccount } from "./institution";
import { request } from "@/components/transactions/api";
import { DuplicateReviewInput } from "@/contracts/banking";
import { TransactionResponse } from "@/contracts/ledger";

const ex = routeExamples();

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function transport(...bodies) {
  const fetch = vi.fn(async () => {
    const body = bodies.shift();
    if (body === undefined) throw new Error("Unexpected request");
    if (body === null) return new Response(null, { status: 204 });
    return Response.json(body, { status: body.error ? 502 : 200 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

it("creates and exchanges a Link attempt with stable replay identity", async () => {
  const fetch = transport(ex.link, ex.exchange, ex.exchange);
  const token = await banking.issue({});
  const complete = linkCompletion(token, exchange.publicToken);
  expect(await complete()).toEqual(lifecycle.queued);
  await complete();
  const [issue, first, replay] = fetch.mock.calls;
  expect(issue[0]).toBe("/api/plaid/link-token");
  expect(issue[1].body).toBe("{}");
  expect(first[0]).toBe("/api/plaid/exchange");
  expect(JSON.parse(first[1].body)).toEqual(exchange);
  expect(first[1].headers["Idempotency-Key"]).toBeTruthy();
  expect(first).toEqual(replay);
  expect(first[1]).toMatchObject({
    credentials: "same-origin",
    cache: "no-store",
    referrerPolicy: "no-referrer",
  });
});

it("resumes with cookie only and syncs an updated connection without exchange", async () => {
  const fetch = transport(ex.update, ex.refresh);
  const token = await banking.issue({ resume: true });
  await linkCompletion(token, null)();
  expect(
    fetch.mock.calls.map(([url, opts]) => [url, JSON.parse(opts.body)]),
  ).toEqual([
    ["/api/plaid/link-token", { resume: true }],
    ["/api/connections/" + token.connectionId + "/sync", {}],
  ]);
});

it("shows a local message for provider failures, never upstream content", async () => {
  transport(providerError);
  await expect(banking.issue({})).rejects.toMatchObject({
    code: "PROVIDER_ERROR",
  });
  expect(bankingError({ message: ex.link.data.linkToken })).not.toContain(
    ex.link.data.linkToken,
  );
});

it("keeps revocation and confirmed history deletion separate", async () => {
  const fetch = transport(ex.disconnect, null);
  const { id } = lifecycle.active;
  expect((await banking.disconnect(id, true)).status).toBe("disconnecting");
  await banking.purge(id);
  expect(
    fetch.mock.calls.map(([url, opts]) => [
      opts.method,
      url,
      JSON.parse(opts.body),
    ]),
  ).toEqual([
    ["DELETE", "/api/connections/" + id, { retainHistory: true }],
    ["DELETE", "/api/connections/" + id + "/history", { confirm: true }],
  ]);
});

it.each(["keep", "exclude"])(
  "reviews only the flagged transaction with %s",
  async (duplicateDecision) => {
    const [other, row] = duplicatePair;
    const fetch = transport({ data: other }, { data: row });
    expect(
      await request("transactions/" + row.duplicateOfId, TransactionResponse),
    ).toEqual(other);
    await request("transactions/" + row.id, TransactionResponse, {
      method: "PATCH",
      input: DuplicateReviewInput.parse({ duplicateDecision }),
    });
    expect(fetch.mock.calls[1][1].body).toBe(
      JSON.stringify({ duplicateDecision }),
    );
  },
);

it("labels unavailable balances, cached amounts and credit distinctly", () => {
  const [, savings, card] = ex.accounts.data;
  const markup = (account) =>
    renderToStaticMarkup(<LinkedAccount account={account} />);
  expect(markup(savings)).toContain("Unavailable");
  expect(markup(savings)).toContain("Cached");
  expect(markup({ ...card, balance: null })).not.toContain("$0.00");
  expect(markup(card)).toContain("Amount owed");
  expect(markup(card)).toContain("Available credit");
});

it.each([
  ["queued", "Initial synchronization"],
  ["attention", "Reconnect required"],
  ["interrupted", "Institution unavailable"],
  ["disconnected", "Disconnected"],
  ["active", "Connected"],
])("describes %s", (state, label) =>
  expect(bankStatus(lifecycle[state])).toBe(label),
);

function monitor() {
  const callbacks = {
    previous: { current: "[]" },
    commit: vi.fn(),
    publish: vi.fn(),
    fail: vi.fn(),
  };
  return { ...callbacks, stop: watchBanks(callbacks) };
}
it("publishes accounts and invalidates reports only on changed snapshots, then stops", async () => {
  vi.useFakeTimers();
  const fetch = transport(
    { data: [ex.exchange.data] },
    ex.accounts,
    { data: lifecycle.queued.sync },
    ex.progress,
    ex.connections,
    ex.accounts,
  );
  const m = monitor();
  await vi.advanceTimersByTimeAsync(60000);
  expect(m.fail).not.toHaveBeenCalled();
  expect(m.commit).toHaveBeenCalledTimes(2);
  expect(m.publish).toHaveBeenLastCalledWith(ex.connections.data);
  expect(fetch).toHaveBeenCalledTimes(6);
  expect(vi.getTimerCount()).toBe(0);
  m.stop();
});

it("does not overlap a slow poll and aborts it on cleanup", async () => {
  vi.useFakeTimers();
  transport({ data: [lifecycle.queued] }, ex.accounts);
  const poll = vi
    .spyOn(banking, "progress")
    .mockImplementation(() => new Promise(() => {}));
  const m = monitor();
  await vi.advanceTimersByTimeAsync(60000);
  expect(poll).toHaveBeenCalledTimes(1);
  m.stop();
  expect(poll.mock.calls[0][1].aborted).toBe(true);
});

it("stops on failure and retains the last committed data", async () => {
  vi.useFakeTimers();
  const fetch = transport(
    { data: [lifecycle.reauthenticated] },
    ex.accounts,
    providerError,
  );
  const m = monitor();
  await vi.advanceTimersByTimeAsync(60000);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(m.fail).toHaveBeenCalledOnce();
  expect(m.commit).toHaveBeenCalledExactlyOnceWith(ex.accounts.data);
  m.stop();
});
