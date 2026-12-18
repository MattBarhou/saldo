# Saldo contracts

MVP v1. Architect owns this interface. PLAN.md defines persistence and arithmetic. Runtime schemas live in `src/contracts` as strict Zod objects with JSDoc typedefs. The record notation below lists required keys. A question mark on a **value** permits null. Only explicitly optional input keys may be absent. Return plain JSON, camelCase, no database rows or owner IDs.

## Shared imports

Use named exports from the following modules. Zod enums expose their values via `.options`. Keep tests and fixtures outside the application import graph in production.

| Import | Exports by purpose |
| --- | --- |
| `@/contracts/common` | DEFAULT_CURRENCY, REPORTING_TIMEZONE, DEFAULT_CATEGORIES (key to label), Id, DateOnly, Month, Period, Instant, Cents, Bps, Currency, Kind, Status, Source, AccountType, CategoryKey, CategorySource, Query, IdParams, EmptyInput, LoginInput, LoginResponse, success |
| `@/contracts/ledger` | Transaction, TransactionInput, TransactionPatch, ImportedTransactionPatch, DuplicateDecision, TransactionQuery, Page, Category, Rule, RuleInput, Budget, BudgetInput, BudgetQuery. Envelopes are TransactionResponse, PageResponse, CategoriesResponse, RuleResponse, RulesResponse, BudgetResponse and BudgetsResponse |
| `@/contracts/reports` | Totals, Comparison, CategorySpend, MerchantSpend, Point, Dashboard, Analytics, DashboardResponse, AnalyticsResponse |
| `@/contracts/banking` | Account, ConnectedAccount, AccountInput, AccountPatch, Balance, BalanceSource, BankProvider, Count, Connection, ConnectionStatus, ReauthenticationRequired, LinkTokenInput, LinkToken, ExchangeInput, IdempotencyKey, SyncInput, SyncPhase, HistoryStatus, SyncState, SyncResult, DisconnectInput, PurgeHistoryInput, DuplicateReviewInput. Envelopes are AccountResponse, AccountsResponse, ConnectionResponse, ConnectionsResponse, LinkTokenResponse, ExchangeResponse, SyncResponse and DisconnectResponse. Deferred CSV schemas remain unchanged |
| `@/contracts/errors` | ErrorCode, ERROR_STATUS, ErrorResponse, BankIssue, BankingErrorResponse, ProviderErrorResponse, PROVIDER_ERROR_MESSAGE |
| `@/contracts/banking-private` (server only) | BankEnvironment, AdapterFailure, ProviderLink, ProviderExchange, ProviderItem, ProviderInstitution, ProviderAccount, AccountSnapshot, ProviderRow, ProviderPage, ProviderWrite, ExistingRow, PrepareSyncInput, PreparedSync, Replacement, Suggestion, DuplicateMatch, Claim, SyncBatch, WorkerResult |

Example from a test under `tests/contracts/` (adjust relative fixture paths for deeper files).

```js
import { TransactionInput, TransactionQuery } from "@/contracts/ledger";
import { DashboardResponse } from "@/contracts/reports";
import { exampleInput, transactions } from "../fixtures/ledger";
import { getDashboard, listTransactions, golden } from "../fixtures/loaders";

const input = TransactionInput.parse(exampleInput);
const page = await listTransactions(TransactionQuery.parse({ period: "2024" }));
const result = DashboardResponse.parse({
  data: await getDashboard({ period: "2025-01" }),
});
// F1 can compare its own results for transactions to golden["2025-01"].
```

The authenticated application never imports fixtures. From a test in `src/server/auth/` or `src/finance/money/`, use `../../../tests/fixtures/ledger`. Never auto-fallback to fixtures. Treat shared exports as read-only and clone before edits.

- `tests/fixtures/ledger.js` exports accounts, connections, categories, categoryIds, transactions, rules, budgets, exampleInput, merchantVariants and replacement (separate pending and posted snapshots). owners[0] owns the main graph. owners[1] owns otherLedger. Owner IDs stay outside DTOs.
- `tests/fixtures/loaders.js` exports async listTransactions(query) for arbitrary periods and listBudgets(month). getDashboard(query) and getAnalytics(query) provide recorded unfiltered January 2025 responses only and reject unsupported queries. Use golden for annual 2024 and 2025, January 2025, November 2025 (zero income) and December 2025 (empty). These examples are fixed expectations for later Finance tests.
- Backend decodes multipart mapping and skipLines as JSON before validation. TransactionQuery accepts digit strings for URL pagination. Use ImportedTransactionPatch for CSV and Plaid. Validate the full effective transaction after applying a patch. Authorization, graph ownership, semantic report checks and safe error text remain consumers' responsibilities. Use success(schema) for JSON data envelopes. A 204 has no envelope.

