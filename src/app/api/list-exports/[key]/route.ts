import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/config";
import {
  readExportRequest,
  requestLocale,
} from "@/features/list-export/contracts/export-request";
import { findListExport } from "@/features/list-export/registry";
import { exportList } from "@/features/list-export/services/export-list";
import { readOrgContextForApi } from "@/shared/lib/auth/api-org-context";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { checkModuleAccess } from "@/shared/lib/auth/require-module-access";
import { checkPermission } from "@/shared/lib/auth/require-permission";
import type { ListExport } from "@/shared/lib/list/list-export";
import { logger } from "@/shared/lib/logger";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";

export const runtime = "nodejs";

const REFUSALS = { 401: "unauthorized", 403: "forbidden" } as const;
const CONTENT_TYPES = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

type Problem = "too-many-rows" | "failed" | "wrong-request";

const PROBLEM_STATUS: Record<Problem, number> = {
  "too-many-rows": 422,
  failed: 500,
  "wrong-request": 400,
};

function notFound(): Response {
  return new Response(null, { status: 404, headers });
}

async function problem(
  name: Problem,
  locale: Locale,
  maxRows = 0,
): Promise<Response> {
  const t = await getTranslations({ locale, namespace: "list-export" });
  return Response.json(
    { error: t(`errors.${name}`, { maxRows }), code: `list-export.${name}` },
    { status: PROBLEM_STATUS[name], headers },
  );
}

async function mayExport({
  source,
  permission,
}: ListExport<unknown>): Promise<boolean> {
  return (
    (await checkModuleAccess(source.module)) !== null &&
    (await checkPermission(permission)) !== null
  );
}

async function download(
  request: Request,
  definition: ListExport<unknown>,
  context: OrgContext,
): Promise<Response> {
  const { searchParams } = new URL(request.url);
  const locale = requestLocale(searchParams);
  const wanted = readExportRequest(searchParams);
  if (wanted === null || !definition.formats?.includes(wanted.format)) {
    return problem("wrong-request", locale);
  }
  try {
    const result = await runInRequestOrganization(context, () =>
      exportList({ definition, context, ...wanted }),
    );
    if (!result.ok) {
      return problem("too-many-rows", locale, result.maxRows);
    }
    return new Response(new Uint8Array(result.file), {
      headers: {
        ...headers,
        "Content-Type": CONTENT_TYPES[wanted.format],
        "Content-Disposition": result.name,
      },
    });
  } catch (error) {
    logger.error("A list export failed", { key: definition.key, err: error });
    return problem("failed", locale);
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ key: string }> },
): Promise<Response> {
  if (!isModuleEnabled("list-export")) {
    return notFound();
  }
  const access = await readOrgContextForApi();
  if (!access.ok) {
    return Response.json(
      { error: REFUSALS[access.status] },
      { status: access.status, headers },
    );
  }
  const definition = await findListExport((await params).key);
  if (definition === null || !(await mayExport(definition))) {
    return notFound();
  }
  return download(request, definition, access.context);
}
