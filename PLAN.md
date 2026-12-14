# Saldo implementation plan

Foundation complete. G1 is integrated locally pending hosted development verification. Later gates remain planned. [Contracts](CONTRACTS.md) define wire shapes, [Design](DESIGN.md) defines presentation, [Agents](AGENTS.md) assigns ownership and [Tasks](TASKS.md) tracks delivery.

## Confirmed project decisions

Use CAD and America/Toronto calendar reporting. Authentication will use Supabase email and password. Plaid is Sandbox-only. Production banking is deferred. Use synthetic financial data only for development and tests. Confirm CIBC CSV column formats against a future sample before claiming compatibility.

## Repository baseline

npm lockfile and installed packages agree on Next 16.5.1, React 19.3.1, Tailwind 4.3.3 with Turbopack, shadcn radix-nova (JS, neutral, Lucide), Geist, next-themes and Motion. The dashboard group owns the root page. Alias @/* points to src/*. Installed TanStack Table 9.3.1, Recharts 3.11.3, Supabase SSR 0.12.7 and JS 2.120.0, Plaid 52.2.0 and react-plaid-link 5.0.0, Papa Parse 5.7.2, date-fns 4.4.0, Zod 4.6.7 and Vitest 5.1.2. ESLint uses Next core web vitals. Scripts cover dev, build, start, lint, test and test:watch. Vitest uses Node and the @ alias. Vite 8 is its required development peer. Installed TypeScript tooling does not change the JS-only policy.

## Architecture

One App Router application and one Supabase project per environment. No separate API server, job queue or precomputed rollups for the personal MVP. Server Components call authorized server operations directly. Client islands use same-origin Route Handlers for mutations, Link and interactive requests. Both paths validate with shared contracts and use one Finance implementation. Refresh affected server views after writes. Keep period and non-sensitive filters in URL search params, keep free text local where possible and redact URL queries from logs.

Target tree (contracts and foundation tests now present)

```text
src/
  app/
    layout.js, globals.css
    (auth)/login/page.js
    (dashboard)/layout.js, page.js, loading.js, error.js
    (dashboard)/{transactions,analytics,budgets,accounts,settings}/page.js
    api/<resource>/route.js
  proxy.js
  components/{ui,shell,dashboard,transactions,analytics,budgets,accounts}/
  hooks/
  contracts/{common,ledger,reports,banking,errors}.js
  lib/utils.js
  server/{auth,db,operations,http}/
  finance/{money,ledger,reports,csv,plaid}/
supabase/{migrations,tests}/
tests/{fixtures,contracts,integration}/
```

The authenticated layout loads accounts and categories through verified server operations. Interactive dashboard and transaction views use same-origin routes. Only one route resolves to /. Keep cacheComponents and partialPrefetching enabled. Follow installed app/getting-started guides on project structure, server/client components and route handlers plus app/guides/authentication-with-cache-components.md. Stream request-specific reads behind Suspense with anonymous skeletons. Await cookies, params and searchParams. Never share-cache personalized results. Mark private responses private, no-store. Keep SDK, secrets and database code server-only. Use Node runtime for banking.

## Authentication and trust

Start with one provisioned Supabase email/password user and closed registration. Login UI submits to auth endpoint. Request-scoped SSR client writes cookies, src/proxy.js refreshes sessions and forwards cookie changes. Verify claims server-side on every protected operation. Redirect unauthenticated pages to /login and return JSON 401 for APIs. Sign-out clears session and refreshes navigation. Never rely solely on layout or proxy checks. Follow [Supabase SSR guidance](https://supabase.com/docs/guides/auth/server-side/nextjs).

Enable [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) on every exposed table. Deny anonymous access. Restrict reads and writes to auth.uid() = user_id with USING and WITH CHECK. Grant only required operations and columns. Protect provider fields from direct client writes via restricted grants and scoped database functions. User operations run under the user session. Privileged token operations use narrow server-only access after ownership checks, with explicit owner predicates. Test foreign references as well as row access.

Validate content types, sizes, IDs, dates, signs and enums at entry. Check same origin on cookie-authenticated mutations, rate-limit auth, sync and upload. Use HTTPS and secure production cookie settings. No credentials in client code. Link handles bank login. Never read, print or commit environment secrets, tokens, bank files or real records during development. Runtime secrets come from deployment secret management. Log request ID, operation, duration and safe code only. Disable body, query and SDK error dumps. Backups and key rotation must be tested before live banking.

## PostgreSQL model

Unless specified, tables have UUID id PK, user_id FK to auth.users, unique (user_id,id) for composite references, created_at and updated_at timestamptz. Every relationship between owned rows includes user_id. Scope uniqueness below by owner. Monetary columns bigint checked within JS safe range, dates SQL date. Validate sums before JSON serialization. Constrain enums to CONTRACTS.md. Start with these relations.

| Relation | Fields and constraints |
| --- | --- |
| connections | institution, provider_item_id unique per owner, status, last_synced_at, cursor nullable and server-only. One Item has many accounts |
| private.connection_secrets | Composite owner and connection PK/FK, authenticated ciphertext, nonce, key_version. No exposed schema access. Key outside database |
| accounts | connection_id nullable for local accounts, external_id nullable unique within connection, name, type, mask, currency CAD, archived |
| categories | key unique, name, color_key. Seed DESIGN keys per user including uncategorized |
| rules | merchant_key, category_id FK, priority. Unique merchant_key and priority together |
| imports | account_id FK, file_hash, mapping_hash, row_count, skipped_count. Unique account and file_hash. No raw files |
| transactions | account_id FK, source, external_id, import_id FK, line, date, merchant, merchant_key, amount_cents, currency, status, kind, category_id FK, category_source, note, refund_of_id and duplicate_of_id self FKs, duplicate_decision, removed_at, deleted_at |
| transaction_overrides | One per transaction_id FK unique. Optional merchant, kind, category_id FK and refund link with explicit clear flag. Keep edits separate from provider values |
| budgets | category_id FK, month first day, limit_cents > 0. Unique category and month |

Unique non-null (account_id, external_id) for Plaid and (import_id, line) for CSV. Index transactions by owner/date/id, owner/account/date and owner/category/date. No stored totals or recurrence flags. Archive referenced accounts, retain imported tombstones to prevent reappearance. Deleting manual entries clears dependent links atomically. The invoker view joins overrides and linked purchase categories before filtering, aggregation and pagination. Dashboard reads span the selected year and any earlier comparison bucket. Confirmed transfer kinds are authoritative. Suggested matches alone never exclude a purchase. Fetch bounded reporting windows including comparisons in batches beyond database page limits. Revisit SQL aggregation only after profiling.

## Route inventory

All paths under /api. CONTRACTS.md governs inputs, pagination, success and error envelopes. IDs in brackets are path parameters. Require auth except login. Use strict schemas and verify ownership before each operation.

| Method and path | Input → data |
| --- | --- |
| POST /auth/login, POST /auth/logout | email and password → {authenticated:true}, empty logout → 204 |
| GET /dashboard, GET /analytics | Query → Dashboard or Analytics |
| GET /transactions, GET /transactions/[id] | Query → Page, ID → Transaction |
| POST /transactions, PATCH /transactions/[id], DELETE /transactions/[id] | TransactionInput or permitted patch → Transaction, delete → 204 |
| GET /accounts, POST /accounts, PATCH /accounts/[id] | list → Account[], name and type → local Account, name or archived → Account |
| GET /categories | empty → Category[] |
| GET /rules, POST /rules, DELETE /rules/[id] | list → Rule[], merchantKey/categoryId/priority → Rule, delete → 204 |
| GET /budgets, PUT /budgets, DELETE /budgets/[id] | month query → Budget[], month/categoryId/limitCents upsert → Budget, delete → 204 |
| POST /imports/preview, POST /imports/commit | multipart file, accountId, mapping JSON → {preview, reviewToken}. Commit resends same inputs plus reviewToken and confirmed skipLines array → ImportResult |
| GET /connections, DELETE /connections/[id] | list → Connection[], disconnect → 204 |
| POST /plaid/link-token, POST /plaid/exchange | optional connectionId for update → {linkToken,expiration}, publicToken → Connection |
| POST /connections/[id]/sync | empty → SyncResult |

## Ingestion

**CSV first.** Select owned account and local UTF-8 file. Cap at 5 MiB and 10,000 data rows initially. Offer headerless and mapped CIBC-style debit/credit or signed columns. Preview via Papa Parse on server. Reject ambiguous dates, inconsistent columns, unsupported currency and invalid decimals with line codes. Treat text as inert. Show normalized rows, totals, errors and possible overlaps with existing sources or earlier lines. Require explicit review. Reparse on commit, recheck duplicates and skip choices, reject changed review state with 409 (bind preview to file, mapping and ledger matches via opaque review token). Block unresolved errors. Insert import and accepted lines atomically. Exact file replay returns prior counts without reinsertion. Never silently collapse equal purchases.

**Plaid second.** Sandbox exclusively for this roadmap. Enable Transactions for Canadian institutions. Check current CIBC availability and account eligibility in Link before production. Always retain CSV. Backend authorizes and calls Finance adapter for short-lived Link token. Browser passes public token once to exchange. Server encrypts access token immediately, associates Item and eligible accounts, then requests initial sync. Do not silently merge with CSV accounts. Offer explicit account reconciliation before overlapping imports.

On manual refresh read saved cursor, page [Transactions Sync](https://plaid.com/docs/api/products/transactions/) through hasMore=false, collect all changes, restart from original cursor on pagination mutation with bounded retries. Apply in one database transaction under Item lock after verifying unchanged starting cursor and active status. Upsert by provider identity, reconcile posted replacements via pendingExternalId before removals, carry edits forward and suppress obsolete rows. Mark removals, then advance cursor and timestamp together. Failed runs leave cursor untouched. Empty first response may require later refresh. Return conflict on concurrent stale attempts. Mark login errors attention, offer Link update and retry. On disconnect revoke Item, erase token, stop sync and retain archived history. Retry failed revocation visibly. Defer automated webhooks.

## Ledger policy

1. Trim and normalize merchant case, whitespace and known terminal suffixes conservatively. Preserve readable name. Category precedence is manual override, exact normalized rule (highest priority), mapped provider category, uncategorized. Rule changes reclassify matching non-overridden entries. Flag possible monthly recurrence after three posted expenses with same key/account and amount, 27–33 days apart. Informational only.
2. Flag same account, date, amount and merchant key as possible duplicates. Keep until explicitly excluded. Match opposite equal amounts between distinct owned accounts within three days with transfer evidence. Credit account repayments use cardPayment on both legs. Exclude confirmed single-sided payments too. Ambiguous matches need review. Never exclude purchases just because a card was paid.
3. Count posted, visible, non-excluded entries once. Omit pending, transfer and cardPayment from all metrics. Spending = negative sum of signed expense and refund amounts. Refunds reduce spending on refund posting date in original category when linked, even across months. Allow negative net spend. Income = sum of income. Net savings = income minus spending. Savings rate = net savings / income in bps when income > 0. Spending change = (current minus previous) / previous in bps when previous > 0. Otherwise ratios null.
4. Compute calendar year rates from annual sums. Budget spent equals category net month spending. Remaining = limit minus spent. Progress = spent / limit in bps. Overspent iff remaining < 0. Clamp only visual bar to 0–100%. Example in cents with income 200000, expense -60000, refund 10000 and card payment 60000 gives spending 50000, savings 150000 and rate 7500 bps.

## Delivery and verification

Follow TASKS gates. Freeze schemas and fixtures first. Build mock UI, isolated data layer and pure ledger concurrently. Integrate authenticated manual entry, CSV and dashboard as first usable release. Complete analytics, budgets, rules, recurrence and Sandbox account management for full MVP. Run Vitest unit and contract tests, local database multi-user RLS and rollback checks, Sandbox replay tests, lint, production build and keyboard/mobile/theme smoke tests. Require independent golden totals across every surface.

Later consider scheduled sync with verified webhooks, additional currencies, custom categories, rollover budgets and household sharing. Before live use decide production CIBC coverage, validate actual export variants privately, select managed encryption key provider and retention policy. Manual refresh remains the proposed initial sync trigger.