## Scalars and periods

- Id = UUID string. Date = valid Gregorian YYYY-MM-DD. Month = YYYY-MM. Instant = UTC ISO 8601 with Z. Preserve statement dates without time conversion. Resolve today in America/Toronto.
- Period = YYYY or YYYY-MM, inclusive start and exclusive next calendar boundary. Previous means adjacent period of equal granularity. Prior year means same selection one year earlier. Compare full buckets using available posted rows, label open periods to date.
- Cents = signed safe integer CAD cents. Negative means money out, positive money in, including on credit cards. Zero invalid for manual entries. Reverse Plaid's usual positive-outflow sign once at ingestion. Require known CAD, quarantine unsupported currencies. Parse decimal strings exactly, reject fractional cents and unsafe results. No floats for money.
- Bps = integer basis points, 10000 = 100%. Round ratios once to nearest basis point, ties away from zero. Undefined ratios are null. Display en-CA CAD with two decimals.
- Kind = expense | income | refund | transfer | cardPayment. Source = manual | csv | plaid. Status = pending | posted. Keys below with quoted alternatives use exact strings.

## Read models and planned reporting shapes

```text
Account { id:Id, name:string, type:chequing|savings|credit, currency:"CAD",
          mask:string?, connectionId:Id?, archived:boolean, balance:Balance? }
Connection { id:Id, institution:string, status:active|attention|disconnecting|disconnected,
             lastSyncedAt:Instant?, sync:SyncState, unsupportedAccountCount:Count,
             retainHistory:boolean }
Category { id:Id, key:string, name:string, colorKey:string }
Transaction { id:Id, accountId:Id, date:Date, merchant:string, amountCents:Cents,
              currency:"CAD", categoryId:Id, kind:Kind, status:Status, source:Source,
              categorySource:override|rule|provider|default, recurring:boolean,
              duplicateOfId:Id?, refundOfId:Id?, note:string?, updatedAt:Instant }
Rule { id:Id, merchantKey:string, categoryId:Id, priority:integer }
Budget { id:Id, month:Month, categoryId:Id, limitCents:Cents, spentCents:Cents,
         remainingCents:Cents, progressBps:Bps, overspent:boolean }
Totals { spendingCents:Cents, incomeCents:Cents, netSavingsCents:Cents,
         savingsRateBps:Bps? }
Comparison { previousPeriod:Period, previous:Totals, spendingChangeBps:Bps? }
CategorySpend { categoryId:Id, spendingCents:Cents }
MerchantSpend { merchant:string, spendingCents:Cents }
Dashboard { period:Period, totals:Totals, comparison:Comparison,
            yearTotals:Totals, byCategory:CategorySpend[],
            topMerchants:MerchantSpend[], recent:Transaction[] }
Point { bucket:Date|Month, totals:Totals }
Analytics { period:Period, totals:Totals, comparison:Comparison,
            priorYearPeriod:Period, priorYear:Totals, trend:Point[],
            daily:Point[], byCategory:CategorySpend[], byMerchant:MerchantSpend[] }
Page { items:Transaction[], page:integer, pageSize:integer, total:integer }
```

Category key and colorKey use DESIGN.md keys. Account mask is last four digits only. Merchant is normalized display text. Transactions expose effective values after overrides. Duplicate links are suggestions until resolved. Recent includes pending rows with badges, newest five by date then ID descending. Top five merchants by net spending descending. Group ties by label then ID ascending. Year totals always cover the selected calendar year. Trend has January through December of that year, daily spans the selected period. Emit ordered zero buckets for gaps, visually distinguish future buckets. Apply account and category filters consistently across comparisons. Totals and breakdowns use all matching rows before pagination.

## HTTP

Base `/api`. PLAN.md lists verbs and paths. Single result `{"data":value}`, lists wrap an array, paginated reads wrap Page. Return 200, 201 for creation, 202 for accepted background work and 204 with no body for completed deletion. G2 exceptions are listed below. Input JSON except CSV. Reject unknown keys. No caller-supplied owner, source, sync state or derived totals. Example synthetic exchange follows.

