import { route } from "@/server/http/route";
import { disconnect } from "@/server/operations/banking";
import { DisconnectResponse } from "@/contracts/banking";

export const DELETE = route(
  (ctx, input, id) => disconnect(ctx, id, input),
  DisconnectResponse,
  { item: true, status: (c) => (c.status === "disconnected" ? 200 : 202) },
);
