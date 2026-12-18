import { generateKeyPairSync, sign, randomBytes } from "node:crypto";
import { expect, vi, test } from "vitest";
import { adapterDouble } from "../../../tests/fixtures/banking-doubles";
import {
  claim,
  delivery,
  pages,
  changes,
  initialInput,
  lifecycle,
} from "../../../tests/fixtures/banking";
import { configuration } from "./configuration";
import { runDueJobs } from "./worker";
import { identity, keyRing, seal, sha256, unseal } from "./crypto";
import { acceptWebhook, InvalidWebhook } from "./webhook";
import { POST as drain } from "@/app/api/internal/banking/run/route";

vi.mock("server-only", () => ({}));

const keyData = JSON.stringify({
  old: randomBytes(32).toString("base64"),
  new: randomBytes(32).toString("base64"),
});
const ring = keyRing(keyData, "new");
const old = keyRing(keyData, "old");
const binding = identity(claim, delivery.item_id);

test("AEAD verifies tag, ciphertext, version and every binding field across rotation", () => {
  const envelope = seal(old, binding, "canary");
  expect(seal(old, binding, "canary").nonce).not.toBe(envelope.nonce);
  expect(unseal(ring, binding, envelope)).toBe("canary");
  expect(JSON.stringify(envelope)).not.toContain("canary");
  for (const field of ["nonce", "ciphertext", "tag", "version"]) {
    const value =
      field === "version"
        ? "new"
        : (envelope[field][0] === "A" ? "B" : "A") + envelope[field].slice(1);
    expect(() =>
      unseal(ring, binding, { ...envelope, [field]: value }),
    ).toThrow();
  }
  binding.forEach((_, i) =>
    expect(() => unseal(ring, binding.with(i, "other"), envelope)).toThrow(),
  );
  expect(() => keyRing('{"v":"short"}', "v")).toThrow();
  expect(() => keyRing(keyData, "missing")).toThrow();
  const { old: first, new: second } = JSON.parse(keyData);
  expect(() => keyRing(`{"v":"${first}","v":"${second}"}`, "v")).toThrow();
});

test("reject incomplete, mismatched, preview and disabled production configuration", () => {
  const env = {
    SUPABASE_URL: "https://db.invalid",
    SUPABASE_SECRET_KEY: "service",
    SUPABASE_PUBLISHABLE_KEY: "publish",
    APP_ORIGIN: "https://app.invalid",
    PLAID_ENV: "sandbox",
    PLAID_CLIENT_ID: "test",
    PLAID_SECRET: "secret",
    PLAID_WEBHOOK_URL: "https://app.invalid/api/plaid/webhook",
    PLAID_REDIRECT_URI: "https://app.invalid/accounts/oauth",
    BANK_TOKEN_KEYS: keyData,
    BANK_TOKEN_KEY_VERSION: "new",
    BANK_WORKER_SECRET: randomBytes(32).toString("base64url"),
  };
  expect(configuration(env).environment).toBe("sandbox");
  for (const key of Object.keys(env))
    expect(() => configuration({ ...env, [key]: undefined })).toThrow();
  const production = {
    ...env,
    PLAID_ENV: "production",
    NODE_ENV: "production",
    VERCEL_ENV: "production",
  };
  expect(() => configuration(production)).toThrow();
  expect(() =>
    configuration({
      ...production,
      PLAID_PRODUCTION_ENABLED: "true",
      VERCEL_ENV: "preview",
    }),
  ).toThrow();
  expect(() =>
    configuration({
      ...env,
      PLAID_REDIRECT_URI: "https://other.invalid/accounts/oauth",
    }),
  ).toThrow();
});

test("scheduler rejects an independent wrong bearer", async () => {
  vi.stubEnv("BANK_WORKER_SECRET", randomBytes(32).toString("base64url"));
  try {
    const res = await drain(
      new Request("https://app.invalid", {
        method: "POST",
        headers: { authorization: "Bearer wrong" },
      }),
    );
    expect(res.status).toBe(401);
  } finally {
    vi.unstubAllEnvs();
  }
});

