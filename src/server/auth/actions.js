import "server-only";
import { EmptyInput, LoginInput } from "@/contracts/common";
import { fail, validate } from "@/server/http/errors";

// Single-user MVP backstop per process, in addition to Supabase Auth limits.
let attempts = [];
export async function login({ db }, input) {
  const credentials = validate(LoginInput, input);
  const now = Date.now();
  attempts = attempts.filter((time) => now - time < 60000);
  if (attempts.length >= 15) fail("RATE_LIMITED");
  attempts.push(now);
  const { data, error } = await db.auth.signInWithPassword(credentials);
  if (error?.status === 429) fail("RATE_LIMITED");
  if (error || !data?.session) fail("AUTH_REQUIRED");
  return { authenticated: true };
}

export async function logout({ db }, input) {
  validate(EmptyInput, input);
  const { error } = await db.auth.signOut({ scope: "local" });
  if (error) fail("INTERNAL");
}
