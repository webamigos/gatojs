import { parseEntriesParams } from "@/features/devtools/services/entries-query";
import {
  devtoolsNoStore,
  devtoolsNotFound,
  guardDevtoolsRequest,
} from "@/features/devtools/services/guard";
import { getCollector } from "@/features/devtools/services/instance";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  if (!isModuleEnabled("devtools")) {
    return devtoolsNotFound();
  }
  const guard = await guardDevtoolsRequest(request, { requireSession: true });
  if (!guard.ok) {
    return guard.response;
  }
  const params = parseEntriesParams(new URL(request.url).searchParams);
  if (params === null) {
    return devtoolsNoStore(400, { error: "Invalid since or limit" });
  }
  return devtoolsNoStore(
    200,
    getCollector().entriesFor(guard.sessionId, {
      since: params.since,
      limit: params.limit,
      loopback: guard.loopback,
    }),
  );
}

export async function DELETE(request: Request): Promise<Response> {
  if (!isModuleEnabled("devtools")) {
    return devtoolsNotFound();
  }
  const guard = await guardDevtoolsRequest(request, { requireSession: true });
  if (!guard.ok) {
    return guard.response;
  }
  getCollector().clear(guard.sessionId, guard.loopback);
  return devtoolsNoStore(204);
}
