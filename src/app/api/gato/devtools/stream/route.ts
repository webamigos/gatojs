import {
  devtoolsNotFound,
  guardDevtoolsRequest,
} from "@/features/devtools/services/guard";
import {
  createDevtoolsStream,
  STREAM_HEADERS,
} from "@/features/devtools/services/stream";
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
  const stream = createDevtoolsStream({
    sessionId: guard.sessionId,
    loopback: guard.loopback,
    lastEventId: request.headers.get("last-event-id"),
    since: new URL(request.url).searchParams.get("since"),
    signal: request.signal,
  });
  return new Response(stream, { headers: STREAM_HEADERS });
}
