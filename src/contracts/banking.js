import { z } from "zod";
import {
  Id,
  Name,
  AccountType,
  Currency,
  Instant,
  hasChanges,
  success,
} from "./common";
import { TransactionInput } from "./ledger";

export const AccountInput = z.strictObject({ name: Name, type: AccountType });
export const AccountPatch = z
  .strictObject({ name: Name, archived: z.boolean() })
  .partial()
  .refine(hasChanges);
/** @typedef {z.infer<typeof Account>} AccountRecord */
export const Account = AccountInput.extend({
  id: Id,
  currency: Currency,
  mask: z
    .string()
    .regex(/^\d{4}$/)
    .nullable(),
  connectionId: Id.nullable(),
  archived: z.boolean(),
});
export const ConnectionStatus = z.enum(["active", "attention", "disconnected"]);
export const Connection = z.strictObject({
  id: Id,
  institution: Name,
  status: ConnectionStatus,
  lastSyncedAt: Instant.nullable(),
});
export const LinkTokenInput = z.strictObject({ connectionId: Id.optional() });
export const ExchangeInput = z.strictObject({ publicToken: Name });
export const LinkTokenResponse = success(
  z.strictObject({ linkToken: Name, expiration: Instant }),
);
const Count = z.int().nonnegative();
export const SyncResult = z.strictObject({
  added: Count,
  modified: Count,
  removed: Count,
  syncedAt: Instant,
});
export const SyncResponse = success(SyncResult);
export const ConnectionResponse = success(Connection);
export const ConnectionsResponse = success(Connection.array());
export const AccountResponse = success(Account);
export const AccountsResponse = success(Account.array());

const mapping = z.strictObject({
  date: Count,
  description: Count,
  header: z.boolean(),
  dateFormat: z.enum(["YYYY-MM-DD", "MM/DD/YYYY", "DD/MM/YYYY"]),
});
export const CsvMapping = z
  .union([
    mapping.extend({
      amount: Count,
      positiveMeans: z.enum(["inflow", "outflow"]),
    }),
    mapping.extend({ debit: Count, credit: Count }),
  ])
  .refine((value) => {
    const columns = Object.values(value).filter(Number.isInteger);
    return new Set(columns).size === columns.length;
  });
const Line = z.int().positive();
export const Preview = z.strictObject({
  rows: z
    .array(
      z.strictObject({
        line: Line,
        input: TransactionInput,
        duplicateOfId: Id.nullable(),
        duplicateOfLine: Line.nullable(),
      }),
    )
    .max(10000),
  issues: z.array(z.strictObject({ line: Line, code: Name })),
});
// Multipart fields are decoded before schema validation.
export const PreviewInput = z.strictObject({
  file: z.file().max(5 * 1024 * 1024),
  accountId: Id,
  mapping: CsvMapping,
});
export const CommitInput = PreviewInput.extend({
  reviewToken: Name,
  skipLines: Line.array(),
});
export const PreviewResponse = success(
  z.strictObject({ preview: Preview, reviewToken: Name }),
);
export const ImportResult = z.strictObject({ inserted: Count, skipped: Count });
export const ImportResponse = success(ImportResult);
