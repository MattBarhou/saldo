# Saldo delivery tracker

G0 is complete on master. G1 is integrated locally on integration/g1. Architect maintains checkboxes after evidence and review. Dependencies in parentheses are prerequisites. AGENTS.md governs path exceptions. CONTRACTS.md defines expected results.

## Checkpoints and parallel work

| Gate | Order and exit condition |
| --- | --- |
| G0 Contract baseline (complete) | A1 then A2. All agents can consume validated synthetic records and service examples |
| G1 Core application and manual transactions | U1 → U2, B1 → B2 and F1 → F2 converge at A3. Hosted acceptance remains open |
| G2 Plaid banking integration | A6 publishes shared contracts first. U5, B5 and F5 build in parallel. A6 integrates and verifies Sandbox, then gates authorized Production |
| G3 Analytics, budgets and recurring payments | After G2 run U4 and F4, then B4 integration and A5 |
| G4 Optional CSV imports | After G3 run U3 and F3, then B3 integration and A4. Skipping CSV never blocks banking |

## G1 evidence and open checks

A1, A2, U1, U2, B1, B2, F1 and F2 are implemented. Checkboxes for these tasks record implementation and local review. A3 wiring is complete. G1 and A3 acceptance remain open until the isolated Supabase checks below pass. The following evidence describes the earlier G1 checkpoint. On integration/g1 at 7ef292f the audit found the request-time layout, real operations, authenticated CRUD, paged effective ledger, Finance integration and fixture contracts. All 123 Vitest tests passed. The synthetic development run resolved the prerender error, but the reported live login 500 remains unexplained.

| IDs | Verified locally | Remaining acceptance |
| --- | --- | --- |
| A1, A2 | Shared schemas, aliases, synthetic graphs and golden checks | G2 extensions prepared under A6 |
| U1, U2 | Login, protected shell, Accounts, dashboard, table and forms use live interfaces | Check real session transitions and reload under A3 |
| B1, B2 | SSR auth, owner filters, SQL and mutation routes tested with doubles and embedded PostgreSQL | Hosted Auth, PostgREST, RLS and two-owner denial under A3 |
| F1, F2 | Exact cents, Toronto dates, normalization, categories, transfer matching and reports | No known fixture discrepancy. Check persisted rows under A3 |
| A3, G1 | Local integration only | Resolve or rule out login 500 in target project. Verify expiry, logout, history isolation and persisted manual create/edit/delete against known totals |

Financial baseline in CAD cents (income / spending / savings) is 6000000 / 2640000 / 3360000 for 2024, 5000000 / 2200000 / 2800000 for 2025 and 500000 / 210000 / 290000 for January 2025. January rate 5800 bps, previous spending 230000, change -870 bps. Use synthetic records even on the isolated hosted development stack.

- [x] Verified the three feature merges and replaced the preview ledger and Finance stubs. The existing mobile hook now passes lint.
- [x] Ran Vitest with real Finance and synthetic PostgREST transport, including seven-row response caps, owner isolation, overrides and CRUD. The independent 2024, 2025 and January 2025 totals match.
- [x] Ran both migrations and both rollback suites on embedded PostgreSQL with simulated Supabase roles and auth.uid(). Verified anonymous and cross-owner denials.
- [x] Exercised the production build in Chromium with synthetic Auth and Data API doubles backed by embedded PostgreSQL. Checked sign-in, account creation and rename, purchase reload, annual selection, search, edit, mobile delete, navigation, dashboard refresh and sign-out.
- [ ] Run [Supabase setup and acceptance checks](supabase/README.md) against a fresh isolated project. Verify real Auth, token renewal, PostgREST grants and mutations, persisted totals after reload and two-user isolation including browser history. Record evidence before approving a merge to master.

## Agent 1 · Architect

Root docs, configuration, package files, src/contracts, tests/fixtures, tests/contracts and tests/integration.

