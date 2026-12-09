import {
  devtoolsNoStore,
  devtoolsNotFound,
  guardDevtoolsRequest,
} from "@/features/devtools/services/guard";
import { getCollector } from "@/features/devtools/services/instance";
import {
  openOrRenewSession,
  sessionCookie,
} from "@/features/devtools/services/session";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  if (!isModuleEnabled("devtools")) {
    return devtoolsNotFound();
  }
  const guard = await guardDevtoolsRequest(request, { requireSession: false });
  if (!guard.ok) {
    return guard.response;
  }
  const sessionId = openOrRenewSession(guard.sessionId);
  const response = devtoolsNoStore(200, { epoch: getCollector().epoch });
  const secure = new URL(request.url).protocol === "https:";
  response.headers.append("set-cookie", sessionCookie(sessionId, secure));
  return response;
}
