# Saldo implementation plan

Foundation complete. G1 is integrated locally pending hosted development verification. G2 is integrated locally on integration/g2. Hosted A3, Plaid Sandbox, Production activation and CIBC connectivity are open. See the [deployment runbook](supabase/BANKING.md). [Contracts](CONTRACTS.md) define wire shapes, [Design](DESIGN.md) defines presentation, [Agents](AGENTS.md) assigns ownership and [Tasks](TASKS.md) tracks delivery.

## Confirmed project decisions

CAD and America/Toronto calendar reporting. Supabase email/password with closed registration. After manual transactions, prioritize real CIBC Canada data through Plaid Production with approved access and explicit owner consent. Development and automated tests use isolated synthetic data and Sandbox. Never substitute mock data on missing configuration or provider failure. G3 analytics, budgets, recurring payments and rules follow banking. G4 CSV is optional and awaits a future CIBC sample.

## Repository baseline

npm lockfile and installed packages agree on Next 16.5.1, React 19.3.1, Tailwind 4.3.3 with Turbopack, shadcn radix-nova (JS, neutral, Lucide), Geist, next-themes and Motion. The dashboard group owns the root page. Alias @/* points to src/*. Installed TanStack Table 9.3.1, Recharts 3.11.3, Supabase SSR 0.12.7 and JS 2.120.0, Plaid 52.2.0 and react-plaid-link 5.0.0, Papa Parse 5.7.2, date-fns 4.4.0, Zod 4.6.7 and Vitest 5.1.2. ESLint uses Next core web vitals. Scripts cover dev, build, start, lint, test and test:watch. Vitest uses Node and the @ alias. Vite 8 is its required development peer. Installed TypeScript tooling does not change the JS-only policy.

## Architecture

One App Router application and one Supabase project per environment. Use one durable Postgres work table and a scheduled authenticated Node worker for G2. No separate API server or precomputed rollups. Server Components call authorized server operations directly. Client islands use same-origin Route Handlers for mutations, Link and interactive requests. Both paths validate with shared contracts and use one Finance implementation. Refresh affected server views after writes. Keep period and non-sensitive filters in URL search params, keep free text local where possible and redact URL queries from logs.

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

All paths under /api. CONTRACTS.md governs inputs, pagination, success and error envelopes. IDs in brackets are path parameters. Require verified user auth except login, signature-authenticated webhooks and scheduler-authenticated worker requests. Use strict schemas and verify ownership before each operation.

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
| GET /connections | Connection[] |
| POST /plaid/link-token, POST /plaid/exchange | Create or resume an owner-bound Link attempt, then exchange once on new connections only |
| POST /connections/[id]/sync, GET /connections/[id]/sync | Enqueue or coalesce work (202), read state and last committed counts (200) |
| DELETE /connections/[id], DELETE /connections/[id]/history | Request revocation (202), separately erase disconnected history after confirmation (204) |
| POST /plaid/webhook, POST /internal/banking/run | Verify raw Plaid request and persist work, or drain due jobs with scheduler authentication |

GET /accounts adds stored balance snapshots. Reuse /transactions and /dashboard for every source. Budget, rule and analytics routes are G3. Import routes are G4. See CONTRACTS.md for proposed G2 changes.

## G2 banking design

### Configuration and authorization

| Server runtime names | Purpose |
| --- | --- |
| SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, APP_ORIGIN | Existing request-scoped Auth, RLS and exact browser origin |
| SUPABASE_SECRET_KEY | Isolated server client for restricted banking RPCs only. Never share the request client or forward a browser authorization header |
| PLAID_ENV, PLAID_CLIENT_ID, PLAID_SECRET | Explicit sandbox or production, with matching credentials from independent secret stores |
| PLAID_PRODUCTION_ENABLED | Additional explicit production opt-in. Disabled by default |
| PLAID_WEBHOOK_URL, PLAID_REDIRECT_URI | Public HTTPS webhook and registered HTTPS OAuth return at /accounts/oauth |
| BANK_TOKEN_KEYS, BANK_TOKEN_KEY_VERSION | Secret manager version-to-key map of 32-byte keys and active version, separate from Postgres |
| BANK_WORKER_SECRET | Independent scheduler bearer secret, rotated separately |

These are the runtime names. Node 26.x is pinned for exact JSON decimal source recovery. Server validation supplies only a nullable environment label to the authenticated Ledger. No NEXT_PUBLIC secrets. Use separate projects, deployments, origins, Items, credentials, queues, keys and webhook endpoints. Reject missing or mismatched configuration, disallow Production in local/test/preview runtimes, bind SDK host to an allowlisted environment and restrict initial Production access to approved users. Keep manual features available when banking is disabled. No automatic switching between environments.

### Forward migrations for B5

Keep both G1 migrations intact. Apply these files in order under supabase/migrations after checking for timestamp collisions.

1. **20261218000100_banking.sql** extends connections with environment, institution ID, lifecycle, history state, safe error, revision and revocation timestamps. Enforce unique (environment, provider_item_id) after auditing legacy records. Keep the existing per-Item cursor private. Add a unique partial index on (user_id, environment, institution_id) for non-disconnected Items, with an owner-scoped lock for retained history checks. Add nullable current/available bigint CAD cents, balance read time, provider time and source to accounts with safe range checks. Preserve local names and existing owner/account/external ID constraints. Add provider pending reference, a separate provider account label, reported history bounds, and reconciliation indexes. Add private.provider_aliases keyed by environment, connection and external transaction ID with composite owner references to connection and local transaction. Track retired pending references to prevent replay. Preserve transaction_overrides, user tombstones and effective_transactions invoker semantics. Ensure same-owner references and provider IDs scoped to the right Item. Prevent duplicate active connections to the same institution per owner/environment in G2, including races. Do not constrain different accounts on one Item.
2. **20261218000200_banking_private.sql** creates non-exposed private.connection_secrets (owner/connection composite FK, ciphertext, nonce, tag, key version), private.link_attempts (owner, environment, mode, expiry, encrypted Link token, exchange status, result ID), private.bank_jobs (owner/connection, generation, lease, attempts, due time, last counts) and private.webhook_receipts (environment, signed delivery digest, expiry). Index due jobs, enforce one work record per Item and unique receipt digests. Enable RLS, revoke public/anon/authenticated access. Use guarded backfills, never guess the environment of an existing Item.
3. **20261218000300_banking_operations.sql** adds safe owner-filtered projections, explicit balance grants and narrow claim, enqueue, apply, revoke and purge RPCs. Keep secrets and job state away from browser roles. Revoke default EXECUTE, grant worker RPCs only to the server role. Pin definer search paths, qualify objects and validate owner, environment and Item at every write because privileged calls bypass RLS. Restrict existing account edits to local labels/archive. Prevent cascading deletion of unrevoked credentials including during user deletion. Add rollback SQL tests for anonymous, foreign-owner and direct RPC attempts.

### Connection lifecycle

1. Verify session, origin, consent, rate limits and installation environment. Create a single-Item [Link token](https://plaid.com/docs/api/link/) with opaque stable client_user_id, Saldo, en, CA, transactions, registered webhook and redirect. Request transactions.days_requested of 730 at initialization for comparisons, subject to user consent and institution availability. Do not claim complete calendar years. Verify [institution coverage](https://plaid.com/docs/api/institutions/) for the correct CIBC Canada retail login, products and accounts in the approved environment. Avoid hardcoded institution IDs. Manual entry remains available if unsupported.
2. Launch Link only on user action. Bind a short-lived attempt to user and mode. For [OAuth return](https://plaid.com/docs/link/oauth/) restore the same Link token via an HttpOnly attempt reference, validate owner and expiry and supply the complete receivedRedirectUri. Avoid query logging. Browser handles Link/public tokens only in memory. On new success exchange once, encrypt immediately with AES-256-GCM, fresh random 96-bit nonce and 128-bit tag. Bind version, owner, environment, connection and Item as authenticated data. Re-encrypt on rotation, verify before retiring old keys. Never persist plaintext. Atomically save Item, encrypted token, attempt result and initial job. If exchange succeeds but storage fails, revoke immediately. Escalate uncertain exchange or revocation outcomes for provider reconciliation before retrying. Never blindly retry a consumed token.
3. Retrieve authoritative Item, institution and [accounts](https://plaid.com/docs/api/accounts/). Support CAD checking, savings and credit card accounts. Expose unsupported selections explicitly. Revoke a newly created duplicate or wholly unsupported Item. Use cached balances during sync. Optional paid current balances via /accounts/balance/get require explicit entitlement and approval. Manual sync reads available provider changes. It does not request paid /transactions/refresh. Keep balance freshness independent from transaction freshness.
4. Login-required or consent errors enter attention. Use [Link update mode](https://plaid.com/docs/link/update-mode/) with the existing access token server-side, omit new product initialization, retain Item and cursor and request sync after success. Verify Item health before clearing attention. On consent revocation stop reads immediately. Treat uncertainty about identity or account remapping as a review condition.

### Sync, recovery and webhooks

- Queue [Transactions Sync](https://plaid.com/docs/transactions/sync-migration/) atomically at activation. The next worker starts it with cursor omitted. This enables SYNC_UPDATES_AVAILABLE. Track initial and historical readiness using transactions_update_status. Empty or incomplete pages are not evidence of zero lifetime spending. Schedule bounded follow-up and periodic catch-up for missed events.
- A scheduler invokes the worker at least once per minute. Claim a short renewable lease under row lock, snapshot revision and committed cursor, fetch outside locks. Coalesce manual and webhook requests using an increasing requested generation. Never lose events arriving during a run. Read every page until has_more is false. On pagination failure including TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION discard the batch and restart at the original cursor. Bound retries with exponential backoff and jitter. Expired leases can be reclaimed. Persist no partial results. Enforce batch/time limits and fail visibly without advancing if exceeded.
- F5 maps every change and validates currency and precision. Upsert by provider identity, process modifications, match posted replacements via pending_transaction_id across the complete batch before applying removals. Preserve local identity, edits, linked refunds, duplicate decisions and deleted state. Keep replacement aliases for replay. Tombstone removed rows, never resurrect suppressed purchases. Follow [Plaid transaction states](https://plaid.com/docs/transactions/transactions-data/). Avoid heuristic merges. Surface possible overlaps for review. Confident internal transfers and card payments use existing excluded kinds. Pending activity remains visible outside totals.
- Commit accounts, ledger changes, progress, counts, timestamp, revision and final cursor together in one RPC after locking and rechecking owner, environment, lifecycle, lease, generation claimed and starting cursor. Requeue newer work. Roll back stale or invalid batches. On failure retain last verified data and show staleness. Re-read affected lists and dashboard using G1 Finance before pagination. Guard multi-batch reads against revision changes by retrying a changed snapshot.
- Webhook is a separate raw-body handler without user cookies or browser origin checks. Bound payload size. Follow [Plaid verification](https://plaid.com/docs/api/webhooks/webhook-verification/). Require Plaid-Verification JWT, ES256 only and bounded kid. Fetch the matching nonexpired P-256 JWK via the environment-pinned adapter, validate signature, iat within five minutes with bounded future skew and constant-time comparison of request_body_sha256 against the exact received bytes. Reject before parsing or acting on unverified content. Never follow header-supplied URLs. Resolve owner only via environment and Item. Atomically deduplicate the signed delivery and enqueue sync or Item lifecycle work. Ignore verified irrelevant events safely. Acknowledge within [ten seconds](https://plaid.com/docs/api/webhooks/) after durable acceptance. Use 5xx on transient failure. Do not process full sync inline.
- Disconnect disables incoming work, invalidates leases and prioritizes [Item removal](https://plaid.com/docs/api/items/). Retry uncertain revocation with encrypted credentials accessible only to the revoker. Show pending until confirmed. Then erase token, cursor and balances, close jobs and archive linked accounts. Block duplicate relinking against retained history until reconciled.

### Retention and release

Proposed policy subject to approval before launch. Retain normalized transactions and overrides while connected for reporting. On disconnect preserve history only with explicit opt-in, otherwise purge after confirmed revocation. Allow later authenticated deletion. Delete linked provider rows, aliases and overrides, safely detach manual entries and references, retain independent manual transactions. Erase expired attempts promptly, purge receipt digests after 48 hours and sanitized operational records after 30 days. No raw webhook or bank payload retention. Keep only nonfinancial job metadata and a minimal disconnected record after a purge. Clear institution references and provider identifiers when no longer needed for revocation. Require documented backup expiry and deletion replay after restore. Account closure must revoke all Items before final owner deletion.

Check the project's actual [Production access and limits](https://support.plaid.com/hc/en-us/articles/16110110883479-How-are-Sandbox-Production-Trial-plan-and-Limited-Production-different) and [Transactions history](https://plaid.com/docs/transactions/). Treat any limited plan using real data as Production. Sandbox support alone cannot confirm the user's institution, login variant, credit card, history depth or product entitlement.

G2 release requires accepted A3, green Sandbox lifecycle and failure tests, hosted RLS isolation, a working authenticated scheduler, monitored webhook delivery, clean logs and bundles, recovery and key rotation drills, privacy/consent and retention review, Production product and Canada authorization, registered OAuth configuration where applicable and explicit authorization for a limited real connection. Confirm CIBC coverage and reconcile authorized balances, posted samples and history completeness privately. Never place live records into fixtures or reports. If access is denied or coverage missing, keep the CIBC objective open. Rollback disables new links and ingestion while retaining secure revocation and deletion.

### G3 reports and budgets

A5 validates U4, B4 and F4 against the same effective ledger. Add rules, recurring indicators, analytics and category budgets only here. Do not require G3 tables for F5 provider categorization.

### G4 optional import

Select an owned account and a UTF-8 file. Confirm CIBC formats against a future sample. Limit to 5 MiB and 10,000 data rows. Map signed or debit/credit columns with Papa Parse. Reject ambiguous dates, unsupported currency and invalid precision. Preview line errors and overlaps with manual, Plaid and imported records. Require review and bind a token to owner, account, file, mapping and matches. Reparse on commit, reject changed matches with 409. Insert accepted rows atomically. Replay by file hash returns prior counts. Discard raw files.

## Ledger policy

1. Trim and normalize merchant case, whitespace and known terminal suffixes conservatively. Preserve readable name. Category precedence is manual override, exact normalized rule (highest priority), mapped provider category, uncategorized. Rule changes reclassify matching non-overridden entries. Flag possible monthly recurrence after three posted expenses with same key/account and amount, 27–33 days apart. Informational only.
2. Flag same account, date, amount and merchant key as possible duplicates. Keep until explicitly excluded. Match opposite equal amounts between distinct owned accounts within three days with transfer evidence. Credit account repayments use cardPayment on both legs. Exclude confirmed single-sided payments too. Ambiguous matches need review. Never exclude purchases just because a card was paid.
3. Count posted, visible, non-excluded entries once. Omit pending, transfer and cardPayment from all metrics. Spending = negative sum of signed expense and refund amounts. Refunds reduce spending on refund posting date in original category when linked, even across months. Allow negative net spend. Income = sum of income. Net savings = income minus spending. Savings rate = net savings / income in bps when income > 0. Spending change = (current minus previous) / previous in bps when previous > 0. Otherwise ratios null.
4. Compute calendar year rates from annual sums. Budget spent equals category net month spending. Remaining = limit minus spent. Progress = spent / limit in bps. Overspent iff remaining < 0. Clamp only visual bar to 0–100%. Example in cents with income 200000, expense -60000, refund 10000 and card payment 60000 gives spending 50000, savings 150000 and rate 7500 bps.

## Delivery and verification

Follow [TASKS.md](TASKS.md) in G0 → G1 → G2 → G3 → optional G4 order. Run contract, Finance, integration and SQL tests, lint, build, responsive and keyboard checks at each relevant gate. Treat Sandbox success and Production coverage as separate evidence.