function work(sequence = pages.incremental, revoke = false) {
  const adapter = adapterDouble(sequence);
  const prepareSync = vi.fn(() => structuredClone(changes));
  const record = {
    claim,
    itemId: delivery.item_id,
    institutionId: "sample",
    revoke,
    envelope: seal(old, binding, "canary"),
  };
  let pending = true;
  const rpc = vi.fn(async (name, { op }) => {
    if (name === "claim" && pending) {
      pending = false;
      return record;
    }
    if (op === "read")
      return {
        existing: initialInput.existing,
        accountIds: [],
        categories: initialInput.categories,
      };
    if (name === "apply") return lifecycle.active.sync.lastResult;
  });
  const bank = {
    provider: () => ({ adapter, prepareSync, client: {} }),
    rpc,
    ring,
    environment: "sandbox",
  };
  return { adapter, bank, rpc, prepareSync };
}
test("two overlapping drains only process the acquired lease", async () => {
  const { bank, adapter, rpc } = work();
  const results = await Promise.all([runDueJobs(bank), runDueJobs(bank)]);
  expect(results.map((r) => r.processed).sort()).toEqual([0, 1]);
  expect(adapter.getItem).toHaveBeenCalledTimes(1);
  expect(rpc.mock.calls.filter(([name]) => name === "apply")).toHaveLength(1);
});
test("restart from committed cursor, rotate and apply once after final page", async () => {
  const { adapter, bank, rpc, prepareSync } = work([]);
  adapter.syncPage
    .mockResolvedValueOnce(pages.incremental[0])
    .mockRejectedValueOnce("RESTART_SYNC")
    .mockResolvedValueOnce(pages.incremental[0])
    .mockResolvedValueOnce(pages.incremental[1]);
  expect(await runDueJobs(bank)).toEqual({ processed: 1 });
  expect(adapter.syncPage.mock.calls.map((c) => c[2])).toEqual([
    "first",
    "partial",
    "first",
    "partial",
  ]);
  expect(prepareSync.mock.calls[0][0].pages).toEqual(pages.incremental);
  expect(rpc.mock.calls.filter(([name]) => name === "apply")).toHaveLength(1);
  const envelope = rpc.mock.calls[1][1].p.envelope;
  expect(envelope.version).toBe("new");
  expect(unseal(ring, binding, envelope)).toBe("canary");
  expect(JSON.stringify(rpc.mock.calls)).not.toContain("canary");
});
test.each(["interruption", "consent", "revocation", "unknown account"])(
  "no partial commit on %s",
  async (scenario) => {
    const { bank, adapter, rpc } = work(
      pages.interrupted,
      scenario === "revocation",
    );
    if (scenario === "consent") adapter.getItem.mockRejectedValue("consent");
    if (scenario === "revocation")
      adapter.removeItem.mockRejectedValue(new Error("sensitive"));
    if (scenario === "unknown account") {
      adapter.syncPage.mockReset().mockResolvedValue(pages.incremental[1]);
      adapter.listAccounts.mockResolvedValue({
        accounts: initialInput.accounts.slice(0, 1),
        unsupportedIds: [],
      });
    }
    await runDueJobs(bank);
    expect(
      rpc.mock.calls.some(
        ([name, args]) => name === "apply" || args.op === "revoked",
      ),
    ).toBe(false);
    expect(
      rpc.mock.calls.find(([, args]) => args.op === "fail")[1],
    ).toMatchObject({
      op: "fail",
      p: {
        issue:
          scenario === "interruption"
            ? "unavailable"
            : scenario === "unknown account"
              ? "review"
              : scenario,
      },
    });
    if (scenario === "consent" || scenario === "revocation")
      expect(adapter.syncPage).not.toHaveBeenCalled();
  },
);

test("ES256 authenticates exact bytes and time before durable deduplication", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const { adapter, bank, rpc } = work();
  const now = Math.floor(Date.now() / 1000);
  const key = {
    ...publicKey.export({ format: "jwk" }),
    kid: "example",
    use: "sig",
    alg: "ES256",
    created_at: now - 600,
    expired_at: null,
  };
  adapter.getVerificationKey.mockResolvedValue(key);
  const bytes = Buffer.from(JSON.stringify(delivery));
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  function signed(iat = now, alg = "ES256") {
    const input =
      encode({ alg, kid: key.kid }) +
      "." +
      encode({ iat, request_body_sha256: sha256(bytes) });
    return (
      input +
      "." +
      sign("sha256", Buffer.from(input), {
        key: privateKey,
        dsaEncoding: "ieee-p1363",
      }).toString("base64url")
    );
  }
  const jwt = signed();
  for (const bad of [
    "",
    signed(now, "none"),
    signed(now - 301),
    signed(now + 60),
    jwt.slice(0, -4) + "AAAA",
  ])
    await expect(acceptWebhook(bytes, bad, bank)).rejects.toThrow(
      InvalidWebhook,
    );
  await expect(
    acceptWebhook(Buffer.concat([bytes, Buffer.from(" ")]), jwt, bank),
  ).rejects.toThrow(InvalidWebhook);
  adapter.getVerificationKey.mockResolvedValueOnce({
    ...key,
    expired_at: now - 1,
  });
  await expect(acceptWebhook(bytes, jwt, bank)).rejects.toThrow(InvalidWebhook);
  expect(rpc).not.toHaveBeenCalled();
  await acceptWebhook(bytes, jwt, bank);
  await acceptWebhook(bytes, jwt, bank);
  expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1]);
  expect(rpc.mock.calls[0][1].event).toBe("sync");
});
