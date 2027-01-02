import { listEntriesQuery } from "@/features/contacts/services/queries/list-entries-query";
import { readOrgContextForApi } from "@/shared/lib/auth/api-org-context";
import { checkPermission } from "@/shared/lib/auth/require-permission";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";

export const runtime = "nodejs";

const REFUSALS = { 401: "unauthorized", 403: "forbidden" } as const;
const headers = { "Cache-Control": "private, no-store" };

function refuse(status: keyof typeof REFUSALS): Response {
  return Response.json({ error: REFUSALS[status] }, { status, headers });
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
    listEntriesQuery(
      Object.fromEntries(new URL(request.url).searchParams.entries()),
    ),
  );
  return Response.json(page, { headers });
}
