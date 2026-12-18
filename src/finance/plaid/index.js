import "server-only";
import { z } from "zod";
import { BalanceSource } from "@/contracts/banking";
import {
  ProviderExchange,
  ProviderInstitution,
  ProviderItem,
  ProviderLink,
} from "@/contracts/banking-private";
import { fail, issueFor, request } from "@/finance/plaid/failures";
import { mapAccounts, mapPage } from "@/finance/plaid/mapping";

export { createClient } from "@/finance/plaid/client";

/** @typedef {import("@/contracts/banking-private").ProviderAdapter} Adapter */

function required(value) {
  if (typeof value !== "string" || !value.trim()) fail();
  return value;
}

function https(value) {
  const result = z.url({ protocol: /^https$/ }).safeParse(value);
  if (!result.success) fail();
  const url = new URL(value);
  if (url.username || url.password || url.hash) fail();
  return value;
}

/** @type {Adapter["createLinkToken"]} */
export async function createLinkToken(client, input) {
  if (!input) fail();
  const {
    userId,
    webhookUrl,
    redirectUri,
    accessToken,
    daysRequested = 730,
  } = input;
  const options = {
    user: { client_user_id: required(userId) },
    client_name: "Saldo",
    language: "en",
    country_codes: ["CA"],
    webhook: https(webhookUrl),
    redirect_uri: https(redirectUri),
  };
  if (accessToken !== undefined) options.access_token = required(accessToken);
  else {
    if (
      !Number.isInteger(daysRequested) ||
      daysRequested < 1 ||
      daysRequested > 730
    )
      fail();
    options.products = ["transactions"];
    options.transactions = { days_requested: daysRequested };
  }
  return request(
    () => client.link.createToken(options),
    (data) =>
      ProviderLink.parse({
        linkToken: data.link_token,
        expiration: data.expiration,
      }),
  );
}

/** @type {Adapter["exchangeToken"]} */
export async function exchangeToken(client, publicToken) {
  const public_token = required(publicToken);
  return request(
    () => client.item.exchangePublicToken({ public_token }),
    (data) =>
      ProviderExchange.parse({
        accessToken: data.access_token,
        itemId: data.item_id,
      }),
  );
}

/** @type {Adapter["getItem"]} */
export async function getItem(client, accessToken) {
  const access_token = required(accessToken);
  return request(
    () => client.item.get({ access_token }),
    ({ item }) =>
      ProviderItem.parse({
        itemId: item.item_id,
        institutionId: item.institution_id,
        issue: item.error ? issueFor(item.error) : null,
      }),
  );
}

/** @type {Adapter["getInstitution"]} */
export async function getInstitution(client, institutionId) {
  const institution_id = required(institutionId);
  return request(
    () =>
      client.institutions.getById({ institution_id, country_codes: ["CA"] }),
    ({ institution }) => {
      if (
        institution.institution_id !== institution_id ||
        !Array.isArray(institution.products) ||
        !Array.isArray(institution.country_codes)
      )
        fail();
      return ProviderInstitution.parse({
        name: institution.name,
        transactionsSupported:
          institution.products.includes("transactions") &&
          institution.country_codes.includes("CA"),
      });
    },
  );
}

/** @type {Adapter["listAccounts"]} Explicit live mode requires B5 entitlement and approval. */
export async function listAccounts(client, accessToken, mode = "cached") {
  const access_token = required(accessToken);
  if (!BalanceSource.safeParse(mode).success) fail();
  return request(
    () =>
      mode === "cached"
        ? client.accounts.get({ access_token })
        : client.accounts.getBalance({ access_token }),
    (data) => {
      if (data.item?.error) fail(issueFor(data.item.error));
      return mapAccounts(data, mode, new Date().toISOString());
    },
  );
}

/** @type {Adapter["syncPage"]} */
export async function syncPage(client, accessToken, cursor) {
  const options = { access_token: required(accessToken), count: 500 };
  if (cursor !== null) {
    if (typeof cursor !== "string") fail();
    options.cursor = cursor;
  }
  return request(
    () => client.transactions.sync(options),
    (data) => mapPage(data, cursor),
  );
}

/** @type {Adapter["getVerificationKey"]} B5 validates key parameters and expiry. */
export async function getVerificationKey(client, kid) {
  if (required(kid).length > 256) fail();
  return request(
    () =>
      client.webhook.getVerificationKey(
        { key_id: kid },
        { timeoutInSeconds: 5 },
      ),
    ({ key }) => {
      const { alg, crv, kty, use, x, y, created_at, expired_at } = key;
      if (
        key.kid !== kid ||
        !Number.isSafeInteger(created_at) ||
        !(expired_at === null || Number.isSafeInteger(expired_at))
      )
        fail();
      [alg, crv, kty, use, x, y].forEach(required);
      return { alg, crv, kty, kid, use, x, y, created_at, expired_at };
    },
  );
}

/** @type {Adapter["removeItem"]} */
export async function removeItem(client, accessToken) {
  const access_token = required(accessToken);
  return request(
    () => client.item.remove({ access_token }),
    (data) => {
      if (
        typeof data?.request_id !== "string" ||
        !data.request_id ||
        data.removed === false
      )
        fail("revocation");
    },
    "revocation",
  );
}
