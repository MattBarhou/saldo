import { z } from "zod";
import {
  Id,
  Name,
  AccountType,
  Cents,
  DateOnly,
  EmptyInput,
  Source,
  Currency,
  Instant,
  hasChanges,
  success,
} from "./common";
import { DuplicateDecision, TransactionInput } from "./ledger";
import { BankIssue } from "./errors";

export const BankProvider = Source.extract(["plaid"]);
export const Count = z.int().nonnegative();
export const BalanceSource = z.enum(["cached", "live"]);
export const Balance = z.strictObject({
  currentCents: Cents.nullable(),
  availableCents: Cents.nullable(),
  currency: Currency,
  fetchedAt: Instant,
  asOf: Instant.nullable(),
  source: BalanceSource,
});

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
  // G1 account projections omit balance. A missing snapshot is never zero.
  balance: Balance.nullable().default(null),
}).refine((a) => a.connectionId !== null || a.balance === null, {
  path: ["balance"],
});
export const ConnectedAccount = Account.safeExtend({ connectionId: Id });
export const ConnectionStatus = z.enum([
  "active",
  "attention",
  "disconnecting",
  "disconnected",
]);
export const SyncPhase = z.enum(["idle", "queued", "running", "failed"]);
export const HistoryStatus = z.enum([
  "unknown",
  "waiting",
  "initial",
  "complete",
]);
export const SyncResult = z.strictObject({
  added: Count,
  modified: Count,
  removed: Count,
  syncedAt: Instant,
});
/** @typedef {z.infer<typeof SyncState>} SyncProgress */
export const SyncState = z.strictObject({
  phase: SyncPhase,
  history: HistoryStatus,
  revision: Count,
  requestedFrom: DateOnly.nullable(),
  earliestPosted: DateOnly.nullable(),
  lastResult: SyncResult.nullable(),
  issue: BankIssue.nullable(),
});
/** @typedef {z.infer<typeof Connection>} BankConnection */
export const Connection = z
  .strictObject({
    id: Id,
    institution: Name,
    status: ConnectionStatus,
    lastSyncedAt: Instant.nullable(),
    sync: SyncState,
    unsupportedAccountCount: Count,
    retainHistory: z.boolean(),
  })
  .refine((c) => c.sync.issue !== "reauth" || c.status === "attention", {
    path: ["status"],
  });
export const ReauthenticationRequired = Connection.safeExtend({
  status: z.literal("attention"),
  sync: SyncState.extend({ issue: z.literal("reauth") }),
});
export const LinkTokenInput = z.union([
  z.strictObject({ connectionId: Id.optional() }),
  z.strictObject({ resume: z.boolean() }),
]);
export const IdempotencyKey = Id;
export const ExchangeInput = z.strictObject({
  attemptId: Id,
  publicToken: Name,
});
export const LinkToken = z.strictObject({
  linkToken: Name,
  expiration: Instant,
  attemptId: Id,
  connectionId: Id.nullable(),
});
export const LinkTokenResponse = success(LinkToken);
export const SyncInput = EmptyInput;
export const SyncResponse = success(SyncState);
export const DisconnectInput = z.strictObject({ retainHistory: z.boolean() });
export const DisconnectResponse = success(
  Connection.safeExtend({
    status: ConnectionStatus.extract(["disconnecting", "disconnected"]),
  }),
);
export const PurgeHistoryInput = z.strictObject({ confirm: z.literal(true) });
export const DuplicateReviewInput = z.strictObject({
  duplicateDecision: DuplicateDecision,
});
export const ConnectionResponse = success(Connection);
export const ExchangeResponse = ConnectionResponse;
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
