import { route } from "@/server/http/route";
import { listCategories } from "@/server/operations/accounts";
import { CategoriesResponse } from "@/contracts/ledger";

export const GET = route(listCategories, CategoriesResponse);
