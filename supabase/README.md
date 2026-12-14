# Saldo G1 development setup and acceptance

## Isolated development setup

1. Create a fresh, isolated Supabase development project with PostgreSQL 15+ and the Data API enabled for the public schema. Keep production separate. In Authentication enable Email with password. Turn off “Allow new users to sign up” and anonymous sign-ins. Leave other providers disabled. Use synthetic data only.
2. In the SQL Editor run the entire [ledger migration](migrations/20261214000100_ledger.sql) once, then the [operations migration](migrations/20261214000200_operations.sql) once. Both require the database owner. On a local Supabase stack with the CLI configured, use `supabase migration up --local` instead. Do not reset an existing database.
3. Run [ownership checks](tests/ownership.sql) and [operation checks](tests/operations.sql) separately as postgres in the isolated SQL Editor. Each file creates synthetic users in a transaction and rolls back. Expect success without exceptions. If a check fails, end the failed transaction with ROLLBACK before retrying. Never use real users for these tests.
4. In Authentication → Users → Add user → Create new user, create an email/password test user with email confirmed. The trigger seeds twelve categories. Add a second synthetic user for isolation checks.
5. Set server runtime variables `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` from the project Connect dialog. Set `APP_ORIGIN` to the browser origin without a trailing slash, e.g. `http://localhost:3000`. Without it the handlers compare against the request URL origin. Use the canonical HTTPS origin in production. No service role key is needed. Restart with `npm run dev`.
6. Open the exact configured origin. Complete the checks below. Keep application, hosting and reverse proxy logs free of query strings, cookies, request bodies and auth headers. Never paste secrets into reports.

The two baseline migration files include G1 revisions. Use their current contents on a new project. If the earlier B1/B2 files have already been applied, do not replay them or assume migration history updated the database. Use a fresh disposable project for this check or prepare a separately reviewed forward migration.

## Frontend interface

Import `signIn({email,password})` and `signOut()` from `@/server/auth/browser` in the login and logout controls. This browser client uses same-origin fetch with server-managed HttpOnly cookies. It never receives session tokens. Login returns the shared LoginResponse or ErrorResponse. Logout returns null or ErrorResponse. Handle invalid input and network rejection locally. Clear client-held private data on sign-out and use a full navigation with `location.replace("/login")`. Navigate to `/` after successful login.

For Server Components call `await verifiedContext()` from `@/server/auth/session` behind Suspense per request. Pass that context only to server operations. Import listAccounts, listCategories and saveAccount from `@/server/operations/accounts`. Import getDashboard, listTransactions, getTransaction, saveTransaction and deleteTransaction from `@/server/operations/transactions`. Detail reads take (ctx, id), saves take (ctx, input, id?) and deletes take (ctx, {}, id). Serialize only the DTO. Never cache the context or response across requests.

Client islands can call the routes in [PLAN](../PLAN.md) for auth, accounts, categories, transactions and dashboard. Send same-origin JSON mutations up to 16 KiB. Logout and deletion accept an empty body. Use [CONTRACTS](../CONTRACTS.md) for query, DTO and error formats. Account removal uses archived. Lists use stable ID batches and sort the bounded selection in memory.

## G1 acceptance checks

1. Open two browser profiles. Before login, verify / redirects to /login and GET /api/accounts returns 401. Sign in as the first test user. GET /api/categories should return twelve categories. Check private, no-store responses.
2. In an empty month create a chequing account. Rename it. Add a posted expense of -42.75 CAD. Reload the dashboard and transaction list. Confirm spending of $42.75 and net savings of -$42.75. Check annual totals and search, then change the category and amount to -56.78. Verify the new category and $56.78 total after reload.
3. Sign in as the second user in the other profile. Verify empty reports and lists. Use the first user's synthetic IDs to verify detail, edit, delete and account-filter requests return 404 without revealing the record. Use same-origin requests and valid payloads. Verify the first user's record remains intact.
4. After token expiry verify a protected page refresh and API read still work. Inspect cookie flags without copying values. Verify sign-out returns to login, protected API reads return 401 and Back does not reveal the old ledger. Sign in as the second user in the same browser and check isolation again.
5. As the first user delete the transaction. Reload both screens and confirm zero spending. Check the two SQL rollback suites and record results. Check Auth rate limits separately. The app's extra login throttle applies to one process only.

The integrated dashboard uses real Finance. Vitest uses synthetic Auth and PostgREST doubles. Embedded PostgreSQL with simulated auth roles can exercise SQL semantics locally. Hosted Auth, Data API schema exposure and cookie renewal require the isolated project checks above. No production banking is in scope.
