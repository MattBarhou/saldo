import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { Id } from "@/contracts/common";
import { fail } from "@/server/http/errors";

/** Server-managed cookies. Browser requests use same-origin HTTP only. */
export function sessionClient(store, setAll) {
  return createServerClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_PUBLISHABLE_KEY,
    {
      cookieOptions: {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
      },
      cookies: { getAll: () => store.getAll(), setAll },
      global: {
        fetch: (url, options) => fetch(url, { ...options, cache: "no-store" }),
      },
    },
  );
}

export async function routeClient(headers) {
  const store = await cookies();
  return sessionClient(store, (changes, extra) => {
    for (const { name, value, options } of changes)
      store.set(name, value, options);
    for (const [key, value] of Object.entries(extra ?? {}))
      headers.set(key, value);
  });
}

/** Call once per request. Server Components rely on proxy for cookie writes. */
export async function verifiedContext(db) {
  db ??= sessionClient(await cookies(), () => {});
  const { data, error } = await db.auth.getUser();
  if (error || !Id.safeParse(data?.user?.id).success) fail("AUTH_REQUIRED");
  return Object.freeze({ db, userId: data.user.id });
}
