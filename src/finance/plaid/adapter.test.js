import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as adapter from "@/finance/plaid";
import { AdapterFailure } from "@/contracts/banking-private";
import {
  claim,
  link,
  exchange,
  delivery,
  lifecycle,
  snapshot,
  pages,
} from "../../../tests/fixtures/banking";

vi.mock("server-only", () => ({}));

const config = {
  environment: claim.environment,
  clientId: "synthetic-id",
  secret: "synthetic-only",
};
const linkOptions = {
  userId: claim.userId,
  webhookUrl: "https://example.test/api/plaid/webhook",
  redirectUri: "https://example.test/accounts/oauth",
  daysRequested: 730,
};
const token = "synthetic-only";
const canary = "synthetic-private-canary";
let client, transport;
beforeEach(() => {
  vi.stubEnv("PLAID_ENV", "sandbox");
  transport = vi.fn().mockRejectedValue(new Error(canary));
  vi.stubGlobal("fetch", transport);
  client = adapter.createClient(config);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function reply(body, status = 200) {
  transport.mockResolvedValueOnce(Response.json(body, { status }));
}
function sent(index, path) {
  const [url, init] = transport.mock.calls[index];
  expect(String(url)).toBe("https://sandbox.plaid.com/" + path);
  expect(init).toMatchObject({
    cache: "no-store",
    redirect: "error",
    method: "POST",
  });
  return JSON.parse(init.body);
}

it("requires an explicit environment, credentials and a production deployment", () => {
  for (const override of [
    { environment: "production" },
    { environment: "development" },
    { secret: " " },
    { clientId: "" },
    { baseUrl: "https://example.test" },
  ])
    expect(() => adapter.createClient({ ...config, ...override })).toThrow(
      "unavailable",
    );
  expect(transport).not.toHaveBeenCalled();
});

it("blocks Production in test runtimes even with explicit opt-in and rejects environment mismatches", () => {
  vi.stubEnv("PLAID_ENV", "production");
  vi.stubEnv("PLAID_PRODUCTION_ENABLED", "true");
  expect(() =>
    adapter.createClient({ ...config, environment: "production" }),
  ).toThrow("unavailable");
  expect(() => adapter.createClient(config)).toThrow("unavailable");
  expect(transport).not.toHaveBeenCalled();
});

it("initializes CA transactions once and omits products and history on update", async () => {
  for (const accessToken of [undefined, token]) {
    reply({
      link_token: link.linkToken,
      expiration: link.expiration,
      extra: canary,
    });
    expect(
      await adapter.createLinkToken(client, { ...linkOptions, accessToken }),
    ).toEqual({ linkToken: link.linkToken, expiration: link.expiration });
  }
  const common = {
    user: { client_user_id: claim.userId },
    country_codes: ["CA"],
    client_name: "Saldo",
    language: "en",
    webhook: linkOptions.webhookUrl,
    redirect_uri: linkOptions.redirectUri,
  };
  expect(sent(0, "link/token/create")).toEqual({
    ...common,
    products: ["transactions"],
    transactions: { days_requested: 730 },
  });
  expect(sent(1, "link/token/create")).toEqual({
    ...common,
    access_token: token,
  });
  for (const override of [
    { daysRequested: 731 },
    { redirectUri: "http://example.test" },
    { accessToken: "" },
  ])
    await expect(
      adapter.createLinkToken(client, { ...linkOptions, ...override }),
    ).rejects.toThrow("review");
  expect(transport).toHaveBeenCalledTimes(2);
});

it("projects exchange, Item health, institution coverage, key and confirmed revocation", async () => {
  const itemId = delivery.item_id;
  reply({ access_token: token, item_id: itemId, extra: canary });
  expect(await adapter.exchangeToken(client, exchange.publicToken)).toEqual({
    accessToken: token,
    itemId,
  });
  expect(sent(0, "item/public_token/exchange")).toEqual({
    public_token: exchange.publicToken,
  });
  reply({
    item: {
      item_id: itemId,
      institution_id: "sample",
      error: { error_code: "ITEM_LOGIN_REQUIRED", message: canary },
    },
  });
  expect(await adapter.getItem(client, token)).toEqual({
    itemId,
    institutionId: "sample",
    issue: lifecycle.attention.sync.issue,
  });
  for (const supported of [true, false]) {
    const name = lifecycle.active.institution;
    reply({
      institution: {
        name,
        institution_id: "sample",
        country_codes: ["CA"],
        products: supported ? ["transactions"] : [],
        extra: canary,
      },
    });
    expect(await adapter.getInstitution(client, "sample")).toEqual({
      name,
      transactionsSupported: supported,
    });
  }
  expect(sent(2, "institutions/get_by_id")).toEqual({
    country_codes: ["CA"],
    institution_id: "sample",
  });
  const key = {
    alg: "ES256",
    kty: "EC",
    crv: "P-256",
    kid: "synthetic",
    use: "sig",
    x: "a",
    y: "b",
    created_at: 10,
    expired_at: null,
  };
  reply({ key: { ...key, extra: canary } });
  expect(await adapter.getVerificationKey(client, key.kid)).toEqual(key);
  expect(sent(4, "webhook_verification_key/get")).toEqual({ key_id: key.kid });
  reply({ request_id: "synthetic" });
  await expect(adapter.removeItem(client, token)).resolves.toBeUndefined();
  expect(sent(5, "item/remove")).toEqual({ access_token: token });
  reply({});
  await expect(adapter.removeItem(client, token)).rejects.toThrow("revocation");
});

const accounts = snapshot.accounts.map(({ externalId, name, mask }, i) => ({
  account_id: externalId,
  name,
  mask,
  type: i === 2 ? "credit" : "depository",
  subtype: ["checking", "savings", "credit card"][i],
  balances: {
    current: [1450.2, 3500, 45.1][i],
    available: [1420, null, 1954.9][i],
    iso_currency_code: "CAD",
  },
}));
const usd = {
  ...accounts[0],
  account_id: "excluded",
  balances: { iso_currency_code: "USD" },
};
it("matches A6 cached snapshots, preserving debt and unavailable balances", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(snapshot.accounts[0].balance.fetchedAt));
  reply({
    accounts: [
      ...accounts,
      usd,
      { ...accounts[0], type: "investment", account_id: "other" },
    ],
  });
  const result = await adapter.listAccounts(client, token);
  expect(result).toEqual({
    accounts: snapshot.accounts.map((row) => ({
      ...row,
      balance: {
        ...row.balance,
        fetchedAt: new Date(row.balance.fetchedAt).toISOString(),
      },
    })),
    unsupportedIds: ["excluded", "other"],
  });
  expect(sent(0, "accounts/get")).toEqual({ access_token: token });
  expect(transport).toHaveBeenCalledTimes(1);
});

