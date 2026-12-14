import { it, expect } from "vitest";
import {
  Cents,
  DateOnly,
  Period,
  Instant,
  LoginInput,
  Kind,
  Status,
  Source,
  AccountType,
  Query,
  DEFAULT_CURRENCY,
  REPORTING_TIMEZONE,
} from "@/contracts/common";
import {
  TransactionInput,
  Transaction,
  TransactionPatch,
  ImportedTransactionPatch,
  TransactionQuery,
  BudgetInput,
  Category,
} from "@/contracts/ledger";
import {
  Account,
  AccountPatch,
  CsvMapping,
  CommitInput,
  LinkTokenInput,
  SyncResponse,
} from "@/contracts/banking";
import { ErrorResponse, ERROR_STATUS } from "@/contracts/errors";
import { DashboardResponse, Totals } from "@/contracts/reports";
import {
  exampleInput,
  transactions,
  accounts,
  categories,
} from "../fixtures/ledger";

it("uses CAD and Toronto reporting", () => {
  expect(DEFAULT_CURRENCY).toBe("CAD");
  expect(REPORTING_TIMEZONE).toBe("America/Toronto");
});
it.each([1.5, NaN, Infinity, 2 ** 53, -(2 ** 53), "100", null])(
  "rejects invalid cents %s",
  (value) => {
    expect(Cents.safeParse(value).success).toBe(false);
  },
);
it("allows safe signed cents including zero in summaries", () => {
  for (const value of [Number.MIN_SAFE_INTEGER, 0, Number.MAX_SAFE_INTEGER])
    expect(Cents.parse(value)).toBe(value);
});
it.each([
  "2025-02-29",
  "2024-04-31",
  "2025-1-01",
  "2024-13-01",
  "0000-01-01",
  "2025-01-01T00:00:00Z",
])("rejects date %s", (value) => {
  expect(DateOnly.safeParse(value).success).toBe(false);
});
it("distinguishes Gregorian dates, periods and UTC instants", () => {
  expect(DateOnly.parse("2024-02-29")).toBe("2024-02-29");
  expect(Period.parse("2024")).toBe("2024");
  expect(Period.parse("2024-12")).toBe("2024-12");
  expect(Period.safeParse("2025-00").success).toBe(false);
  expect(Instant.safeParse("2025-01-01T00:00:00+02:00").success).toBe(false);
});
it("rejects unknown enum values and invalid accounts", () => {
  for (const schema of [Kind, Status, Source, AccountType])
    expect(schema.safeParse("other").success).toBe(false);
  for (const change of [
    { mask: "12345" },
    { currency: "USD" },
    { type: "checking" },
  ])
    expect(Account.safeParse({ ...accounts[0], ...change }).success).toBe(
      false,
    );
  expect(
    Category.safeParse({ ...categories[0], colorKey: "red" }).success,
  ).toBe(false);
  expect(AccountPatch.safeParse({}).success).toBe(false);
});
it("requires every read field even when nullable", () => {
  for (const field of Object.keys(transactions[0])) {
    const row = { ...transactions[0] };
    delete row[field];
    expect(Transaction.safeParse(row).success, field).toBe(false);
  }
});
it.each([
  { merchant: " " },
  { merchant: "a".repeat(161) },
  { note: "a".repeat(501) },
  { accountId: "bad" },
  { date: "2023-02-29" },
  { kind: "income" },
  { kind: "refund" },
  { amountCents: 0 },
  { amountCents: 100 },
  { amountCents: -1.2 },
  { userId: accounts[0].id },
  { source: "manual" },
  { status: "posted" },
])("rejects malformed or privileged field %j", (change) => {
  expect(
    TransactionInput.safeParse({ ...exampleInput, ...change }).success,
  ).toBe(false);
});
it("accepts explicit clearing and protects imported facts", () => {
  expect(
    TransactionInput.parse({ ...exampleInput, merchant: " Costco " }),
  ).toEqual(exampleInput);
  expect(TransactionPatch.safeParse({}).success).toBe(false);
  expect(TransactionPatch.parse({ amountCents: -1 })).toEqual({
    amountCents: -1,
  });
  expect(ImportedTransactionPatch.safeParse({ amountCents: -1 }).success).toBe(
    false,
  );
  expect(
    ImportedTransactionPatch.parse({ categoryId: null, note: null }),
  ).toEqual({ categoryId: null, note: null });
});
it("limits query parameters and sets list defaults", () => {
  const query = { period: "2024", page: "2" };
  expect(TransactionQuery.parse(query)).toEqual({
    period: "2024",
    page: 2,
    pageSize: 25,
    direction: "desc",
    sort: "date",
  });
  expect(Query.safeParse(query).success).toBe(false);
  for (const pageSize of [0, 101, "1.5", true])
    expect(TransactionQuery.safeParse({ ...query, pageSize }).success).toBe(
      false,
    );
});
it("rejects invalid limits and incomplete responses", () => {
  expect(
    BudgetInput.safeParse({
      month: "2025-01",
      categoryId: categories[0].id,
      limitCents: 0,
    }).success,
  ).toBe(false);
  expect(Totals.safeParse({}).success).toBe(false);
  expect(DashboardResponse.safeParse({ data: {} }).success).toBe(false);
  expect(LoginInput.safeParse({ email: "invalid", password: "" }).success).toBe(
    false,
  );
  expect(LinkTokenInput.safeParse({ accessToken: "invalid" }).success).toBe(
    false,
  );
  expect(
    SyncResponse.safeParse({
      data: {
        added: -1,
        modified: 0,
        removed: 0,
        syncedAt: transactions[0].updatedAt,
      },
    }).success,
  ).toBe(false);
});
it("checks decoded import requests without parsing files", () => {
  const mapping = {
    date: 0,
    description: 1,
    header: true,
    dateFormat: "YYYY-MM-DD",
    debit: 2,
    credit: 3,
  };
  const input = {
    file: new File([], "sample.csv"),
    accountId: accounts[0].id,
    mapping,
    skipLines: [1],
    reviewToken: "example",
  };
  expect(CommitInput.safeParse(input).success).toBe(true);
  expect(CsvMapping.safeParse({ ...mapping, credit: 2 }).success).toBe(false);
  expect(CommitInput.safeParse({ ...input, skipLines: [0] }).success).toBe(
    false,
  );
});
it("restricts error codes and nested fields", () => {
  const error = {
    requestId: accounts[0].id,
    code: "VALIDATION",
    message: "Check fields",
    fields: { date: ["Invalid date"] },
  };
  expect(ERROR_STATUS[ErrorResponse.parse({ error }).error.code]).toBe(400);
  for (const change of [
    { code: "UNKNOWN" },
    { stack: "private" },
    { fields: { date: "bad" } },
  ])
    expect(
      ErrorResponse.safeParse({ error: { ...error, ...change } }).success,
    ).toBe(false);
});
