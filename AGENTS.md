<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Saldo engineering agreement

Read PLAN.md for design decisions, CONTRACTS.md for schemas and service boundaries, DESIGN.md for visual tokens and TASKS.md for sequencing. These are plans until implemented. Keep the generated Next.js blocks above intact. Consult the installed app guides for the area being changed, including Cache Components, authentication and route handlers. Check installed APIs before following older examples.

### One writer per path

| Owner | Exclusive write scope |
| --- | --- |
| 1 Architect | Root docs, package files, tooling and project configuration, src/contracts/**, tests/fixtures/**, tests/contracts/**, tests/integration/**, integration branch |
| 2 Frontend | src/app/** except api/**, src/components/** including ui, src/hooks/**, src/lib/utils.js, public/** |
| 3 Backend | src/app/api/**, src/proxy.js, src/server/**, supabase/** |
| 4 Finance | src/finance/** including csv and server-only plaid adapters |

Colocated tests belong to the path owner. Architect assigns unlisted paths and records transfers before edits. Frontend owns login and Link UI. Backend owns HTTP, auth, persistence, cursor transactions and authorization. Finance owns provider calls, parsing, matching and all arithmetic. Architect owns shared Zod schemas, examples and compatibility tests. Ask the owner to change their files. Never edit another worktree to unblock yourself.

### Coding and boundaries

- Use .js or .jsx, .mjs for existing config conventions. No TypeScript application files. Use @/ imports, named exports except framework conventions, PascalCase components, camelCase functions and kebab-case modules. Follow surrounding formatting and use JSDoc for public contracts.
- Prefer small functions, direct composition and single-purpose modules. Extract shared logic when duplication is real. Avoid speculative frameworks, generic repositories and parallel validators.
- Server Components by default. Limit client directives to interactive boundaries. Keep request reads behind Suspense. Pass serialized DTOs only. Client imports must never reach private SDKs, token code or database modules.
- Shared schemas depend on no feature modules. Routes call server operations, which call Finance and scoped storage. Finance math is deterministic and independent of React, network, storage and system clock. Keep I/O adapters separate. UI formats cents and bps only.
- Use one strict validation and safe error mapping path. Handle loading, empty, retry and forbidden states. Use DESIGN tokens and existing Nova controls before adding primitives.

### G2 implementation boundaries

G0 foundation → G1 manual ledger → G2 Plaid → G3 analytics, budgets and recurrence → optional G4 CSV. G2 has no dependency on CSV. Retain the general ownership table above and use these specific paths for banking. All paths include colocated tests.

| Owner | Exclusive G2 writes |
| --- | --- |
| Architect A6 | PLAN.md, TASKS.md, AGENTS.md, CONTRACTS.md, DESIGN.md, src/contracts/** including banking.js and errors.js, tests/fixtures/**, tests/contracts/**, tests/integration/**, next.config.mjs, package.json, package-lock.json, vitest.config.mjs |
| Frontend U5 | src/app/(dashboard)/accounts/** including oauth/page.js, src/components/accounts/**, src/components/transactions/**, src/components/dashboard/**, src/components/shell/**, src/components/ui/**, src/hooks/** and src/app/globals.css |
| Backend B5 | src/app/api/plaid/**, src/app/api/connections/**, src/app/api/internal/banking/**, src/app/api/accounts/**, src/app/api/transactions/**, src/server/operations/** including banking.js, src/server/db/**, src/server/auth/**, src/server/http/**, src/server/banking/**, src/proxy.js and supabase/** |
| Finance F5 | src/finance/plaid/** including index.js and reconcile.js, src/finance/ledger/** including duplicates.js, src/finance/money/** and src/finance/reports/** |

A6 publishes the contract revision and synthetic doubles first. B5 may develop against the adapter double and U5 against mocked routes in tests. Only F5 imports the Node Plaid SDK. Only U5 initializes browser Link. B5 alone controls encryption, scheduler leases, raw webhook verification and database writes. F5 supplies the verification key lookup. U5 must coordinate Ledger refresh changes with B5 via CONTRACTS.md. No edits to another owner's files without a recorded handoff.

Keep the existing await io() before session access inside the dashboard Suspense boundary. Never cache personalized data. Never return Plaid access tokens, secret keys, cursors, provider IDs or SDK payloads to the browser. Never log financial data, Link metadata, raw webhook bodies, tokens, signatures, OAuth query strings or provider errors. Use synthetic canaries in redaction tests. No environment copies across worktrees. Production deployment, remote migrations, paid refreshes and live account access require specific authorization.

### Workflow for future implementation

1. Architect publishes a reviewed common baseline from master before the team starts. Use separate worktrees and branches saldo/architect, saldo/frontend, saldo/backend and saldo/finance when authorized. No shared checkout or environment copies.
2. Claim a TASKS ID through the team handoff. Announce paths, prerequisites and proposed contract changes. Architect alone updates the tracker. Work from the latest agreed checkpoint. Independent fixture work may proceed before live endpoints exist.
3. Keep changes focused by task. Review status and diff, run checks, report changed paths, schema impact, tests and gaps. Never reset others' work, force-push or merge directly to master. Follow explicit authorization for commits, pushes and external actions.
4. For contract changes propose an example, effect on consumers and migration order. Architect updates docs, schemas, fixtures and tests first. Consumers sync that baseline before depending on it. Send blockers early. Architect integrates in TASKS order, resolves conflicts with owners and reruns combined checks.
5. Use npm and package-lock.json. Only Architect changes dependencies, lockfile, generators or shared scripts after agreement on need, compatibility, license and bundle cost. Prefer installed packages. No opportunistic upgrades. Coordinate Nova generation with Frontend.

### Security and quality gates

- Never inspect or output actual environment secrets. No real statements, private identifiers, banking credentials, cookies, access tokens or raw request/provider payloads in Git, logs, snapshots or reports. Synthetic data only for development and tests. Use Plaid Sandbox for verification. Only approved Production deployments with explicit consent may connect real accounts after the G2 release review. Never access live credentials during development. Keep privileged access server-side.
- Verify session and ownership on every operation, enforce RLS and composite ownership constraints. Validate inputs and mutation origin. Never trust client totals, user IDs or provider identity. No shared caching of private data.
- Run npm run lint, npm test and npm run build for integrated application changes. During development run relevant suites on every change. Record failures or unavailable prerequisites honestly. Documentation-only work needs link, consistency and diff checks.
- Finance tests cover exact cents, refunds, signs, transfers, pending transitions, duplicates, recurrence, zero denominators and calendar boundaries. Backend tests cover anonymous and cross-user denial, replay, rollback and sanitized errors. Frontend checks both themes, small screens, keyboard, screen-reader labels and all data states.
- Done means task acceptance criteria met, relevant tests passing, no unreviewed scope changes, contracts and docs current, no sensitive output, integration reviewed and checkpoint recorded by Architect. An unverified gate remains open.
