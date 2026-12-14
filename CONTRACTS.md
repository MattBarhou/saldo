# Saldo contracts

MVP v1. Architect owns this interface. PLAN.md defines persistence and arithmetic. Runtime schemas live in `src/contracts` as strict Zod objects with JSDoc typedefs. The record notation below lists required keys. A question mark on a **value** permits null. Only explicitly optional input keys may be absent. Return plain JSON, camelCase, no database rows or owner IDs.

## Shared imports

Use named exports from the following modules. Zod enums expose their values via `.options`. Keep tests and fixtures outside the application import graph in production.

| Import | Exports by purpose |
| --- | --- |
| `@/contracts/common` | DEFAULT_CURRENCY, REPORTING_TIMEZONE, DEFAULT_CATEGORIES (key to label), Id, DateOnly, Month, Period, Instant, Cents, Bps, Currency, Kind, Status, Source, AccountType, CategoryKey, CategorySource, Query, IdParams, EmptyInput, LoginInput, LoginResponse, success |
| `@/contracts/ledger` | Transaction, TransactionInput, TransactionPatch, ImportedTransactionPatch, DuplicateDecision, TransactionQuery, Page, Category, Rule, RuleInput, Budget, BudgetInput, BudgetQuery. Envelopes are TransactionResponse, PageResponse, CategoriesResponse, RuleResponse, RulesResponse, BudgetResponse and BudgetsResponse |
| `@/contracts/reports` | Totals, Comparison, CategorySpend, MerchantSpend, Point, Dashboard, Analytics, DashboardResponse, AnalyticsResponse |
| `@/contracts/banking` | Account, AccountInput, AccountPatch, Connection, ConnectionStatus, LinkTokenInput, ExchangeInput, CsvMapping, PreviewInput, CommitInput, Preview, ImportResult, SyncResult. Envelopes are AccountResponse, AccountsResponse, ConnectionResponse, ConnectionsResponse, LinkTokenResponse, PreviewResponse, ImportResponse and SyncResponse |
| `@/contracts/errors` | ErrorCode, ERROR_STATUS, ErrorResponse |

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

## Read models

```text
Account { id:Id, name:string, type:chequing|savings|credit, currency:"CAD",
          mask:string?, connectionId:Id?, archived:boolean }
Connection { id:Id, institution:string, status:active|attention|disconnected,
             lastSyncedAt:Instant? }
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

Base `/api`. PLAN.md lists verbs and paths. Single result `{"data":value}`, lists wrap an array, paginated reads wrap Page. Return 200, 201 for creation, 204 with no body for deletion. Input JSON except CSV. Reject unknown keys. No caller-supplied owner, source, sync state or derived totals. Example synthetic exchange follows.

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
- Backend exports async `getDashboard(ctx, query) → Dashboard`, `getAnalytics(ctx, query) → Analytics`, `listTransactions(ctx, query) → Page`, `saveTransaction(ctx, input, id?) → Transaction`, `listBudgets(ctx, month) → Budget[]`, `syncConnection(ctx, id) → SyncResult`. ctx is server-created verified user and scoped database client. Page loaders and routes use the same operations. Isolated fixture loaders supply recorded report shapes without ctx. At G1 the application reads live data only. Recurrence stays false pending F4. Linked refunds inherit the purchase category before query filters, including across years.
- Finance exports synchronous `parseCents(decimalText) → Cents`, `normalizeMerchant(raw) → {key,display}`, `categorize(key,rules,providerKey,overrideId,categories) → {categoryId,categorySource}`, `parseCsv(text,mapping,accountId,existing) → Preview`, `findDuplicates(rows,existing) → [{index,duplicateOfId}]`, `detectRecurring(rows) → Id[]`, `identifyTransfers(rows) → [{outId,inId,kind}]`, `summarize(rows,period) → Totals`, `buildDashboard(rows,query) → Dashboard`, `buildAnalytics(rows,query) → Analytics`, `computeBudget({id,month,categoryId,limitCents},rows) → Budget`. Rows are owned, effective Transactions excluding suppressed entries. Supply complete year, prior year and previous period including boundaries for reports. Pure functions take no database client.
- Finance server-only async adapter accepts injected Plaid client as first argument. `createLinkToken(client,userId,accessToken?) → {linkToken,expiration}`, `exchangeToken(client,publicToken) → {accessToken,itemId}`, `listAccounts(client,accessToken) → [{externalId,name,type,mask,currency}]`, `syncPage(client,accessToken,cursor) → {added,modified,removed,nextCursor,hasMore}`, `removeItem(client,accessToken) → void`. Cursor starts null. Added and modified contain {externalId,externalAccountId,pendingExternalId,date,merchant,amountCents,currency,status,kind,providerKey}, pendingExternalId and providerKey nullable. Removed contains external IDs. Map pagination mutation to internal RESTART_SYNC. Backend handles storage, orchestration and public errors. Never serialize internal results directly.

## Fixture gate

Architect supplies deterministic synthetic graphs under `tests/fixtures` validated by the same schemas. Frontend uses a development-only loader, never silent fallback on live errors. Include chequing and card, two years across December, leap day, salary, split merchant spellings, pending replacement, linked refund, transfer pair, card payment, duplicate candidate, overridden rule, recurring series, empty month, exceeded budget and zero income. Include a second isolated owner in server tests. Assert exact expected totals independently and run identical shape checks against route responses. No copied statements, real identifiers, SDK tokens or production fixture imports.
