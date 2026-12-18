# Saldo G2 deployment and banking operations

This runbook covers the [G2 service contract](../CONTRACTS.md#g2-handoff-for-plaid) and the [release gates](../PLAN.md#retention-and-release). Use synthetic users and Plaid Sandbox during development. Keep the manual ledger available by leaving banking disabled until the database, worker and Finance adapter are ready.

## Database

For hosted verification use a fresh isolated Supabase project with PostgreSQL 15 or later. Enable the Data API for public only, enable email/password, disable signups and anonymous sign-ins. In the SQL Editor as postgres run each entire file once, in order. Wrap each migration in BEGIN and COMMIT. Stop and ROLLBACK on error. Start with [20261214000100_ledger.sql](migrations/20261214000100_ledger.sql) and [20261214000200_operations.sql](migrations/20261214000200_operations.sql), then apply the three G2 files below. On an isolated local stack run `supabase migration up --local` or use a database owner to apply the following files in timestamp order, once each, in transactions.

1. [Banking columns, identities and aliases](migrations/20261218000100_banking.sql)
2. [Private credentials, attempts, jobs, limits, approvals and receipts](migrations/20261218000200_banking_private.sql)
3. [Scoped reads, leases, apply, revocation and purge](migrations/20261218000300_banking_operations.sql)

The first G2 migration stops on legacy Items or Plaid rows. Audit those separately and plan a reviewed identity and key migration. Never infer their environment. Expose only public through the Data API. Keep private outside exposed schemas. After commit run `NOTIFY pgrst, 'reload schema';`. Verify migration history and definitions before skipping an already applied file. Never replay these files on an older schema. In particular, the final G2 migration now includes A6 changes. An earlier installation needs a reviewed forward migration or a new isolated project. Run [ownership](tests/ownership.sql), [operations](tests/operations.sql) and [banking](tests/banking.sql) as postgres in an isolated test database. Each suite rolls back and assumes the Supabase auth schema and roles.

Browser roles have no access to private relations, provider identity columns, cursors or worker mutations. Session reads use auth.uid() and G1 RLS. Authorized Node operations supply verified owner IDs to restricted RPCs using an independent client. The production owner allowlist in private.bank_approvals starts empty. After release review only, a database administrator may enroll an explicitly approved auth user by UUID. Removing enrollment prevents new Link issuance and claims for ingestion. Keep revocation running during rollback. Disconnect before deleting a user.

## Hosted Sandbox deployment

Local verification is complete for the checks recorded in [TASKS](../TASKS.md). Hosted setup, real Auth, Plaid Sandbox and Production are separate gates. The steps below require a future authorized deployment.

1. Complete the database steps. Create two confirmed synthetic Auth users after the rollback suites. Check twelve categories per user. Run the [A3 checklist](README.md#g1-acceptance-checks) before accepting banking.
2. Use a dedicated Sandbox Vercel project with a stable canonical HTTPS domain, the Next.js preset, repository root, npm ci and npm run build. Select [Node 26.x](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions) and Fluid compute. The worker and exchange export 240 seconds, within the [300 second Fluid limit on Hobby](https://vercel.com/docs/functions/configuring-functions/duration). Verify the deployed limits, region near Postgres and expected runtime. The SDK client refuses monetary processing without JSON reviver source support.
3. Set the table values in server environment settings for that deployment. Use PLAID_ENV=sandbox and PLAID_PRODUCTION_ENABLED=false even for the canonical Vercel production target of this test project. Keep settings out of previews. Redeploy after changes. Opaque credentials cannot be identified by inspection. Provision the correct environment-specific Plaid secret as a unit with its client ID and host selection. Validate with a Sandbox Link token. There is no fallback host. Never point a Production build at a Sandbox database or reuse keys.
4. In the Plaid Dashboard enable Sandbox Transactions and Canadian coverage. Register the exact [OAuth redirect](https://plaid.com/docs/link/oauth/) under allowed redirect URIs. The server sends the Item webhook, country CA, Transactions and a [730-day request](https://plaid.com/docs/api/products/transactions/) at Link creation. Update mode uses the existing Item. Choose Sandbox data with supported CAD accounts. History availability depends on the institution.
5. Confirm ingress permits Plaid POST and scheduler POST without a login page, deployment protection challenge or redirect. Keep application signature and bearer checks mandatory. Preserve the canonical host, browser Origin, cookies, raw webhook bytes and headers. Disable sensitive URL, query, header and body logging across all layers. Enforce rate limits at ingress including login, whose process-local backstop cannot coordinate across instances. Check that private responses bypass CDN caching.

### Scheduled drain

[Vercel Cron](https://vercel.com/docs/cron-jobs) invokes GET. [Hobby permits daily schedules](https://vercel.com/docs/cron-jobs/usage-and-pricing) and Pro supports minute frequency but still uses GET. Leave this worker POST-only. Google Cloud Scheduler includes [three jobs per billing account](https://cloud.google.com/scheduler/pricing) at no charge. Check billing, invocation, network and database allowances separately.

Configure one [HTTP job](https://cloud.google.com/scheduler/docs/reference/rest/v1/projects.locations.jobs) per environment with [schedule](https://cloud.google.com/scheduler/docs/configuring/cron-job-schedules) `* * * * *`, UTC, POST to the canonical origin plus `/api/internal/banking/run`, empty body, no query, deadline 250 seconds and retry count zero. Set the Authorization header to `Bearer <BANK_WORKER_SECRET>` via a secure provisioning channel. Leave automatic OAuth and OIDC off because they overwrite this header. Restrict job readers and editors as secret holders. Avoid command history, exports and header logging. Test 401 without the bearer, 400 for a nonempty authenticated body and 200 for an authenticated drain. Jobs can overrun a minute. Monitor queue age, skipped ticks, lease expiry, failures and pending revocations.

## Runtime settings

Supply these server-only strings from deployment secret storage. All credential strings must be distinct printable ASCII without whitespace. Enter raw values without shell quotes. Use a separate project, origin, credentials, keys, scheduler and endpoint for each environment. Omit banking settings for G1-only development. No NEXT_PUBLIC variables. The examples are placeholders.

| Name | Required format for banking |
| --- | --- |
| SUPABASE_URL | Supabase project HTTPS origin with optional trailing slash. Sandbox also allows HTTP localhost or 127.0.0.1 with a port |
| SUPABASE_PUBLISHABLE_KEY | Project publishable key as one opaque string without whitespace |
| SUPABASE_SECRET_KEY | Separate project server secret key as one opaque string without whitespace, restricted to the server RPC client |
| APP_ORIGIN | Canonical HTTPS browser origin without trailing slash, path, credentials or query. Use an isolated HTTPS development origin for OAuth |
| PLAID_ENV | Exactly sandbox or production |
| PLAID_CLIENT_ID | Matching Plaid client ID without whitespace |
| PLAID_SECRET | Matching Plaid environment secret without whitespace |
| PLAID_PRODUCTION_ENABLED | Omit or set false for Sandbox. Production requires the literal true, NODE_ENV=production, VERCEL_ENV=production and nonlocal HTTPS origins. Deployments without a trusted production marker fail closed |
| PLAID_WEBHOOK_URL | Exact APP_ORIGIN followed by /api/plaid/webhook |
| PLAID_REDIRECT_URI | Exact APP_ORIGIN followed by /accounts/oauth |
| BANK_TOKEN_KEYS | JSON object mapping unique case-sensitive version strings to independent 32-byte keys encoded in canonical standard Base64, 44 characters including the final = |
| BANK_TOKEN_KEY_VERSION | Existing map key for new encryptions. Each version matches `^[A-Za-z0-9_-]{1,32}$` |
| BANK_WORKER_SECRET | Independent random 32 bytes in canonical unpadded Base64url, exactly 43 characters |

For example, the serialized map can look like `{"v1":"<BASE64_OF_FIRST_32_RANDOM_BYTES>","v2":"<BASE64_OF_NEXT_32_RANDOM_BYTES>"}` with active version `v2`. Replace both placeholders. Keep all credentials distinct.

Generate new local Sandbox keys only in a private, unrecorded PowerShell session. This example sets process variables without displaying them or writing a file. Start the local server as a child process from that session. Close the session afterward. Reuse the same keys for persisted data through an approved local secret store. Never regenerate them blindly on restart.

```powershell
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try {
  $tokenBytes = [byte[]]::new(32)
  $workerBytes = [byte[]]::new(32)
  $rng.GetBytes($tokenBytes)
  $rng.GetBytes($workerBytes)
  $env:BANK_TOKEN_KEYS = ConvertTo-Json -Compress -InputObject @{ v1 = [Convert]::ToBase64String($tokenBytes) }
  $env:BANK_TOKEN_KEY_VERSION = 'v1'
  $env:BANK_WORKER_SECRET = [Convert]::ToBase64String($workerBytes).TrimEnd('=').Replace('+','-').Replace('/','_')
} finally {
  $rng.Dispose()
}
```

### Rotation

AES-256-GCM uses a fresh random 12-byte nonce and 16-byte tag. The stored JSON fields are version, nonce, ciphertext and tag. Binary values use padded standard Base64. UTF-8 JSON associated data binds the version, purpose, owner, environment, connection and Item. Link tokens bind the attempt UUID and nullable update target.

Deploy the expanded map to every instance before switching the writer version. Leased workers authenticate and re-encrypt older credentials at renewal. Allow outstanding Link attempts to expire. Resolve paused Items or revoke them. Count remaining versions using only aggregate metadata, including retained backups under the recovery policy.

```sql
select envelope->>'version' as version, count(*)
from (
  select envelope from private.connection_secrets
  union all
  select envelope from private.link_attempts where envelope is not null
) encrypted group by 1;
```

Verify a restore and successful authenticated reads before retiring old versions. Rotate scheduler credentials separately and coordinate both ends. Never persist encryption keys in Postgres.

## Provider and scheduler

The Node worker imports the nine Finance adapter exports, prepareSync and findDuplicates statically. A missing module fails the build. No fixture imports are used at runtime. Follow the [Finance boundary](../CONTRACTS.md#finance-boundary) for no-store transport, short deadlines, sanitized errors, safe CAD cents, explicit pending replacements, duplicate suggestions and complete page ordering. Use zero automatic mutation retries. Return a verified removal success only when confirmed. Implement update mode without initializing products anew.

Register the exact HTTPS OAuth return in Plaid and deploy the U5 return page. New Items pass the configured webhook URL to Link with the 730-day request. Preserve the Plaid-Verification header and exact request bytes through the ingress. Follow [Plaid webhook verification](https://plaid.com/docs/api/webhooks/webhook-verification/). Restrict request size and rate at ingress. The handler caps bodies at 64 KiB, accepts ES256 with a matching P-256 key, checks the exact SHA-256 digest and enforces a five-minute age limit with 30 seconds of future skew. Synchronize host clocks. Expect 204 for acceptance or verified no-op, 401 for invalid signatures, 413 for oversized bodies and 503 on temporary failure. Verify Sandbox delivery, retry and replay. Receipts expire after 48 hours.

Configure an external HTTPS scheduler every minute to POST to `/api/internal/banking/run` with an empty body and `Authorization: Bearer <BANK_WORKER_SECRET>` injected from secret storage. No cookies, URL tokens or browser session. Allow 250 seconds per scheduler invocation and keep individual provider calls well below the renewable 75-second lease. Each request starts up to five jobs within 20 seconds. A batch stops at 100 pages, 20,000 changes or a two-minute processing budget checked between calls. Schedule additional drains if queue age grows. The 200 response wraps processed in data. It counts handled jobs, including failed attempts. Monitor job state independently.

Workers check available updates and cached balances only. After history completes, catch-up runs every six hours. During initial loading it runs at two-minute intervals for the first five revisions and hourly afterward. Transient failures use exponential backoff with jitter. After six attempts a sync requires attention. Revocation continues retrying with a delay capped near one hour. A failed revocation keeps the encrypted credential and blocks purge. On confirmation the worker erases secrets, cursor and balances, archives accounts and purges history unless retention was explicitly requested. Retained history blocks duplicate relinking until resolved. Later deletion requires confirm=true.

Alert on old leases, rising due counts, failed jobs, pending revocations and Link attempts stuck in exchanging or staged. A crash between provider exchange and encrypted staging can require provider-side reconciliation. Investigate ambiguous exchanges or removals with the provider through authorized channels. Never resubmit consumed public tokens or declare an uncertain removal successful. Cleanup runs on worker polls. Open attempts expire at their provider deadline and exchange records age out after 30 days. Restrict logs and traces to aggregate counts, operation names, request IDs and safe codes. Disable raw request, query, SQL parameter, SDK error and response capture.

Before Production, obtain A3 and G2 acceptance, test real PostgREST permissions and simultaneous sessions in isolation, validate Sandbox OAuth, history coverage, failures, revocation and recovery, review privacy, consent, retention and backup deletion, verify Canada and CIBC product entitlement and obtain separate authorization for deployment and real access.

## Hosted acceptance record

- [ ] A3 login succeeds with real hosted Auth. If the 500 recurs, isolate origin, project configuration, Auth availability and cookie writing using status, safe error code and request ID only. Check expiry, logout, Back navigation, manual CRUD, totals and cross-user denial.
- [ ] Verify restricted grants with actual anon and authenticated Data API sessions. Confirm private is unexposed and service credentials, provider IDs and cursors never enter browser responses or logs.
- [ ] Confirm the Sandbox badge, consent, Link cancellation, token exchange, same-key replay and duplicate institution rejection. Exercise mobile OAuth return, expired and foreign attempts and update mode. Check both themes, keyboard, assistive labels and small screens.
- [ ] Observe activation, first worker pickup, signed webhook delivery, invalid signature rejection, replay, cached debit and credit balances, missing values, unsupported accounts and incomplete history notices. Confirm regular drains and recovery from a missed notification.
- [ ] Compare posted CAD entries and exact monthly and annual totals with Sandbox history. Test pending replacement, edits, refunds, transfers, both duplicate decisions, tombstones and repeated refresh. Confirm all three screens update and no partial batch advances the cursor.
- [ ] Exercise interrupted pagination, concurrent leases, worker termination, account changes, reauthentication and disconnect races. Load-test large histories and the full owner read against deployed SQL, memory and request deadlines. Investigate review failures before enabling real access.
- [ ] Test encryption rotation and restore. Confirm failed removal retains ciphertext, retry erases it only on confirmation and both immediate and later purge preserve independent manual rows.
- [ ] Record separate Production approval after the release review. Use a distinct deployment and database, approved owner enrollment, authorized Canadian Transactions access and an explicit real-account test authorization. To suspend ingestion remove owner approvals first and keep revocation available until confirmed. Actual CIBC login, account coverage, balances and history depth require separate private verification.
