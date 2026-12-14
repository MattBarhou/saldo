import "server-only";
import { Dashboard } from "@/contracts/reports";
import { Account } from "@/contracts/banking";
import { Category, Transaction } from "@/contracts/ledger";

/** G1 replaces the development snapshot with authorized operations. */
export async function loadPreview() {
  if (process.env.NODE_ENV === "development") {
    const { getDashboard } = await import("../../../tests/fixtures/loaders");
    const { accounts, categories, transactions } =
      await import("../../../tests/fixtures/ledger");
    return {
      report: Dashboard.parse(await getDashboard({ period: "2025-01" })),
      rows: Transaction.array().parse(transactions),
      accounts: Account.array().parse(accounts),
      categories: Category.array().parse(categories),
    };
  }
  return null;
}
