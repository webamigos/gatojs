import { previewTotalsQuery } from "@/features/quotes/services/queries/preview-totals-query";
import { readOrgContextForApi } from "@/shared/lib/auth/api-org-context";
import { checkPermission } from "@/shared/lib/auth/require-permission";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { DomainError } from "@/shared/utils/error-handling";

export const runtime = "nodejs";

const REFUSALS = { 401: "unauthorized", 403: "forbidden" } as const;
const headers = { "Cache-Control": "private, no-store" };

function refuse(status: keyof typeof REFUSALS): Response {
  return Response.json({ error: REFUSALS[status] }, { status, headers });
}

async function readBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!isModuleEnabled("quotes")) {
    return new Response(null, { status: 404, headers });
  }
  const access = await readOrgContextForApi();
  if (!access.ok) {
    return refuse(access.status);
  }
  if ((await checkPermission("quotes.view")) === null) {
    return refuse(403);
  }
  const input = await readBody(request);
  try {
    const preview = await runInRequestOrganization(access.context, () =>
      previewTotalsQuery(input),
    );
    return Response.json(preview, { headers });
  } catch (error) {
    if (error instanceof DomainError) {
      return Response.json({ error: error.code }, { status: 422, headers });
    }
    throw error;
  }
}
