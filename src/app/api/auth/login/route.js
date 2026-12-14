import { route } from "@/server/http/route";
import { login } from "@/server/auth/actions";
import { LoginResponse } from "@/contracts/common";

export const POST = route(login, LoginResponse, { login: true });