```http
POST /api/transactions
Content-Type: application/json

{"accountId":"10000000-0000-4000-8000-000000000001","date":"2026-02-03","merchant":"Maple Market","amountCents":-4275,"kind":"expense","categoryId":"20000000-0000-4000-8000-000000000001"}
```

```json
{"data":{"id":"30000000-0000-4000-8000-000000000001","accountId":"10000000-0000-4000-8000-000000000001","date":"2026-02-03","merchant":"Maple Market","amountCents":-4275,"currency":"CAD","categoryId":"20000000-0000-4000-8000-000000000001","kind":"expense","status":"posted","source":"manual","categorySource":"override","recurring":false,"duplicateOfId":null,"refundOfId":null,"note":null,"updatedAt":"2026-02-03T18:00:00Z"}}
```

`GET /api/dashboard?period=2026-03` for an empty ledger returns

```json
{"data":{"period":"2026-03","totals":{"spendingCents":0,"incomeCents":0,"netSavingsCents":0,"savingsRateBps":null},"comparison":{"previousPeriod":"2026-02","previous":{"spendingCents":0,"incomeCents":0,"netSavingsCents":0,"savingsRateBps":null},"spendingChangeBps":null},"yearTotals":{"spendingCents":0,"incomeCents":0,"netSavingsCents":0,"savingsRateBps":null},"byCategory":[],"topMerchants":[],"recent":[]}}
```

```json
{"error":{"code":"VALIDATION","message":"Check the highlighted fields.","fields":{"amountCents":["Enter a non-zero amount in cents."]},"requestId":"40000000-0000-4000-8000-000000000001"}}
```

fields optional, keyed by input path. Codes map to 400 VALIDATION, 401 AUTH_REQUIRED, 403 FORBIDDEN, 404 NOT_FOUND (also foreign IDs), 409 CONFLICT, 413 TOO_LARGE, 429 RATE_LIMITED, 502 PROVIDER_ERROR, 500 INTERNAL. Safe messages only. Retry reads after transient failures. Reconcile uncertain writes before retry.

## Inputs and service seams

- TransactionInput requires accountId, date, merchant (trimmed 1–160), amountCents and kind. Optional categoryId, refundOfId and note (max 500). Manual defaults posted. Expense negative, income and refund positive. Validate refund target as owned expense. Patch accepts a nonempty subset plus optional duplicateDecision (keep | exclude) for flagged pairs. Explicit null clears note, refund link or category override. Imported entries allow only merchant, kind, category, refund link, note and duplicate decision changes.
- Query requires period for reports and transaction lists. Optional accountId, categoryId. Lists also accept q (merchant or note, max 100), kind, status, sort (date default | merchant | amountCents), direction (desc default | asc), page (1 default), pageSize (25 default, 1–100). Tie-break by ID in same direction.
- CsvMapping specifies date, description and either signed amount or debit and credit column indices (zero-based), dateFormat (YYYY-MM-DD | MM/DD/YYYY | DD/MM/YYYY), header boolean and positiveMeans (inflow | outflow) for signed amounts. Preview = {rows:[{line, input:TransactionInput, duplicateOfId:Id?, duplicateOfLine:integer?}], issues:[{line,code}]}. Lines are one-based. Backend wraps Preview as {preview, reviewToken} with an opaque string binding the review to owner, account, file, mapping and matches. Commit requires reviewToken and skipLines (integer array). ImportResult = {inserted, skipped} integer counts. SyncResult = {added, modified, removed, syncedAt:Instant} with integer counts.
- Backend exports async `getDashboard(ctx, query) → Dashboard`, `getAnalytics(ctx, query) → Analytics`, `listTransactions(ctx, query) → Page`, `saveTransaction(ctx, input, id?) → Transaction`, `listBudgets(ctx, month) → Budget[]`, `enqueueSync(ctx, id) → SyncState`. ctx is server-created verified user and scoped database client. Page loaders and routes use the same operations. Isolated fixture loaders supply recorded report shapes without ctx. At G1 the application reads live data only. Recurrence stays false pending F4. Linked refunds inherit the purchase category before query filters, including across years.
- Finance exports synchronous `parseCents(decimalText) → Cents`, `normalizeMerchant(raw) → {key,display}`, `categorize(key,rules,providerKey,overrideId,categories) → {categoryId,categorySource}`, `parseCsv(text,mapping,accountId,existing) → Preview`, `findDuplicates(rows,existing) → [{index,duplicateOfId}]`, `detectRecurring(rows) → Id[]`, `identifyTransfers(rows) → [{outId,inId,kind}]`, `summarize(rows,period) → Totals`, `buildDashboard(rows,query) → Dashboard`, `buildAnalytics(rows,query) → Analytics`, `computeBudget({id,month,categoryId,limitCents},rows) → Budget`. Rows are owned, effective Transactions excluding suppressed entries. Supply complete year, prior year and previous period including boundaries for reports. Pure functions take no database client.
## G2 handoff for Plaid

