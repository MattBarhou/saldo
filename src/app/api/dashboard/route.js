import { route } from "@/server/http/route";
import { getDashboard } from "@/server/operations/transactions";
import { DashboardResponse } from "@/contracts/reports";

export const GET = route(getDashboard, DashboardResponse, { query: true });
