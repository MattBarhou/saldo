import { route } from "@/server/http/route";
import { issueLink } from "@/server/operations/banking";
import { LinkTokenResponse } from "@/contracts/banking";

export const POST = route(issueLink, LinkTokenResponse);