The A6 schemas, JS types and test examples are implemented. Services and routes are integrated locally. Hosted acceptance remains open. Preserve existing camelCase fields and G1 reports. All routes below are under /api. Return JSON data envelopes unless 204. Forbid unknown inputs, tokens in URLs, provider IDs or user IDs in public models. All banking responses are private and no-store.

### Using the shared modules

Use the public schemas on both sides of HTTP. Account parsing supplies null when the G1 projection omits balance. ConnectedAccount requires a Saldo connection UUID. ReauthenticationRequired narrows an attention connection with sync.issue equal to reauth. SyncResponse now wraps SyncState, with committed counts inside lastResult. DisconnectResponse accepts disconnecting or disconnected. A successful purge has no body. DuplicateReviewInput validates a decision-only PATCH, while ImportedTransactionPatch also supports other allowed edits.

```js
import { LinkTokenInput, SyncResponse } from "@/contracts/banking";
import { BankingErrorResponse } from "@/contracts/errors";

const createInput = LinkTokenInput.parse({});
const progress = SyncResponse.parse(responseBody).data;
const failure = BankingErrorResponse.parse(errorBody).error;
```

In server code import only the required private projections. For editor hints use JSDoc such as `@typedef {import("@/contracts/banking-private").ProviderAdapter} Adapter`. The same module defines Context, BankingOperations, WorkerOperations, PrepareSync and FindDuplicates. These are type references, never runtime service implementations. SyncBatch is {snapshot:AccountSnapshot, changes:PreparedSync, newAccounts?:{externalId:string,id:Id}[]}. The input page array must end on its only hasMore=false page. Cursor ancestry, ownership, lease validity, webhook authenticity and lifecycle transitions still require B5 checks. F5 must project allowlisted SDK fields. Never serialize or log private projections, validation inputs or SDK exceptions.

From a colocated test in src/components/accounts, src/server/banking or src/finance/plaid, import `routeExamples` from `../../../tests/fixtures/banking` for fresh public envelopes. The same test-only module exports lifecycle, ownerGraphs, duplicatePair, pages, snapshot, initialInput, changes, claim, unsupported, providerError and webhookReplay. For server tests use `vi.mock("server-only", () => ({}))` and `adapterDouble` from `../../../tests/fixtures/banking-doubles`. Pass pages.incremental for two recorded responses or pages.interrupted for an exhausted sequence. Supply a synthetic signing key in webhook tests. Repeated webhook bodies are unsigned examples, never proof of verification. Neither fixture module may be imported from application code.

### Public shapes in @/contracts/banking

- Extend Account with balance (Balance or null). Balance = {currentCents:Cents?, availableCents:Cents?, currency:"CAD", fetchedAt:Instant, asOf:Instant?, source:"cached" | "live"}. Local accounts have null balance. Preserve provider balance signs including positive card debt. Never add balances to cash flow. Do not invent an asOf timestamp.
- Extend Connection.status with disconnecting. Add sync:SyncState, unsupportedAccountCount:Count and retainHistory:boolean. Count is a nonnegative safe integer. SyncState = {phase:"idle" | "queued" | "running" | "failed", history:"unknown" | "waiting" | "initial" | "complete", revision:Count, requestedFrom:Date?, earliestPosted:Date?, lastResult:SyncResult?, issue:BankIssue?}. SyncResult keeps added, modified, removed and syncedAt. requestedFrom is the requested window start. earliestPosted is the earliest received posted date. Neither proves full coverage. Counts represent committed ledger changes once per local identity. lastSyncedAt reflects committed sync, independent of history readiness.
- BankIssue = "reauth" | "consent" | "unsupported" | "duplicate" | "unavailable" | "revocation" | "review". No upstream text. Keep ErrorResponse codes. Map outages to PROVIDER_ERROR (502), ineligible input to VALIDATION, foreign IDs to NOT_FOUND and conflicts to CONFLICT. B5 adds safe PROVIDER_ERROR message in src/server/http/errors.js before returning it. Only Saldo session expiry returns AUTH_REQUIRED. A bank login issue prompts reconnect.
- Account and Transaction IDs remain Saldo UUIDs. Source plaid, mask last four only. Keep provider fields immutable under ImportedTransactionPatch. Reviewed decisions return duplicateOfId=null on save and subsequent reads. Review suggestions use duplicateOfId and PATCH /transactions/[id] with duplicateDecision keep or exclude. Preserve both until explicitly excluded. Do not expose internal matching keys.

