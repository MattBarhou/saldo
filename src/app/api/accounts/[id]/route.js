import { route } from "@/server/http/route";
import { saveAccount } from "@/server/operations/accounts";
import { AccountResponse } from "@/contracts/banking";

export const PATCH = route(saveAccount, AccountResponse, { item: true });
