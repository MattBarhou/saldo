import "server-only";
import { EmptyInput, IdParams } from "@/contracts/common";
import { routeClient, verifiedContext } from "@/server/auth/session";
import { fail, validate, errorResponse } from "./errors";

export async function rawBody(request, limit = 16384) {
  if (!request.body) return new Uint8Array();
  if (Number(request.headers.get("content-length")) > limit) fail("TOO_LARGE");
  const reader = request.body.getReader();
  const bytes = new Uint8Array(limit);
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (length + value.length > limit) {
      void reader.cancel();
      fail("TOO_LARGE");
    }
    bytes.set(value, length);
    length += value.length;
  }
  return bytes.subarray(0, length);
}

async function body(request) {
  const bytes = await rawBody(request);
  if (!bytes.length) return {};
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    fail("VALIDATION");
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    fail("VALIDATION");
  }
}

/** Shared boundary for same-origin JSON requests and validated envelopes. */
export function route(
  operation,
  schema,
  { login = false, status = 200, item = false, query = false } = {},
) {
  return async function handler(request, context) {
    const url = new URL(request.url);
    const headers = new Headers({ "Cache-Control": "private, no-store" });
    try {
      const read = request.method === "GET" || request.method === "HEAD";
      if (
        !read &&
        request.headers.get("origin") !== (process.env.APP_ORIGIN || url.origin)
      )
        fail("FORBIDDEN");
      const db = await routeClient(headers);
      const ctx = login ? { db } : await verifiedContext(db);
      const id = item ? validate(IdParams, await context.params).id : undefined;
      const params = Object.fromEntries(url.searchParams);
      if (Object.keys(params).length !== url.searchParams.size)
        fail("VALIDATION");
      if (!query) validate(EmptyInput, params);
      const input = read ? params : await body(request);
      const data = await operation(ctx, input, id, request);
      const code = typeof status === "function" ? status(data) : status;
      if (code === 204) return new Response(null, { status: code, headers });
      return Response.json(schema.parse({ data }), { status: code, headers });
    } catch (error) {
      return errorResponse(error, headers);
    }
  };
}
