import { beforeEach, test, expect, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { adapterDouble } from "../../../tests/fixtures/banking-doubles";
import {
  claim,
  exchange,
  exchangeKey,
  lifecycle,
  link,
} from "../../../tests/fixtures/banking";
import { keyRing } from "@/server/banking/crypto";
import { fail } from "@/server/http/errors";
import { issueLink, exchangeLink, exchangeStatus } from "./banking";
import { POST } from "@/app/api/plaid/exchange/route";

vi.mock("server-only", () => ({}));
vi.mock("@/server/banking/runtime", () => ({ bankingRuntime: () => bank }));
vi.mock("@/server/auth/session", () => ({
  routeClient: () => ({}),
  verifiedContext: () => ctx,
}));
vi.mock("next/headers", () => ({ cookies: () => store }));
const store = { set: vi.fn(), get: vi.fn() };
const ctx = { userId: claim.userId };
let bank, adapter;
beforeEach(() => {
  adapter = adapterDouble();
  bank = {
    environment: "sandbox",
    ring: keyRing(
      JSON.stringify({ one: randomBytes(32).toString("base64") }),
      "one",
    ),
    provider: () => ({ adapter, client: {} }),
    rpc: vi.fn(),
  };
});
test("resume encrypted attempt with secure cookie and no second issuance", async () => {
  bank.rpc.mockResolvedValueOnce({});
  const result = await issueLink(ctx, {});
  const saved = bank.rpc.mock.calls[1][1].p;
  expect(JSON.stringify(saved)).not.toContain(link.linkToken);
  expect(store.set).toHaveBeenCalledWith(
    "__Host-saldo-attempt",
    result.attemptId,
    expect.objectContaining({ httpOnly: true, secure: true }),
  );
  store.get.mockReturnValue({ value: result.attemptId });
  bank.rpc.mockResolvedValueOnce({ ...saved, connectionId: null });
  expect(await issueLink(ctx, { resume: true })).toEqual(result);
  expect(adapter.createLinkToken).toHaveBeenCalledTimes(1);
});
test("exchange stages only ciphertext, first creation and replay return different statuses", async () => {
  bank.rpc
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(null)
    .mockResolvedValue(lifecycle.queued);
  expect(exchangeStatus(await exchangeLink(ctx, exchange, exchangeKey))).toBe(
    201,
  );
  expect(exchangeStatus(await exchangeLink(ctx, exchange, exchangeKey))).toBe(
    200,
  );
  expect(adapter.exchangeToken).toHaveBeenCalledTimes(1);
  const saved = JSON.stringify(bank.rpc.mock.calls);
  expect(saved).not.toContain(exchange.publicToken);
  expect(saved).not.toContain("synthetic-only");
});
test("duplicate activation compensates and never activates a second Item", async () => {
  bank.rpc.mockImplementation(async (_, args) => {
    if (args.op === "activate") fail("CONFLICT");
    if (args.op === "abort") return claim;
  });
  await expect(exchangeLink(ctx, exchange, exchangeKey)).rejects.toThrow(
    "CONFLICT",
  );
  expect(adapter.removeItem).toHaveBeenCalledTimes(1);
  expect(bank.rpc.mock.calls.at(-1)[1].op).toBe("revoked");
});
test("reject missing idempotency key and sanitize provider errors", async () => {
  vi.stubEnv("APP_ORIGIN", "https://app.invalid");
  try {
    const headers = {
      origin: "https://app.invalid",
      "content-type": "application/json",
    };
    const request = () =>
      new Request("https://app.invalid/api/plaid/exchange", {
        headers,
        method: "POST",
        body: JSON.stringify(exchange),
      });
    expect((await POST(request())).status).toBe(400);
    expect(adapter.exchangeToken).not.toHaveBeenCalled();
    headers["Idempotency-Key"] = exchangeKey;
    adapter.exchangeToken.mockRejectedValue(new Error("private-canary"));
    const response = await POST(request());
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("private-canary");
  } finally {
    vi.unstubAllEnvs();
  }
});
