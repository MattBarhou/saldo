import "server-only";
import { Account, AccountInput, AccountPatch } from "@/contracts/banking";
import { EmptyInput, Id } from "@/contracts/common";
import { Category } from "@/contracts/ledger";
import { owned, collect, result, stableRead } from "@/server/db/ledger";
import { validate } from "@/server/http/errors";
import { bankingEnvironment } from "@/server/banking/configuration";

function columns() {
  const base = "id,name,type,currency,mask,connectionId:connection_id,archived";
  return bankingEnvironment()
    ? base + ",current_cents,available_cents,fetched_at,as_of,balance_source"
    : base;
}

function accountDto({
  current_cents,
  available_cents,
  fetched_at,
  as_of,
  balance_source,
  ...row
}) {
  if (fetched_at)
    row.balance = {
      currentCents: current_cents,
      availableCents: available_cents,
      currency: row.currency,
      fetchedAt: new Date(fetched_at).toISOString(),
      asOf: as_of ? new Date(as_of).toISOString() : null,
      source: balance_source,
    };
  return Account.parse(row);
}

export async function listAccounts(ctx, input = {}) {
  validate(EmptyInput, input);
  return stableRead(ctx, async () =>
    (await collect(() => owned(ctx, "accounts", columns()))).map(accountDto),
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
  return accountDto(await result(request.select(columns()).single()));
}
