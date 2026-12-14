import { route } from "@/server/http/route";
import {
  getTransaction,
  saveTransaction,
  deleteTransaction,
} from "@/server/operations/transactions";
import { TransactionResponse } from "@/contracts/ledger";

export const GET = route(
  (ctx, _, id) => getTransaction(ctx, id),
  TransactionResponse,
  { item: true },
);
export const PATCH = route(saveTransaction, TransactionResponse, {
  item: true,
});
export const DELETE = route(deleteTransaction, null, {
  item: true,
  status: 204,
});