- [x] A1 (start) Establish JS schemas, JSDoc, safe error codes and Vitest setup. Invalid dates, unsafe cents and undeclared fields fail. Vite 8 added as the missing required Vitest peer.
- [x] A2 (A1) Publish validated fixture graphs, mock loaders, golden results and request examples. Mock and live consumers can run the same shape checks. Record G0.
- [ ] A3 (U2, B2, F2) Wiring complete locally. Verify G1 on Supabase including no cross-user data on logout or navigation. Compare exact manual totals against fixtures.
- [ ] A6 (A1, A2, G1 local integration to start) Banking integration and release acceptance.
  - [x] Contract preparation. Public and private Zod schemas, JS service signatures, safe provider errors, sanitized configuration example, synthetic scenarios and test doubles prepared locally. SDK methods checked offline. Production remains disabled.
  - [x] Local A6 integration and deployment preparation on integration/g2. See the evidence below.
  - [ ] Hosted integration (U5, B5, F5 and accepted A3) Verify Link, account balances, full history, capped pages, replay, interruption, duplicate Items, modified/removed rows, pending replacements, hidden rows, overrides and exact dashboard/list reconciliation in Sandbox.
  - [ ] Release (after integration) Verify RLS and token isolation, key rotation, redacted logs, webhook rejection and retries, concurrent sync/disconnect, revocation, purge, rollback and mobile OAuth return. Require PLAN production checks and explicit authorization before any real connection. Record CIBC outcome separately.
- [ ] A5 (G2, U4, B4, F4) Verify G3 filters, recurrence and budget boundaries across complete synchronized history.
- [ ] A4 (G3, U3, B3, F3) If requested, verify G4 file replay, overlap with linked accounts, duplicate review and rollback.

## Agent 2 · Frontend

src/app excluding api, src/components, src/hooks, src/lib/utils.js and public. Use synthetic fixtures first. Switch to real operations at integration with no production fallback.

- [x] U1 (G0) Replace starter with dashboard route group, shell, login, theme and period controls. No duplicate root route. Keyboard navigation, mobile drawer and persisted period work.
- [x] U2 (U1) Build summary, category and merchant views, recent rows, searchable sortable paged table, details, manual forms and account creation. Validate loading, error, empty, pending, edit, override and delete states against mocks. Bind live at G1.
- [x] U5 local implementation (U2, A6 contracts) Accounts Link connect/update and OAuth return, connected balances, last sync, attention, refresh, revoke and delete flows. Test with doubles then B5. Refresh accounts, lists and reports after commit. No mock fallback.
- [ ] U4 (G2) Add accessible analytics, filters, category budgets, rule management and recurring indicators. Cover negative spend, zero and over-limit states.
- [ ] U3 (G3, optional) Add CSV mapping, preview, issues and confirmation. Reuse U5 duplicate review and refresh.

## Agent 3 · Backend

src/app/api, src/server, src/proxy.js and supabase. Own all endpoints in PLAN.md and colocated integration tests against isolated data.

- [x] B1 (G0) Create migrations, category seeds, owner constraints and policies. Implement SSR login, refresh and logout. Two-user tests reject foreign reads, writes and references and anonymous access.
- [x] B2 (B1) Implement account, category, transaction and dashboard operations and routes with the integrated Finance engine. Verify stable pagination, ownership, CRUD, effective overrides and safe errors.
- [x] B5 local implementation (B2, A6 contracts) Own new migrations, authenticated endpoints, owner validation, encryption, Link attempts, job runner, verified webhooks, atomic writes, cursor, lifecycle, revocation and purge. Start with adapter doubles. Integrate with F5 before sign-off. Test multi-owner isolation, retries, crash recovery and stale worker rejection.
- [ ] B4 (G2, F4 for integration) Implement analytics, rules and budgets. Reclassify without overwriting overrides. Enforce unique category/month per owner.
- [ ] B3 (G3, F3 for integration, optional) Bind previews, reject changed reviews and commit accepted CSV rows atomically. Reuse B5 ownership and suppression. Verify concurrent file replay inserts once.

## Agent 4 · Finance

src/finance including money, ledger, reports, csv, plaid and colocated Vitest suites. No Route Handlers or persistence.

- [x] F1 (G0) Implement exact cents, calendar windows and summaries. Test safe bounds, year transitions, leap day, refunds across months, negative savings and null ratios.
- [x] F2 (F1) Implement normalization, precedence, transfer and payment matching, pending exclusions and dashboard projections. Test both payment legs and unmatched purchases. Match golden totals.
- [x] F5 local implementation (F2, A6 contracts) Server-only SDK adapter and pure mapping, CAD checks, balances, precision, provider classification, overlap detection and reconciliation. Test synthetic pages, removals, pagination restart, update mode, inaccessible accounts, partial history and Sandbox.
- [ ] F4 (G2) Implement analytics, budgets, recurrence and rule changes. Test complete buckets, prior year and zero income.
- [ ] F3 (G3, optional) Parse mapped CSV via Papa Parse, validate encoding, dates, signs, precision and line issues. Reuse F5 matching and distinguish repeated lines from legitimate purchases.

## A6 local checkpoint, 2026-12-18

