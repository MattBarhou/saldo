import "server-only";
import { Account, AccountInput, AccountPatch } from "@/contracts/banking";
import { EmptyInput, Id } from "@/contracts/common";
import { Category } from "@/contracts/ledger";
import { owned, collect, result } from "@/server/db/ledger";
import { validate } from "@/server/http/errors";

const columns =
  "id,name,type,currency,mask,connectionId:connection_id,archived";

export async function listAccounts(ctx, input = {}) {
  validate(EmptyInput, input);
  return Account.array().parse(
    await collect(() => owned(ctx, "accounts", columns)),
  );
}

export async function listCategories(ctx, input = {}) {
  validate(EmptyInput, input);
  return Category.array().parse(
    await collect(() =>
      owned(ctx, "categories", "id,key,name,colorKey:color_key"),
    ),
  );
}

/** Inserts use the database auth.uid() default. Updates require both keys. */
export async function saveAccount(ctx, input, id) {
  const table = ctx.db.from("accounts");
  const request =
    id === undefined
      ? table.insert(validate(AccountInput, input))
      : table
          .update(validate(AccountPatch, input))
          .eq("user_id", ctx.userId)
          .eq("id", validate(Id, id));
  return Account.parse(await result(request.select(columns).single()));
}