### Endpoint and operation signatures

Each user operation below is async in @/server/operations/banking. ctx comes from verifiedContext. Apply request-origin checks on mutations, rate limits and server ownership checks. Idempotency-Key is a UUID generated for each logical exchange and retained across retries. Bind it and the Link attempt to the authenticated owner and environment.

| HTTP | Input | Operation and result |
| --- | --- | --- |
| GET /connections | empty | listConnections(ctx) → Connection[] |
| GET /accounts | empty | Existing listAccounts(ctx) → Account[] including snapshots |
| POST /plaid/link-token | {connectionId?:Id, resume?:boolean} | issueLink(ctx,input) → {linkToken:string, expiration:Instant, attemptId:Id, connectionId:Id?}. Empty creates, connectionId updates. Resume alone uses secure attempt cookie |
| POST /plaid/exchange | {attemptId:Id, publicToken:string} and Idempotency-Key | exchangeLink(ctx,input,key) → Connection, 201 first success or 200 replay. Reject update attempts and mismatched retries |
| POST /connections/[id]/sync | {} | enqueueSync(ctx,id) → SyncState, 202. Also used after update success |
| GET /connections/[id]/sync | empty | getSyncState(ctx,id) → SyncState, 200 |
| DELETE /connections/[id] | {retainHistory:boolean} | disconnect(ctx,id,input) → Connection, 202 until revoked, 200 if already disconnected |
| DELETE /connections/[id]/history | {confirm:true} | purgeHistory(ctx,id) → void, 204 after confirmed revocation |
| POST /plaid/webhook | raw bytes and Plaid-Verification | acceptWebhook(bytes,jwt) → void, 204 after durable receipt or verified no-op, 401 invalid signature, 503 temporary failure |
| POST /internal/banking/run | scheduler bearer only, empty body | runDueJobs() → {processed:Count}, 200. Reject unauthorized requests with 401 |

The last two handlers are machine-only. B5 owns acceptWebhook in @/server/banking/webhook and runDueJobs and applySync in @/server/banking/worker. Verify their distinct credentials before privileged access. The worker alone calls applySync(claim,batch) → SyncResult. Claim = {userId,connectionId,environment,leaseId,generation,revision,cursor}. Never accept a claim from the browser. After exchange or sync, poll GET sync with bounded backoff while active, then refresh accounts, connections, current transaction page and dashboard on revision change. Recheck on focus and navigation and once a minute while an active connection is idle. Preserve user filters. React state seeded once in Ledger needs an explicit account refresh.

### Finance boundary

Installed plaid 52.2.0 uses PlaidClient and PlaidEnvironment from plaid, grouped methods, snake_case SDK request/response fields and direct response bodies. No legacy client or Axios data wrapper. Local exports and declarations were inspected without network calls to Plaid. react-plaid-link 5.0.0 declares React 19 support and exports usePlaidLink with receivedRedirectUri. Verify SDK behaviour end to end in Sandbox. No new dependency assumed.

F5 exports the following from @/finance/plaid (server-only index.js). Backend supplies trusted configuration and decrypted tokens just in time. All methods except createClient are async. Use PlaidClient options clientId, secret, environment and maxRetries set to zero for writes. Supply a no-store fetch implementation. The adapter owns SDK invocation and sanitizes thrown errors. B5 owns verification decisions, retries and persistence.

| Function | Installed SDK and internal return |
| --- | --- |
| createClient({environment,clientId,secret}) | PlaidClient with explicit Sandbox or Production enum, deadline, no automatic mutation retries |
| createLinkToken(client,{userId,accessToken?,webhookUrl,redirectUri,daysRequested}) | link.createToken → {linkToken,expiration}. New and update options follow PLAN |
| exchangeToken(client,publicToken) | item.exchangePublicToken → {accessToken,itemId} |
| getItem(client,accessToken) | item.get → {itemId,institutionId,issue:BankIssue?} |
| getInstitution(client,institutionId) | institutions.getById → {name,transactionsSupported:boolean} |
| listAccounts(client,accessToken,mode="cached") | accounts.get or entitled accounts.getBalance → {accounts:ProviderAccount[],unsupportedIds:string[]} |
| syncPage(client,accessToken,cursor) | transactions.sync → ProviderPage. Null starting cursor means omit field |
| getVerificationKey(client,kid) | webhook.getVerificationKey → provider key including expiry. B5 validates before use |
| removeItem(client,accessToken) | item.remove → void on confirmed success |

