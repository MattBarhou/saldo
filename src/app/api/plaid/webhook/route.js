import { rawBody } from "@/server/http/route";
import { Failure } from "@/server/http/errors";
import { acceptWebhook, InvalidWebhook } from "@/server/banking/webhook";

export async function POST(request) {
  const headers = { "Cache-Control": "private, no-store" };
  let timer;
  try {
    if (new URL(request.url).search)
      return new Response(null, { headers, status: 400 });
    const handle = async () =>
      acceptWebhook(
        await rawBody(request, 65536),
        request.headers.get("Plaid-Verification"),
      );
    await Promise.race([
      handle(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error()), 8500);
      }),
    ]);
    return new Response(null, { headers, status: 204 });
  } catch (error) {
    const status =
      error instanceof InvalidWebhook
        ? 401
        : error instanceof Failure && error.message === "TOO_LARGE"
          ? 413
          : 503;
    return new Response(null, { headers, status });
  } finally {
    clearTimeout(timer);
  }
}
