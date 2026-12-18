import { NextResponse } from "next/server";
import { sessionClient, verifiedContext } from "@/server/auth/session";

// API handlers refresh their own sessions and return JSON errors.
export async function proxy(request) {
  const changes = [],
    headers = new Headers();
  let signedIn = false;
  try {
    const db = sessionClient(request.cookies, (updates, extra) => {
      for (const cookie of updates) {
        request.cookies.set(cookie.name, cookie.value);
        changes.push(cookie);
      }
      for (const [key, value] of Object.entries(extra ?? {}))
        headers.set(key, value);
    });
    await verifiedContext(db);
    signedIn = true;
  } catch {
    // Fail closed without exposing SDK diagnostics.
  }
  const login = request.nextUrl.pathname === "/login";
  const response =
    signedIn === login
      ? NextResponse.redirect(new URL(signedIn ? "/" : "/login", request.url))
      : NextResponse.next({ request });
  for (const { name, value, options } of changes)
    response.cookies.set(name, value, options);
  headers.forEach((value, key) => response.headers.set(key, value));
  response.headers.set("Cache-Control", "private, no-store");
  if (request.nextUrl.pathname === "/accounts/oauth")
    response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

export const config = {
  matcher: [
    "/",
    "/login",
    "/accounts/:path*",
    "/transactions/:path*",
    "/analytics/:path*",
    "/budgets/:path*",
    "/settings/:path*",
  ],
};
