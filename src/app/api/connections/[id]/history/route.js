import { route } from "@/server/http/route";
import { purgeHistory } from "@/server/operations/banking";

export const DELETE = route(
  (ctx, input, id) => purgeHistory(ctx, id, input),
  null,
  { status: 204, item: true },
);