The owner authorized Architect remediation across U5, F5 and B5 on integration/g2 after merges 16cf6fe, 5110619 and bf332e8. This checkpoint covers local changes on top of bf332e8. Feature checkboxes cover implementation only.

- [x] Baseline 222 tests. Final 229 tests in 16 files, ESLint, production build and diff checks passed on Node 26.15.0. The client bundle scan found no tested provider SDK markers, secret variable names or synthetic canaries. Integrated browser request helpers, actual routes, SDK with intercepted transport, encryption, worker, reconciliation and reports. No runtime fixtures. Verified rollback, role grants, first import, pending replacement, replay, retained history and purge with five migrations and three rollback suites in embedded PostgreSQL using simulated Supabase roles.
- [x] Production build with synthetic Auth returned 200 on login and protected pages. Checked private responses, cookie flags and manual reads with banking disabled. Chromium checked the Sandbox badge, keyboard consent and dismissal in dark mobile and light desktop views. No real Link session was opened.
- [ ] Hosted A3 including the previously reported login 500, actual Supabase session refresh, two-user PostgREST isolation and manual totals.
- [ ] Hosted Sandbox lifecycle, real OAuth, webhook and scheduler delivery, concurrency, rotation, recovery, accessibility and volume checks in the [banking runbook](supabase/BANKING.md).
- [ ] Production approval, deployment and separate authorization for real data. CIBC connectivity and coverage remain unverified.

## Original A6 parallel handoff

Use the [G2 ownership table](AGENTS.md#g2-implementation-boundaries) and [service signatures](CONTRACTS.md#g2-handoff-for-plaid). Start each agent from the same revision containing this entire A6 change, including new files. The starting commit 8509845 alone lacks these files. Uncommitted changes do not transfer to another worktree. Do not copy environments. The Architect alone edits shared contracts, dependencies, test fixtures and configuration. Coordinate changes through a failing example before revising an interface.

| Task | First implementation and imports | Acceptance before integration |
| --- | --- | --- |
| F5 | src/finance/plaid/index.js exports the nine ProviderAdapter methods. Implement prepareSync in reconcile.js and findDuplicates in src/finance/ledger/duplicates.js. Consume @/contracts/banking-private, @/contracts/common and @/contracts/ledger | Verify page mapping, CAD precision, sign inversion, original-cursor restart signal, modifications/removals, posted replacements and duplicate suggestions with synthetic pages. Return sanitized AdapterFailure codes. No HTTP handlers, storage or leases |
| B5 | src/server/operations/banking.js implements BankingOperations. src/server/banking/worker.js and webhook.js implement WorkerOperations. Use adapterDouble in tests, private Claim and SyncBatch, public banking DTOs and @/contracts/errors. Own API routes and the three PLAN migrations | Verify ownership, key separation, exchange replay, raw webhook verification, atomic cursor advancement, interruption recovery and revocation. Add PROVIDER_ERROR_MESSAGE to server error mapping. Never pass private objects through route envelopes |
| U5 | src/app/(dashboard)/accounts including oauth/page.js, src/components/accounts and existing Ledger consumers. Implement Link create/resume/update, exchange, refresh, status polling, disconnect, retained history deletion and duplicate review with @/contracts/banking, @/contracts/errors and DuplicateDecision from @/contracts/ledger | Use routeExamples in tests only. Verify keyboard, mobile, unavailable balances, stale data, cancel, reconnect and failure states. Refresh accounts, dashboard and transaction pages on revision change. No SDK server imports or production fixture fallback |

Use .env.example for variable names only. Blank credentials and disabled Production are intentional. B5 must enforce environment validation and Production authorization before SDK construction. The template alone does not enforce deployment policy. Tests must never contact a real bank.

## Shared work moved forward

F5 takes source-independent duplicate suggestions from F3 in src/finance/ledger/duplicates.js. B5 owns provider idempotency and reuses B2 duplicateDecision, override and tombstone semantics. U5 takes duplicate review controls from U3. A6 supplies overlap fixtures. Exact provider IDs and explicit pending links are authoritative. Equal merchant, date and amount alone never justify silently discarding a row. B3 retains file hashes, review tokens and import transactions. No G2 task needs a CSV parser, file sample, G3 rule editor or budget schema.

A3 hosted checks can run alongside isolated G2 development. Start with the A6 contract handoff, then run F5, B5 and U5 concurrently. Integrate F5 into B5 before switching U5 from isolated doubles to the real routes. G1 acceptance blocks G2 sign-off and Production. Task numbers reflect ownership history, not execution order.