it("uses live balances only on explicit request and preserves a supplied timestamp", async () => {
  reply({
    accounts: [
      {
        ...accounts[2],
        mask: "x123456",
        balances: {
          ...accounts[2].balances,
          current: -1.05,
          available: null,
          last_updated_datetime: "2025-01-31T22:00:00-05:00",
        },
      },
    ],
  });
  const result = await adapter.listAccounts(client, token, "live");
  expect(sent(0, "accounts/balance/get")).toEqual({ access_token: token });
  expect(result.accounts[0]).toMatchObject({
    mask: "3456",
    balance: {
      source: "live",
      currentCents: -105,
      availableCents: null,
      asOf: "2025-02-01T03:00:00.000Z",
    },
  });
  await expect(adapter.listAccounts(client, token, "refresh")).rejects.toThrow(
    "review",
  );
  expect(transport).toHaveBeenCalledTimes(1);
});

it("does not treat loss of consent or invalid balances as an empty snapshot", async () => {
  reply({
    accounts: [],
    item: { error: { error_code: "USER_PERMISSION_REVOKED" } },
  });
  await expect(adapter.listAccounts(client, token)).rejects.toThrow("consent");
  reply({
    accounts: [
      { ...accounts[0], balances: { ...accounts[0].balances, current: 0.001 } },
    ],
  });
  await expect(adapter.listAccounts(client, token)).rejects.toThrow("review");
});

const raw = {
  transaction_id: "hold",
  account_id: "account-2",
  amount: 50,
  date: "2025-01-29",
  merchant_name: " Shell POS #123 ",
  name: canary,
  pending: true,
  iso_currency_code: "CAD",
  personal_finance_category: { primary: "TRANSPORTATION" },
};
const response = {
  accounts: [...accounts, usd],
  added: [raw],
  modified: [],
  removed: [],
  next_cursor: "first",
  has_more: false,
  transactions_update_status: "HISTORICAL_UPDATE_COMPLETE",
};
it("omits the initial cursor and projects added, modified and removed IDs", async () => {
  reply({
    ...response,
    added: [raw, { ...raw, account_id: "excluded", iso_currency_code: "USD" }],
  });
  const page = await adapter.syncPage(client, token, null);
  expect(page).toEqual({
    ...pages.initial[0],
    added: [pages.initial[0].added[0]],
  });
  expect(sent(0, "transactions/sync")).not.toHaveProperty("cursor");
  reply({
    ...response,
    added: [],
    modified: [
      {
        ...raw,
        transaction_id: "purchase",
        merchant_name: null,
        name: "Costco",
        date: "2025-01-30",
        personal_finance_category: {
          primary: "FOOD_AND_DRINK",
          detailed: "FOOD_AND_DRINK_GROCERIES",
        },
        pending: false,
        amount: 119,
      },
    ],
    removed: [{ transaction_id: "hold" }, { transaction_id: "void" }],
    next_cursor: "partial",
    has_more: true,
  });
  expect(await adapter.syncPage(client, token, page.nextCursor)).toEqual(
    pages.incremental[0],
  );
  expect(sent(1, "transactions/sync").cursor).toBe(page.nextCursor);
});

