import "server-only";
import { cookies } from "next/headers";
import { Id } from "@/contracts/common";
import {
  Connection,
  LinkToken,
  LinkTokenInput,
  ExchangeInput,
  IdempotencyKey,
  DisconnectInput,
  PurgeHistoryInput,
} from "@/contracts/banking";
import {
  ProviderLink,
  ProviderExchange,
  ProviderItem,
  ProviderInstitution,
  Claim,
} from "@/contracts/banking-private";
import { fail, validate, Failure } from "@/server/http/errors";
import { result } from "@/server/db/ledger";
import { bankingRuntime } from "@/server/banking/runtime";
import { identity, seal, unseal, sha256 } from "@/server/banking/crypto";
import { snapshotFor } from "@/server/banking/snapshot";

const cookieName = "__Host-saldo-attempt";
const created = new WeakSet();
export function exchangeStatus(connection) {
  return created.has(connection) ? 201 : 200;
}

function owner(ctx) {
  if (!Id.safeParse(ctx?.userId).success) fail("AUTH_REQUIRED");
  return ctx.userId;
}

async function read(ctx, target = null) {
  owner(ctx);
  const { environment: env } = bankingRuntime();
  return Connection.array().parse(
    await result(ctx.db.rpc("bank_connections", { env, target })),
  );
}

export async function listConnections(ctx) {
  return read(ctx);
}
export async function getSyncState(ctx, id) {
  const [connection] = await read(ctx, validate(Id, id));
  if (!connection) fail("NOT_FOUND");
  return connection.sync;
}

function action(ctx, id, op, retain = false) {
  const owner_id = owner(ctx),
    target = validate(Id, id);
  const bank = bankingRuntime();
  return bank.rpc("action", {
    owner_id,
    env: bank.environment,
    target,
    op,
    retain,
  });
}
export async function enqueueSync(ctx, id) {
  return Connection.parse(await action(ctx, id, "sync")).sync;
}
export async function disconnect(ctx, id, input) {
  const { retainHistory } = validate(DisconnectInput, input);
  return Connection.parse(await action(ctx, id, "disconnect", retainHistory));
}
export async function purgeHistory(ctx, id, input) {
  validate(PurgeHistoryInput, input);
  await action(ctx, id, "purge");
}

function linkOperation(bank, userId) {
  return (op, p) =>
    bank.rpc("link", { owner_id: userId, env: bank.environment, op, p });
}

/** Resume only the same owner, mode, environment and unexpired server-side attempt. */
export async function issueLink(ctx, input) {
  const userId = owner(ctx);
  const { resume, connectionId = null } = validate(LinkTokenInput, input);
  const bank = bankingRuntime(),
    { environment, ring, webhookUrl, redirectUri } = bank;
  const link = linkOperation(bank, userId);
  const store = await cookies();
  const attemptId = resume
    ? validate(Id, store.get(cookieName)?.value)
    : crypto.randomUUID();
  const binding = (id) => ["link", userId, environment, attemptId, id];
  if (resume) {
    const saved = await link("resume", { attemptId });
    return LinkToken.parse({
      attemptId,
      connectionId: saved.connectionId,
      expiration: saved.expiration,
      linkToken: unseal(ring, binding(saved.connectionId), saved.envelope),
    });
  }
  const record = await link("start", { connectionId });
  let issued;
  try {
    const { adapter, client } = bank.provider();
    const options = { userId, webhookUrl, redirectUri, daysRequested: 730 };
    if (connectionId)
      options.accessToken = unseal(
        ring,
        identity({ userId, environment, connectionId }, record.itemId),
        record.envelope,
      );
    issued = ProviderLink.parse(await adapter.createLinkToken(client, options));
  } catch {
    fail("PROVIDER_ERROR");
  }
  await link("save", {
    attemptId,
    connectionId,
    expiration: issued.expiration,
    envelope: seal(ring, binding(connectionId), issued.linkToken),
  });
  store.set(cookieName, attemptId, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    expires: new Date(issued.expiration),
  });
  return LinkToken.parse({ ...issued, attemptId, connectionId });
}

/** Reserve a one-use exchange before provider I/O. Never retry a consumed public token. */
export async function exchangeLink(ctx, input, key) {
  const userId = owner(ctx);
  const { attemptId, publicToken } = validate(ExchangeInput, input);
  const request = {
    attemptId,
    key: validate(IdempotencyKey, key),
    digest: sha256(publicToken),
  };
  const bank = bankingRuntime(),
    link = linkOperation(bank, userId);
  const { adapter, client } = bank.provider();
  const replay = await link("reserve", request);
  if (replay) return Connection.parse(replay);
  const connectionId = crypto.randomUUID();
  let exchanged,
    staged = false;
  try {
    exchanged = ProviderExchange.parse(
      await adapter.exchangeToken(client, publicToken),
    );
    const { accessToken, itemId } = exchanged;
    const binding = identity(
      { userId, connectionId, environment: bank.environment },
      itemId,
    );
    Object.assign(request, { connectionId, itemId });
    await link("stage", {
      ...request,
      envelope: seal(bank.ring, binding, accessToken),
    });
    staged = true;
    const item = ProviderItem.parse(await adapter.getItem(client, accessToken));
    if (item.itemId !== itemId || item.issue) fail("PROVIDER_ERROR");
    const institution = ProviderInstitution.parse(
      await adapter.getInstitution(client, item.institutionId),
    );
    if (!institution.transactionsSupported) fail("VALIDATION");
    const snapshot = await snapshotFor(adapter, client, accessToken);
    if (!snapshot.accounts.length) fail("VALIDATION");
    const connection = Connection.parse(
      await link("activate", {
        ...request,
        snapshot,
        institutionId: item.institutionId,
        name: institution.name,
      }),
    );
    created.add(connection);
    return connection;
  } catch (error) {
    // An ambiguous activation may already have committed. Only a locked, still
    // staged Item can be revoked. Never revoke a colliding existing Item.
    if (exchanged) {
      try {
        if (staged) {
          const q = Claim.parse(await link("abort", request));
          await adapter.removeItem(client, exchanged.accessToken);
          await bank.rpc("job", { q, op: "revoked" });
        } else if (!(
          error instanceof Failure && error.message === "CONFLICT"
        )) {
          await adapter.removeItem(client, exchanged.accessToken);
        }
      } catch {
        // Staged credentials remain leased for recovery. Unstaged exchanges
        // remain marked "exchanging" for operator reconciliation.
        fail("PROVIDER_ERROR");
      }
    }
    if (error instanceof Failure) throw error;
    fail("PROVIDER_ERROR");
  }
}
