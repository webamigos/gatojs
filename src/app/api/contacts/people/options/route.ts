import { searchPeopleQuery } from "@/features/contacts/services/queries/search-people-query";
import { readOrgContextForApi } from "@/shared/lib/auth/api-org-context";
import { checkPermission } from "@/shared/lib/auth/require-permission";
import { idSchema } from "@/shared/lib/ids";
import { valueOrUndefined } from "@/shared/lib/list/list-params";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { readOptionsQuery } from "@/shared/lib/options/read-options-query";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";

export const runtime = "nodejs";

const REFUSALS = { 401: "unauthorized", 403: "forbidden" } as const;
const headers = { "Cache-Control": "private, no-store" };

function refuse(status: keyof typeof REFUSALS): Response {
  return Response.json({ error: REFUSALS[status] }, { status, headers });
}

function readCompany(request: Request): string | undefined {
  const { searchParams } = new URL(request.url);
  return valueOrUndefined(idSchema, searchParams.get("companyId"));
}

export async function GET(request: Request): Promise<Response> {
  if (!isModuleEnabled("contacts")) {
    return new Response(null, { status: 404, headers });
  }
  const access = await readOrgContextForApi();
  if (!access.ok) {
    return refuse(access.status);
  }
  if ((await checkPermission("contacts.view")) === null) {
    return refuse(403);
  }
  const page = await runInRequestOrganization(access.context, () =>
    searchPeopleQuery(readOptionsQuery(request), readCompany(request)),
  );
  return Response.json(page, { headers });
}
