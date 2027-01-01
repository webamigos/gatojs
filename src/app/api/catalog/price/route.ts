import { previewPriceQuery } from "@/features/catalog/services/queries/preview-price-query";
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

export async function GET(request: Request): Promise<Response> {
  if (!isModuleEnabled("catalog")) {
    return new Response(null, { status: 404, headers });
  }
  const access = await readOrgContextForApi();
  if (!access.ok) {
    return refuse(access.status);
  }
  if ((await checkPermission("catalog.view")) === null) {
    return refuse(403);
  }
  const { companyId = null, ...asked } = Object.fromEntries(
    new URL(request.url).searchParams,
  );
  try {
    const price = await runInRequestOrganization(access.context, () =>
      previewPriceQuery({ companyId, ...asked }),
    );
    return Response.json(price, { headers });
  } catch (error) {
    if (error instanceof DomainError) {
      return Response.json({ error: error.code }, { status: 422, headers });
    }
    throw error;
  }
}
