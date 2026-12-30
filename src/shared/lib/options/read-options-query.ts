import "server-only";

import { textSchema, valueOrUndefined } from "@/shared/lib/list/list-params";

export function readOptionsQuery(request: Request): string | undefined {
  const { searchParams } = new URL(request.url);
  return valueOrUndefined(textSchema, searchParams.get("query"));
}
