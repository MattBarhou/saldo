import "server-only";
import { z } from "zod";
import { Id, Name, CategoryKey, CategorySource } from "./common";
import { Transaction, Category, Rule, validKind } from "./ledger";
import { Account, Balance, Count, HistoryStatus, LinkToken } from "./banking";
import { BankIssue } from "./errors";

// Internal SDK projections only. Never pass these objects to a browser or logger.
export const BankEnvironment = z.enum(["sandbox", "production"]);
export const AdapterFailure = z.union([BankIssue, z.literal("RESTART_SYNC")]);
const ExternalId = z.string().min(1);
export const ProviderLink = LinkToken.pick({
  linkToken: true,
  expiration: true,
});
export const ProviderExchange = z.strictObject({
  accessToken: ExternalId,
  itemId: ExternalId,
});
export const ProviderItem = z.strictObject({
  itemId: ExternalId,
  institutionId: ExternalId,
  issue: BankIssue.nullable(),
});
export const ProviderInstitution = z.strictObject({
  name: Name,
  transactionsSupported: z.boolean(),
});
export const ProviderAccount = z.strictObject({
  externalId: ExternalId,
  name: Account.shape.name,
  type: Account.shape.type,
  mask: Account.shape.mask,
  currency: Account.shape.currency,
  balance: Balance.nullable(),
});
export const AccountSnapshot = z.strictObject({
  accounts: ProviderAccount.array(),
  unsupportedIds: ExternalId.array(),
});
export const ProviderRow = z
  .strictObject({
    externalId: ExternalId,
    externalAccountId: ExternalId,
    pendingExternalId: ExternalId.nullable(),
    date: Transaction.shape.date,
    merchant: Transaction.shape.merchant,
    amountCents: Transaction.shape.amountCents,
    currency: Transaction.shape.currency,
    status: Transaction.shape.status,
    kind: Transaction.shape.kind,
    providerKey: CategoryKey.nullable(),
  })
  .refine(validKind);
export const ProviderPage = z.strictObject({
  added: ProviderRow.array(),
  modified: ProviderRow.array(),
  removed: ExternalId.array(),
  nextCursor: z.string(),
  hasMore: z.boolean(),
  history: HistoryStatus,
});
export const ProviderWrite = ProviderRow.safeExtend({
  merchantKey: Name,
  categoryId: Id,
  categorySource: CategorySource,
});
export const ExistingRow = z.strictObject({
  row: Transaction,
  externalId: ExternalId.nullable(),
  suppressed: z.boolean(),
});
export const PrepareSyncInput = z.strictObject({
  pages: ProviderPage.array()
    .min(1)
    .refine((pages) =>
      pages.every((p, i) => p.hasMore === i < pages.length - 1),
    ),
  accounts: ProviderAccount.array(),
  existing: ExistingRow.array(),
  categories: Category.array(),
  rules: Rule.array(),
});
export const Replacement = z.strictObject({
  pendingId: ExternalId,
  postedId: ExternalId,
});
export const Suggestion = z.strictObject({
  externalId: ExternalId,
  duplicateOfId: Id,
});
export const DuplicateMatch = z.strictObject({
  index: Count,
  duplicateOfId: Id,
});
export const PreparedSync = z.strictObject({
  upserts: ProviderWrite.array(),
  replacements: Replacement.array(),
  suggestions: Suggestion.array(),
  ...ProviderPage.pick({ removed: true, history: true, nextCursor: true })
    .shape,
});
export const Claim = z.strictObject({
  userId: Id,
  connectionId: Id,
  environment: BankEnvironment,
  leaseId: Id,
  generation: Count,
  revision: Count,
  cursor: z.string().nullable(),
});
export const SyncBatch = z.strictObject({
  snapshot: AccountSnapshot,
  changes: PreparedSync,
  newAccounts: z
    .strictObject({ externalId: ExternalId, id: Id })
    .array()
    .optional(),
});
export const WorkerResult = z.strictObject({ processed: Count });

/**
 * F5 module signatures. The client is injected and never serialized.
 * @typedef {import("plaid").PlaidClient} Client
 * @typedef {Object} ProviderAdapter
 * @property {(options:{environment:z.infer<typeof BankEnvironment>,clientId:string,secret:string})=>Client} createClient
 * @property {(client:Client,input:{userId:string,accessToken?:string,webhookUrl:string,redirectUri:string,daysRequested:number})=>Promise<z.infer<typeof ProviderLink>>} createLinkToken
 * @property {(client:Client,publicToken:string)=>Promise<z.infer<typeof ProviderExchange>>} exchangeToken
 * @property {(client:Client,accessToken:string)=>Promise<z.infer<typeof ProviderItem>>} getItem
 * @property {(client:Client,institutionId:string)=>Promise<z.infer<typeof ProviderInstitution>>} getInstitution
 * @property {(client:Client,accessToken:string,mode?:z.infer<typeof import("./banking").BalanceSource>)=>Promise<z.infer<typeof AccountSnapshot>>} listAccounts
 * @property {(client:Client,accessToken:string,cursor:string|null)=>Promise<z.infer<typeof ProviderPage>>} syncPage
 * @property {(client:Client,kid:string)=>Promise<import("plaid").Plaid.JwkPublicKey>} getVerificationKey
 * @property {(client:Client,accessToken:string)=>Promise<void>} removeItem
 * @typedef {(input:z.infer<typeof PrepareSyncInput>)=>z.infer<typeof PreparedSync>} PrepareSync
 * @typedef {Pick<z.infer<typeof Transaction>, "accountId"|"date"|"merchant"|"amountCents">} DuplicateCandidate
 * @typedef {(rows:(DuplicateCandidate|z.infer<typeof Transaction>)[],existing:z.infer<typeof Transaction>[])=>z.infer<typeof DuplicateMatch>[]} FindDuplicates
 */

/**
 * B5 internal operations. Only the worker constructs claims from locked database rows.
 * @typedef {Object} WorkerOperations
 * @property {(claim:z.infer<typeof Claim>,batch:z.infer<typeof SyncBatch>)=>Promise<z.infer<typeof import("./banking").SyncResult>>} applySync
 * @property {(bytes:Uint8Array,jwt:string)=>Promise<void>} acceptWebhook
 * @property {()=>Promise<z.infer<typeof WorkerResult>>} runDueJobs
 */

/**
 * B5 user operations receive verified session context only.
 * @typedef {Readonly<{userId:string,db:import("@supabase/supabase-js").SupabaseClient}>} Context
 * @typedef {import("./banking").BankConnection} ConnectionRecord
 * @typedef {import("./banking").SyncProgress} Progress
 * @typedef {Object} BankingOperations
 * @property {(ctx:Context)=>Promise<ConnectionRecord[]>} listConnections
 * @property {(ctx:Context,input:z.infer<typeof import("./banking").LinkTokenInput>)=>Promise<z.infer<typeof LinkToken>>} issueLink
 * @property {(ctx:Context,input:z.infer<typeof import("./banking").ExchangeInput>,key:string)=>Promise<ConnectionRecord>} exchangeLink
 * @property {(ctx:Context,id:string)=>Promise<Progress>} enqueueSync
 * @property {(ctx:Context,id:string)=>Promise<Progress>} getSyncState
 * @property {(ctx:Context,id:string,input:z.infer<typeof import("./banking").DisconnectInput>)=>Promise<ConnectionRecord>} disconnect
 * @property {(ctx:Context,id:string,input:z.infer<typeof import("./banking").PurgeHistoryInput>)=>Promise<void>} purgeHistory
 */