ProviderAccount = {externalId:string,name:string,type:AccountType,mask:string?,currency:"CAD",balance:Balance?}. Map checking to chequing, savings to savings and credit card to credit. Never use masks to merge accounts. Keep user labels separate from refreshed provider names.

ProviderPage = {added:ProviderRow[],modified:ProviderRow[],removed:string[],nextCursor:string,hasMore:boolean,history:SyncState.history}. Removed IDs are scoped to the Item. Map unknown, not ready, initial and historical update statuses to unknown, waiting, initial and complete. ProviderRow = {externalId:string,externalAccountId:string,pendingExternalId:string?,date:Date,merchant:string,amountCents:Cents,currency:"CAD",status:Status,kind:Kind,providerKey:CategoryKey?}. Treat provider IDs as opaque strings. Skip only explicitly unsupported account IDs with visible counts. Unknown accounts require account refresh. Unknown currency, invalid precision, unsupported zero amounts or ambiguous identity on an included account require review before commit.

F5 exports pure prepareSync({pages,accounts,existing,categories,rules}) → {upserts:ProviderWrite[],removed:string[],replacements:Replacement[],suggestions:Suggestion[],history,nextCursor} from @/finance/plaid/reconcile. B5 supplies ordered complete pages, ProviderAccount[], owner-scoped existing snapshots {row:Transaction,externalId:string?,suppressed:boolean}[] including tombstones, Category[] and Rule[] (empty before G3). ProviderWrite extends ProviderRow with merchantKey, categoryId and categorySource. Replacement = {pendingId:string,postedId:string}. Suggestion = {externalId:string,duplicateOfId:Id}. B5 passes this result plus the account snapshot to applySync. Resolve external account IDs to owned local IDs in the atomic write. Preserve overrides at write time. F5 also exports findDuplicates(rows,existing) → [{index,duplicateOfId}] from @/finance/ledger/duplicates for G2 and G4.

The private bank_job read returns accountIds as an array of {externalId,id} scoped to the leased connection plus existing and categories. Read provider category fields from the base row. Editable overrides remain in transaction_overrides and project through effective_transactions. The worker reserves new account UUIDs before matching and supplies them to bank_apply for insertion inside the transaction. After prepareSync it recomputes suggestions using findDuplicates with {accountId,date,merchant,amountCents} candidates or complete Transactions and visible existing Transactions. Skip known identities, pending replacements, suppressed targets and rows touched by the batch. Only undecided rows can receive suggestions.

The authenticated layout sends bankingEnvironment equal to sandbox, production or null from validated configuration. Null disables banking controls and polling. This field never contains credentials. HTTP envelopes are unchanged.

Use Finance parseCents on exact decimal text. Verify provider numeric decoding is lossless for accepted precision, reject unsafe or ambiguous conversions and never use floating multiplication or rounding to hide precision errors. Invert transaction signs once. Preserve date-only posting dates. Normalize merchant_name with name fallback. Map Plaid personal finance categories to DESIGN keys before categorize. Classify income, refunds, confirmed transfers and card payments explicitly. Unclear credits need review before treating them as income. Respect existing overrides. A6 tests each mapping with synthetic cases.

On TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION raise internal RESTART_SYNC. Translate login failures to reauth, revoked consent to consent and transient errors to unavailable. Never throw raw SDK objects across the boundary.

## Fixture gate

Architect supplies deterministic synthetic graphs under `tests/fixtures` validated by the same schemas. Only isolated development previews and tests use doubles. The authenticated application never falls back to fixtures. Include chequing and card, two years across December, leap day, salary, split merchant spellings, pending replacement, linked refund, transfer pair, card payment, duplicate candidate, overridden rule, recurring series, empty month, exceeded budget and zero income. Include a second isolated owner in server tests. Assert exact expected totals independently and run identical shape checks against route responses. No copied statements, real identifiers, SDK tokens or production fixture imports.
