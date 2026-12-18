import { vi, expect, test } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { proxy } from "@/proxy";
import { NextRequest } from "next/server";

const auth = vi.hoisted(() => ({
  getUser: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
}));
const store = vi.hoisted(() => ({ getAll: () => [], set: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => store }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url, _key, options) => {
    auth.refresh = () =>
      options.cookies.setAll(
        [{ name: "test", value: "synthetic", options: { httpOnly: true } }],
        { Pragma: "no-cache" },
      );
    return { auth };
  },
}));
const origin = "https://test.invalid";
const user = { data: { user: { id: crypto.randomUUID() } } };
function post(input, source = origin) {
  return new Request(origin, {
    method: "POST",
    headers: { origin: source, "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

test("origin, strict input and bounded requests", async () => {
  expect((await login(post({}, "null"))).status).toBe(403);
  expect((await login(post({ userId: 1 }))).status).toBe(400);
  expect((await login(post("a".repeat(16384)))).status).toBe(413);
  expect(auth.signInWithPassword).not.toHaveBeenCalled();
});
test("login writes cookies and logout verifies identity", async () => {
  const input = { email: "synthetic@example.invalid", password: "synthetic" };
  auth.signInWithPassword.mockResolvedValueOnce({
    error: { message: "private" },
  });
  const denied = await login(post(input));
  expect(denied.status).toBe(401);
  expect(await denied.text()).not.toContain("private");
  auth.signInWithPassword.mockImplementationOnce(() => {
    auth.refresh();
    return { data: { session: {} } };
  });
  expect((await login(post(input))).status).toBe(200);
  expect(store.set).toHaveBeenCalled();
  auth.getUser
    .mockResolvedValueOnce({ data: { user: null } })
    .mockResolvedValueOnce(user);
  expect((await logout(post())).status).toBe(401);
  auth.signOut.mockResolvedValueOnce({});
  expect((await logout(post())).status).toBe(204);
  expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
});
test("proxy redirects anonymous pages and forwards refresh", async () => {
  auth.getUser.mockResolvedValueOnce({ error: {} });
  expect((await proxy(new NextRequest(origin))).headers.get("location")).toBe(
    origin + "/login",
  );
  auth.getUser.mockImplementationOnce(() => {
    auth.refresh();
    return user;
  });
  const res = await proxy(new NextRequest(origin));
  expect(res.cookies.has("test")).toBe(true);
  expect(res.headers.get("x-middleware-request-cookie")).toContain("test=");
  expect(res.headers.get("pragma")).toBe("no-cache");
});

test("signed-in login visits redirect home without caching the redirect", async () => {
  auth.getUser.mockResolvedValueOnce(user);
  const response = await proxy(new NextRequest(origin + "/login"));
  expect(response.headers.get("location")).toBe(origin + "/");
  expect(response.headers.get("cache-control")).toContain("no-store");
});

test("OAuth return suppresses referrers even on a login redirect", async () => {
  auth.getUser.mockResolvedValueOnce({ data: { user: null } });
  const res = await proxy(
    new NextRequest(origin + "/accounts/oauth?oauth_state_id=synthetic"),
  );
  expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  expect(res.headers.get("location")).toBe(origin + "/login");
});

test("auth throttling limits repeated attempts before the SDK", async () => {
  auth.signInWithPassword.mockResolvedValue({ error: { status: 400 } });
  const input = { email: "sample@example.invalid", password: "synthetic" };
  for (let attempt = 0; attempt < 15; attempt++) await login(post(input));
  const before = auth.signInWithPassword.mock.calls.length;
  expect((await login(post(input))).status).toBe(429);
  expect(auth.signInWithPassword.mock.calls.length).toBe(before);
});
