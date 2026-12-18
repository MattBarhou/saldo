import { timingSafeEqual } from "node:crypto";
import { workerSecret } from "@/server/banking/configuration";
import { runDueJobs } from "@/server/banking/worker";
import { sha256 } from "@/server/banking/crypto";
import { rawBody } from "@/server/http/route";
import { Failure } from "@/server/http/errors";

export const maxDuration = 240;

export async function POST(request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const auth = request.headers.get("authorization") ?? "";
    if (
      !timingSafeEqual(
        Buffer.from(sha256(auth)),
        Buffer.from(sha256("Bearer " + workerSecret())),
      )
    )
      return new Response(null, { headers, status: 401 });
    if (new URL(request.url).search)
      return new Response(null, { headers, status: 400 });
    await rawBody(request, 0);
    return Response.json({ data: await runDueJobs() }, { headers });
  } catch (error) {
    if (error instanceof Failure && error.message === "TOO_LARGE")
      return new Response(null, { headers, status: 400 });
    return new Response(null, { headers, status: 503 });
  }
}
