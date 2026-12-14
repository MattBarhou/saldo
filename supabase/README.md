# Saldo B1 and B2 handoff

## Isolated development setup

1. Use an existing, disposable Supabase development project with PostgreSQL 15+ and the Data API enabled for public. Keep production separate. In Authentication enable Email with password. Turn off “Allow new users to sign up” and anonymous sign-ins. Leave other providers disabled.
2. In the SQL Editor run the entire [ledger migration](migrations/20261214000100_ledger.sql) once, then the [operations migration](migrations/20261214000200_operations.sql) once. Both require the database owner. On a local Supabase stack with the CLI configured, use `supabase migration up --local` instead. Do not reset an existing database.
3. Run [ownership checks](tests/ownership.sql) and [operation checks](tests/operations.sql) separately as postgres in the isolated SQL Editor. Each file creates synthetic users in a transaction and rolls back. Expect success without exceptions. If a check fails, end the failed transaction with ROLLBACK before retrying. Never use real users for these tests.
4. In Authentication → Users → Add user → Create new user, create an email/password test user with email confirmed. The trigger seeds twelve categories. Add a second synthetic user for isolation checks.
5. Set server runtime variables `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` from the project Connect dialog. Set `APP_ORIGIN` to the browser origin without a trailing slash, e.g. `http://localhost:3000`. Without it the handlers compare against the request URL origin. Use the canonical HTTPS origin in production. No service role key is needed. Restart with `npm run dev`.
6. Use separate browser profiles for both test users. Before login the accounts API should return 401. After login verify the twelve categories, create a local account and posted purchase, then reload the list. Check that the second user cannot see or edit the first user's account or purchase, including by ID. Verify session renewal after token expiry and a 401 after logout. Login UI and navigation checks require U1/U2.

## Frontend interface

Import `signIn({email,password})` and `signOut()` from `@/server/auth/browser` in the login and logout controls. This browser client uses same-origin fetch with server-managed HttpOnly cookies. It never receives session tokens. Login returns the shared LoginResponse or ErrorResponse. Logout returns null or ErrorResponse. Handle invalid input and network rejection locally. Clear client-held private data on sign-out and use a full navigation with `location.replace("/login")`. Navigate to `/` after successful login.

For Server Components call `await verifiedContext()` from `@/server/auth/session` behind Suspense per request. Pass that context only to server operations. Import listAccounts, listCategories and saveAccount from `@/server/operations/accounts`. Import getDashboard, listTransactions, getTransaction, saveTransaction and deleteTransaction from `@/server/operations/transactions`. Detail reads take (ctx, id), saves take (ctx, input, id?) and deletes take (ctx, {}, id). Serialize only the DTO. Never cache the context or response across requests.

Client islands can call the routes in [PLAN](../PLAN.md) for auth, accounts, categories, transactions and dashboard. Send same-origin JSON mutations up to 16 KiB. Logout and deletion accept an empty body. Use [CONTRACTS](../CONTRACTS.md) for query, DTO and error formats. Account removal uses archived. Lists use stable ID batches and sort the bounded selection in memory.

## G1 checks

- Replace the temporary Finance exports in `src/server/operations/finance.js` with F2. Revisit existing raw merchant keys before using rule matching. Until then the dashboard returns a zero report only for an empty two-year selection and a safe INTERNAL error otherwise. Recurrence remains false. Verify transfer classification, linked refunds and golden totals with Finance before release.
- Run `npm test`, `npm run lint` and `npm run build`. Vitest uses synthetic auth and HTTP doubles. Run both SQL files on the actual isolated stack in addition to those tests. Check Auth rate limits in Supabase. The app's extra login throttle is shared by requests in one process and does not coordinate replicas.
- Architect should record integration evidence. No shared schema change requested. No CSV, reporting beyond dashboard, or banking operations are included.
