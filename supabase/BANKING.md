# B5 banking operations

This runbook covers the [G2 service contract](../CONTRACTS.md#g2-handoff-for-plaid) and the [release gates](../PLAN.md#retention-and-release). Use synthetic users and Plaid Sandbox during development. Keep the manual ledger available by leaving banking disabled until the database, worker and Finance adapter are ready.

## Database

Apply the two G1 migrations from [the original setup](README.md) first. On an isolated local stack run `supabase migration up --local` or use a database owner to apply the following files in timestamp order, once each, in transactions.

1. [Banking columns, identities and aliases](migrations/20261218000100_banking.sql)
2. [Private credentials, attempts, jobs, limits, approvals and receipts](migrations/20261218000200_banking_private.sql)
3. [Scoped reads, leases, apply, revocation and purge](migrations/20261218000300_banking_operations.sql)

The first migration stops on legacy Items or Plaid rows. Audit those separately and plan a reviewed identity and key migration. Never infer their environment. Expose only public through the Data API. Keep private outside exposed schemas. Refresh the PostgREST schema cache when needed. Run [ownership](tests/ownership.sql), [operations](tests/operations.sql) and [banking](tests/banking.sql) as postgres in an isolated test database. Each suite rolls back and assumes the Supabase auth schema and roles.

Browser roles have no access to private relations, provider identity columns, cursors or worker mutations. Session reads use auth.uid() and G1 RLS. Authorized Node operations supply verified owner IDs to restricted RPCs using an independent client. The production owner allowlist in private.bank_approvals starts empty. After release review only, a database administrator may enroll an explicitly approved auth user by UUID. Removing enrollment prevents new Link issuance and claims for ingestion. Keep revocation running during rollback. Disconnect before deleting a user.

## Runtime settings

Supply these server-only strings from deployment secret storage. Use a separate project, origin, credentials, keys, scheduler and endpoint for each environment. Omit banking settings for G1-only development. No NEXT_PUBLIC variables. The examples are placeholders.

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

F5 must supply all nine named adapter exports from `src/finance/plaid/index.js` and synchronous prepareSync from `src/finance/plaid/reconcile.js`. Rebuild with both modules present. The backend fails closed for provider operations when they are missing. No fixture imports are used at runtime. Follow the [Finance boundary](../CONTRACTS.md#finance-boundary) for no-store transport, short deadlines, sanitized errors, safe CAD cents, explicit pending replacements, duplicate suggestions and complete page ordering. Use zero automatic mutation retries. Return a verified removal success only when confirmed. Implement update mode without initializing products anew.

Register the exact HTTPS OAuth return in Plaid and deploy the U5 return page. New Items pass the configured webhook URL to Link with the 730-day request. Preserve the Plaid-Verification header and exact request bytes through the ingress. Follow [Plaid webhook verification](https://plaid.com/docs/api/webhooks/webhook-verification/). Restrict request size and rate at ingress. The handler caps bodies at 64 KiB, accepts ES256 with a matching P-256 key, checks the exact SHA-256 digest and enforces a five-minute age limit with 30 seconds of future skew. Synchronize host clocks. Expect 204 for acceptance or verified no-op, 401 for invalid signatures, 413 for oversized bodies and 503 on temporary failure. Verify Sandbox delivery, retry and replay. Receipts expire after 48 hours.

Configure an external HTTPS scheduler every minute to POST to `/api/internal/banking/run` with an empty body and `Authorization: Bearer <BANK_WORKER_SECRET>` injected from secret storage. No cookies, URL tokens or browser session. Allow at least 180 seconds per invocation and keep individual provider calls well below the renewable 75-second lease. Each request starts up to five jobs within 20 seconds. A batch stops at 100 pages, 20,000 changes or a two-minute processing budget checked between calls. Schedule additional drains if queue age grows. The 200 response wraps processed in data. It counts handled jobs, including failed attempts. Monitor job state independently.

Workers check available updates and cached balances only. After history completes, catch-up runs every six hours. During initial loading it runs at two-minute intervals for the first five revisions and hourly afterward. Transient failures use exponential backoff with jitter. After six attempts a sync requires attention. Revocation continues retrying with a delay capped near one hour. A failed revocation keeps the encrypted credential and blocks purge. On confirmation the worker erases secrets, cursor and balances, archives accounts and purges history unless retention was explicitly requested. Retained history blocks duplicate relinking until resolved. Later deletion requires confirm=true.

Alert on old leases, rising due counts, failed jobs, pending revocations and Link attempts stuck in exchanging or staged. A crash between provider exchange and encrypted staging can require provider-side reconciliation. Investigate ambiguous exchanges or removals with the provider through authorized channels. Never resubmit consumed public tokens or declare an uncertain removal successful. Cleanup runs on worker polls. Open attempts expire at their provider deadline and exchange records age out after 30 days. Restrict logs and traces to aggregate counts, operation names, request IDs and safe codes. Disable raw request, query, SQL parameter, SDK error and response capture.

Before Production, obtain A3 and G2 acceptance, test real PostgREST permissions and simultaneous sessions in isolation, validate Sandbox OAuth, history coverage, failures, revocation and recovery, review privacy, consent, retention and backup deletion, verify Canada and CIBC product entitlement and obtain separate authorization for deployment and real access.
