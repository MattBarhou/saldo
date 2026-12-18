import { route } from "@/server/http/route";
import { exchangeLink, exchangeStatus } from "@/server/operations/banking";
import { ExchangeResponse } from "@/contracts/banking";

export const POST = route(
  (ctx, input, _, request) =>
    exchangeLink(ctx, input, request.headers.get("Idempotency-Key")),
  ExchangeResponse,
  { status: exchangeStatus },
);
export const maxDuration = 240;
