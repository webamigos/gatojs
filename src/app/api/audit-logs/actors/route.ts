import { searchAuditLogActorsQuery } from "@/features/audit-logs/services/queries/audit-log-actor-queries";
import { readOrgContextForApi } from "@/shared/lib/auth/api-org-context";
import { checkModuleAccess } from "@/shared/lib/auth/require-module-access";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { readOptionsQuery } from "@/shared/lib/options/read-options-query";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";

export const runtime = "nodejs";

const REFUSALS = { 401: "unauthorized", 403: "forbidden" } as const;
const headers = { "Cache-Control": "private, no-store" };

function refuse(status: keyof typeof REFUSALS): Response {
  return Response.json({ error: REFUSALS[status] }, { status, headers });
}

export async function GET(request: Request): Promise<Response> {
  if (!isModuleEnabled("audit-logs")) {
    return new Response(null, { status: 404, headers });
  }
  const access = await readOrgContextForApi();
  if (!access.ok) {
    return refuse(access.status);
  }
  if ((await checkModuleAccess("audit-logs")) === null) {
    return refuse(403);
  }
  const page = await runInRequestOrganization(access.context, () =>
    searchAuditLogActorsQuery(readOptionsQuery(request)),
  );
  return Response.json(page, { headers });
}
