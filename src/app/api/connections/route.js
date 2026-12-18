import { route } from "@/server/http/route";
import { listConnections } from "@/server/operations/banking";
import { ConnectionsResponse } from "@/contracts/banking";

export const GET = route(listConnections, ConnectionsResponse);
