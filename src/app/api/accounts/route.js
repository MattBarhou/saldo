import { route } from "@/server/http/route";
import { listAccounts, saveAccount } from "@/server/operations/accounts";
import { AccountsResponse, AccountResponse } from "@/contracts/banking";

export const GET = route(listAccounts, AccountsResponse);
export const POST = route(saveAccount, AccountResponse, { status: 201 });