it.each([
  ["NOT_READY", "waiting"],
  ["INITIAL_UPDATE_COMPLETE", "initial"],
  ["TRANSACTIONS_UPDATE_STATUS_UNKNOWN", "unknown"],
])("maps %s even on empty pages", async (status, history) => {
  reply({
    ...response,
    added: [],
    next_cursor: "",
    transactions_update_status: status,
  });
  expect(await adapter.syncPage(client, token, null)).toMatchObject({
    history,
    nextCursor: "",
  });
});

it.each([
  ["INCOME", "INCOME_WAGES", -20.29, 2029, "income"],
  ["FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES", -1.01, 101, "refund"],
  [
    "LOAN_PAYMENTS",
    "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
    30,
    -3000,
    "cardPayment",
  ],
  ["TRANSFER_IN", "TRANSFER_IN_ACCOUNT_TRANSFER", -30, 3000, "transfer"],
  ["TRANSFER_OUT", "TRANSFER_OUT_SAVINGS_TRANSFER", 30, -3000, "transfer"],
  ["TRANSPORTATION", "TRANSPORTATION_GAS", 0.29, -29, "expense"],
])(
  "classifies %s with exact sign",
  async (primary, detailed, amount, amountCents, kind) => {
    reply({
      ...response,
      added: [
        { ...raw, amount, personal_finance_category: { primary, detailed } },
      ],
    });
    expect(
      (await adapter.syncPage(client, token, null)).added[0],
    ).toMatchObject({ amountCents, kind });
  },
);

it("preserves the exact maximum safe cents at the wire boundary", async () => {
  transport.mockResolvedValueOnce(
    new Response(
      JSON.stringify(response).replace(
        '"amount":50',
        '"amount":90071992547409.91',
      ),
    ),
  );
  const page = await adapter.syncPage(client, token, null);
  expect(page.added[0].amountCents).toBe(-Number.MAX_SAFE_INTEGER);
});

it.each(["1.00000000000000001", "90071992547409.92", "0", "0.001", "1e-9"])(
  "rejects invalid wire amount %s before rounding",
  async (decimal) => {
    transport.mockResolvedValueOnce(
      new Response(
        JSON.stringify(response).replace('"amount":50', '"amount":' + decimal),
      ),
    );
    await expect(adapter.syncPage(client, token, null)).rejects.toThrow(
      "review",
    );
  },
);
it("requires review for unclear credits or missing or inconsistent transaction currency", async () => {
  for (const override of [
    { amount: -1, personal_finance_category: null },
    { iso_currency_code: null },
    { iso_currency_code: "USD" },
  ]) {
    reply({ ...response, added: [{ ...raw, ...override }] });
    await expect(adapter.syncPage(client, token, null)).rejects.toThrow(
      "review",
    );
  }
});

it.each([
  ["TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION", "RESTART_SYNC"],
  ["ITEM_LOGIN_REQUIRED", "reauth"],
  ["PASSWORD_RESET_REQUIRED", "reauth"],
  ["USER_SETUP_REQUIRED", "reauth"],
  ["ADDITIONAL_CONSENT_REQUIRED", "consent"],
  ["USER_PERMISSION_REVOKED", "consent"],
  ["INSTITUTION_DOWN", "unavailable"],
  ["INVALID_ACCESS_TOKEN", "reauth"],
  ["PRODUCTS_NOT_SUPPORTED", "unsupported"],
  ["INSTITUTION_NOT_SUPPORTED", "unsupported"],
  ["INVALID_API_KEYS", "unavailable"],
  ["PRODUCT_NOT_READY", "unavailable"],
])("sanitizes %s without retries", async (error_code, code) => {
  reply({ error_code, error_message: canary }, 400);
  const error = await adapter
    .syncPage(client, token, claim.cursor)
    .catch((e) => e);
  expect(AdapterFailure.parse(error.code)).toBe(code);
  expect(error.message).toBe(code);
  expect(error.cause).toBeUndefined();
  expect(JSON.stringify(error)).not.toContain(canary);
  expect(transport).toHaveBeenCalledTimes(1);
});
it("never retries uncertain writes", async () => {
  reply({ error_message: canary }, 500);
  await expect(
    adapter.exchangeToken(client, exchange.publicToken),
  ).rejects.toThrow("unavailable");
  await expect(adapter.removeItem(client, token)).rejects.toThrow("revocation");
  expect(transport).toHaveBeenCalledTimes(2);
});
