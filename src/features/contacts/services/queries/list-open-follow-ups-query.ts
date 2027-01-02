import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone, dateColumnToDay } from "@/shared/lib/timezone";
import type { FollowUpView } from "../../contracts/follow-up.types";
import { companyScope } from "../company-scope";
import { followUpState } from "../follow-up-rules";
import { PERSON_NAME_FIELDS, personName } from "../person-fields";
import { personScope } from "../person-scope";
import { visibleFollowUps } from "../visible-follow-ups";

const SHOWN = 20;
const CHECKED = "visibleFollowUps leaves only what this person may see";

interface DueRow {
  id: string;
  dueOn: Date;
}



export async function listOpenFollowUpsQuery(
  about: { companyId: string } | { personId: string },
): Promise<FollowUpView[]> {
  throw new Error("not implemented");
}
