import { route } from "@/server/http/route";
import { logout } from "@/server/auth/actions";

export const POST = route(logout, null, { status: 204 });
