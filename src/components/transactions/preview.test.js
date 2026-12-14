import { describe, it, expect } from "vitest";
import { amountInput, readPage, saveRow, createAccount } from "./preview";
import { decimal, money, rate } from "./format";
import {
  listTransactions,
  getDashboard,
} from "../../../tests/fixtures/loaders";
import {
  transactions,
  categories,
  exampleInput,
} from "../../../tests/fixtures/ledger";

describe("preview ledger", () => {
  it.each([
    { period: "2025-01" },
    { period: "2025", page: 2, sort: "amountCents", direction: "asc" },
    { period: "2024", q: "lob", sort: "merchant" },
    { period: "2025-12" },
    { period: "2025-01", categoryId: categories[0].id },
  ])("matches the recorded loader for %o", async (query) => {
    expect(readPage(transactions, query)).toEqual(
      await listTransactions(query),
    );
  });
  it("includes pending entries in recent activity", async () => {
    const query = { period: "2025-01" };
    const { items } = readPage(transactions, { ...query, pageSize: 5 });
    expect(items).toEqual((await getDashboard(query)).recent);
    expect(items[0].status).toBe("pending");
  });
  it("limits edits to imported fields and preserves provider status", () => {
    const pending = transactions.find((row) => row.status === "pending");
    expect(() => saveRow({ amountCents: -1 }, pending, categories)).toThrow();
    expect(() => saveRow({ kind: "income" }, pending, categories)).toThrow();
    expect(
      saveRow({ categoryId: categories[0].id }, pending, categories),
    ).toMatchObject({ categorySource: "override", status: "pending" });
    expect(pending.categorySource).toBe("provider");
  });
  it("creates local accounts and edits manual entries", () => {
    const account = createAccount({ type: "credit", name: "Test card" });
    const row = saveRow(
      { ...exampleInput, accountId: account.id },
      null,
      categories,
    );
    expect(row).toMatchObject({
      source: "manual",
      status: "posted",
      accountId: account.id,
    });
    expect(saveRow({ merchant: "New name" }, row, categories).merchant).toBe(
      "New name",
    );
    expect(() => saveRow({ amountCents: 0 }, row, categories)).toThrow();
  });
  it("retains exact cents and rejects fractional cents", () => {
    for (const value of [1, -1, 100, -4275, Number.MAX_SAFE_INTEGER])
      expect(amountInput(decimal(value))).toBe(value);
    expect(money(-4275)).toBe("-$42.75");
    expect(money(Number.MAX_SAFE_INTEGER)).toBe("$90,071,992,547,409.91");
    expect(rate(null)).toBe("—");
    expect(amountInput("12.345")).toBeNaN();
  });
});
