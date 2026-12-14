# Saldo delivery tracker

G0 is complete in the shared working tree. Distribute the reviewed baseline and install lockfile dependencies in each future worktree before parallel implementation. Uncommitted files do not follow new worktrees. Architect maintains checkboxes after evidence and review. Dependencies in parentheses are prerequisites. AGENTS.md governs path exceptions. CONTRACTS.md defines expected results.

## Checkpoints and parallel work

| Gate | Order and exit condition |
| --- | --- |
| G0 Contract baseline (complete) | A1 then A2. All agents can consume validated synthetic records and service examples |
| G1 First vertical slice | After G0 run U1–U2, B1–B2 and F1–F2 in parallel using fixtures or test doubles. Integrate Finance then Backend then UI in A3. Sign in, enter a purchase and verify dashboard and list after reload |
| G2 Personal release | F3 and U3 follow F2 and U2 respectively. B3 follows G1 and F3, then A4 verifies integration. CSV replay and manual adjustments reconcile across views |
| G3 Reporting | U4 and F4 can run alongside CSV work. B4 joins after dependencies. A5 verifies reporting and budgets |
| G4 Sandbox MVP | F5 and U5 can start independently once their dependencies clear. B5 integrates provider and storage. A6 verifies combined release |

## G0 handoff

Start U1, B1 and F1 independently. See CONTRACTS.md for fixture imports. The Architect owns contract and fixture edits, shared config, dependencies and this tracker. Frontend owns the shell and existing mobile hook, including the pre-existing react-hooks/set-state-in-effect lint finding at src/hooks/use-mobile.js line 14. Backend alone writes src/app/api and src/proxy.js. Finance alone writes src/finance. Agree on schema changes before editing consumers. Live integration waits for U2, B2 and F2. CIBC mapping awaits a future sample and production banking is deferred.

## Agent 1 · Architect

Root docs, configuration, package files, src/contracts, tests/fixtures, tests/contracts and tests/integration.

- [x] A1 (start) Establish JS schemas, JSDoc, safe error codes and Vitest setup. Invalid dates, unsafe cents and undeclared fields fail. Vite 8 added as the missing required Vitest peer.
- [x] A2 (A1) Publish validated fixture graphs, mock loaders, golden results and request examples. Mock and live consumers can run the same shape checks. Record G0.
- [ ] A3 (U2, B2, F2) Wire through owners and verify G1 including no cross-user data on logout or navigation. Compare exact manual totals against fixtures.
- [ ] A4 (A3, U3, B3, F3) Exercise G2 with overlapping files, duplicate decisions, refunds and deleted records. Confirm no partial writes or double counts.
- [ ] A5 (A4, U4, B4, F4) Check G3 across month, year, zero-income and overspent cases. Verify chart data against full ledger beyond one page.
- [ ] A6 (A5, U5, B5, F5) Run combined lint, Vitest, build, RLS, Sandbox and accessible responsive smoke checks. Inspect client bundles for server imports and logs for leaks using synthetic markers. Document open production gates.

## Agent 2 · Frontend

src/app excluding api, src/components, src/hooks, src/lib/utils.js and public. Use synthetic fixtures first. Switch to real operations at integration with no production fallback.

- [ ] U1 (G0) Replace starter with dashboard route group, shell, login, theme and period controls. No duplicate root route. Keyboard navigation, mobile drawer and persisted period work.
- [ ] U2 (U1) Build summary, category and merchant views, recent rows, searchable sortable paged table, details, manual forms and account creation. Validate loading, error, empty, pending, edit, override and delete states against mocks. Bind live at G1.
- [ ] U3 (U2) Add mapping, preview, issue list, duplicate review and confirmation. Preserve review on recoverable errors. Refresh affected views after commit.
- [ ] U4 (U2) Add linked analytics filters, accessible charts, category budgets, rule management and recurring indicators. Verify negative spend, zero and over-limit states.
- [ ] U5 (U1) Add account management, Link launch and update, refresh, disconnect and CSV fallback. Cancellation leaves existing accounts usable. No access token in browser state.

## Agent 3 · Backend

src/app/api, src/server, src/proxy.js and supabase. Own all endpoints in PLAN.md and colocated integration tests against isolated data.

- [ ] B1 (G0) Create migrations, category seeds, owner constraints and policies. Implement SSR login, refresh and logout. Two-user tests reject foreign reads, writes and references and anonymous access.
- [ ] B2 (B1) Implement account, category, transaction and dashboard operations and routes with Finance stubs until G1. Verify stable pagination, ownership, CRUD, effective overrides and safe errors.
- [ ] B3 (G1, F3) Implement preview binding, limits, commit transaction, replay handling and duplicate resolution. Concurrent replays insert once. Changed review returns 409.
- [ ] B4 (B2, F4) Implement analytics, rules and budget routes. Apply rule edits without clobbering overrides. Enforce one budget per owner, category and month.
- [ ] B5 (B3, F5) Implement token storage, connection management, Link, exchange and sync endpoints. Verify scoped access, atomic cursor updates, stale-run rejection, pending replacements, recovery and revoke failure.

## Agent 4 · Finance

src/finance including money, ledger, reports, csv, plaid and colocated Vitest suites. No Route Handlers or persistence.

- [ ] F1 (G0) Implement exact cents, calendar windows and summaries. Test safe bounds, year transitions, leap day, refunds across months, negative savings and null ratios.
- [ ] F2 (F1) Implement normalization, precedence, transfer and payment matching, pending exclusions and dashboard projections. Test both payment legs and unmatched purchases. Match golden totals.
- [ ] F3 (F2) Implement Papa Parse mapping and duplicate suggestions. Test quotes, headers, blank lines, ambiguous dates, debit/credit signs, invalid precision, same-file repeats and legitimate identical purchases.
- [ ] F4 (F2) Implement analytics, budget progress and recurrence. Test complete buckets, prior year, filters, rule changes, negative spending and progress beyond 100%.
- [ ] F5 (F2) Implement server-only Plaid adapter with injected fake client then Sandbox. Verify exchange, accounts, sign reversal, non-CAD rejection, pagination restart signal, modifications, removals and safe failure translation.
