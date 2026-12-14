import { route } from "@/server/http/route";
import {
  listTransactions,
  saveTransaction,
} from "@/server/operations/transactions";
import { PageResponse, TransactionResponse } from "@/contracts/ledger";

export const GET = route(listTransactions, PageResponse, { query: true });
export const POST = route(saveTransaction, TransactionResponse, {
  status: 201,
});
