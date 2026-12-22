import type { NextRequest } from "next/server";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { countMembers } from "../count-members";

export async function GET(request: NextRequest): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const organizationId = query.get("organization");
  if (organizationId === null) {
    return Response.json({ error: "organization is missing" }, { status: 400 });
  }
  const context = await getOrgContext();
  const members =
    query.get("scoped") === "true"
      ? await runInRequestOrganization(context, () =>
          countMembers(organizationId),
        )
      : await countMembers(organizationId);
  return Response.json({ members });
}
