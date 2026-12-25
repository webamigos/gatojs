"use server";

// WHY: the person picks where an app may act, so the active organization and service mode do not
// apply: only a real membership of the picked organization counts.

import { readAuthoritativeSession } from "@/shared/lib/auth/request-auth";
import {
  failure,
  translateActionResult,
} from "@/shared/lib/commands/command-errors";
import { requireModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import type { OperationResult } from "@/shared/types/common";
import { handleCommandError } from "@/shared/utils/error-handling";
import { chooseOrganizationSchema } from "../../contracts/connect.schemas";
import { mayConnect } from "../connect-eligibility";
import { storeSelection } from "../connect-selection";
import { openConnection } from "../open-connection";

const CONNECT_FAILED = "mcp.connect-failed";

const REFUSAL_CODES = {
  "signed-out": "core.session-expired",
  impersonating: "mcp.connect-impersonating",
  expired: "mcp.connect-expired",
} as const;

export async function chooseOrganizationCommand(
  input: unknown,
): Promise<OperationResult> {
  return translateActionResult(await chooseOrganization(input));
}

async function chooseOrganization(input: unknown): Promise<OperationResult> {
  try {
    requireModuleEnabled("mcp");
    const session = await readAuthoritativeSession();
    const parsed = chooseOrganizationSchema.safeParse(input);
    if (!parsed.success) {
      return failure(CONNECT_FAILED);
    }
    const { oauthQuery, organizationId } = parsed.data;
    const opened = await openConnection(session, oauthQuery);
    if (opened.refusal !== null) {
      return failure(REFUSAL_CODES[opened.refusal]);
    }
    const { connection } = opened;
    if (!(await mayConnect(connection.userId, organizationId))) {
      return failure("mcp.connect-not-allowed");
    }
    await storeSelection(connection, organizationId);
    return { success: true };
  } catch (error) {
    return handleCommandError(error, { code: CONNECT_FAILED });
  }
}
