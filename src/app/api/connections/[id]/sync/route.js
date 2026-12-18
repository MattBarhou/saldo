import { route } from "@/server/http/route";
import { validate } from "@/server/http/errors";
import { getSyncState, enqueueSync } from "@/server/operations/banking";
import { SyncResponse, SyncInput } from "@/contracts/banking";

export const GET = route((ctx, _, id) => getSyncState(ctx, id), SyncResponse, {
  item: true,
});
export const POST = route(
  (ctx, input, id) => {
    validate(SyncInput, input);
    return enqueueSync(ctx, id);
  },
  SyncResponse,
  { item: true, status: 202 },
);
