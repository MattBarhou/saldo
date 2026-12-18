import "server-only";
import { z } from "zod";
import { DEFAULT_CURRENCY } from "@/contracts/common";
import { AccountSnapshot, ProviderPage } from "@/contracts/banking-private";
import { parseCents } from "@/finance/money";
import { normalizeMerchant } from "@/finance/ledger/merchants";
import { fail } from "@/finance/plaid/failures";

function cents(value) {
  // Numeric inputs are possible with injected SDK doubles. Real HTTP responses
  // use exact decimal text, including near the safe-integer boundary.
  if (typeof value === "number" && Math.abs(value) < 2 ** 46)
    value = String(value);
  if (typeof value !== "string" || value.length > 32) fail();
  return parseCents(value);
}

function accountType(account) {
  if (
    account.balances.iso_currency_code !== DEFAULT_CURRENCY ||
    account.balances.unofficial_currency_code != null
  )
    return null;
  if (account.type === "depository") {
    if (account.subtype === "checking") return "chequing";
    if (account.subtype === "savings") return "savings";
  }
  if (account.type === "credit" && account.subtype === "credit card")
    return "credit";
  return null;
}

function partition(accounts) {
  const seen = new Set();
  const unsupported = new Set();
  const supported = [];
  for (const account of accounts) {
    const id = account.account_id;
    if (seen.has(id) || typeof id !== "string" || !id) fail();
    seen.add(id);
    const type = accountType(account);
    if (type) supported.push({ account, type });
    else unsupported.add(id);
  }
  return { supported, unsupported };
}

const timestamp = z.iso.datetime({ offset: true });

export function mapAccounts(data, source, fetchedAt) {
  const { supported, unsupported } = partition(data.accounts);
  return AccountSnapshot.parse({
    unsupportedIds: [...unsupported],
    accounts: supported.map(({ account, type }) => {
      const {
        current,
        available,
        last_updated_datetime: asOf,
      } = account.balances;
      return {
        externalId: account.account_id,
        name: account.name?.trim() || account.official_name,
        type,
        mask:
          typeof account.mask === "string"
            ? (account.mask.match(/\d{4}$/)?.[0] ?? null)
            : null,
        currency: DEFAULT_CURRENCY,
        balance: {
          currentCents: current === null ? null : cents(current),
          availableCents: available === null ? null : cents(available),
          currency: DEFAULT_CURRENCY,
          source,
          fetchedAt,
          asOf:
            asOf == null ? null : new Date(timestamp.parse(asOf)).toISOString(),
        },
      };
    }),
  });
}

const categories = new Map(
  Object.entries({
    FOOD_AND_DRINK: "dining",
    GENERAL_MERCHANDISE: "shopping",
    HOME_IMPROVEMENT: "housing",
    RENT_AND_UTILITIES: "utilities",
    TRANSPORTATION: "transport",
    TRAVEL: "transport",
    MEDICAL: "health",
    ENTERTAINMENT: "entertainment",
    FOOD_AND_DRINK_GROCERIES: "groceries",
    RENT_AND_UTILITIES_RENT: "housing",
    LOAN_PAYMENTS_MORTGAGE_PAYMENT: "housing",
    ENTERTAINMENT_TV_AND_MOVIES_STREAMING_SERVICE: "subscriptions",
    ENTERTAINMENT_MUSIC_AND_AUDIO_STREAMING_SERVICE: "subscriptions",
  }),
);

function classify(category, key, amount) {
  const { primary, detailed, confidence_level: confidence } = category ?? {};
  const confident = !["LOW", "UNKNOWN"].includes(confidence);
  if (
    /^(?:credit )?card payment$/.test(key) ||
    (confident && detailed === "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT")
  )
    return { kind: "cardPayment", providerKey: "transfers" };
  if (
    /^(?:internal|savings|account) transfer$/.test(key) ||
    (confident &&
      /^TRANSFER_(?:IN|OUT)_(?:ACCOUNT|SAVINGS)_TRANSFER$/.test(detailed))
  )
    return { kind: "transfer", providerKey: "transfers" };
  const providerKey =
    categories.get(detailed) ?? categories.get(primary) ?? null;
  if (amount < 0) return { kind: "expense", providerKey };
  if (
    (providerKey && confident) ||
    /\b(?:refund|reimbursement|remboursement)\b/i.test(key) ||
    detailed?.endsWith("_REFUND")
  )
    return { kind: "refund", providerKey };
  if (primary === "INCOME" && confident)
    return { kind: "income", providerKey: "income" };
  fail();
}

function mapTransaction(row) {
  if (
    row.iso_currency_code !== DEFAULT_CURRENCY ||
    row.unofficial_currency_code != null ||
    typeof row.pending !== "boolean"
  )
    fail();
  const amountCents = -cents(row.amount);
  if (!amountCents) fail();
  const { key, display } = normalizeMerchant(
    row.merchant_name?.trim() || row.name,
  );
  return {
    externalId: row.transaction_id,
    externalAccountId: row.account_id,
    pendingExternalId: row.pending_transaction_id ?? null,
    date: row.date,
    merchant: display,
    amountCents,
    currency: DEFAULT_CURRENCY,
    status: row.pending ? "pending" : "posted",
    ...classify(row.personal_finance_category, key, amountCents),
  };
}

const histories = new Map([
  ["NOT_READY", "waiting"],
  ["INITIAL_UPDATE_COMPLETE", "initial"],
  ["HISTORICAL_UPDATE_COMPLETE", "complete"],
]);

export function mapPage(data, cursor) {
  if (data.has_more && (!data.next_cursor || data.next_cursor === cursor))
    fail("RESTART_SYNC");
  // Missing account metadata is not positive evidence of an exclusion.
  // Leave such rows subject to CAD checks and prepareSync's account check.
  const { unsupported } = partition(
    (data.accounts ?? []).filter(
      (account) =>
        account.type && account.subtype && account.balances?.iso_currency_code,
    ),
  );
  const include = (row) => !unsupported.has(row.account_id);
  return ProviderPage.parse({
    added: data.added.filter(include).map(mapTransaction),
    modified: data.modified.filter(include).map(mapTransaction),
    removed: data.removed.filter(include).map((row) => row.transaction_id),
    nextCursor: data.next_cursor,
    hasMore: data.has_more,
    history: histories.get(data.transactions_update_status) ?? "unknown",
  });
}
