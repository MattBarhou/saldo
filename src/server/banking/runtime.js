import "server-only";
import { createClient } from "@supabase/supabase-js";
import * as adapter from "@/finance/plaid";
import { prepareSync } from "@/finance/plaid/reconcile";
import { result } from "@/server/db/ledger";
import { configuration } from "./configuration";

/** Never forward request cookies or headers to the restricted RPC client. */
export function bankingRuntime() {
  const config = configuration();
  let db, provider;
  return {
    ...config,
    provider() {
      if (!provider) {
        const { environment, clientId, secret } = config;
        provider = {
          adapter,
          prepareSync,
          client: adapter.createClient({ environment, clientId, secret }),
        };
      }
      return provider;
    },
    async rpc(name, args) {
      db ??= createClient(config.url, config.dbKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
        global: {
          fetch: (url, options) =>
            fetch(url, {
              ...options,
              cache: "no-store",
              redirect: "error",
              signal: AbortSignal.timeout(15000),
            }),
        },
      });
      return result(db.rpc("bank_" + name, args));
    },
  };
}
